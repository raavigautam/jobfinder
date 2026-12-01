import {
  CvError,
  extractCvText,
  ImageError,
  saveScreenshots,
  validateScreenshots,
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
    const linkedin = await readFile(form, "linkedin");
    const shots = validateScreenshots(
      await Promise.all(
        form
          .getAll("linkedin_images")
          .filter((f): f is File => f instanceof File && f.size > 0)
          .map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      ),
    );

    if (!cv && !linkedin && !shots.length) {
      return backTo("/profile", {
        error: "Add your CV, your LinkedIn PDF, or LinkedIn screenshots first",
      });
    }

    const db = getDb();
    const userId = await currentUserId();
    const cvVersionId = cv ? await saveCv(db, userId, cv) : null;
    const linkedinVersionId = linkedin
      ? await saveCv(db, userId, { ...linkedin, linkedin: true })
      : null;
    const linkedinImageIds = await saveScreenshots(db, userId, shots);

    const job: ProfileBuildJob = {
      userId,
      cvVersionId,
      linkedinVersionId,
      linkedinImageIds,
      baseVersionId: null,
      answers: [],
      corrections: [],
    };
    const id = await (await getBoss()).send(QUEUES.profileBuild, job, PROFILE_BUILD_SEND_OPTIONS);
    return backTo("/profile", id ? { job: id } : { error: "Could not queue the draft" });
  } catch (err) {
    if (err instanceof CvError || err instanceof ImageError) {
      return backTo("/profile", { error: err.message });
    }
    console.error("[profile/cv] failed", err);
    return backTo("/profile", { error: "Upload failed; please try again" });
  }
}
