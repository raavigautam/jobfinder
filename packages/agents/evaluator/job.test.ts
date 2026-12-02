import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  approveVersion,
  getJob,
  latestEvaluation,
  latestSourceNote,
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

    const liPage = `<h2 class="top-card-layout__title">Senior PM, GenAI</h2>
      <a class="topcard__org-name-link">Acme AI</a>
      <div class="show-more-less-html__markup">${"<p>Lead our LLM assistant roadmap and team. </p>".repeat(10)}</div><button>`;
    const replies = () =>
      fakeClient([{ text: JSON.stringify(parsed) }, { text: JSON.stringify(evalOutput({}, 80)) }]);

    it("reads a shared LinkedIn job from LinkedIn's public page", async () => {
      const { jobId } = await saveSharedJob(db, userId, {
        url: "https://www.linkedin.com/jobs/view/4012345678/?trk=share",
        text: "Check out this job at Acme AI: Senior PM, GenAI https://www.linkedin.com/jobs/view/4012345678/",
      });
      const job0 = await getJob(db, userId, jobId);
      expect(job0?.jdText).toBeNull(); // the share caption is not a job description
      const fetchImpl = vi.fn(async () => new Response(liPage));
      const res = await handleJobEvaluate(
        db,
        { userId, jobId },
        { client: replies().client, fetchImpl: fetchImpl as never, now },
      );
      expect(res.status).toBe("evaluated");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toContain(
        "jobs-guest/jobs/api/jobPosting/4012345678",
      );
      expect(await latestSourceNote(db, userId, jobId)).toBe(
        "Read from LinkedIn's public job page",
      );
    });

    it("when LinkedIn refuses, finds the same role on the company's ATS from the share caption", async () => {
      const { jobId } = await saveSharedJob(db, userId, {
        url: "https://www.linkedin.com/jobs/view/4012345679/",
        text: "Check out this job at Acme AI: Senior Product Manager, GenAI https://www.linkedin.com/jobs/view/4012345679/",
      });
      const fetchImpl = vi.fn(async (url: string) => {
        if (url.includes("linkedin.com")) return new Response("", { status: 999 });
        if (url === "https://boards-api.greenhouse.io/v1/boards/acmeai/jobs") {
          return Response.json({
            jobs: [
              {
                title: "Senior Product Manager, GenAI",
                absolute_url: "https://job-boards.greenhouse.io/acmeai/jobs/77",
              },
            ],
          });
        }
        if (url === "https://boards-api.greenhouse.io/v1/boards/acmeai/jobs/77") {
          return Response.json({
            title: "Senior Product Manager, GenAI",
            content: "&lt;p&gt;" + "Own the LLM roadmap. ".repeat(20) + "&lt;/p&gt;",
            absolute_url: "https://job-boards.greenhouse.io/acmeai/jobs/77",
          });
        }
        return new Response("nope", { status: 404 });
      });
      const res = await handleJobEvaluate(
        db,
        { userId, jobId },
        { client: replies().client, fetchImpl: fetchImpl as never, now },
      );
      expect(res.status).toBe("evaluated");
      const job = await getJob(db, userId, jobId);
      expect(job?.applyUrl).toBe("https://job-boards.greenhouse.io/acmeai/jobs/77");
      expect(await latestSourceNote(db, userId, jobId)).toContain(
        "found the same role on Acme AI's greenhouse board",
      );
    });

    it("when LinkedIn refuses and the role isn't on an ATS, asks for screenshots (no model calls)", async () => {
      const { jobId } = await saveSharedJob(db, userId, {
        url: "https://www.linkedin.com/jobs/view/4012345680/",
      });
      const fetchImpl = vi.fn(async () => new Response("", { status: 429 }));
      const { client, requests } = fakeClient([]);
      const res = await handleJobEvaluate(
        db,
        { userId, jobId },
        { client, fetchImpl: fetchImpl as never },
      );
      expect(res.status).toBe("needs_input");
      expect(requests).toHaveLength(0);
      expect((await getJob(db, userId, jobId))?.error).toContain("Share 1–3 screenshots");
    });

    it("transcribes shared screenshots, then evaluates", async () => {
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const { jobId } = await saveSharedJob(db, userId, {
        images: [{ bytes: png, mimeType: "image/png" }],
      });
      const transcript = {
        readable: true,
        title: "Senior PM, GenAI",
        company: "Acme AI",
        location: "Seattle, WA",
        text: "Senior PM, GenAI at Acme AI. " + "Lead the LLM assistant roadmap. ".repeat(12),
        notes: null,
      };
      const { client, requests } = fakeClient([
        { text: JSON.stringify(transcript) },
        { text: JSON.stringify(parsed) },
        { text: JSON.stringify(evalOutput({}, 78)) },
      ]);
      const res = await handleJobEvaluate(db, { userId, jobId }, { client, now });
      expect(res.status).toBe("evaluated");
      const first = requests[0] as { model: string; messages: { content: { type: string }[] }[] };
      expect(first.model).toBe("claude-haiku-5-5");
      expect(first.messages[0]?.content[0]?.type).toBe("image");
      expect((await getJob(db, userId, jobId))?.jdText).toContain("Lead the LLM assistant roadmap");
      expect(await latestSourceNote(db, userId, jobId)).toBe("Read from your 1 screenshot");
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
