import { ensureUser, getDb } from "@jobpilot/db";

/** The single allow-listed user (proxy.ts has already checked the session). */
export async function currentUserId(): Promise<string> {
  const email = process.env.ALLOWED_EMAIL;
  if (!email) throw new Error("ALLOWED_EMAIL is not set");
  return (await ensureUser(getDb(), email)).id;
}

/** 303 back to a page with a message; relative so it never leaks the internal host. */
export function backTo(path: string, params: Record<string, string> = {}): Response {
  const qs = new URLSearchParams(params).toString();
  return new Response(null, { status: 303, headers: { Location: qs ? `${path}?${qs}` : path } });
}
