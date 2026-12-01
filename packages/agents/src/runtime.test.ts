import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseSettings } from "@jobpilot/core";
import { agentRuns, ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { AgentOutputError, CostCapError, runAgent, type ModelClient } from "./runtime";
import { fakeClient } from "./testing";

const schema = z.object({ answer: z.string() });
let db: Db;
let close: () => Promise<void>;
let userId: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

const base = (client: ModelClient, settings = parseSettings({})) => ({
  db,
  userId,
  settings,
  agentKey: "evaluator" as const,
  agentName: "test-agent",
  promptVersion: "test@1",
  system: [{ type: "text" as const, text: "sys" }],
  messages: [{ role: "user" as const, content: "hi" }],
  schema,
  client,
});

describe("runAgent", () => {
  it("returns validated output and logs model, tokens, cost and prompt version", async () => {
    const { client, requests } = fakeClient([{ text: '{"answer":"42"}' }]);
    const res = await runAgent(base(client));
    expect(res.output).toEqual({ answer: "42" });
    const [run] = await db.select().from(agentRuns).where(eq(agentRuns.id, res.runId));
    expect(run).toMatchObject({
      status: "succeeded",
      model: "claude-sonnet-5-5",
      promptVersion: "test@1",
      tokensIn: 1000,
      tokensOut: 500,
    });
    // 1000 in × $2/M + 500 out × $10/M
    expect(Number(run?.costUsd)).toBeCloseTo(0.007, 6);
    const req = requests[0] as Record<string, unknown>;
    expect(req.model).toBe("claude-sonnet-5-5"); // from settings
    expect(req.fallbacks).toBe("default");
    expect(req.thinking).toEqual({ type: "adaptive" });
  });

  it("retries once on invalid output, then succeeds", async () => {
    const { client } = fakeClient([{ text: "not json" }, { text: '{"answer":"ok"}' }]);
    expect((await runAgent(base(client))).output.answer).toBe("ok");
  });

  it("fails after two invalid outputs and records the error", async () => {
    const { client } = fakeClient([{ text: '{"wrong":1}' }, { text: '{"wrong":2}' }]);
    await expect(runAgent(base(client))).rejects.toBeInstanceOf(AgentOutputError);
    const runs = await db.select().from(agentRuns).where(eq(agentRuns.status, "failed"));
    expect(runs.at(-1)?.error).toContain("failed validation");
  });

  it("surfaces a refusal without retrying", async () => {
    const { client } = fakeClient([{ text: "", stop: "refusal", category: "cyber" }]);
    await expect(runAgent(base(client))).rejects.toThrow("declined");
  });

  it("stops before calling the model once the daily cost cap is reached", async () => {
    const { client, requests } = fakeClient([]);
    await expect(
      runAgent(base(client, parseSettings({ costCapUsdPerDay: 0.001 }))),
    ).rejects.toBeInstanceOf(CostCapError);
    expect(requests).toHaveLength(0);
  });

  it("sends no fallback params to Haiku", async () => {
    const { client, requests } = fakeClient([{ text: '{"answer":"x"}' }]);
    await runAgent({ ...base(client), agentKey: "parser" });
    expect((requests[0] as Record<string, unknown>).fallbacks).toBeUndefined();
  });
});
