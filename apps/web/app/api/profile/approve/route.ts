import { approveVersion, ProfileStoreError } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Approve a draft (every section ticked) → it becomes the active profile. */
export async function POST(req: Request) {
  const form = await req.formData();
  const versionId = String(form.get("versionId") ?? "");
  const sections = form.getAll("approve").map(String);
  try {
    const v = await approveVersion(getDb(), await currentUserId(), versionId, sections);
    return backTo("/profile", { approved: String(v.version) });
  } catch (err) {
    if (err instanceof ProfileStoreError) return backTo("/profile", { error: err.message });
    throw err;
  }
}
