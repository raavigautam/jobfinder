import { JOB_EVALUATE_SEND_OPTIONS, QUEUES, type JobEvaluateJob } from "@jobpilot/core";
import { PgBoss } from "pg-boss";

/**
 * Send-only pg-boss client for the web service. The worker owns queue
 * creation, maintenance and scheduling, so those are off here.
 */
let boss: Promise<PgBoss> | undefined;

export function getBoss(): Promise<PgBoss> {
  boss ??= (async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    const b = new PgBoss({
      connectionString,
      application_name: "jobpilot-web",
      supervise: false,
      schedule: false,
      max: 2,
    });
    b.on("error", (err) => console.error("[web] pg-boss error", err));
    await b.start();
    return b;
  })().catch((err) => {
    boss = undefined;
    throw err;
  });
  return boss;
}

export type JobState = "created" | "retry" | "active" | "completed" | "cancelled" | "failed";

export async function getJobState(
  queue: string,
  id: string,
): Promise<{ state: JobState; output: unknown } | null> {
  const b = await getBoss();
  const job = await b.getJobById(queue, id);
  return job ? { state: job.state, output: job.output } : null;
}

/** Queue parse + evaluate for a job (idempotent unless force). */
export async function enqueueEvaluate(userId: string, jobId: string, force = false) {
  const payload: JobEvaluateJob = { userId, jobId, force };
  return (await getBoss()).send(QUEUES.jobEvaluate, payload, JOB_EVALUATE_SEND_OPTIONS);
}
