import { z } from "zod";

/**
 * The career profile (BRD §5.1), the "Claude Project" every agent reads.
 *
 * Every item that a claim can rest on carries a stable ID (`role_01`,
 * `role_01_o2`, `star_07`, `skill_03`, …). Agents must cite these IDs
 * (CLAUDE.md grounding rule); `profileItemIds` is the allow-list they are
 * checked against.
 *
 * Shapes avoid optional fields (nullable instead) so the schema can be used
 * directly as a structured-output format.
 */
export const TRACKS = ["ai_pm", "growth_ecom", "launch_tpm"] as const;
export const trackSchema = z.enum(TRACKS);

const outcome = z.object({
  id: z.string().describe("Stable ID, e.g. role_01_o1"),
  text: z.string(),
  metric: z.string().nullable().describe("The number behind the outcome, if the source states one"),
});

const role = z.object({
  id: z.string().describe("Stable ID, e.g. role_01"),
  title: z.string(),
  company: z.string(),
  start: z.string().nullable().describe("YYYY-MM or YYYY as written in the source"),
  end: z.string().nullable().describe("YYYY-MM, YYYY, or null if current"),
  location: z.string().nullable(),
  summary: z.string().nullable(),
  outcomes: z.array(outcome),
});

const skill = z.object({
  id: z.string().describe("Stable ID, e.g. skill_01"),
  name: z.string(),
  kind: z.enum(["tool", "domain", "leadership"]),
});

const star = z.object({
  id: z.string().describe("Stable ID, e.g. star_01"),
  title: z.string(),
  situation: z.string(),
  task: z.string(),
  action: z.string(),
  result: z.string(),
  metrics: z.string().nullable(),
  competencies: z.array(z.string()),
  role_id: z.string().nullable().describe("The role_.. this story happened in"),
});

const targetTrack = z.object({
  track: trackSchema,
  level_floor: z.string().nullable().describe("e.g. 'Senior PM'"),
  pay_floor_usd: z.number().nullable().describe("Base salary floor in USD per year"),
  notes: z.string().nullable(),
});

const rule = z.object({ id: z.string(), text: z.string() });

export const profileSchema = z.object({
  summary: z.string(),
  roles: z.array(role),
  skills: z.array(skill),
  star_stories: z.array(star),
  target_tracks: z.array(targetTrack),
  locations: z.object({
    allowed: z.array(z.string()).describe("e.g. Seattle/Kirkland, Bay Area"),
    remote_ok: z.boolean(),
    relocation_ok: z.boolean(),
  }),
  must_haves: z.array(rule).describe("IDs like must_01"),
  deal_breakers: z.array(rule).describe("IDs like deal_01 — any hit forces SKIP"),
  companies: z.object({ prioritise: z.array(z.string()), avoid: z.array(z.string()) }),
  visa_constraints: z.string().nullable(),
  writing_voice: z.string().nullable(),
});

export type Profile = z.infer<typeof profileSchema>;

/** Review/approval happens per section (BRD §5.1 "you approve each section"). */
export const PROFILE_SECTIONS = [
  { key: "summary", label: "Summary" },
  { key: "roles", label: "Work history" },
  { key: "skills", label: "Skills" },
  { key: "star_stories", label: "STAR stories" },
  { key: "target_tracks", label: "Target tracks, levels and pay floors" },
  { key: "locations", label: "Locations" },
  { key: "must_haves", label: "Must-haves" },
  { key: "deal_breakers", label: "Deal-breakers" },
  { key: "companies", label: "Companies to prioritise / avoid" },
  { key: "visa_constraints", label: "Visa / relocation" },
  { key: "writing_voice", label: "Writing voice" },
] as const satisfies readonly { key: keyof Profile; label: string }[];

export type ProfileSectionKey = (typeof PROFILE_SECTIONS)[number]["key"];

/** Every citable ID in the profile; agents' evidence IDs must be in this set. */
export function profileItemIds(p: Profile): Set<string> {
  const ids = new Set<string>();
  for (const r of p.roles) {
    ids.add(r.id);
    for (const o of r.outcomes) ids.add(o.id);
  }
  for (const s of p.skills) ids.add(s.id);
  for (const s of p.star_stories) ids.add(s.id);
  for (const m of p.must_haves) ids.add(m.id);
  for (const d of p.deal_breakers) ids.add(d.id);
  return ids;
}

/** IDs that appear more than once; a valid profile has none. */
export function duplicateItemIds(p: Profile): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  const all = [
    ...p.roles.flatMap((r) => [r.id, ...r.outcomes.map((o) => o.id)]),
    ...p.skills.map((s) => s.id),
    ...p.star_stories.map((s) => s.id),
    ...p.must_haves.map((m) => m.id),
    ...p.deal_breakers.map((d) => d.id),
  ];
  for (const id of all) (seen.has(id) ? dupes : seen).add(id);
  return [...dupes];
}

const line = (s: string | null | undefined) => (s && s.trim() ? s.trim() : "—");
const trackLabel: Record<(typeof TRACKS)[number], string> = {
  ai_pm: "LLM/AI product PM",
  growth_ecom: "Consumer growth / e-commerce PM",
  launch_tpm: "Launch / TPM / ops",
};

/**
 * Markdown form of the profile, with item IDs in brackets so agents can cite
 * them. This text is the cached prefix of every evaluator call, so it must be
 * deterministic (no timestamps, stable ordering).
 */
export function renderProfileMarkdown(p: Profile): string {
  const out: string[] = [];
  out.push("# Career profile", "", "## Summary", line(p.summary), "");
  out.push("## Work history");
  for (const r of p.roles) {
    out.push(
      `### [${r.id}] ${r.title}, ${r.company} (${line(r.start)} – ${r.end ?? "present"})${r.location ? `, ${r.location}` : ""}`,
    );
    if (r.summary) out.push(r.summary);
    for (const o of r.outcomes)
      out.push(`- [${o.id}] ${o.text}${o.metric ? ` (${o.metric})` : ""}`);
    out.push("");
  }
  out.push("## Skills");
  for (const kind of ["domain", "tool", "leadership"] as const) {
    const items = p.skills.filter((s) => s.kind === kind);
    if (items.length) out.push(`- ${kind}: ${items.map((s) => `[${s.id}] ${s.name}`).join("; ")}`);
  }
  out.push("", "## STAR stories");
  for (const s of p.star_stories) {
    out.push(
      `### [${s.id}] ${s.title}${s.role_id ? ` (in ${s.role_id})` : ""}`,
      `- Situation: ${s.situation}`,
      `- Task: ${s.task}`,
      `- Action: ${s.action}`,
      `- Result: ${s.result}${s.metrics ? ` (${s.metrics})` : ""}`,
      `- Competencies: ${s.competencies.join(", ") || "—"}`,
      "",
    );
  }
  out.push("## Target tracks");
  for (const t of p.target_tracks) {
    out.push(
      `- ${trackLabel[t.track]}: level floor ${line(t.level_floor)}; pay floor ${t.pay_floor_usd ? `$${t.pay_floor_usd.toLocaleString("en-US")}` : "—"}${t.notes ? `; ${t.notes}` : ""}`,
    );
  }
  out.push(
    "",
    "## Locations",
    `- Allowed: ${p.locations.allowed.join("; ") || "—"}`,
    `- Remote OK: ${p.locations.remote_ok ? "yes" : "no"}; relocation OK: ${p.locations.relocation_ok ? "yes" : "no"}`,
    "",
    "## Must-haves",
    ...p.must_haves.map((m) => `- [${m.id}] ${m.text}`),
    "",
    "## Deal-breakers (any hit forces SKIP)",
    ...p.deal_breakers.map((d) => `- [${d.id}] ${d.text}`),
    "",
    "## Companies",
    `- Prioritise: ${p.companies.prioritise.join(", ") || "—"}`,
    `- Avoid: ${p.companies.avoid.join(", ") || "—"}`,
    "",
    "## Visa / relocation",
    line(p.visa_constraints),
    "",
    "## Writing voice",
    line(p.writing_voice),
  );
  return out.join("\n") + "\n";
}

export const profileQuestionSchema = z.object({
  id: z.string().describe("Stable ID, e.g. q01"),
  section: z.string().describe("Profile section key this question fills, e.g. star_stories"),
  question: z.string(),
  why: z.string().describe("One line: why the answer matters for fit decisions"),
});

/** Profile Builder output (BRD §7 `ProfileDraft`). */
export const profileDraftSchema = z.object({
  profile: profileSchema,
  questions: z.array(profileQuestionSchema),
  notes: z.string().nullable().describe("Anything the candidate should know about this draft"),
});

export type ProfileQuestion = z.infer<typeof profileQuestionSchema>;
export type ProfileDraft = z.infer<typeof profileDraftSchema>;

/** id → short human label, so cards can show "star_03 · Assistant launch". */
export function itemLabels(p: Profile): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of p.roles) {
    m.set(r.id, `${r.title}, ${r.company}`);
    for (const o of r.outcomes)
      m.set(o.id, o.text.length > 70 ? `${o.text.slice(0, 67)}…` : o.text);
  }
  for (const s of p.skills) m.set(s.id, s.name);
  for (const s of p.star_stories) m.set(s.id, s.title);
  for (const x of p.must_haves) m.set(x.id, x.text);
  for (const x of p.deal_breakers) m.set(x.id, x.text);
  return m;
}
