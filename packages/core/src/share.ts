import { and, eq } from "drizzle-orm";
import { jobSources, jobs, type Db } from "@jobpilot/db";
import { canonicalizeUrl, extractFirstUrl } from "./url";

export interface SharePayload {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

export interface SaveShareResult {
  jobId: string;
  created: boolean;
}

export class EmptyShareError extends Error {
  constructor() {
    super("Nothing to save: provide a url or text");
  }
}

const clean = (v: string | null | undefined, max: number) => {
  const t = v?.trim();
  return t ? t.slice(0, max) : null;
};

/**
 * Saves a shared URL/text as a `jobs` row with status "new" (M0 behaviour;
 * parsing and evaluation arrive in M1). Idempotent on canonical URL per user.
 */
export async function saveSharedJob(
  db: Db,
  userId: string,
  payload: SharePayload,
): Promise<SaveShareResult> {
  const title = clean(payload.title, 500);
  const text = clean(payload.text, 100_000);
  const rawUrl = clean(payload.url, 4_000) ?? extractFirstUrl(text);
  const canonicalUrl = canonicalizeUrl(rawUrl);

  if (!canonicalUrl && !text) throw new EmptyShareError();

  // When the only text was the URL itself, don't store it as a JD.
  const jdText = text && text !== rawUrl ? text : null;

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(jobs)
      .values({
        userId,
        title,
        jdText,
        applyUrl: canonicalUrl ? rawUrl : null,
        canonicalUrl,
        status: "new",
      })
      .onConflictDoNothing()
      .returning({ id: jobs.id });

    const newRow = inserted[0];
    if (newRow) {
      await tx.insert(jobSources).values({
        userId,
        jobId: newRow.id,
        source: "manual",
        rawPayload: {
          title: payload.title ?? null,
          text: payload.text ?? null,
          url: payload.url ?? null,
        },
      });
      return { jobId: newRow.id, created: true };
    }

    // Conflict is only possible on (user_id, canonical_url).
    if (!canonicalUrl) throw new Error("share insert conflicted without a canonical URL");
    const [existing] = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.userId, userId), eq(jobs.canonicalUrl, canonicalUrl)))
      .limit(1);
    if (!existing) throw new Error("share insert conflicted but no existing job was found");
    return { jobId: existing.id, created: false };
  });
}
