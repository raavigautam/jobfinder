import { eq } from "drizzle-orm";
import { evaluations, getDb, overrides } from "@jobpilot/db";
import { enqueueEvaluate } from "@/lib/queue";
import { backTo, currentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

/**
 * Re-run the evaluator on every job you've labelled: the in-app eval run.
 * Agreement on the Settings page then reflects the current prompt, model
 * and profile.
 */
export async function POST() {
  const userId = await currentUserId();
  const rows = await getDb()
    .selectDistinct({ jobId: evaluations.jobId })
    .from(overrides)
    .innerJoin(evaluations, eq(evaluations.id, overrides.evaluationId))
    .where(eq(overrides.userId, userId));
  for (const r of rows) await enqueueEvaluate(userId, r.jobId, true);
  return backTo("/settings", { rerun: String(rows.length) });
}
