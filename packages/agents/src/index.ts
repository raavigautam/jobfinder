/**
 * Agents (BRD §7). Each agent lives in its own folder with prompt.md,
 * schema.ts and run.ts, and runs through src/runtime.ts.
 */
export const AGENT_NAMES = [
  "parser",
  "evaluator",
  "tailoring",
  "outreach",
  "prep",
  "digest",
  "profile-builder",
] as const;

export type AgentName = (typeof AGENT_NAMES)[number];

export {
  AgentOutputError,
  CostCapError,
  runAgent,
  spentTodayUsd,
  type ModelClient,
} from "./runtime";
