import { EmptyShareError, ImageError, saveSharedJob, validateScreenshots } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { enqueueEvaluate } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Manual add (BRD §5.2): a URL, pasted JD text and/or screenshots → job row → evaluate. */
export async function POST(req: Request) {
  const form = await req.formData();
  const url = String(form.get("url") ?? "").trim();
  const text = String(form.get("text") ?? "").trim();
  const userId = await currentUserId();
  try {
    const files = await Promise.all(
      form
        .getAll("images")
        .filter((f): f is File => f instanceof File && f.size > 0)
        .map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
    );
    const images = validateScreenshots(files).map((i) => ({
      bytes: i.bytes,
      mimeType: i.mimeType,
    }));
    const { jobId } = await saveSharedJob(getDb(), userId, {
      url: url || null,
      text: text || null,
      images,
    });
    await enqueueEvaluate(userId, jobId);
    return backTo(`/jobs/${jobId}`);
  } catch (err) {
    if (err instanceof EmptyShareError) {
      return backTo("/jobs", { error: "Add a job link, the description or screenshots first" });
    }
    if (err instanceof ImageError) return backTo("/jobs", { error: err.message });
    throw err;
  }
}
