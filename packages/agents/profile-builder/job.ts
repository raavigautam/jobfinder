import {
  getCvText,
  getScreenshots,
  getVersion,
  loadSettings,
  profileBuildJobSchema,
  saveDraftVersion,
} from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import type { ModelClient } from "../src/runtime";
import { buildProfileDraft } from "./run";

/** Worker handler for QUEUES.profileBuild: runs the builder and saves the next draft version. */
export async function handleProfileBuild(db: Db, data: unknown, client?: ModelClient) {
  const job = profileBuildJobSchema.parse(data);
  const settings = await loadSettings(db, job.userId);
  const cvText = job.cvVersionId ? await getCvText(db, job.userId, job.cvVersionId) : null;
  const linkedinText = job.linkedinVersionId
    ? await getCvText(db, job.userId, job.linkedinVersionId)
    : null;
  const screenshots = await getScreenshots(db, job.userId, job.linkedinImageIds);
  if (!cvText && !linkedinText && !screenshots.length) {
    throw new Error("No CV, LinkedIn PDF or screenshots to build from");
  }
  const base = job.baseVersionId ? await getVersion(db, job.userId, job.baseVersionId) : null;

  const { output } = await buildProfileDraft({
    db,
    userId: job.userId,
    settings,
    cvText,
    linkedinText,
    screenshots,
    previous: base
      ? { profile: base.data.profile, questions: base.data.questions, notes: base.data.notes }
      : null,
    answers: job.answers,
    corrections: job.corrections,
    inputRef: `cv:${job.cvVersionId ?? "none"} shots:${job.linkedinImageIds.length}${base ? ` base:v${base.version}` : ""}`,
    client,
  });

  const saved = await saveDraftVersion(db, job.userId, output, {
    cv_version_id: job.cvVersionId,
    linkedin_version_id: job.linkedinVersionId,
    linkedin_image_ids: job.linkedinImageIds,
    based_on_version: base?.version ?? null,
  });
  return { versionId: saved.id, version: saved.version };
}
