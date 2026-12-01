import type Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { duplicateItemIds, type Settings } from "@jobpilot/core";
import type { Db } from "@jobpilot/db";
import { runAgent, type AgentResult, type ModelClient } from "../src/runtime";
import { profileDraftSchema, type ProfileDraft } from "./schema";

const PROMPT = readFileSync(new URL("./prompt.md", import.meta.url), "utf8");
/** Logged to agent_runs so every draft can be traced to the exact prompt text. */
export const PROMPT_VERSION = `profile-builder@${createHash("sha256").update(PROMPT).digest("hex").slice(0, 8)}`;

export interface BuildProfileInput {
  db: Db;
  userId: string;
  settings: Settings;
  cvText: string | null;
  linkedinText?: string | null;
  /** Screenshots of the candidate's own LinkedIn profile (base64). */
  screenshots?: { mimeType: string; base64: string }[];
  /** Present when revising an existing draft. */
  previous?: ProfileDraft | null;
  answers?: { question: string; answer: string }[];
  corrections?: { section: string; text: string }[];
  inputRef?: string;
  client?: ModelClient;
}

const block = (tag: string, body: string) => `<${tag}>\n${body}\n</${tag}>`;

export function buildUserMessage(input: BuildProfileInput): string {
  const parts: string[] = [];
  if (input.cvText) parts.push(block("cv", input.cvText));
  if (input.linkedinText) parts.push(block("linkedin_export", input.linkedinText));
  const shots = input.screenshots?.length ?? 0;
  if (shots) {
    parts.push(
      block(
        "linkedin_screenshots",
        `The ${shots} image${shots > 1 ? "s" : ""} above ${shots > 1 ? "are screenshots" : "is a screenshot"} of the candidate's own LinkedIn profile, in upload order.`,
      ),
    );
  }
  if (input.previous) {
    parts.push(block("previous_draft", JSON.stringify(input.previous)));
    const answered = (input.answers ?? []).filter((a) => a.answer.trim());
    if (answered.length) {
      parts.push(
        block(
          "answers",
          answered.map((a) => `Q: ${a.question}\nA: ${a.answer.trim()}`).join("\n\n"),
        ),
      );
    }
    const corrections = (input.corrections ?? []).filter((c) => c.text.trim());
    if (corrections.length) {
      parts.push(
        block("corrections", corrections.map((c) => `[${c.section}] ${c.text.trim()}`).join("\n")),
      );
    }
    parts.push(
      "Return the full updated profile, applying every answer and correction, and any remaining questions.",
    );
  } else {
    parts.push("Draft the profile from these sources and ask your follow-up questions.");
  }
  return parts.join("\n\n");
}

/** Images first, then the text (the order Claude reads best). */
export function buildUserContent(input: BuildProfileInput): Anthropic.Beta.BetaContentBlockParam[] {
  const images: Anthropic.Beta.BetaContentBlockParam[] = (input.screenshots ?? []).map((s) => ({
    type: "image",
    source: {
      type: "base64",
      media_type: s.mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
      data: s.base64,
    },
  }));
  return [...images, { type: "text", text: buildUserMessage(input) }];
}

export async function buildProfileDraft(
  input: BuildProfileInput,
): Promise<AgentResult<ProfileDraft>> {
  const result = await runAgent({
    db: input.db,
    userId: input.userId,
    settings: input.settings,
    agentKey: "profileBuilder",
    agentName: "profile-builder",
    promptVersion: PROMPT_VERSION,
    inputRef: input.inputRef,
    system: [{ type: "text", text: PROMPT }],
    messages: [{ role: "user", content: buildUserContent(input) }],
    schema: profileDraftSchema,
    // The full profile schema is too large for the API's structured-output
    // grammar ("compiled grammar is too large"), so it goes in the prompt and
    // our Zod validation enforces it.
    outputMode: "json_prompt",
    maxTokens: 64000,
    client: input.client,
  });
  const dupes = duplicateItemIds(result.output.profile);
  if (dupes.length) {
    throw new Error(`Profile Builder returned duplicate item IDs: ${dupes.join(", ")}`);
  }
  return result;
}
