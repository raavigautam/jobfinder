import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ensureUser, jobSources, jobs, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { EmptyShareError, saveSharedJob } from "./share";

let db: Db;
let close: () => Promise<void>;
let userId: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

describe("saveSharedJob", () => {
  it("saves a shared URL as a new job with a manual source row", async () => {
    const res = await saveSharedJob(db, userId, {
      title: "Senior PM, LLM Platform",
      url: "https://jobs.ashbyhq.com/acme/123?utm_source=linkedin",
    });
    expect(res.created).toBe(true);

    const [job] = await db.select().from(jobs).where(eq(jobs.id, res.jobId));
    expect(job).toMatchObject({
      status: "new",
      title: "Senior PM, LLM Platform",
      canonicalUrl: "https://jobs.ashbyhq.com/acme/123",
      applyUrl: "https://jobs.ashbyhq.com/acme/123?utm_source=linkedin",
      jdText: null,
      userId,
    });
    const sources = await db.select().from(jobSources).where(eq(jobSources.jobId, res.jobId));
    expect(sources).toHaveLength(1);
    expect(sources[0]?.source).toBe("manual");
  });

  it("is idempotent on the canonical URL", async () => {
    const first = await saveSharedJob(db, userId, {
      url: "https://boards.greenhouse.io/acme/jobs/9",
    });
    const again = await saveSharedJob(db, userId, {
      text: "look at this https://boards.greenhouse.io/acme/jobs/9/?gh_src=abc",
    });
    expect(again).toEqual({ jobId: first.jobId, created: false });
    const sources = await db.select().from(jobSources).where(eq(jobSources.jobId, first.jobId));
    expect(sources).toHaveLength(1);
  });

  it("saves pasted JD text with no URL", async () => {
    const res = await saveSharedJob(db, userId, { text: "Senior PM, Growth. Seattle. 7+ years…" });
    const [job] = await db.select().from(jobs).where(eq(jobs.id, res.jobId));
    expect(job?.canonicalUrl).toBeNull();
    expect(job?.jdText).toContain("Senior PM, Growth");
  });

  it("does not store a URL-only text as JD text", async () => {
    const res = await saveSharedJob(db, userId, { text: "https://jobs.lever.co/acme/xyz" });
    const [job] = await db.select().from(jobs).where(eq(jobs.id, res.jobId));
    expect(job?.jdText).toBeNull();
    expect(job?.canonicalUrl).toBe("https://jobs.lever.co/acme/xyz");
  });

  it("rejects an empty share", async () => {
    await expect(saveSharedJob(db, userId, { title: "  ", text: "" })).rejects.toBeInstanceOf(
      EmptyShareError,
    );
  });
});
