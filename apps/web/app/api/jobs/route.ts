import { EmptyShareError, saveSharedJob } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { enqueueEvaluate } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Manual add (BRD §5.2): a URL and/or pasted JD text → job row → evaluate. */
export async function POST(req: Request) {
  const form = await req.formData();
  const url = String(form.get("url") ?? "").trim();
  const text = String(form.get("text") ?? "").trim();
  const userId = await currentUserId();
  try {
    const { jobId } = await saveSharedJob(getDb(), userId, {
      url: url || null,
      text: text || null,
    });
    await enqueueEvaluate(userId, jobId);
    return backTo(`/jobs/${jobId}`);
  } catch (err) {
    if (err instanceof EmptyShareError) {
      return backTo("/jobs", { error: "Paste a job link or the job description first" });
    }
    throw err;
  }
}
