import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import type { Db } from "./client";
import { pingDb } from "./health";
import { createTestDb } from "./testing";
import { ensureUser } from "./users";

const BRD_TABLES = [
  "profile_versions",
  "star_stories",
  "cv_versions",
  "companies",
  "saved_queries",
  "jobs",
  "job_sources",
  "evaluations",
  "overrides",
  "applications",
  "interviews",
  "artifacts",
  "reminders",
  "agent_runs",
  "digests",
  "settings",
  "job_files",
];

let db: Db;
let close: () => Promise<void>;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
});
afterAll(async () => close());

describe("migrations", () => {
  it("create every BRD §6 table plus users", async () => {
    const res = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    const rows = (res as unknown as { rows: { table_name: string }[] }).rows;
    const names = rows.map((r) => r.table_name).sort();
    expect(names).toEqual([...BRD_TABLES, "users"].sort());
  });

  it("give every BRD table a non-null user_id", async () => {
    const res = await db.execute(
      sql`select table_name, is_nullable from information_schema.columns
          where table_schema = 'public' and column_name = 'user_id'`,
    );
    const rows = (res as unknown as { rows: { table_name: string; is_nullable: string }[] }).rows;
    expect(rows.map((r) => r.table_name).sort()).toEqual([...BRD_TABLES].sort());
    expect(rows.every((r) => r.is_nullable === "NO")).toBe(true);
  });
});

describe("ensureUser", () => {
  it("is idempotent and case-insensitive", async () => {
    const a = await ensureUser(db, "Someone@Example.com");
    const b = await ensureUser(db, "  someone@example.com ");
    expect(a.id).toBe(b.id);
    expect(a.email).toBe("someone@example.com");
  });
});

describe("pingDb", () => {
  it("returns true for a live database", async () => {
    expect(await pingDb(db)).toBe(true);
  });

  it("returns false when the query fails", async () => {
    const broken = { execute: () => Promise.reject(new Error("down")) } as unknown as Db;
    expect(await pingDb(broken)).toBe(false);
  });

  it("returns false on timeout", async () => {
    const hanging = { execute: () => new Promise(() => {}) } as unknown as Db;
    expect(await pingDb(hanging, 20)).toBe(false);
  });
});
