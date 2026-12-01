import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, eq, gte, sql } from "drizzle-orm";
import type { z } from "zod";
import { costUsd, type AgentKey, type Settings } from "@jobpilot/core";
import { agentRuns, type Db } from "@jobpilot/db";

/**
 * Shared runtime for every agent (CLAUDE.md conventions):
 * - model and effort come from settings, never constants;
 * - output is a Zod schema enforced with structured outputs, validated again
 *   on our side, and retried once if it fails (BRD §7);
 * - every call is logged to agent_runs with model, tokens, cost, latency and
 *   prompt version;
 * - the daily cost cap (BRD §8) is checked before any call.
 */

/** The slice of the SDK client we use, so tests can pass a fake. */
export interface ModelClient {
  beta: {
    messages: {
      stream(params: Anthropic.Beta.MessageCreateParamsStreaming): {
        finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
      };
    };
  };
}

let defaultClient: Anthropic | undefined;
export function getClient(): ModelClient {
  defaultClient ??= new Anthropic();
  return defaultClient as unknown as ModelClient;
}

export class CostCapError extends Error {
  constructor(spent: number, cap: number) {
    super(
      `Daily LLM cost cap reached ($${spent.toFixed(2)} of $${cap.toFixed(2)}); try again tomorrow`,
    );
  }
}
export class AgentOutputError extends Error {}

export interface RunAgentOptions<S extends z.ZodType> {
  db: Db;
  userId: string;
  settings: Settings;
  /** Settings key that selects model + effort. */
  agentKey: AgentKey;
  /** Name logged in agent_runs.agent. */
  agentName: string;
  promptVersion: string;
  inputRef?: string;
  system: Anthropic.Beta.BetaTextBlockParam[];
  messages: Anthropic.Beta.BetaMessageParam[];
  schema: S;
  maxTokens?: number;
  client?: ModelClient;
}

export interface AgentResult<T> {
  output: T;
  runId: string;
  model: string;
  costUsd: number | null;
}

/** Sum of today's (UTC) agent spend for the user. */
export async function spentTodayUsd(db: Db, userId: string, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [row] = await db
    .select({ total: sql<string | null>`coalesce(sum(${agentRuns.costUsd}), 0)` })
    .from(agentRuns)
    .where(and(eq(agentRuns.userId, userId), gte(agentRuns.createdAt, start)));
  return Number(row?.total ?? 0);
}

/** Haiku has no server-side refusal fallback; Sonnet/Opus use the category-routed default. */
function fallbackParams(model: string): Partial<Anthropic.Beta.MessageCreateParamsStreaming> {
  if (model.startsWith("claude-haiku")) return {};
  return { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

export async function runAgent<S extends z.ZodType>(
  opts: RunAgentOptions<S>,
): Promise<AgentResult<z.infer<S>>> {
  const { db, userId, settings } = opts;
  const { model, effort } = settings.agents[opts.agentKey];
  const client = opts.client ?? getClient();

  const spent = await spentTodayUsd(db, userId);
  if (spent >= settings.costCapUsdPerDay) throw new CostCapError(spent, settings.costCapUsdPerDay);

  const [run] = await db
    .insert(agentRuns)
    .values({
      userId,
      agent: opts.agentName,
      inputRef: opts.inputRef,
      model,
      promptVersion: opts.promptVersion,
      status: "running",
    })
    .returning({ id: agentRuns.id });
  if (!run) throw new Error("could not create agent_runs row");

  const started = Date.now();
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  let servedModel = model;

  try {
    let lastError = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      const message = await client.beta.messages
        .stream({
          model,
          max_tokens: opts.maxTokens ?? 32000,
          system: opts.system,
          messages: opts.messages,
          thinking: { type: "adaptive" },
          output_config: { effort, format: betaZodOutputFormat(opts.schema) },
          ...fallbackParams(model),
        } as Anthropic.Beta.MessageCreateParamsStreaming)
        .finalMessage();

      servedModel = message.model;
      const u = message.usage;
      totals.input += u.input_tokens;
      totals.output += u.output_tokens;
      totals.cacheRead += u.cache_read_input_tokens ?? 0;
      totals.cacheWrite += u.cache_creation_input_tokens ?? 0;
      totals.cost += costUsd(settings, servedModel, u) ?? 0;

      if (message.stop_reason === "refusal") {
        throw new AgentOutputError(
          `The model declined this request${message.stop_details?.category ? ` (${message.stop_details.category})` : ""}`,
        );
      }
      if (message.stop_reason === "max_tokens") {
        lastError = "output hit max_tokens";
        continue;
      }

      let json: unknown;
      try {
        json = JSON.parse(textOf(message));
      } catch {
        lastError = "output was not valid JSON";
        continue;
      }
      const parsed = opts.schema.safeParse(json);
      if (!parsed.success) {
        lastError = `output failed validation: ${parsed.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")} ${i.message}`)
          .join("; ")}`;
        continue;
      }

      await finishRun(db, run.id, totals, servedModel, started, "succeeded", null);
      return { output: parsed.data, runId: run.id, model: servedModel, costUsd: totals.cost };
    }
    throw new AgentOutputError(lastError);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await finishRun(db, run.id, totals, servedModel, started, "failed", msg.slice(0, 2000));
    throw err;
  }
}

async function finishRun(
  db: Db,
  id: string,
  t: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number },
  model: string,
  started: number,
  status: "succeeded" | "failed",
  error: string | null,
) {
  await db
    .update(agentRuns)
    .set({
      status,
      error,
      model,
      tokensIn: t.input + t.cacheRead + t.cacheWrite,
      tokensOut: t.output,
      cacheReadTokens: t.cacheRead,
      costUsd: t.cost.toFixed(6),
      latencyMs: Date.now() - started,
    })
    .where(eq(agentRuns.id, id));
}
