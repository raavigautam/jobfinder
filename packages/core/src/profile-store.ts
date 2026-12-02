import { and, desc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";
import { cvVersions, profileVersions, starStories, type Db } from "@jobpilot/db";
import {
  PROFILE_SECTIONS,
  profileDraftSchema,
  renderProfileMarkdown,
  type ProfileDraft,
  type ProfileSectionKey,
} from "./profile";

/** What profile_versions.json holds. */
export const profileVersionJsonSchema = profileDraftSchema.extend({
  source: z.object({
    cv_version_id: z.string().nullable(),
    linkedin_version_id: z.string().nullable(),
    linkedin_image_ids: z.array(z.string()).default([]),
    based_on_version: z.number().nullable(),
  }),
  approved_sections: z.array(z.string()).default([]),
});
export type ProfileVersionJson = z.infer<typeof profileVersionJsonSchema>;

export interface ProfileVersionRow {
  id: string;
  version: number;
  status: "draft" | "approved";
  createdAt: Date;
  approvedAt: Date | null;
  data: ProfileVersionJson;
}

export class ProfileStoreError extends Error {}

/** Stores LinkedIn screenshots as `cv_versions` rows (`track = "linkedin_screenshot"`, no text). */
export async function saveScreenshots(
  db: Db,
  userId: string,
  images: { name: string; bytes: Uint8Array; mimeType: string }[],
): Promise<string[]> {
  if (!images.length) return [];
  const rows = await db
    .insert(cvVersions)
    .values(
      images.map((i) => ({
        userId,
        track: "linkedin_screenshot",
        fileName: i.name,
        mimeType: i.mimeType,
        fileData: Buffer.from(i.bytes),
        isMaster: false,
      })),
    )
    .returning({ id: cvVersions.id });
  return rows.map((r) => r.id);
}

/** Screenshot bytes as base64, in the order the IDs were given. */
export async function getScreenshots(
  db: Db,
  userId: string,
  ids: readonly string[],
): Promise<{ mimeType: string; base64: string }[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({ id: cvVersions.id, mimeType: cvVersions.mimeType, data: cvVersions.fileData })
    .from(cvVersions)
    .where(and(eq(cvVersions.userId, userId), inArray(cvVersions.id, [...ids])));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => {
    const r = byId.get(id);
    if (!r?.data || !r.mimeType) throw new ProfileStoreError("Screenshot not found");
    return { mimeType: r.mimeType, base64: Buffer.from(r.data).toString("base64") };
  });
}

/** Stores an uploaded CV (`track = "linkedin_export"` for a LinkedIn PDF). */
export async function saveCv(
  db: Db,
  userId: string,
  file: {
    fileName: string;
    mimeType: string | null;
    bytes: Uint8Array;
    text: string;
    linkedin?: boolean;
  },
): Promise<string> {
  const [row] = await db
    .insert(cvVersions)
    .values({
      userId,
      track: file.linkedin ? "linkedin_export" : null,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileData: Buffer.from(file.bytes),
      text: file.text,
      isMaster: !file.linkedin,
    })
    .returning({ id: cvVersions.id });
  if (!row) throw new ProfileStoreError("could not save CV");
  return row.id;
}

export async function getCvText(db: Db, userId: string, id: string): Promise<string> {
  const [row] = await db
    .select({ text: cvVersions.text })
    .from(cvVersions)
    .where(and(eq(cvVersions.userId, userId), eq(cvVersions.id, id)))
    .limit(1);
  if (!row?.text) throw new ProfileStoreError("CV not found");
  return row.text;
}

function toRow(r: typeof profileVersions.$inferSelect): ProfileVersionRow {
  return {
    id: r.id,
    version: r.version,
    status: r.status,
    createdAt: r.createdAt,
    approvedAt: r.approvedAt,
    data: profileVersionJsonSchema.parse(r.json),
  };
}

/** Saves a Profile Builder result as the next draft version. */
export async function saveDraftVersion(
  db: Db,
  userId: string,
  draft: ProfileDraft,
  source: Omit<ProfileVersionJson["source"], "linkedin_image_ids"> & {
    linkedin_image_ids?: string[];
  },
): Promise<ProfileVersionRow> {
  const data: ProfileVersionJson = {
    ...profileDraftSchema.parse(draft),
    source: { ...source, linkedin_image_ids: source.linkedin_image_ids ?? [] },
    approved_sections: [],
  };
  return db.transaction(async (tx) => {
    const [m] = await tx
      .select({ v: max(profileVersions.version) })
      .from(profileVersions)
      .where(eq(profileVersions.userId, userId));
    const [row] = await tx
      .insert(profileVersions)
      .values({
        userId,
        version: (m?.v ?? 0) + 1,
        markdown: renderProfileMarkdown(data.profile),
        json: data,
        status: "draft",
      })
      .returning();
    if (!row) throw new ProfileStoreError("could not save draft");
    return toRow(row);
  });
}

export async function getVersion(
  db: Db,
  userId: string,
  id: string,
): Promise<ProfileVersionRow | null> {
  const [row] = await db
    .select()
    .from(profileVersions)
    .where(and(eq(profileVersions.userId, userId), eq(profileVersions.id, id)))
    .limit(1);
  return row ? toRow(row) : null;
}

export async function listVersions(db: Db, userId: string): Promise<ProfileVersionRow[]> {
  const rows = await db
    .select()
    .from(profileVersions)
    .where(eq(profileVersions.userId, userId))
    .orderBy(desc(profileVersions.version));
  return rows.map(toRow);
}

/** The active profile: the latest approved version (BRD §5.1). */
export async function getActiveProfile(db: Db, userId: string): Promise<ProfileVersionRow | null> {
  const [row] = await db
    .select()
    .from(profileVersions)
    .where(and(eq(profileVersions.userId, userId), eq(profileVersions.status, "approved")))
    .orderBy(desc(profileVersions.version))
    .limit(1);
  return row ? toRow(row) : null;
}

/**
 * Approves a draft once every section has been approved. Also mirrors STAR
 * stories into `star_stories` (BRD §6), keyed by their profile IDs.
 */
export async function approveVersion(
  db: Db,
  userId: string,
  versionId: string,
  approvedSections: readonly string[],
): Promise<ProfileVersionRow> {
  const required: ProfileSectionKey[] = PROFILE_SECTIONS.map((s) => s.key);
  const missing = required.filter((k) => !approvedSections.includes(k));
  if (missing.length) {
    throw new ProfileStoreError(`Approve every section first (missing: ${missing.join(", ")})`);
  }
  const current = await getVersion(db, userId, versionId);
  if (!current) throw new ProfileStoreError("Profile version not found");
  if (current.status === "approved") return current;

  return db.transaction(async (tx) => {
    const data = { ...current.data, approved_sections: required };
    const [row] = await tx
      .update(profileVersions)
      .set({ status: "approved", approvedAt: new Date(), json: data })
      .where(and(eq(profileVersions.userId, userId), eq(profileVersions.id, versionId)))
      .returning();
    if (!row) throw new ProfileStoreError("could not approve");

    await tx.delete(starStories).where(eq(starStories.userId, userId));
    const stories = data.profile.star_stories;
    if (stories.length) {
      await tx.insert(starStories).values(
        stories.map((s) => ({
          userId,
          // `title` keeps the profile ID first so evidence IDs stay traceable.
          title: `[${s.id}] ${s.title}`,
          situation: s.situation,
          task: s.task,
          action: s.action,
          result: s.result,
          metrics: s.metrics,
          competencies: s.competencies,
        })),
      );
    }
    return toRow(row);
  });
}

/**
 * "Edit profile": copies the active version into a new draft (no model call),
 * keeping its open questions, so you can correct sections, answer questions and
 * approve a new version. Returns the existing draft if one is already open.
 */
export async function createEditDraft(db: Db, userId: string): Promise<ProfileVersionRow> {
  const versions = await listVersions(db, userId);
  const latest = versions[0];
  if (latest?.status === "draft") return latest;
  const active = versions.find((v) => v.status === "approved");
  if (!active) throw new ProfileStoreError("There's no approved profile to edit yet");
  return saveDraftVersion(
    db,
    userId,
    {
      profile: active.data.profile,
      questions: active.data.questions,
      notes: `Editing v${active.version}. Correct any section or answer open questions, then Update draft. Approve when it's right.`,
    },
    { ...active.data.source, based_on_version: active.version },
  );
}
