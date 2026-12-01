import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listVersions, saveCv } from "@jobpilot/core";
import { sampleProfile } from "@jobpilot/core/testing";
import { ensureUser, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { fakeClient } from "../src/testing";
import { handleProfileBuild } from "./job";

let db: Db;
let close: () => Promise<void>;
let userId: string;
let cvVersionId: string;

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
  cvVersionId = await saveCv(db, userId, {
    fileName: "cv.txt",
    mimeType: "text/plain",
    bytes: new Uint8Array([1]),
    text: "CV TEXT",
  });
});
afterAll(async () => close());

const reply = { text: JSON.stringify({ profile: sampleProfile, questions: [], notes: null }) };

describe("profile.build job", () => {
  it("drafts v1 from the CV, then v2 based on it when revising", async () => {
    const first = await handleProfileBuild(
      db,
      {
        userId,
        cvVersionId,
        linkedinVersionId: null,
        baseVersionId: null,
        answers: [],
        corrections: [],
      },
      fakeClient([reply]).client,
    );
    expect(first.version).toBe(1);

    const { client, requests } = fakeClient([reply]);
    const second = await handleProfileBuild(
      db,
      {
        userId,
        cvVersionId,
        linkedinVersionId: null,
        baseVersionId: first.versionId,
        answers: [{ question: "Pay floor?", answer: "$210k" }],
        corrections: [],
      },
      client,
    );
    expect(second.version).toBe(2);
    const sent = JSON.stringify(requests[0]);
    expect(sent).toContain("previous_draft");
    expect(sent).toContain("$210k");
    const versions = await listVersions(db, userId);
    expect(versions[0]?.data.source.based_on_version).toBe(1);
  });

  it("rejects a malformed payload", async () => {
    await expect(handleProfileBuild(db, { userId })).rejects.toThrow();
  });
});
