/**
 * pg-boss worker (Railway service: `worker`). M0: start the queue, log
 * "worker ready" and stay alive. Agent job handlers arrive in M1/M2.
 */
import { PgBoss } from "pg-boss";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");

  const boss = new PgBoss({ connectionString, application_name: "jobpilot-worker" });
  boss.on("error", (err) => console.error("[worker] pg-boss error", err));
  await boss.start();
  console.log("worker ready");

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] ${signal} received, stopping`);
    await boss.stop({ graceful: true, timeout: 20_000 });
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[worker] failed to start", err);
  process.exit(1);
});
