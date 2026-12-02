# JobPilot — instructions for Claude Code

JobPilot is a single-user, phone-first web app (PWA) that finds PM roles daily, scores them
APPLY / MAYBE / SKIP against a career profile, and helps tailor, track and prep.
The full spec is `docs/BRD.md`. It is the source of truth for scope, schemas and milestones.

## Goal (read first)
- The goal is an accepted offer. There is NO cap on applications or companies.
- The filter removes poor fits; it must never limit good ones.

## Before implementing anything
1. Read the BRD sections relevant to the task (e.g. §5.3 for the evaluator, §6 for data model,
   §7 for agent schemas, §9 for milestones and acceptance criteria).
2. Read `docs/PROGRESS.md` to see what is done and what is next.
3. Write a short plan (files to touch, schema changes, tests) and wait for approval before coding.
4. If the request conflicts with the BRD, say so and ask; do not silently diverge.

## After implementing
- Run lint, typecheck and tests (`pnpm lint && pnpm typecheck && pnpm test`; `pnpm eval` for evaluator changes).
- Update `docs/PROGRESS.md` (milestone, what changed, what's next).
- Record any design decision that changes the BRD in `docs/DECISIONS.md` (date, decision, why),
  and update the matching BRD section.
- Update `docs/JOURNAL.md`, the BRD implementation journal:
  - add a dated entry: what we set out to do, what happened, how we adapted, the result;
  - update the as-built architecture, the evals table and the BRD deviations if they changed;
  - add any non-obvious lesson to the lessons list;
  - refresh the build-in-public numbers and screenshots when a milestone lands.

## Non-negotiable guardrails
- Never build anything that submits applications, sends email/LinkedIn messages, or posts on the user's behalf.
- Agents must never invent experience, metrics or titles; every claim cites a profile item ID.
- No scraping of Indeed or Glassdoor pages. Use public ATS APIs (Greenhouse, Lever, Ashby),
  Gmail alert emails (read-only), search APIs and manual add. LinkedIn is allowed (user decision
  2026-12-02, see docs/DECISIONS.md); today the app only reads LinkedIn's public, logged-out page for
  a job the user shares. Using the user's LinkedIn login or session is a separate decision to ask about first.
- Secrets live in Railway variables only. Never commit `.env` files or keys.
- Model names, rubric weights, thresholds and cost caps are settings, not hard-coded constants.

## Stack and conventions
- Next.js (App Router, TypeScript), Drizzle + Postgres, pg-boss queue, Auth.js (single allow-listed email).
- Deployed on Railway: services `web`, `worker`, `cron-discover`, `cron-digest`, `postgres`.
- Cron schedules are UTC. Cron scripts must exit when done and be idempotent.
- Every agent: `packages/agents/<name>/{prompt.md,schema.ts,run.ts}`; output validated with Zod;
  log model, tokens, cost and prompt version to `agent_runs`.
- Mobile-first UI: test every screen at 375px width.
