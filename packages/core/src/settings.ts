import { eq } from "drizzle-orm";
import { z } from "zod";
import { settings as settingsTable, type Db } from "@jobpilot/db";

/**
 * Everything CLAUDE.md says must be a setting, not a constant: models, rubric
 * weights, thresholds, gates, cost caps, prices and search config. Stored as
 * one JSON row per user; anything missing falls back to these defaults.
 */
const effort = z.enum(["low", "medium", "high", "xhigh", "max"]);
const agentModel = z.object({ model: z.string(), effort });

const modelPrice = z.object({
  /** USD per million tokens. */
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});

export const settingsSchema = z.object({
  /** BRD §7 registry. */
  agents: z
    .object({
      profileBuilder: agentModel.default({ model: "claude-opus-5-5", effort: "high" }),
      parser: agentModel.default({ model: "claude-haiku-5-5", effort: "low" }),
      evaluator: agentModel.default({ model: "claude-sonnet-5-5", effort: "medium" }),
      search: agentModel.default({ model: "claude-sonnet-5-5", effort: "low" }),
      transcriber: agentModel.default({ model: "claude-haiku-5-5", effort: "low" }),
    })
    .default({
      profileBuilder: { model: "claude-opus-5-5", effort: "high" },
      parser: { model: "claude-haiku-5-5", effort: "low" },
      evaluator: { model: "claude-sonnet-5-5", effort: "medium" },
      search: { model: "claude-sonnet-5-5", effort: "low" },
      transcriber: { model: "claude-haiku-5-5", effort: "low" },
    }),
  /** BRD §5.3 rubric weights (percent). */
  weights: z
    .object({
      requirements: z.number(),
      track_fit: z.number(),
      level: z.number(),
      location: z.number(),
      company: z.number(),
      comp: z.number(),
    })
    .default({ requirements: 35, track_fit: 20, level: 15, location: 10, company: 10, comp: 10 }),
  /** BRD §5.3 verdict thresholds. */
  thresholds: z.object({ apply: z.number(), maybe: z.number() }).default({ apply: 75, maybe: 55 }),
  /** BRD §5.3 hard gates and red flags. */
  gates: z
    .object({ maxPostingAgeDays: z.number(), ghostJobDays: z.number() })
    .default({ maxPostingAgeDays: 45, ghostJobDays: 60 }),
  /** BRD §8: pauses the queue; queued work waits for the next run. */
  costCapUsdPerDay: z.number().default(10),
  /** USD. Prices change: edit here, not in code. */
  pricing: z
    .object({
      models: z.record(z.string(), modelPrice),
      webSearchPerSearch: z.number(),
    })
    .default({
      models: {
        "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
        "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
        "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
      },
      webSearchPerSearch: 0.01,
    }),
});

export type Settings = z.infer<typeof settingsSchema>;
export type AgentKey = keyof Settings["agents"];

/** Defaults merged under whatever is stored; unknown or invalid stored keys are rejected. */
export function parseSettings(stored: unknown): Settings {
  return settingsSchema.parse(stored ?? {});
}

export async function loadSettings(db: Db, userId: string): Promise<Settings> {
  const [row] = await db
    .select({ json: settingsTable.json })
    .from(settingsTable)
    .where(eq(settingsTable.userId, userId))
    .limit(1);
  return parseSettings(row?.json);
}

export async function saveSettings(db: Db, userId: string, value: Settings): Promise<void> {
  const json = settingsSchema.parse(value);
  await db
    .insert(settingsTable)
    .values({ userId, json })
    .onConflictDoUpdate({ target: settingsTable.userId, set: { json } });
}

/** USD cost of one model call, from settings prices (null when the model has no price). */
export function costUsd(
  s: Settings,
  model: string,
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  },
  searches = 0,
): number | null {
  const p = s.pricing.models[model];
  if (!p) return null;
  const perM = (tokens: number | null | undefined, price: number) => ((tokens ?? 0) / 1e6) * price;
  return (
    perM(usage.input_tokens, p.input) +
    perM(usage.output_tokens, p.output) +
    perM(usage.cache_read_input_tokens, p.cacheRead) +
    perM(usage.cache_creation_input_tokens, p.cacheWrite) +
    searches * s.pricing.webSearchPerSearch
  );
}
