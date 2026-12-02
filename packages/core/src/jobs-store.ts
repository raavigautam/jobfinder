import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { evaluations, jobFiles, jobSources, jobs, overrides, type Db } from "@jobpilot/db";
import type { EvaluationOutput, ParsedJob, ScoredEvaluation, Verdict } from "./evaluation";

export type JobRow = typeof jobs.$inferSelect;
export type EvaluationRow = typeof evaluations.$inferSelect;

/** What the card and list need about an evaluation. */
export interface StoredEvaluation {
  id: string;
  verdict: Verdict;
  fitScore: number;
  createdAt: Date;
  profileVersion: number;
  model: string;
  promptVersion: string;
  output: EvaluationOutput;
  scored: ScoredEvaluation;
}

export async function getJob(db: Db, userId: string, jobId: string): Promise<JobRow | null> {
  const [row] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.userId, userId), eq(jobs.id, jobId)))
    .limit(1);
  return row ?? null;
}

export async function updateJob(
  db: Db,
  userId: string,
  jobId: string,
  patch: Partial<
    Pick<
      JobRow,
      | "title"
      | "companyName"
      | "location"
      | "remote"
      | "postedAt"
      | "compMin"
      | "compMax"
      | "jdText"
      | "applyUrl"
      | "parsedJson"
      | "status"
      | "error"
      | "evaluatedAt"
    >
  >,
) {
  await db
    .update(jobs)
    .set(patch)
    .where(and(eq(jobs.userId, userId), eq(jobs.id, jobId)));
}

/** Copies the useful parsed fields onto the job row (for lists and filters). */
export function parsedToJobPatch(p: ParsedJob) {
  const posted = p.posted_at ? new Date(p.posted_at) : null;
  return {
    title: p.title,
    companyName: p.company,
    location: p.locations.join(" · ") || null,
    remote: p.work_model === "unknown" ? null : p.work_model === "remote",
    postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
    compMin: p.comp_min ? Math.round(p.comp_min) : null,
    compMax: p.comp_max ? Math.round(p.comp_max) : null,
    parsedJson: p,
  };
}

export async function saveEvaluation(
  db: Db,
  userId: string,
  jobId: string,
  e: {
    profileVersion: number;
    output: EvaluationOutput;
    scored: ScoredEvaluation;
    model: string;
    promptVersion: string;
  },
): Promise<string> {
  const [row] = await db
    .insert(evaluations)
    .values({
      userId,
      jobId,
      profileVersion: e.profileVersion,
      verdict: e.scored.verdict,
      fitScore: e.scored.fitScore,
      confidence: e.output.confidence,
      track: e.output.track === "other" ? null : e.output.track,
      hardGatesHit: e.scored.gatesHit,
      dimensionScores: e.output.dimension_scores,
      outputJson: { output: e.output, scored: e.scored },
      model: e.model,
      promptVersion: e.promptVersion,
    })
    .returning({ id: evaluations.id });
  if (!row) throw new Error("could not save evaluation");
  await updateJob(db, userId, jobId, { status: "evaluated", error: null, evaluatedAt: new Date() });
  return row.id;
}

function toStored(r: EvaluationRow): StoredEvaluation {
  const j = r.outputJson as { output: EvaluationOutput; scored: ScoredEvaluation };
  return {
    id: r.id,
    verdict: r.verdict,
    fitScore: r.fitScore,
    createdAt: r.createdAt,
    profileVersion: r.profileVersion,
    model: r.model,
    promptVersion: r.promptVersion,
    output: j.output,
    scored: j.scored,
  };
}

export async function latestEvaluation(db: Db, userId: string, jobId: string) {
  const [row] = await db
    .select()
    .from(evaluations)
    .where(and(eq(evaluations.userId, userId), eq(evaluations.jobId, jobId)))
    .orderBy(desc(evaluations.createdAt))
    .limit(1);
  return row ? toStored(row) : null;
}

export interface JobListItem {
  job: JobRow;
  verdict: Verdict | null;
  fitScore: number | null;
  oneLineWhy: string | null;
  yourVerdict: Verdict | null;
}

const VERDICT_ORDER: Record<string, number> = { APPLY: 0, MAYBE: 1, SKIP: 2 };

/** Jobs with their latest evaluation and your latest verdict; APPLY → MAYBE → SKIP → pending. */
export async function listJobs(db: Db, userId: string, limit = 100): Promise<JobListItem[]> {
  const rows = await db
    .select()
    .from(jobs)
    .where(eq(jobs.userId, userId))
    .orderBy(desc(jobs.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const evals = await db
    .select()
    .from(evaluations)
    .where(and(eq(evaluations.userId, userId), inArray(evaluations.jobId, ids)))
    .orderBy(desc(evaluations.createdAt));
  const latest = new Map<string, EvaluationRow>();
  for (const e of evals) if (!latest.has(e.jobId)) latest.set(e.jobId, e);
  const labels = await latestLabelsByJob(db, userId, ids);

  const items = rows.map((job) => {
    const e = latest.get(job.id);
    const out = e ? (e.outputJson as { output: EvaluationOutput }).output : null;
    return {
      job,
      verdict: e?.verdict ?? null,
      fitScore: e?.fitScore ?? null,
      oneLineWhy: out?.one_line_why ?? null,
      yourVerdict: labels.get(job.id)?.verdict ?? null,
    };
  });
  return items.sort((a, b) => {
    const va = a.verdict ? VERDICT_ORDER[a.verdict]! : -1; // pending first
    const vb = b.verdict ? VERDICT_ORDER[b.verdict]! : -1;
    if (va !== vb) return va - vb;
    return (b.fitScore ?? 0) - (a.fitScore ?? 0);
  });
}

// ---------------------------------------------------------------------------
// Your verdicts. Every label is stored in `overrides` (even when it agrees),
// so the labelled jobs double as the eval set; an "override" in the BRD sense
// is a label that disagrees with the evaluator.
// ---------------------------------------------------------------------------

export async function recordVerdict(
  db: Db,
  userId: string,
  evaluationId: string,
  verdict: Verdict,
  reason: string | null,
) {
  await db.insert(overrides).values({
    userId,
    evaluationId,
    yourVerdict: verdict,
    reason: reason?.trim() ? reason.trim().slice(0, 1000) : null,
  });
}

async function latestLabelsByJob(db: Db, userId: string, jobIds: string[]) {
  const rows = await db
    .select({
      jobId: evaluations.jobId,
      verdict: overrides.yourVerdict,
      reason: overrides.reason,
      createdAt: overrides.createdAt,
    })
    .from(overrides)
    .innerJoin(evaluations, eq(evaluations.id, overrides.evaluationId))
    .where(and(eq(overrides.userId, userId), inArray(evaluations.jobId, jobIds)))
    .orderBy(desc(overrides.createdAt));
  const map = new Map<string, { verdict: Verdict; reason: string | null }>();
  for (const r of rows) if (!map.has(r.jobId)) map.set(r.jobId, r);
  return map;
}

export async function yourVerdictFor(db: Db, userId: string, jobId: string) {
  return (await latestLabelsByJob(db, userId, [jobId])).get(jobId) ?? null;
}

/**
 * The last N disagreements, as calibration examples for the evaluator
 * prompt (BRD §5.3 feedback loop).
 */
export async function calibrationExamples(db: Db, userId: string, limit = 20) {
  const rows = await db
    .select({
      title: jobs.title,
      company: jobs.companyName,
      evaluatorVerdict: evaluations.verdict,
      yourVerdict: overrides.yourVerdict,
      reason: overrides.reason,
    })
    .from(overrides)
    .innerJoin(evaluations, eq(evaluations.id, overrides.evaluationId))
    .innerJoin(jobs, eq(jobs.id, evaluations.jobId))
    .where(and(eq(overrides.userId, userId), ne(overrides.yourVerdict, evaluations.verdict)))
    .orderBy(desc(overrides.createdAt))
    .limit(limit);
  return rows;
}

export interface AgreementStats {
  labelled: number;
  agreed: number;
  /** matrix[evaluator][yours] = count */
  matrix: Record<Verdict, Record<Verdict, number>>;
  disagreements: {
    jobId: string;
    title: string | null;
    evaluator: Verdict;
    yours: Verdict;
    reason: string | null;
  }[];
}

/**
 * Evaluator agreement (BRD §9 M1: ≥ 8/10; v1: ≥ 16/20): for every job you've
 * labelled, your latest verdict vs the latest evaluation.
 */
export async function agreementStats(db: Db, userId: string): Promise<AgreementStats> {
  const labelled = await db
    .selectDistinct({ jobId: evaluations.jobId })
    .from(overrides)
    .innerJoin(evaluations, eq(evaluations.id, overrides.evaluationId))
    .where(eq(overrides.userId, userId));
  const jobIds = labelled.map((r) => r.jobId);
  const empty = (): Record<Verdict, number> => ({ APPLY: 0, MAYBE: 0, SKIP: 0 });
  const stats: AgreementStats = {
    labelled: 0,
    agreed: 0,
    matrix: { APPLY: empty(), MAYBE: empty(), SKIP: empty() },
    disagreements: [],
  };
  if (!jobIds.length) return stats;

  const labels = await latestLabelsByJob(db, userId, jobIds);
  for (const jobId of jobIds) {
    const e = await latestEvaluation(db, userId, jobId);
    const l = labels.get(jobId);
    if (!e || !l) continue;
    stats.labelled++;
    stats.matrix[e.verdict][l.verdict]++;
    if (e.verdict === l.verdict) stats.agreed++;
    else {
      const job = await getJob(db, userId, jobId);
      stats.disagreements.push({
        jobId,
        title: job?.title ?? null,
        evaluator: e.verdict,
        yours: l.verdict,
        reason: l.reason,
      });
    }
  }
  return stats;
}

interface SpendRow {
  agent: string;
  runs: string;
  failed: string;
  today: string | null;
  month: string | null;
  avg_latency: string | null;
}

/** postgres.js returns an array; PGlite returns { rows }. */
function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  return ((res as { rows?: T[] }).rows ?? []) as T[];
}

/** Spend summary from agent_runs (cost view). */
export async function spendSummary(db: Db, userId: string, now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await db.execute(sql`
    select agent,
           count(*)::text as runs,
           count(*) filter (where status = 'failed')::text as failed,
           coalesce(sum(cost_usd) filter (where created_at >= ${day.toISOString()}), 0)::text as today,
           coalesce(sum(cost_usd) filter (where created_at >= ${month.toISOString()}), 0)::text as month,
           avg(latency_ms) filter (where status = 'succeeded')::text as avg_latency
    from agent_runs
    where user_id = ${userId} and created_at >= ${month.toISOString()}
    group by agent
    order by agent`);
  const list = rowsOf<SpendRow>(rows);
  return list.map((r) => ({
    agent: r.agent,
    runs: Number(r.runs),
    failed: Number(r.failed),
    todayUsd: Number(r.today ?? 0),
    monthUsd: Number(r.month ?? 0),
    avgLatencyMs: r.avg_latency ? Math.round(Number(r.avg_latency)) : null,
  }));
}

/** The share-sheet caption (raw shared text) for a job, if any. */
export async function shareCaption(db: Db, userId: string, jobId: string): Promise<string | null> {
  const rows = await db
    .select({ raw: jobSources.rawPayload })
    .from(jobSources)
    .where(and(eq(jobSources.userId, userId), eq(jobSources.jobId, jobId)))
    .orderBy(desc(jobSources.fetchedAt));
  for (const r of rows) {
    const t = (r.raw as { text?: string | null; title?: string | null } | null) ?? null;
    const v = [t?.title, t?.text].filter(Boolean).join(" ").trim();
    if (v) return v;
  }
  return null;
}

/** Screenshots attached to a job, oldest first, as base64. */
export async function jobScreenshots(db: Db, userId: string, jobId: string) {
  const rows = await db
    .select({ mimeType: jobFiles.mimeType, data: jobFiles.fileData })
    .from(jobFiles)
    .where(and(eq(jobFiles.userId, userId), eq(jobFiles.jobId, jobId)))
    .orderBy(jobFiles.createdAt);
  return rows.map((r) => ({
    mimeType: r.mimeType,
    base64: Buffer.from(r.data).toString("base64"),
  }));
}

/** Records how a job's text was obtained (shown on the card). */
export async function noteJobSource(
  db: Db,
  userId: string,
  jobId: string,
  source: "ats" | "manual",
  note: string,
  extra: Record<string, unknown> = {},
) {
  await db.insert(jobSources).values({ userId, jobId, source, rawPayload: { note, ...extra } });
}

/** Latest provenance note for a job, if any. */
export async function latestSourceNote(
  db: Db,
  userId: string,
  jobId: string,
): Promise<string | null> {
  const rows = await db
    .select({ raw: jobSources.rawPayload })
    .from(jobSources)
    .where(and(eq(jobSources.userId, userId), eq(jobSources.jobId, jobId)))
    .orderBy(desc(jobSources.fetchedAt));
  for (const r of rows) {
    const n = (r.raw as { note?: string } | null)?.note;
    if (n) return n;
  }
  return null;
}
