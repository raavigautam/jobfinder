import type { Profile } from "../profile";

/** A small valid profile for tests. */
export const sampleProfile: Profile = {
  summary: "Senior PM shipping LLM products.",
  roles: [
    {
      id: "role_01",
      title: "Senior Product Manager",
      company: "Acme AI",
      start: "2021",
      end: null,
      location: "Seattle, WA",
      summary: null,
      outcomes: [
        { id: "role_01_o1", text: "Launched the LLM assistant to 2M users", metric: "2M users" },
      ],
    },
  ],
  skills: [{ id: "skill_01", name: "LLM evaluation", kind: "domain" }],
  star_stories: [
    {
      id: "star_01",
      title: "Assistant launch",
      situation: "s",
      task: "t",
      action: "a",
      result: "r",
      metrics: null,
      competencies: ["execution"],
      role_id: "role_01",
    },
  ],
  target_tracks: [{ track: "ai_pm", level_floor: "Senior PM", pay_floor_usd: 200000, notes: null }],
  locations: { allowed: ["Seattle/Kirkland"], remote_ok: true, relocation_ok: false },
  must_haves: [{ id: "must_01", text: "Named product and team" }],
  deal_breakers: [{ id: "deal_01", text: "Requires relocation" }],
  companies: { prioritise: ["Anthropic"], avoid: [] },
  visa_constraints: null,
  writing_voice: null,
};

export { evalOutput } from "./eval-output";
