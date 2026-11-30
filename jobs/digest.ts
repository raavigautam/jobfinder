/**
 * Railway cron service `cron-digest` — `0 15 * * *` UTC (07:00 PST).
 * M0 stub: logs and exits 0. M2 will enqueue the digest build + send.
 * Must stay idempotent and always exit.
 */
console.log(`[digest] stub run at ${new Date().toISOString()} — nothing to do yet (M0)`);
process.exit(0);
