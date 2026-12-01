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
