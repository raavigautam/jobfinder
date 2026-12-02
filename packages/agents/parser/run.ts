import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Settings } from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import { runAgent, type ModelClient } from "../src/runtime";
import { parsedJobSchema } from "./schema";

const PROMPT = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
export const PROMPT_VERSION = `parser@${createHash("sha256").update(PROMPT).digest("hex").slice(0, 8)}`;

export async function parseJob(input: {
  db: Db;
  userId: string;
  settings: Settings;
  jdText: string;
  hints?: {
    title?: string | null;
    company?: string | null;
    location?: string | null;
    url?: string | null;
  };
  inputRef?: string;
  client?: ModelClient;
}) {
  const h = input.hints ?? {};
  const known = [
    h.title && `Title (from the source): ${h.title}`,
    h.company && `Company (from the source): ${h.company}`,
    h.location && `Location (from the source): ${h.location}`,
    h.url && `URL: ${h.url}`,
  ].filter(Boolean);
  return runAgent({
    db: input.db,
    userId: input.userId,
    settings: input.settings,
    agentKey: "parser",
    agentName: "parser",
    promptVersion: PROMPT_VERSION,
    inputRef: input.inputRef,
    system: [{ type: "text", text: PROMPT }],
    messages: [
      {
        role: "user",
        content: `${known.length ? `${known.join("\n")}\n\n` : ""}<posting>\n${input.jdText.slice(0, 40_000)}\n</posting>`,
      },
    ],
    schema: parsedJobSchema,
    maxTokens: 8000,
    client: input.client,
  });
}
