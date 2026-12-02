import { z } from "zod";
import type { Settings } from "./settings";

/**
 * BRD §5.3 / §7. The model produces judgements (requirements matched to
 * evidence, dimension scores, gates it sees); the SERVER computes the final
 * score, applies gates and thresholds, and checks every evidence ID, so
 * verdicts stay consistent and grounded.
 */

// ---------------------------------------------------------------------------
// Parser output (BRD §7 `ParsedJob`)
// ---------------------------------------------------------------------------

export const parsedJobSchema = z.object({
  title: z.string().nullable(),
  company: z.string().nullable(),
  locations: z.array(z.string()),
  work_model: z.enum(["remote", "hybrid", "onsite", "unknown"]),
  level: z.string().nullable().describe("Seniority as written, e.g. 'Senior', 'Principal', 'L6'"),
  comp_min: z.number().nullable().describe("Base salary minimum in USD per year, if stated"),
  comp_max: z.number().nullable(),
  posted_at: z.string().nullable().describe("ISO date (YYYY-MM-DD) if the posting states one"),
  requirements: z.array(z.object({ text: z.string(), kind: z.enum(["required", "preferred"]) })),
  responsibilities: z.array(z.string()),
  team_or_product_named: z.boolean(),
  is_agency: z.boolean().describe("Posted by a staffing/recruiting agency"),
  agency_client_named: z.boolean(),
  summary: z.string().describe("Two sentences: what the role is and who it is for"),
});
export type ParsedJob = z.infer<typeof parsedJobSchema>;

// ---------------------------------------------------------------------------
// Evaluator output (BRD §7 `Evaluation`, grounded variant)
// ---------------------------------------------------------------------------

export const VERDICTS = ["APPLY", "MAYBE", "SKIP"] as const;
export type Verdict = (typeof VERDICTS)[number];

const evidence = z
  .array(z.string())
  .describe(
    "Profile item IDs (role_01, role_01_o2, star_03, skill_05, deal_01 …) that support this",
  );

export const DIMENSIONS = [
  "requirements",
  "track_fit",
  "level",
  "location",
  "company",
  "comp",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const GATES = [
  "deal_breaker",
  "location_not_allowed",
  "level_below_floor",
  "agency_no_client",
] as const;

export const evaluationOutputSchema = z.object({
  track: z.enum(["ai_pm", "growth_ecom", "launch_tpm", "other"]),
  confidence: z.enum(["high", "medium", "low"]),
  hard_gates: z.array(
    z.object({
      gate: z.enum(GATES),
      evidence_ids: evidence,
      note: z.string(),
    }),
  ),
  requirements: z.array(
    z.object({
      requirement: z.string(),
      match: z.enum(["strong", "partial", "missing"]),
      evidence_ids: evidence,
      note: z.string(),
    }),
  ),
  gaps: z.array(z.object({ gap: z.string(), closable: z.boolean(), how: z.string() })),
  pros: z.array(z.object({ text: z.string(), evidence_ids: evidence })),
  cons: z.array(z.object({ text: z.string(), evidence_ids: evidence })),
  red_flags: z.array(z.object({ flag: z.string(), severity: z.enum(["low", "medium", "high"]) })),
  dimension_scores: z.object({
    requirements: z.number(),
    track_fit: z.number(),
    level: z.number(),
    location: z.number(),
    company: z.number(),
    comp: z.number(),
  }),
  one_line_why: z.string(),
  recommended_cv_variant: z.enum(["ai_pm", "growth_ecom", "launch_tpm", "master"]),
});
export type EvaluationOutput = z.infer<typeof evaluationOutputSchema>;

export interface ScoredEvaluation {
  fitScore: number;
  verdict: Verdict;
  /** Gates that actually forced SKIP (after server checks). */
  gatesHit: string[];
  /** Gates the model raised that the server did not accept, with why. */
  gatesIgnored: string[];
  /** Evidence IDs cited that are not in the profile version used. */
  unsupportedIds: string[];
  postingAgeDays: number | null;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));

export function postingAgeDays(postedAt: string | null | undefined, now: Date): number | null {
  if (!postedAt) return null;
  const t = Date.parse(postedAt);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
}

/** Weighted 0–100 score from dimension scores and settings weights. */
export function weightedScore(
  scores: EvaluationOutput["dimension_scores"],
  weights: Settings["weights"],
) {
  let sum = 0;
  let total = 0;
  for (const d of DIMENSIONS) {
    sum += clamp(scores[d]) * weights[d];
    total += weights[d];
  }
  return total > 0 ? Math.round(sum / total) : 0;
}

/**
 * Turns model output into the final verdict (BRD §5.3):
 * APPLY ≥ apply threshold with no gate; MAYBE ≥ maybe threshold; SKIP
 * otherwise or if any gate hits.
 *
 * A deal-breaker gate only counts if it cites a real `deal_*` ID from the
 * profile: the filter must never hide a good role on an ungrounded claim
 * (CLAUDE.md goal). Posting age is checked here, not by the model.
 */
export function scoreEvaluation(
  out: EvaluationOutput,
  parsed: Pick<ParsedJob, "posted_at"> | null,
  settings: Settings,
  profileIds: ReadonlySet<string>,
  now = new Date(),
): ScoredEvaluation {
  const cited = [
    ...out.hard_gates.flatMap((g) => g.evidence_ids),
    ...out.requirements.flatMap((r) => r.evidence_ids),
    ...out.pros.flatMap((p) => p.evidence_ids),
    ...out.cons.flatMap((c) => c.evidence_ids),
  ];
  const unsupportedIds = [...new Set(cited.filter((id) => !profileIds.has(id)))];

  const gatesHit: string[] = [];
  const gatesIgnored: string[] = [];
  for (const g of out.hard_gates) {
    if (g.gate === "deal_breaker") {
      const valid = g.evidence_ids.filter((id) => id.startsWith("deal_") && profileIds.has(id));
      if (valid.length) gatesHit.push(`deal_breaker:${valid.join(",")}`);
      else gatesIgnored.push("deal_breaker (no matching deal-breaker in your profile)");
    } else {
      gatesHit.push(g.gate);
    }
  }

  const age = postingAgeDays(parsed?.posted_at, now);
  if (age !== null && age > settings.gates.maxPostingAgeDays) gatesHit.push("posting_too_old");

  const fitScore = weightedScore(out.dimension_scores, settings.weights);
  const verdict: Verdict = gatesHit.length
    ? "SKIP"
    : fitScore >= settings.thresholds.apply
      ? "APPLY"
      : fitScore >= settings.thresholds.maybe
        ? "MAYBE"
        : "SKIP";

  return { fitScore, verdict, gatesHit, gatesIgnored, unsupportedIds, postingAgeDays: age };
}

export const GATE_LABEL: Record<string, string> = {
  deal_breaker: "Hits a deal-breaker",
  location_not_allowed: "Location not allowed",
  level_below_floor: "Level below your floor",
  agency_no_client: "Agency posting with no named client",
  posting_too_old: "Posting is too old",
};
