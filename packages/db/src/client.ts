import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

/** Driver-agnostic database type (postgres.js in prod, PGlite in tests). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export function createDb(url: string, options: { max?: number } = {}) {
  const client = postgres(url, { max: options.max ?? 5, connect_timeout: 10 });
  const db = drizzle(client, { schema, casing: "snake_case" });
  return { db: db as unknown as Db, close: () => client.end({ timeout: 5 }) };
}

let cached: Db | undefined;

/** Lazily-created process-wide client; throws only when first used without DATABASE_URL. */
export function getDb(): Db {
  if (!cached) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    cached = createDb(url).db;
  }
  return cached;
}
