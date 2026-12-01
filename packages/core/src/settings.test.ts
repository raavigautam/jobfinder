import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { costUsd, loadSettings, parseSettings, saveSettings } from "./settings";

describe("parseSettings", () => {
  it("fills every default from the BRD when nothing is stored", () => {
    const s = parseSettings(undefined);
    expect(s.weights).toEqual({
      requirements: 35,
      track_fit: 20,
      level: 15,
      location: 10,
      company: 10,
      comp: 10,
    });
    expect(s.thresholds).toEqual({ apply: 75, maybe: 55 });
    expect(s.gates.maxPostingAgeDays).toBe(45);
    expect(s.costCapUsdPerDay).toBe(10);
    expect(s.agents.evaluator.model).toBe("claude-sonnet-5-5");
  });

  it("keeps stored overrides and defaults the rest", () => {
    const s = parseSettings({ thresholds: { apply: 80, maybe: 60 }, costCapUsdPerDay: 5 });
    expect(s.thresholds.apply).toBe(80);
    expect(s.costCapUsdPerDay).toBe(5);
    expect(s.weights.requirements).toBe(35);
  });

  it("rejects malformed stored values", () => {
    expect(() => parseSettings({ costCapUsdPerDay: "lots" })).toThrow();
  });
});

describe("costUsd", () => {
  const s = parseSettings({});
  it("prices tokens, cache and searches from settings", () => {
    const c = costUsd(
      s,
      "claude-sonnet-5-5",
      { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000 },
      10,
    );
    expect(c).toBeCloseTo(2 + 1 + 0.1 + 0.1, 6);
  });

  it("returns null for an unpriced model", () => {
    expect(costUsd(s, "unknown-model", { input_tokens: 1, output_tokens: 1 })).toBeNull();
  });
});

describe("settings storage", () => {
  let db: Db;
  let close: () => Promise<void>;
  let userId: string;
  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    userId = (await ensureUser(db, "me@example.com")).id;
  });
  afterAll(async () => close());

  it("returns defaults before anything is saved, then the saved values", async () => {
    expect((await loadSettings(db, userId)).costCapUsdPerDay).toBe(10);
    const s = parseSettings({ costCapUsdPerDay: 3 });
    await saveSettings(db, userId, s);
    await saveSettings(db, userId, { ...s, costCapUsdPerDay: 4 });
    expect((await loadSettings(db, userId)).costCapUsdPerDay).toBe(4);
  });
});
