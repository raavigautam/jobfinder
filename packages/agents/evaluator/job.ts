import {
  calibrationExamples,
  getActiveProfile,
  getJob,
  jobEvaluateJobSchema,
  latestEvaluation,
  loadSettings,
  parsedJobSchema,
  parsedToJobPatch,
  profileItemIds,
  renderProfileMarkdown,
  saveEvaluation,
  scoreEvaluation,
  updateJob,
  type ParsedJob,
  type ProfileVersionRow,
} from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import { BlockedSourceError, fetchJobPosting, FetchJobError } from "@jobpilot/sources";
import { CostCapError, type ModelClient } from "../src/runtime";
import { parseJob } from "../parser/run";
import { evaluateJob, PROMPT_VERSION } from "./run";

export interface EvaluateDeps {
  client?: ModelClient;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export type EvaluateResult =
  | { status: "evaluated"; evaluationId: string; verdict: string; fitScore: number }
  | { status: "skipped" | "needs_input"; message: string };

/**
 * Worker handler for QUEUES.jobEvaluate (BRD §7 orchestration):
 * fetch (if only a URL) → parse (Haiku) → evaluate (Sonnet) → server scoring
 * → save. Each step updates jobs.status so the card can show progress.
 * Problems the user must fix (blocked site, no profile) end the job without
 * retries; model/API errors are rethrown so pg-boss retries them.
 */
export async function handleJobEvaluate(
  db: Db,
  data: unknown,
  deps: EvaluateDeps = {},
): Promise<EvaluateResult> {
  const { userId, jobId, force } = jobEvaluateJobSchema.parse(data);
  const job = await getJob(db, userId, jobId);
  if (!job) return { status: "skipped", message: "job not found" };
  if (!force && (await latestEvaluation(db, userId, jobId))) {
    return { status: "skipped", message: "already evaluated" };
  }

  const needsInput = async (message: string): Promise<EvaluateResult> => {
    await updateJob(db, userId, jobId, { status: "error", error: message });
    return { status: "needs_input", message };
  };

  const profile = await getActiveProfile(db, userId);
  if (!profile) return needsInput("Approve your profile first (Profile tab), then re-evaluate.");

  const settings = await loadSettings(db, userId);
  const ref = `job:${jobId}`;

  try {
    // 1. Fetch the posting when we only have a URL.
    let jdText = job.jdText;
    let hints = {
      title: job.title,
      company: job.companyName,
      location: job.location,
      url: job.applyUrl,
    };
    if (!jdText) {
      const url = job.applyUrl ?? job.canonicalUrl;
      if (!url) return needsInput("No job text or URL to read. Paste the job description.");
      await updateJob(db, userId, jobId, { status: "fetching", error: null });
      try {
        const posting = await fetchJobPosting(url, deps.fetchImpl);
        jdText = posting.text;
        hints = {
          title: job.title ?? posting.title,
          company: job.companyName ?? posting.company,
          location: job.location ?? posting.location,
          url: posting.applyUrl,
        };
        await updateJob(db, userId, jobId, {
          jdText,
          title: hints.title,
          companyName: hints.company,
          location: hints.location,
          applyUrl: posting.applyUrl,
          postedAt: posting.postedAt ? new Date(posting.postedAt) : null,
        });
      } catch (err) {
        if (err instanceof BlockedSourceError || err instanceof FetchJobError)
          return needsInput(err.message);
        throw err;
      }
    }

    // 2. Parse (cached on the job; re-parsed on force).
    let parsed: ParsedJob | null = null;
    const stored = parsedJobSchema.safeParse(job.parsedJson);
    if (stored.success && !force) parsed = stored.data;
    if (!parsed) {
      await updateJob(db, userId, jobId, { status: "parsing", error: null });
      parsed = (
        await parseJob({ db, userId, settings, jdText, hints, inputRef: ref, client: deps.client })
      ).output;
      // Prefer the ATS's own date when the posting text has none.
      if (!parsed.posted_at && job.postedAt)
        parsed = { ...parsed, posted_at: job.postedAt.toISOString().slice(0, 10) };
      const patch = parsedToJobPatch(parsed);
      await updateJob(db, userId, jobId, {
        ...patch,
        title: patch.title ?? hints.title,
        companyName: patch.companyName ?? hints.company,
      });
    }

    // 3. Evaluate against the active profile, then score on the server.
    await updateJob(db, userId, jobId, { status: "evaluating", error: null });
    const calibration = await calibrationExamples(db, userId, 20);
    const res = await evaluateJob({
      db,
      userId,
      settings,
      profileMarkdown: renderedProfile(profile),
      profileVersion: profile.version,
      parsed,
      jdText,
      calibration,
      inputRef: ref,
      client: deps.client,
    });
    const scored = scoreEvaluation(
      res.output,
      parsed,
      settings,
      profileItemIds(profile.data.profile),
      deps.now,
    );
    const evaluationId = await saveEvaluation(db, userId, jobId, {
      profileVersion: profile.version,
      output: res.output,
      scored,
      model: res.model,
      promptVersion: PROMPT_VERSION,
    });
    return {
      status: "evaluated",
      evaluationId,
      verdict: scored.verdict,
      fitScore: scored.fitScore,
    };
  } catch (err) {
    const message =
      err instanceof CostCapError
        ? err.message
        : `Evaluation failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`;
    await updateJob(db, userId, jobId, { status: "error", error: message });
    if (err instanceof CostCapError) return { status: "needs_input", message };
    throw err;
  }
}

function renderedProfile(p: ProfileVersionRow): string {
  return renderProfileMarkdown(p.data.profile);
}
