import { and, eq } from "drizzle-orm";
import { jobFiles, jobSources, jobs, type Db } from "@jobpilot/db";
import { canonicalizeUrl, extractFirstUrl } from "./url";

export interface SharePayload {
  title?: string | null;
  text?: string | null;
  url?: string | null;
  /** Screenshots of the posting (already validated images). */
  images?: { bytes: Uint8Array; mimeType: string }[];
}

/** Text shorter than this next to a link is a share caption, not a job description. */
const CAPTION_MAX = 400;

export interface SaveShareResult {
  jobId: string;
  created: boolean;
}

export class EmptyShareError extends Error {
  constructor() {
    super("Nothing to save: provide a link, text or screenshots");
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

  const images = payload.images ?? [];
  if (!canonicalUrl && !text && !images.length) throw new EmptyShareError();

  // Next to a link, short text is the share sheet's caption (e.g. LinkedIn's
  // "Check out this job at Acme: Senior PM"), kept in job_sources, not a JD.
  const withoutUrl = rawUrl && text ? text.replace(rawUrl, "").trim() : text;
  const jdText =
    withoutUrl && !(canonicalUrl && withoutUrl.length < CAPTION_MAX) ? withoutUrl : null;

  const attach = async (tx: Db, jobId: string) => {
    if (images.length) {
      await tx.insert(jobFiles).values(
        images.map((i) => ({
          userId,
          jobId,
          mimeType: i.mimeType,
          fileData: Buffer.from(i.bytes),
        })),
      );
    }
  };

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
          images: images.length,
        },
      });
      await attach(tx as unknown as Db, newRow.id);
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
    await attach(tx as unknown as Db, existing.id);
    return { jobId: existing.id, created: false };
  });
}
