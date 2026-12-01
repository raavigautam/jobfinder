import {
  getVersion,
  PROFILE_BUILD_SEND_OPTIONS,
  PROFILE_SECTIONS,
  QUEUES,
  type ProfileBuildJob,
} from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { getBoss } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Answers + per-section corrections on a draft → queue the next draft version. */
export async function POST(req: Request) {
  const form = await req.formData();
  const versionId = String(form.get("versionId") ?? "");
  const userId = await currentUserId();
  const base = await getVersion(getDb(), userId, versionId);
  if (!base) return backTo("/profile", { error: "That draft no longer exists" });

  const answers = base.data.questions.map((q) => ({
    question: q.question,
    answer: String(form.get(`answer_${q.id}`) ?? ""),
  }));
  const corrections = PROFILE_SECTIONS.map((s) => ({
    section: s.key,
    text: String(form.get(`correction_${s.key}`) ?? ""),
  }));
  if (![...answers.map((a) => a.answer), ...corrections.map((c) => c.text)].some((t) => t.trim())) {
    return backTo("/profile", { error: "Add at least one answer or correction first" });
  }
  if (!base.data.source.cv_version_id) {
    return backTo("/profile", { error: "This draft has no CV attached; upload one again" });
  }

  const job: ProfileBuildJob = {
    userId,
    cvVersionId: base.data.source.cv_version_id,
    linkedinVersionId: base.data.source.linkedin_version_id,
    baseVersionId: base.id,
    answers,
    corrections,
  };
  const id = await (await getBoss()).send(QUEUES.profileBuild, job, PROFILE_BUILD_SEND_OPTIONS);
  return backTo("/profile", id ? { job: id } : { error: "Could not queue the update" });
}
