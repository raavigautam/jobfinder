import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { ensureUser, starStories, type Db } from "@jobpilot/db";
import { createTestDb } from "@jobpilot/db/testing";
import { PROFILE_SECTIONS } from "./profile";
import {
  approveVersion,
  getActiveProfile,
  getCvText,
  listVersions,
  ProfileStoreError,
  saveCv,
  getScreenshots,
  saveDraftVersion,
  saveScreenshots,
} from "./profile-store";
import { sampleProfile } from "./testing/sample-profile";

let db: Db;
let close: () => Promise<void>;
let userId: string;
const allSections = PROFILE_SECTIONS.map((s) => s.key);
const draft = { profile: sampleProfile, questions: [], notes: null };
const source = { cv_version_id: null, linkedin_version_id: null, based_on_version: null };

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  userId = (await ensureUser(db, "me@example.com")).id;
});
afterAll(async () => close());

describe("profile store", () => {
  it("stores CV bytes and text", async () => {
    const id = await saveCv(db, userId, {
      fileName: "cv.pdf",
      mimeType: "application/pdf",
      bytes: new Uint8Array([1, 2, 3]),
      text: "cv text",
    });
    expect(await getCvText(db, userId, id)).toBe("cv text");
  });

  it("stores screenshots and returns them in the requested order as base64", async () => {
    const ids = await saveScreenshots(db, userId, [
      { name: "a.png", bytes: new Uint8Array([1]), mimeType: "image/png" },
      { name: "b.jpg", bytes: new Uint8Array([2]), mimeType: "image/jpeg" },
    ]);
    const shots = await getScreenshots(db, userId, [ids[1]!, ids[0]!]);
    expect(shots).toEqual([
      { mimeType: "image/jpeg", base64: "Ag==" },
      { mimeType: "image/png", base64: "AQ==" },
    ]);
    expect(await getScreenshots(db, userId, [])).toEqual([]);
  });

  it("numbers drafts and has no active profile until one is approved", async () => {
    const v1 = await saveDraftVersion(db, userId, draft, source);
    const v2 = await saveDraftVersion(db, userId, draft, { ...source, based_on_version: 1 });
    expect([v1.version, v2.version]).toEqual([1, 2]);
    expect(await getActiveProfile(db, userId)).toBeNull();
    expect((await listVersions(db, userId)).map((v) => v.version)).toEqual([2, 1]);
  });

  it("refuses approval until every section is approved", async () => {
    const v = await saveDraftVersion(db, userId, draft, source);
    await expect(approveVersion(db, userId, v.id, ["summary"])).rejects.toBeInstanceOf(
      ProfileStoreError,
    );
  });

  it("approves, becomes the active profile and mirrors STAR stories", async () => {
    const v = await saveDraftVersion(db, userId, draft, source);
    const approved = await approveVersion(db, userId, v.id, allSections);
    expect(approved.status).toBe("approved");
    expect((await getActiveProfile(db, userId))?.id).toBe(v.id);
    const stories = await db.select().from(starStories).where(eq(starStories.userId, userId));
    expect(stories.map((s) => s.title)).toEqual(["[star_01] Assistant launch"]);

    // Re-approving is idempotent and doesn't duplicate stories.
    await approveVersion(db, userId, v.id, allSections);
    expect(await db.select().from(starStories).where(eq(starStories.userId, userId))).toHaveLength(
      1,
    );
  });
});
