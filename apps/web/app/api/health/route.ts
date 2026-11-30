import { getDb, pingDb } from "@jobpilot/db";

export const dynamic = "force-dynamic";

/** Public liveness check used by Railway. Always 200; `db` reports Postgres reachability. */
export async function GET() {
  const db = process.env.DATABASE_URL ? await pingDb(getDb()) : false;
  return Response.json({ ok: true, db }, { headers: { "Cache-Control": "no-store" } });
}
