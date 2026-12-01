import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseSettings } from "@jobpilot/core";
import { sampleProfile } from "@jobpilot/core/testing";
import { ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { fakeClient } from "../src/testing";
import { buildProfileDraft, buildUserContent, buildUserMessage, PROMPT_VERSION } from "./run";

let db: Db;
let close: () => Promise<void>;
let userId: string;
const settings = parseSettings({});

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

const draft = {
  profile: sampleProfile,
  questions: [{ id: "q01", section: "target_tracks", question: "Pay floor?", why: "Comp gate" }],
  notes: null,
};

describe("profile builder", () => {
  it("uses the profile-builder model from settings and returns a validated draft", async () => {
    const { client, requests } = fakeClient([{ text: JSON.stringify(draft) }]);
    const res = await buildProfileDraft({ db, userId, settings, cvText: "CV TEXT", client });
    expect(res.output.profile.roles[0]?.id).toBe("role_01");
    const req = requests[0] as { model: string; system: { text: string }[] };
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.system[0]?.text).toContain("Never invent anything");
    expect(PROMPT_VERSION).toMatch(/^profile-builder@[0-9a-f]{8}$/);
    // The profile schema is too large for structured outputs, so it travels in the prompt.
    const full = requests[0] as { output_config: { format?: unknown }; system: { text: string }[] };
    expect(full.output_config.format).toBeUndefined();
    expect(full.system.at(-1)?.text).toContain("star_stories");
  });

  it("rejects a draft with duplicate item IDs", async () => {
    const bad = {
      ...draft,
      profile: { ...sampleProfile, skills: [sampleProfile.skills[0]!, sampleProfile.skills[0]!] },
    };
    const { client } = fakeClient([{ text: JSON.stringify(bad) }]);
    await expect(buildProfileDraft({ db, userId, settings, cvText: "CV", client })).rejects.toThrow(
      "duplicate item IDs",
    );
  });

  it("sends screenshots as image blocks before the text, and works without a CV", () => {
    const content = buildUserContent({
      db,
      userId,
      settings,
      cvText: null,
      screenshots: [
        { mimeType: "image/png", base64: "AAAA" },
        { mimeType: "image/jpeg", base64: "BBBB" },
      ],
    });
    expect(content.map((b) => b.type)).toEqual(["image", "image", "text"]);
    expect(content[0]).toMatchObject({
      source: { type: "base64", media_type: "image/png", data: "AAAA" },
    });
    const text = (content[2] as { text: string }).text;
    expect(text).toContain("2 images above are screenshots");
    expect(text).not.toContain("<cv>");
  });

  it("sends the previous draft, non-empty answers and corrections when revising", () => {
    const msg = buildUserMessage({
      db,
      userId,
      settings,
      cvText: "CV",
      previous: draft,
      answers: [
        { question: "Pay floor?", answer: "$210k" },
        { question: "Skipped?", answer: "  " },
      ],
      corrections: [{ section: "summary", text: "I lead a team of 4 PMs" }],
    });
    expect(msg).toContain("<previous_draft>");
    expect(msg).toContain("Q: Pay floor?\nA: $210k");
    expect(msg).not.toContain("Skipped?");
    expect(msg).toContain("[summary] I lead a team of 4 PMs");
  });
});
