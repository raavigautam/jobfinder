/**
 * Agents (BRD §7). Each agent lives in its own folder with prompt.md,
 * schema.ts and run.ts. Stubs only in M0; the evaluator arrives in M1.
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
