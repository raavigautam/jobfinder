import { getJob, updateJob } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { enqueueEvaluate } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Re-run parse + evaluate (e.g. after approving a new profile version). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const form = await req.formData();
  const userId = await currentUserId();
  const db = getDb();
  const job = await getJob(db, userId, id);
  if (!job) return backTo("/jobs", { error: "That job no longer exists" });
  // Pasted text can be added to a job whose page couldn't be read.
  const text = String(form.get("text") ?? "").trim();
  if (text) await updateJob(db, userId, id, { jdText: text.slice(0, 100_000), parsedJson: null });
  await updateJob(db, userId, id, { status: "new", error: null });
  await enqueueEvaluate(userId, id, true);
  return backTo(`/jobs/${id}`);
}
