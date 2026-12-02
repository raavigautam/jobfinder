import { createEditDraft, ProfileStoreError } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Start a new draft from the active profile so it can be corrected and re-approved. */
export async function POST() {
  try {
    await createEditDraft(getDb(), await currentUserId());
    return backTo("/profile", { editing: "1" });
  } catch (err) {
    if (err instanceof ProfileStoreError) return backTo("/profile", { error: err.message });
    throw err;
  }
}
