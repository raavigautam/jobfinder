import type Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Settings } from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import { runAgent, type ModelClient } from "../src/runtime";
import { transcriptionSchema } from "./schema";

const PROMPT = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
export const PROMPT_VERSION = `transcriber@${createHash("sha256").update(PROMPT).digest("hex").slice(0, 8)}`;

export async function transcribeScreenshots(input: {
  db: Db;
  userId: string;
  settings: Settings;
  images: { mimeType: string; base64: string }[];
  inputRef?: string;
  client?: ModelClient;
}) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...input.images.map((i): Anthropic.Beta.BetaContentBlockParam => ({
      type: "image",
      source: {
        type: "base64",
        media_type: i.mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
        data: i.base64,
      },
    })),
    {
      type: "text",
      text: `Transcribe the job posting in these ${input.images.length} screenshot(s).`,
    },
  ];
  return runAgent({
    db: input.db,
    userId: input.userId,
    settings: input.settings,
    agentKey: "transcriber",
    agentName: "transcriber",
    promptVersion: PROMPT_VERSION,
    inputRef: input.inputRef,
    system: [{ type: "text", text: PROMPT }],
    messages: [{ role: "user", content }],
    schema: transcriptionSchema,
    maxTokens: 12000,
    client: input.client,
  });
}
