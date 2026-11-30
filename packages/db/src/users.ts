import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { users } from "./schema";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Returns the user row for `email`, creating it if missing. Idempotent. */
export async function ensureUser(db: Db, email: string): Promise<{ id: string; email: string }> {
  const normalized = normalizeEmail(email);
  await db.insert(users).values({ email: normalized }).onConflictDoNothing();
  const [row] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);
  if (!row) throw new Error(`Could not create user ${normalized}`);
  return row;
}
