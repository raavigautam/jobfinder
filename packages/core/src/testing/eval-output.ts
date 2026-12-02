import type { EvaluationOutput } from "../evaluation";

/** A valid evaluator output with every dimension scored `score`. */
export function evalOutput(over: Partial<EvaluationOutput> = {}, score = 80): EvaluationOutput {
  return {
    track: "ai_pm",
    confidence: "high",
    hard_gates: [],
    requirements: [
      { requirement: "5+ years PM", match: "strong", evidence_ids: ["role_01"], note: "" },
    ],
    gaps: [],
    pros: [{ text: "Shipped LLM product", evidence_ids: ["star_01"] }],
    cons: [],
    red_flags: [],
    dimension_scores: {
      requirements: score,
      track_fit: score,
      level: score,
      location: score,
      company: score,
      comp: score,
    },
    one_line_why: "Strong fit",
    recommended_cv_variant: "ai_pm",
    ...over,
  };
}
