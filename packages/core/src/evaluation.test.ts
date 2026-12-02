import { describe, expect, it } from "vitest";
import { scoreEvaluation, weightedScore } from "./evaluation";
import { parseSettings } from "./settings";
import { evalOutput } from "./testing/eval-output";

const settings = parseSettings({});
const ids = new Set(["role_01", "star_01", "deal_01", "skill_01"]);
const now = new Date("2026-12-02T00:00:00Z");

describe("weightedScore", () => {
  it("uses the BRD weights from settings", () => {
    // 35*100 + 20*0 + 15*100 + 10*100 + 10*0 + 10*0 = 6000 / 100
    expect(
      weightedScore(
        { requirements: 100, track_fit: 0, level: 100, location: 100, company: 0, comp: 0 },
        settings.weights,
      ),
    ).toBe(60);
    expect(
      weightedScore(
        { requirements: 150, track_fit: -5, level: 0, location: 0, company: 0, comp: 0 },
        settings.weights,
      ),
    ).toBe(35);
  });
});

describe("scoreEvaluation", () => {
  it("applies thresholds: APPLY ≥ 75, MAYBE ≥ 55, else SKIP", () => {
    expect(scoreEvaluation(evalOutput({}, 75), null, settings, ids, now).verdict).toBe("APPLY");
    expect(scoreEvaluation(evalOutput({}, 74), null, settings, ids, now).verdict).toBe("MAYBE");
    expect(scoreEvaluation(evalOutput({}, 55), null, settings, ids, now).verdict).toBe("MAYBE");
    expect(scoreEvaluation(evalOutput({}, 54), null, settings, ids, now).verdict).toBe("SKIP");
  });

  it("forces SKIP on a gate even with a high score", () => {
    const r = scoreEvaluation(
      evalOutput(
        { hard_gates: [{ gate: "location_not_allowed", evidence_ids: [], note: "NYC onsite" }] },
        95,
      ),
      null,
      settings,
      ids,
      now,
    );
    expect(r).toMatchObject({ verdict: "SKIP", fitScore: 95, gatesHit: ["location_not_allowed"] });
  });

  it("only counts a deal-breaker that cites a real deal_ ID", () => {
    const grounded = scoreEvaluation(
      evalOutput(
        { hard_gates: [{ gate: "deal_breaker", evidence_ids: ["deal_01"], note: "" }] },
        90,
      ),
      null,
      settings,
      ids,
      now,
    );
    expect(grounded.verdict).toBe("SKIP");
    expect(grounded.gatesHit).toEqual(["deal_breaker:deal_01"]);

    const ungrounded = scoreEvaluation(
      evalOutput(
        { hard_gates: [{ gate: "deal_breaker", evidence_ids: ["deal_99"], note: "" }] },
        90,
      ),
      null,
      settings,
      ids,
      now,
    );
    expect(ungrounded.verdict).toBe("APPLY");
    expect(ungrounded.gatesIgnored).toHaveLength(1);
    expect(ungrounded.unsupportedIds).toEqual(["deal_99"]);
  });

  it("gates postings older than the setting, server-side", () => {
    const old = scoreEvaluation(
      evalOutput({}, 90),
      { posted_at: "2026-10-01" },
      settings,
      ids,
      now,
    );
    expect(old.verdict).toBe("SKIP");
    expect(old.gatesHit).toContain("posting_too_old");
    expect(old.postingAgeDays).toBe(62);
    const fresh = scoreEvaluation(
      evalOutput({}, 90),
      { posted_at: "2026-11-25" },
      settings,
      ids,
      now,
    );
    expect(fresh.verdict).toBe("APPLY");
  });

  it("flags evidence IDs that aren't in the profile", () => {
    const r = scoreEvaluation(
      evalOutput({ pros: [{ text: "Led 50-person org", evidence_ids: ["role_09"] }] }),
      null,
      settings,
      ids,
      now,
    );
    expect(r.unsupportedIds).toEqual(["role_09"]);
  });

  it("respects thresholds changed in settings", () => {
    const strict = parseSettings({ thresholds: { apply: 85, maybe: 70 } });
    expect(scoreEvaluation(evalOutput({}, 80), null, strict, ids, now).verdict).toBe("MAYBE");
  });
});
