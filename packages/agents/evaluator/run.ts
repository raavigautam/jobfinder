import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ParsedJob, Settings } from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import { runAgent, type ModelClient } from "../src/runtime";
import { evaluationOutputSchema } from "./schema";

const PROMPT = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
export const PROMPT_VERSION = `evaluator@${createHash("sha256").update(PROMPT).digest("hex").slice(0, 8)}`;

export interface CalibrationExample {
  title: string | null;
  company: string | null;
  evaluatorVerdict: string;
  yourVerdict: string;
  reason: string | null;
}

export function calibrationBlock(examples: CalibrationExample[]): string {
  if (!examples.length) return "<calibration>No past disagreements yet.</calibration>";
  return `<calibration>\n${examples
    .map(
      (e) =>
        `- ${e.title ?? "Untitled"}${e.company ? ` at ${e.company}` : ""}: evaluator said ${e.evaluatorVerdict}, candidate said ${e.yourVerdict}${e.reason ? ` because "${e.reason}"` : ""}`,
    )
    .join("\n")}\n</calibration>`;
}

export async function evaluateJob(input: {
  db: Db;
  userId: string;
  settings: Settings;
  profileMarkdown: string;
  profileVersion: number;
  parsed: ParsedJob;
  jdText: string;
  calibration: CalibrationExample[];
  inputRef?: string;
  client?: ModelClient;
}) {
  return runAgent({
    db: input.db,
    userId: input.userId,
    settings: input.settings,
    agentKey: "evaluator",
    agentName: "evaluator",
    promptVersion: PROMPT_VERSION,
    inputRef: input.inputRef,
    system: [
      { type: "text", text: PROMPT },
      // The profile is the stable, cached prefix (BRD §7): identical bytes on
      // every evaluation until a new version is approved.
      {
        type: "text",
        text: `<profile version="${input.profileVersion}">\n${input.profileMarkdown}</profile>`,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: [
          calibrationBlock(input.calibration),
          `<job>\n${JSON.stringify(input.parsed)}\n</job>`,
          `<posting_text>\n${input.jdText.slice(0, 30_000)}\n</posting_text>`,
          "Evaluate this role for the candidate.",
        ].join("\n\n"),
      },
    ],
    schema: evaluationOutputSchema,
    maxTokens: 16000,
    client: input.client,
  });
}
