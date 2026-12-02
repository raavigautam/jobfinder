import {
  calibrationExamples,
  getActiveProfile,
  getJob,
  jobScreenshots,
  noteJobSource,
  shareCaption,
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
import {
  BlockedSourceError,
  fetchJobPosting,
  FetchJobError,
  findOnCompanyAts,
  LinkedInBlockedError,
  parseLinkedInShareText,
} from "@jobpilot/sources";
import { transcribeScreenshots } from "../transcriber/run";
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
    // 1. Get the posting text: screenshots → the link (LinkedIn's public page,
    //    an ATS API or a careers page) → for LinkedIn, the same role on the
    //    company's ATS board → otherwise ask for screenshots or text.
    let jdText = job.jdText;
    let hints = {
      title: job.title,
      company: job.companyName,
      location: job.location,
      url: job.applyUrl,
    };
    const save = async (
      p: {
        text: string;
        title?: string | null;
        company?: string | null;
        location?: string | null;
        applyUrl?: string | null;
        postedAt?: string | null;
      },
      note: string,
    ) => {
      jdText = p.text;
      hints = {
        title: hints.title ?? p.title ?? null,
        company: hints.company ?? p.company ?? null,
        location: hints.location ?? p.location ?? null,
        url: p.applyUrl ?? hints.url,
      };
      await updateJob(db, userId, jobId, {
        jdText: p.text,
        title: hints.title,
        companyName: hints.company,
        location: hints.location,
        applyUrl: hints.url,
        ...(p.postedAt ? { postedAt: new Date(p.postedAt) } : {}),
      });
      await noteJobSource(db, userId, jobId, "manual", note);
    };

    if (!jdText) {
      const shots = await jobScreenshots(db, userId, jobId);
      if (shots.length) {
        await updateJob(db, userId, jobId, { status: "reading", error: null });
        const t = (
          await transcribeScreenshots({
            db,
            userId,
            settings,
            images: shots,
            inputRef: ref,
            client: deps.client,
          })
        ).output;
        if (!t.readable || t.text.trim().length < 200) {
          return needsInput(
            `Couldn't read a job posting in those screenshots${t.notes ? ` (${t.notes})` : ""}. Try clearer or more screenshots, or paste the text.`,
          );
        }
        await save(t, `Read from your ${shots.length} screenshot${shots.length > 1 ? "s" : ""}`);
      }
    }

    if (!jdText) {
      const url = job.applyUrl ?? job.canonicalUrl;
      if (!url)
        return needsInput("No job text, link or screenshots to read. Paste the job description.");
      await updateJob(db, userId, jobId, { status: "fetching", error: null });
      try {
        const posting = await fetchJobPosting(url, deps.fetchImpl);
        await save(
          posting,
          posting.source === "linkedin"
            ? "Read from LinkedIn's public job page"
            : posting.source === "web"
              ? `Read from ${new URL(posting.applyUrl).hostname}`
              : `Read from the company's ${posting.source} board`,
        );
      } catch (err) {
        if (err instanceof LinkedInBlockedError) {
          // Find the same role on the company's own ATS, using the share caption.
          const caption = parseLinkedInShareText(await shareCaption(db, userId, jobId));
          const title = hints.title ?? caption.title;
          const company = hints.company ?? caption.company;
          if (title && company) {
            await updateJob(db, userId, jobId, {
              status: "resolving",
              title,
              companyName: company,
            });
            hints = { ...hints, title, company };
            const hit = await findOnCompanyAts(title, company, deps.fetchImpl);
            if (hit) {
              const posting = await fetchJobPosting(hit.url, deps.fetchImpl);
              await save(
                posting,
                `LinkedIn blocked the request; found the same role on ${company}'s ${posting.source} board`,
              );
            }
          }
          if (!jdText) {
            return needsInput(
              `LinkedIn didn't let JobPilot read this job (${err.message}). Share 1–3 screenshots of the job description, or paste it.`,
            );
          }
        } else if (err instanceof BlockedSourceError || err instanceof FetchJobError) {
          return needsInput(err.message);
        } else {
          throw err;
        }
      }
    }
    if (!jdText) return needsInput("No job text to evaluate. Paste the job description.");
    const postingText: string = jdText;

    // 2. Parse (cached on the job; re-parsed on force).
    let parsed: ParsedJob | null = null;
    const stored = parsedJobSchema.safeParse(job.parsedJson);
    if (stored.success && !force) parsed = stored.data;
    if (!parsed) {
      await updateJob(db, userId, jobId, { status: "parsing", error: null });
      parsed = (
        await parseJob({
          db,
          userId,
          settings,
          jdText: postingText,
          hints,
          inputRef: ref,
          client: deps.client,
        })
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
      jdText: postingText,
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
