import { saveSharedJob } from "@jobpilot/core";
import { ensureUser, getDb } from "@jobpilot/db";
import { auth, isAllowedSession } from "@/auth";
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
      return saveSharedJob(db, user.id, payload);
    },
  });
}
