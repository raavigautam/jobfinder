import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentRuns, ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { evalOutput } from "./testing/eval-output";
import { scoreEvaluation, type Verdict } from "./evaluation";
import {
  agreementStats,
  calibrationExamples,
  latestEvaluation,
  listJobs,
  recordVerdict,
  saveEvaluation,
  spendSummary,
  updateJob,
} from "./jobs-store";
import { approveVersion, createEditDraft, listVersions, saveDraftVersion } from "./profile-store";
import { PROFILE_SECTIONS } from "./profile";
import { parseSettings } from "./settings";
import { saveSharedJob } from "./share";
import { sampleProfile } from "./testing/sample-profile";

let db: Db;
let close: () => Promise<void>;
let userId: string;
const settings = parseSettings({});

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

async function evaluatedJob(title: string, score: number) {
  const { jobId } = await saveSharedJob(db, userId, { text: `${title} posting text` });
  await updateJob(db, userId, jobId, { title });
  const output = evalOutput({}, score);
  const scored = scoreEvaluation(output, null, settings, new Set(["role_01", "star_01"]));
  const evaluationId = await saveEvaluation(db, userId, jobId, {
    profileVersion: 1,
    output,
    scored,
    model: "claude-sonnet-5-5",
    promptVersion: "evaluator@test",
  });
  return { jobId, evaluationId, verdict: scored.verdict };
}

describe("jobs store", () => {
  it("saves evaluations and lists jobs APPLY → MAYBE → SKIP", async () => {
    await evaluatedJob("Skip me", 30);
    const apply = await evaluatedJob("Apply me", 90);
    await evaluatedJob("Maybe me", 60);
    const list = await listJobs(db, userId);
    expect(list.map((i) => i.verdict)).toEqual(["APPLY", "MAYBE", "SKIP"]);
    expect((await latestEvaluation(db, userId, apply.jobId))?.verdict).toBe("APPLY");
    expect(list[0]?.job.status).toBe("evaluated");
  });

  it("records every verdict; calibration uses only disagreements; agreement counts both", async () => {
    const a = await evaluatedJob("Agreed role", 90); // APPLY
    const b = await evaluatedJob("Disputed role", 90); // APPLY
    await recordVerdict(db, userId, a.evaluationId, "APPLY", "");
    await recordVerdict(db, userId, b.evaluationId, "MAYBE", "first thought");
    // Labels are ordered by time; real taps are seconds apart.
    await new Promise((r) => setTimeout(r, 15));
    await recordVerdict(
      db,
      userId,
      b.evaluationId,
      "SKIP" as Verdict,
      "Requires relocation to NYC",
    );

    const cal = await calibrationExamples(db, userId);
    expect(cal.map((c) => c.title)).toContain("Disputed role");
    expect(cal.map((c) => c.title)).not.toContain("Agreed role");

    const stats = await agreementStats(db, userId);
    expect(stats.labelled).toBe(2);
    expect(stats.agreed).toBe(1);
    expect(stats.matrix.APPLY.SKIP).toBe(1); // latest label wins
    expect(stats.disagreements[0]).toMatchObject({
      title: "Disputed role",
      evaluator: "APPLY",
      yours: "SKIP",
    });
  });

  it("summarises spend per agent from agent_runs", async () => {
    await db.insert(agentRuns).values([
      { userId, agent: "evaluator", status: "succeeded", costUsd: "0.020000", latencyMs: 20000 },
      { userId, agent: "evaluator", status: "failed", costUsd: "0.010000" },
      { userId, agent: "parser", status: "succeeded", costUsd: "0.001000", latencyMs: 3000 },
    ]);
    const s = await spendSummary(db, userId);
    const ev = s.find((r) => r.agent === "evaluator");
    expect(ev).toMatchObject({ runs: 2, failed: 1, avgLatencyMs: 20000 });
    expect(ev?.monthUsd).toBeCloseTo(0.03, 6);
    expect(s.find((r) => r.agent === "parser")?.todayUsd).toBeCloseTo(0.001, 6);
  });
});

describe("edit profile", () => {
  it("copies the active version into a new draft, once", async () => {
    const v1 = await saveDraftVersion(
      db,
      userId,
      {
        profile: sampleProfile,
        questions: [{ id: "q01", section: "target_tracks", question: "Pay floor?", why: "gate" }],
        notes: null,
      },
      { cv_version_id: null, linkedin_version_id: null, based_on_version: null },
    );
    await approveVersion(
      db,
      userId,
      v1.id,
      PROFILE_SECTIONS.map((s) => s.key),
    );
    const draft = await createEditDraft(db, userId);
    expect(draft.status).toBe("draft");
    expect(draft.data.source.based_on_version).toBe(v1.version);
    expect(draft.data.profile).toEqual(sampleProfile);
    expect(draft.data.questions.map((q) => q.id)).toEqual(["q01"]);
    const again = await createEditDraft(db, userId);
    expect(again.id).toBe(draft.id);
    expect((await listVersions(db, userId)).filter((v) => v.status === "draft")).toHaveLength(1);
  });
});
