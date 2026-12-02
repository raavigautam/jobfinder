import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  approveVersion,
  getJob,
  latestEvaluation,
  PROFILE_SECTIONS,
  recordVerdict,
  saveDraftVersion,
  saveSharedJob,
  type ParsedJob,
} from "@jobpilot/core";
import { evalOutput, sampleProfile } from "@jobpilot/core/testing";
import { ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { fakeClient } from "../src/testing";
import { handleJobEvaluate } from "./job";

const parsed: ParsedJob = {
  title: "Senior PM, LLM Platform",
  company: "Acme",
  locations: ["Seattle, WA"],
  work_model: "hybrid",
  level: "Senior",
  comp_min: 200000,
  comp_max: 260000,
  posted_at: "2026-11-28",
  requirements: [{ text: "5+ years PM", kind: "required" }],
  responsibilities: ["Own the roadmap"],
  team_or_product_named: true,
  is_agency: false,
  agency_client_named: false,
  summary: "Senior PM for an LLM platform.",
};
const now = new Date("2026-12-02T00:00:00Z");

let db: Db;
let close: () => Promise<void>;
let userId: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

async function approveProfile() {
  const v = await saveDraftVersion(
    db,
    userId,
    { profile: sampleProfile, questions: [], notes: null },
    { cv_version_id: null, linkedin_version_id: null, based_on_version: null },
  );
  await approveVersion(
    db,
    userId,
    v.id,
    PROFILE_SECTIONS.map((s) => s.key),
  );
}

describe("job.evaluate", () => {
  it("asks you to approve a profile first, without calling any model", async () => {
    const { jobId } = await saveSharedJob(db, userId, { text: "A PM job" });
    const { client, requests } = fakeClient([]);
    const res = await handleJobEvaluate(db, { userId, jobId }, { client });
    expect(res.status).toBe("needs_input");
    expect(requests).toHaveLength(0);
    expect((await getJob(db, userId, jobId))?.error).toContain("Approve your profile");
  });

  describe("with an approved profile", () => {
    beforeAll(approveProfile);

    it("fetches a Greenhouse link, parses, evaluates and scores it", async () => {
      const { jobId } = await saveSharedJob(db, userId, {
        url: "https://job-boards.greenhouse.io/acme/jobs/42",
      });
      const fetchImpl = vi.fn(async () =>
        Response.json({
          title: "Senior PM",
          content: "&lt;p&gt;Own the LLM roadmap&lt;/p&gt;",
          absolute_url: "https://x",
        }),
      );
      const { client, requests } = fakeClient([
        { text: JSON.stringify(parsed) },
        { text: JSON.stringify(evalOutput({}, 82)) },
      ]);
      const res = await handleJobEvaluate(
        db,
        { userId, jobId },
        { client, fetchImpl: fetchImpl as never, now },
      );
      expect(res).toMatchObject({ status: "evaluated", verdict: "APPLY", fitScore: 82 });

      const job = await getJob(db, userId, jobId);
      expect(job).toMatchObject({
        status: "evaluated",
        title: "Senior PM, LLM Platform",
        companyName: "Acme",
        compMin: 200000,
      });
      expect(job?.jdText).toContain("Own the LLM roadmap");

      const [parseReq, evalReq] = requests as {
        model: string;
        system: { text: string; cache_control?: unknown }[];
        messages: { content: string }[];
      }[];
      expect(parseReq?.model).toBe("claude-haiku-5-5");
      expect(evalReq?.model).toBe("claude-sonnet-5-5");
      // Profile is the cached prefix, with bracketed IDs the model must cite.
      const profileBlock = evalReq?.system[1];
      expect(profileBlock?.cache_control).toEqual({ type: "ephemeral" });
      expect(profileBlock?.text).toContain("[role_01]");
      expect(evalReq?.messages[0]?.content).toContain("<job>");
    });

    it("never fetches LinkedIn: asks for the pasted text instead", async () => {
      const { jobId } = await saveSharedJob(db, userId, {
        url: "https://www.linkedin.com/jobs/view/4012345678",
      });
      const fetchImpl = vi.fn();
      const { client, requests } = fakeClient([]);
      const res = await handleJobEvaluate(
        db,
        { userId, jobId },
        { client, fetchImpl: fetchImpl as never },
      );
      expect(res.status).toBe("needs_input");
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(requests).toHaveLength(0);
      expect((await getJob(db, userId, jobId))?.error).toContain("Paste the job description");
    });

    it("skips already-evaluated jobs unless forced, and sends your disagreements as calibration", async () => {
      const { jobId } = await saveSharedJob(db, userId, { text: "Senior PM role text" });
      await handleJobEvaluate(
        db,
        { userId, jobId },
        {
          client: fakeClient([
            { text: JSON.stringify(parsed) },
            { text: JSON.stringify(evalOutput({}, 90)) },
          ]).client,
          now,
        },
      );
      const first = await latestEvaluation(db, userId, jobId);
      await recordVerdict(db, userId, first!.id, "SKIP", "Too much travel");

      const idle = fakeClient([]);
      expect((await handleJobEvaluate(db, { userId, jobId }, { client: idle.client })).status).toBe(
        "skipped",
      );

      const { client, requests } = fakeClient([
        { text: JSON.stringify(parsed) },
        { text: JSON.stringify(evalOutput({}, 40)) },
      ]);
      const res = await handleJobEvaluate(db, { userId, jobId, force: true }, { client, now });
      expect(res).toMatchObject({ status: "evaluated", verdict: "SKIP" });
      const evalReq = requests[1] as { messages: { content: string }[] };
      expect(evalReq.messages[0]?.content).toContain(
        'candidate said SKIP because "Too much travel"',
      );
    });

    it("records the error on the job and rethrows model failures for retry", async () => {
      const { jobId } = await saveSharedJob(db, userId, { text: "Another role" });
      const { client } = fakeClient([{ text: "", error: { status: 500, message: "overloaded" } }]);
      await expect(handleJobEvaluate(db, { userId, jobId }, { client })).rejects.toThrow(
        "overloaded",
      );
      expect((await getJob(db, userId, jobId))?.status).toBe("error");
    });
  });
});
