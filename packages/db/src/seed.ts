/**
 * Creates the single allow-listed user from ALLOWED_EMAIL. Idempotent, so it
 * also runs on every web deploy (pre-deploy, after migrations).
 */
import { createDb } from "./client";
import { ensureUser } from "./users";

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.ALLOWED_EMAIL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!email) throw new Error("ALLOWED_EMAIL is not set");
  const { db, close } = createDb(url, { max: 1 });
  try {
    const user = await ensureUser(db, email);
    console.log(`[db:seed] user ready (id ${user.id})`);
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error("[db:seed] failed", err);
  process.exit(1);
});
