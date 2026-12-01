import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseSettings } from "@jobpilot/core";
import { agentRuns, ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { AgentOutputError, CostCapError, extractJson, runAgent, type ModelClient } from "./runtime";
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

  it("retries once on invalid output, telling the model exactly what was wrong", async () => {
    const { client, requests } = fakeClient([
      { text: '{"answer":5}' },
      { text: '{"answer":"ok"}' },
    ]);
    expect((await runAgent(base(client))).output.answer).toBe("ok");
    const retry = requests[1] as { messages: { role: string; content: string }[] };
    expect(retry.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(retry.messages[1]?.content).toBe('{"answer":5}');
    expect(retry.messages[2]?.content).toContain("answer");
    expect(retry.messages[2]?.content).toContain("failed validation");
  });

  it("structured mode sends the schema as output_config.format", async () => {
    const { client, requests } = fakeClient([{ text: '{"answer":"x"}' }]);
    await runAgent(base(client));
    const req = requests[0] as { output_config: { format?: unknown; effort: string } };
    expect(req.output_config.format).toBeDefined();
    expect(req.output_config.effort).toBe("medium");
  });

  it("json_prompt mode puts the JSON Schema in the system prompt instead", async () => {
    const { client, requests } = fakeClient([{ text: '```json\n{"answer":"fenced"}\n```' }]);
    const res = await runAgent({ ...base(client), outputMode: "json_prompt" });
    expect(res.output.answer).toBe("fenced");
    const req = requests[0] as { output_config: { format?: unknown }; system: { text: string }[] };
    expect(req.output_config.format).toBeUndefined();
    expect(req.system.at(-1)?.text).toContain('"answer"');
    expect(req.system.at(-1)?.text).toContain("JSON Schema");
  });

  it("fails after two invalid outputs and records the error", async () => {
    const { client } = fakeClient([{ text: '{"wrong":1}' }, { text: '{"wrong":2}' }]);
    await expect(runAgent(base(client))).rejects.toBeInstanceOf(AgentOutputError);
    const runs = await db.select().from(agentRuns).where(eq(agentRuns.status, "failed"));
    expect(runs.at(-1)?.error).toContain("failed validation");
  });

  it("falls back to json_prompt when the API says the schema grammar is too large", async () => {
    const { client, requests } = fakeClient([
      {
        text: "",
        error: {
          status: 400,
          message: "The compiled grammar is too large, which would cause performance issues.",
        },
      },
      { text: '{"answer":"recovered"}' },
    ]);
    const res = await runAgent(base(client));
    expect(res.output.answer).toBe("recovered");
    const [first, second] = requests as { output_config: { format?: unknown } }[];
    expect(first?.output_config.format).toBeDefined();
    expect(second?.output_config.format).toBeUndefined();
  });

  it("does not swallow other API errors", async () => {
    const { client } = fakeClient([{ text: "", error: { status: 400, message: "bad request" } }]);
    await expect(runAgent(base(client))).rejects.toThrow("bad request");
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

describe("extractJson", () => {
  it("accepts bare JSON, fenced JSON and JSON wrapped in stray prose", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here it is: {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
  });

  it("throws when there is no JSON object", () => {
    expect(() => extractJson("no json here")).toThrow();
  });
});
