/**
 * pg-boss worker (Railway service: `worker`). Every agent runs here, so slow
 * model calls survive a closed phone or a web redeploy; web only enqueues.
 */
import { PgBoss } from "pg-boss";
import { handleJobEvaluate } from "@jobpilot/agents/evaluator/job";
import { handleProfileBuild } from "@jobpilot/agents/profile-builder/job";
import { QUEUES } from "@jobpilot/core";
import { createDb } from "@jobpilot/db";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");

  const { db, close } = createDb(connectionString, { max: 5 });
  const boss = new PgBoss({ connectionString, application_name: "jobpilot-worker" });
  boss.on("error", (err) => console.error("[worker] pg-boss error", err));
  await boss.start();

  for (const name of Object.values(QUEUES)) await boss.createQueue(name);

  await boss.work(QUEUES.profileBuild, async ([job]) => {
    if (!job) return;
    console.log(`[worker] ${QUEUES.profileBuild} ${job.id} started`);
    try {
      const res = await handleProfileBuild(db, job.data);
      console.log(`[worker] ${QUEUES.profileBuild} ${job.id} saved draft v${res.version}`);
      return res;
    } catch (err) {
      console.error(`[worker] ${QUEUES.profileBuild} ${job.id} failed`, err);
      throw err;
    }
  });

  // BRD §7: concurrency 3 with retries; each job is one posting.
  await boss.work(QUEUES.jobEvaluate, { localConcurrency: 3 }, async ([job]) => {
    if (!job) return;
    const started = Date.now();
    try {
      const res = await handleJobEvaluate(db, job.data);
      console.log(
        `[worker] ${QUEUES.jobEvaluate} ${job.id} ${res.status}${"verdict" in res ? ` ${res.verdict} ${res.fitScore}` : ` (${res.message})`} in ${Date.now() - started}ms`,
      );
      return res;
    } catch (err) {
      console.error(`[worker] ${QUEUES.jobEvaluate} ${job.id} failed`, err);
      throw err;
    }
  });

  console.log("worker ready");

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] ${signal} received, stopping`);
    await boss.stop({ graceful: true, timeout: 20_000 });
    await close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[worker] failed to start", err);
  process.exit(1);
});
