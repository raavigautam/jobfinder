/**
 * JobPilot data model — BRD §6 "Data model".
 *
 * Every table carries `user_id` so the app can go multi-user later without
 * migrating existing rows. Additions beyond §6 are recorded in docs/DECISIONS.md.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const atsEnum = pgEnum("ats", ["greenhouse", "lever", "ashby", "other"]);
export const jobSourceEnum = pgEnum("job_source", ["ats", "gmail", "search", "manual"]);
export const verdictEnum = pgEnum("verdict", ["APPLY", "MAYBE", "SKIP"]);
/** BRD §5.5 tracker stages. */
export const applicationStageEnum = pgEnum("application_stage", [
  "new",
  "shortlisted",
  "preparing",
  "applied",
  "recruiter_screen",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "not_for_me",
]);
export const artifactKindEnum = pgEnum("artifact_kind", ["tailoring", "outreach", "prep"]);
/** BRD §5.5 reminders: follow-up, thank-you, prep pack; `other` for manual ones. */
export const reminderKindEnum = pgEnum("reminder_kind", [
  "follow_up",
  "thank_you",
  "prep",
  "other",
]);
export const agentRunStatusEnum = pgEnum("agent_run_status", ["running", "succeeded", "failed"]);
export const profileStatusEnum = pgEnum("profile_status", ["draft", "approved"]);
/** BRD §5.3 role tracks. */
export const trackEnum = pgEnum("track", ["ai_pm", "growth_ecom", "launch_tpm"]);
export const confidenceEnum = pgEnum("confidence", ["high", "medium", "low"]);

/** Raw file bytes (CVs). Single user, small files: stored in Postgres (DECISIONS 2026-12-01). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

// ---------------------------------------------------------------------------
// Shared column helpers
// ---------------------------------------------------------------------------

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** Not in BRD §6: the row every `user_id` points at (see DECISIONS 2026-11-30). */
export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  createdAt: createdAt(),
});

export const profileVersions = pgTable(
  "profile_versions",
  {
    id: id(),
    userId: userId(),
    version: integer("version").notNull(),
    markdown: text("markdown").notNull(),
    /** tracks, floors, deal-breakers, location rules … */
    json: jsonb("json").notNull().default({}),
    /** Drafts come from the Profile Builder; the latest approved version is the active profile. */
    status: profileStatusEnum("status").notNull().default("draft"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("profile_versions_user_version_uq").on(t.userId, t.version)],
);

export const starStories = pgTable(
  "star_stories",
  {
    id: id(),
    userId: userId(),
    title: text("title").notNull(),
    situation: text("situation"),
    task: text("task"),
    action: text("action"),
    result: text("result"),
    metrics: text("metrics"),
    competencies: text("competencies")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("star_stories_user_idx").on(t.userId)],
);

export const cvVersions = pgTable(
  "cv_versions",
  {
    id: id(),
    userId: userId(),
    track: text("track"),
    fileUrl: text("file_url"),
    fileName: text("file_name"),
    mimeType: text("mime_type"),
    fileData: bytea("file_data"),
    text: text("text"),
    isMaster: boolean("is_master").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("cv_versions_user_idx").on(t.userId)],
);

export const companies = pgTable(
  "companies",
  {
    id: id(),
    userId: userId(),
    name: text("name").notNull(),
    ats: atsEnum("ats").notNull().default("other"),
    boardSlug: text("board_slug"),
    careersUrl: text("careers_url"),
    priority: integer("priority").notNull().default(0),
    avoid: boolean("avoid").notNull().default(false),
    /** At most one fetch per board per day (BRD §8). */
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("companies_user_name_uq").on(t.userId, t.name)],
);

export const savedQueries = pgTable(
  "saved_queries",
  {
    id: id(),
    userId: userId(),
    queryText: text("query_text").notNull(),
    tracks: text("tracks")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    recencyDays: integer("recency_days").notNull().default(3),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("saved_queries_user_idx").on(t.userId)],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    userId: userId(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    /** Company as named by the source, before (or without) a `companies` row. */
    companyName: text("company_name"),
    // Nullable so a shared bare URL can be saved before it is parsed (M1).
    title: text("title"),
    location: text("location"),
    remote: boolean("remote"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    compMin: integer("comp_min"),
    compMax: integer("comp_max"),
    jdText: text("jd_text"),
    applyUrl: text("apply_url"),
    canonicalUrl: text("canonical_url"),
    dedupeHash: text("dedupe_hash"),
    /** The source's own job ID (e.g. Greenhouse job id). */
    sourceRef: text("source_ref"),
    /** ParsedJob from the parser agent. */
    parsedJson: jsonb("parsed_json"),
    /** Posting status: new → parsed → evaluated | filtered | error (not the tracker stage). */
    status: text("status").notNull().default("new"),
    /** Why the rule pre-filter dropped it, when status = filtered. */
    filterReason: text("filter_reason"),
    /** Last pipeline error shown on the card (fetch blocked, parse failed …). */
    error: text("error"),
    evaluatedAt: timestamp("evaluated_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // NULLs are distinct in Postgres, so pasted text with no URL never collides.
    uniqueIndex("jobs_user_canonical_url_uq").on(t.userId, t.canonicalUrl),
    index("jobs_user_dedupe_hash_idx").on(t.userId, t.dedupeHash),
    index("jobs_user_status_idx").on(t.userId, t.status),
  ],
);

export const jobSources = pgTable(
  "job_sources",
  {
    id: id(),
    userId: userId(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    source: jobSourceEnum("source").notNull(),
    rawPayload: jsonb("raw_payload"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_sources_job_idx").on(t.jobId)],
);

export const evaluations = pgTable(
  "evaluations",
  {
    id: id(),
    userId: userId(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    profileVersion: integer("profile_version").notNull(),
    verdict: verdictEnum("verdict").notNull(),
    /** Final score computed server-side from dimension scores and weights (BRD §7). */
    fitScore: integer("fit_score").notNull(),
    confidence: confidenceEnum("confidence"),
    track: trackEnum("track"),
    hardGatesHit: text("hard_gates_hit")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    dimensionScores: jsonb("dimension_scores").notNull(),
    outputJson: jsonb("output_json").notNull(),
    model: text("model").notNull(),
    promptVersion: text("prompt_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("evaluations_job_idx").on(t.jobId)],
);

export const overrides = pgTable(
  "overrides",
  {
    id: id(),
    userId: userId(),
    evaluationId: uuid("evaluation_id")
      .notNull()
      .references(() => evaluations.id, { onDelete: "cascade" }),
    yourVerdict: verdictEnum("your_verdict").notNull(),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("overrides_user_created_idx").on(t.userId, t.createdAt)],
);

export const applications = pgTable(
  "applications",
  {
    id: id(),
    userId: userId(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    stage: applicationStageEnum("stage").notNull().default("new"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    cvVersionId: uuid("cv_version_id").references(() => cvVersions.id, { onDelete: "set null" }),
    referralContact: text("referral_contact"),
    /** BRD §5.5 lists "recruiter" as a tracker field; §6 omits it. */
    recruiter: text("recruiter"),
    nextStep: text("next_step"),
    nextStepAt: timestamp("next_step_at", { withTimezone: true }),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("applications_user_job_uq").on(t.userId, t.jobId),
    index("applications_user_stage_idx").on(t.userId, t.stage),
  ],
);

export const interviews = pgTable(
  "interviews",
  {
    id: id(),
    userId: userId(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    roundType: text("round_type").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    debrief: text("debrief"),
    createdAt: createdAt(),
  },
  (t) => [index("interviews_application_idx").on(t.applicationId)],
);

export const artifacts = pgTable(
  "artifacts",
  {
    id: id(),
    userId: userId(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    kind: artifactKindEnum("kind").notNull(),
    outputJson: jsonb("output_json").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("artifacts_application_idx").on(t.applicationId)],
);

export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    userId: userId(),
    applicationId: uuid("application_id").references(() => applications.id, {
      onDelete: "cascade",
    }),
    kind: reminderKindEnum("kind").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    done: boolean("done").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("reminders_user_due_idx").on(t.userId, t.done, t.dueAt)],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: id(),
    userId: userId(),
    agent: text("agent").notNull(),
    inputRef: text("input_ref"),
    /** Not in BRD §6 table but required by CLAUDE.md / §7 "Versioning". */
    model: text("model"),
    promptVersion: text("prompt_version"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    cacheReadTokens: integer("cache_read_tokens"),
    searchCount: integer("search_count"),
    costUsd: numeric("cost_usd", { precision: 12, scale: 6 }),
    latencyMs: integer("latency_ms"),
    status: agentRunStatusEnum("status").notNull().default("running"),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("agent_runs_user_created_idx").on(t.userId, t.createdAt)],
);

export const digests = pgTable(
  "digests",
  {
    id: id(),
    userId: userId(),
    date: date("date").notNull(),
    html: text("html"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  // One digest per user per day keeps the digest cron idempotent.
  (t) => [uniqueIndex("digests_user_date_uq").on(t.userId, t.date)],
);

/** Not in BRD §6: models, rubric weights, thresholds, gates, caps (CLAUDE.md: settings, not constants). */
export const settings = pgTable("settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  json: jsonb("json").notNull().default({}),
  updatedAt: updatedAt(),
});

/** Screenshots of a job posting (shared or uploaded), read by the transcriber agent. */
export const jobFiles = pgTable(
  "job_files",
  {
    id: id(),
    userId: userId(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    mimeType: text("mime_type").notNull(),
    fileData: bytea("file_data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("job_files_job_idx").on(t.jobId)],
);
