/**
 * Railway cron service `cron-discover` — `0 14 * * *` UTC (06:00 PST).
 * M0 stub: logs and exits 0. M2 will fetch sources, dedupe, pre-filter and
 * enqueue parse+evaluate jobs. Must stay idempotent and always exit.
 */
console.log(`[discover] stub run at ${new Date().toISOString()} — nothing to do yet (M0)`);
process.exit(0);
