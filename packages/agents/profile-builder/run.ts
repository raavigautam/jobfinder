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
  cvText: string;
  linkedinText?: string | null;
  /** Present when revising an existing draft. */
  previous?: ProfileDraft | null;
  answers?: { question: string; answer: string }[];
  corrections?: { section: string; text: string }[];
  inputRef?: string;
  client?: ModelClient;
}

const block = (tag: string, body: string) => `<${tag}>\n${body}\n</${tag}>`;

export function buildUserMessage(input: BuildProfileInput): string {
  const parts = [block("cv", input.cvText)];
  if (input.linkedinText) parts.push(block("linkedin_export", input.linkedinText));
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
    messages: [{ role: "user", content: buildUserMessage(input) }],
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
