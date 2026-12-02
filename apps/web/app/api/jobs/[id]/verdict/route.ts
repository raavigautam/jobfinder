import { latestEvaluation, recordVerdict, VERDICTS, type Verdict } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/** Your verdict on a role. Every label is stored; disagreements calibrate the evaluator. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const form = await req.formData();
  const verdict = String(form.get("verdict") ?? "") as Verdict;
  if (!VERDICTS.includes(verdict))
    return backTo(`/jobs/${id}`, { error: "Pick APPLY, MAYBE or SKIP" });
  const userId = await currentUserId();
  const db = getDb();
  const evaluation = await latestEvaluation(db, userId, id);
  if (!evaluation) return backTo(`/jobs/${id}`, { error: "Wait for the evaluation first" });
  await recordVerdict(db, userId, evaluation.id, verdict, String(form.get("reason") ?? ""));
  return backTo(`/jobs/${id}`, { saved: verdict });
}
