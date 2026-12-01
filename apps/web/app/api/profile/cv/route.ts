import {
  CvError,
  extractCvText,
  PROFILE_BUILD_SEND_OPTIONS,
  QUEUES,
  saveCv,
  type ProfileBuildJob,
} from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { getBoss } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

async function readFile(form: FormData, field: string) {
  const f = form.get(field);
  if (!(f instanceof File) || f.size === 0) return null;
  const bytes = new Uint8Array(await f.arrayBuffer());
  const { text } = await extractCvText(bytes, f.name, f.type);
  return { fileName: f.name, mimeType: f.type || null, bytes, text };
}

/** Upload CV (+ optional LinkedIn PDF) → store → queue a Profile Builder draft. */
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const cv = await readFile(form, "cv");
    if (!cv) return backTo("/profile", { error: "Choose your CV file first" });
    const linkedin = await readFile(form, "linkedin");

    const db = getDb();
    const userId = await currentUserId();
    const cvVersionId = await saveCv(db, userId, cv);
    const linkedinVersionId = linkedin
      ? await saveCv(db, userId, { ...linkedin, linkedin: true })
      : null;

    const job: ProfileBuildJob = {
      userId,
      cvVersionId,
      linkedinVersionId,
      baseVersionId: null,
      answers: [],
      corrections: [],
    };
    const id = await (await getBoss()).send(QUEUES.profileBuild, job, PROFILE_BUILD_SEND_OPTIONS);
    return backTo("/profile", id ? { job: id } : { error: "Could not queue the draft" });
  } catch (err) {
    if (err instanceof CvError) return backTo("/profile", { error: err.message });
    console.error("[profile/cv] failed", err);
    return backTo("/profile", { error: "Upload failed; please try again" });
  }
}
