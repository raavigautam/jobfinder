import { saveSharedJob } from "@jobpilot/core";
import { ensureUser, getDb } from "@jobpilot/db";
import { auth, isAllowedSession } from "@/auth";
import { enqueueEvaluate } from "@/lib/queue";
import { handleShareTarget } from "@/lib/share-target";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleShareTarget(req, {
    async getSessionEmail() {
      const email = (await auth())?.user?.email ?? null;
      return isAllowedSession(email) ? email : null;
    },
    shareToken: process.env.SHARE_TOKEN || undefined,
    async save(payload) {
      const allowed = process.env.ALLOWED_EMAIL;
      if (!allowed) throw new Error("ALLOWED_EMAIL is not set");
      const db = getDb();
      const user = await ensureUser(db, allowed);
      const result = await saveSharedJob(db, user.id, payload);
      // Evaluate it straight away (a no-op if it was already evaluated).
      await enqueueEvaluate(user.id, result.jobId);
      return result;
    },
  });
}
