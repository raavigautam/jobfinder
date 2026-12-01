import { describe, expect, it } from "vitest";
import { duplicateItemIds, profileItemIds, profileSchema, renderProfileMarkdown } from "./profile";
import { sampleProfile } from "./testing/sample-profile";

describe("profile", () => {
  it("validates and collects every citable ID", () => {
    expect(profileSchema.parse(sampleProfile)).toEqual(sampleProfile);
    expect([...profileItemIds(sampleProfile)].sort()).toEqual(
      ["deal_01", "must_01", "role_01", "role_01_o1", "skill_01", "star_01"].sort(),
    );
    expect(duplicateItemIds(sampleProfile)).toEqual([]);
  });

  it("finds duplicate IDs", () => {
    const p = {
      ...sampleProfile,
      skills: [...sampleProfile.skills, { ...sampleProfile.skills[0]!, name: "x" }],
    };
    expect(duplicateItemIds(p)).toEqual(["skill_01"]);
  });

  it("renders deterministic markdown with bracketed IDs", () => {
    const md = renderProfileMarkdown(sampleProfile);
    expect(md).toBe(renderProfileMarkdown(structuredClone(sampleProfile)));
    expect(md).toContain("[role_01_o1] Launched the LLM assistant to 2M users (2M users)");
    expect(md).toContain("[deal_01] Requires relocation");
    expect(md).toContain("pay floor $200,000");
  });
});
