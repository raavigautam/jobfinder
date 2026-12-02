# Progress

Claude Code updates this file at the end of every task.

## Current milestone

M1 — Profile + Evaluator + manual add + discovery (see docs/BRD.md §9). M1a and M1b built; M1c (discover) next.

## Status

| Milestone                                       | Status            | Notes                                                                  |
| ----------------------------------------------- | ----------------- | ---------------------------------------------------------------------- |
| M0 Skeleton + deploy                            | Done (2026-12-01) | Live on Railway; phone sign-in and install verified                    |
| M1 Profile + Evaluator + manual add + discovery | In progress       | M1a profile done (v1 approved); M1b evaluator built; M1c discover next |
| M2 Discovery + digest + tracker                 | Not started       |                                                                        |
| M3 Tailoring, outreach, prep                    | Not started       |                                                                        |
| M4 Gmail alerts, search queries, metrics        | Not started       |                                                                        |

## Log

<!-- Newest first: YYYY-MM-DD — what changed — what's next -->

- 2026-12-02 — **LinkedIn without copy-paste.**
  - LinkedIn guardrail removed by user decision. Shared LinkedIn jobs are read from LinkedIn's
    public page; if blocked, from the same role on the company's ATS; then screenshots.
  - Job screenshots can be shared or uploaded, and the new transcriber agent reads them.
  - Migration 0003 adds `job_files`. 115 tests.
  - **Next:** share a LinkedIn job from your phone to see whether LinkedIn serves Railway; then
    M1c.

- 2026-12-02 — **M1b built: evaluator.**
  - Parser (Haiku 5.5) and evaluator (Sonnet 5.5, profile as cached prefix) run as `job.evaluate`
    in the worker, with server-side scoring and gates.
  - Role card with Your verdict; the Jobs list and add form; share → evaluate.
  - Settings & usage: spend and evaluator agreement. Edit profile. `pnpm eval`.
  - Migration 0002 adds `jobs.error`. 102 tests.
  - **Next:** label roles to reach 8/10 agreement, then M1c (pull jobs daily).

- 2026-12-01 — **Fix: profile review lost typed answers.**
  - The first real draft (v1) built in about 3 minutes.
  - The review form now autosaves on the device.
  - Approve is blocked until every section is ticked, Update draft won't submit an empty form,
    and approving with unsent answers asks first.
  - **Next:** finish and approve your profile, then M1b.

- 2026-12-01 — **LinkedIn screenshots as a profile source** (up to 10 images), and any mix of CV,
  LinkedIn PDF and screenshots can start a profile.
  - The runtime now falls back to `json_prompt` automatically on "grammar too large".
  - 78 tests pass.
  - **Next:** build your real profile, then M1b.

- 2026-12-01 — **Fix: first live profile build failed (schema too large for structured outputs).**
  - The runtime gained a `json_prompt` output mode, which the Profile Builder now uses.
  - Tests added for both modes and for the retry that carries the validation errors.
  - **Next:** re-upload your CV on the live app.

- 2026-12-01 — **M1a built: settings + profile.**
  - Migration 0001 adds the `settings` table, profile draft/approved status and CV file storage,
    plus the columns M1b and M1c need.
  - `packages/agents` runtime: models and effort from settings, structured output with Zod and
    one retry, refusal fallback, daily cost cap, and `agent_runs` logging.
  - Profile Builder (Opus 5.5) runs as a `profile.build` job in the worker.
  - Profile tab: CV and LinkedIn upload, a section-by-section draft review with corrections and
    questions, approval, and version history.
  - 66 tests pass; tested end to end in a browser at 375 px against a local Postgres and worker.
  - **Next:** set `ANTHROPIC_API_KEY` on Railway, build your real profile, then M1b.

- 2026-12-01 — **`docs/LESSONS.md` is now `docs/JOURNAL.md`.**
  - It is now a BRD implementation journal covering:
    - the as-built architecture (with a diagram) and deviations from the BRD;
    - the 38 tests by area and the planned evals with their BRD thresholds;
    - dated journal entries and the lessons list;
    - build-in-public material.
  - CLAUDE.md updated to match.
  - **Next:** M1 plan.

- 2026-12-01 — **Docs and icon.**
  - New app icon: a JP monogram (#2).
  - Added `docs/LESSONS.md` with 15 lessons from M0 and a LinkedIn post-material section.
  - CLAUDE.md now requires updating LESSONS.md after each task.
  - **Next:** M1 plan.

- 2026-12-01 — **M0 done.**
  - Android phone: signed in with Google, installed via Chrome "Install and create shortcut", and
    the app opens standalone with the five tabs.
  - All M0 acceptance criteria are met.
  - **Next:** M1, starting with a plan for approval per CLAUDE.md.

- 2026-12-01 — **Deployed and verified on Railway.**
  - The secrets and Google OAuth client are set. `web` is live at
    `https://web-production-0360dbc7.up.railway.app`.
  - `/api/health` returns `{"ok":true,"db":true}`, and Google sign-in on desktop lands on Inbox.
  - Two fixes were needed:
    - Restored `DATABASE_URL`, `AUTH_TRUST_HOST` and `PORT` after Railway's Raw Editor replaced
      the variable list.
    - Added `AUTH_URL` (Auth.js saw the internal `localhost:8080`, which caused
      `redirect_uri_mismatch`).
  - **Remaining for M0:** phone sign-in and Add to Home Screen.

- 2026-12-01 — **Railway project `jobpilot` created** via the Railway connector.
  - Services: Postgres, web, worker, cron-discover, cron-digest, all in us-west2.
  - Web domain: `web-production-0360dbc7.up.railway.app`.
  - Verified from the PR branch:
    - web builds, and `db:migrate` applied the schema to Railway Postgres
    - the worker logs `worker ready`
    - a manual run of cron-digest logged its stub line
  - The web deploy then stops at `db:seed` (`ALLOWED_EMAIL is not set`), as expected until the
    secrets are added.
  - All services now follow `main`, so merging the M0 PR deploys.
  - **Next:** merge the PR, then do DEPLOY.md steps 4–6 and 8 (secrets, Google OAuth client, web
    variables, phone check).

- 2026-11-30 — **M0 built.**
  - pnpm monorepo (`apps/web`, `packages/{agents,sources,db,core}`, `workers/`, `jobs/`, `evals/`),
    TypeScript strict, ESLint + Prettier, Vitest, GitHub Actions CI (lint + typecheck + test).
  - Next.js 16 app with a mobile-first shell and bottom tabs (Inbox · Jobs · Tracker · Prep ·
    Profile, all placeholders; Jobs lists the last 20 saved jobs). Checked at 375px with no
    horizontal scroll.
  - Auth.js Google sign-in limited to `ALLOWED_EMAIL`; `proxy.ts` protects everything except
    `/api/health`, `/signin`, `/api/auth/*` and PWA assets.
  - PWA: manifest (standalone, icons, share_target → `/api/share-target`), service worker with an
    offline page, iOS home-screen metadata.
  - `/api/share-target` accepts a session or the `x-share-token` header and saves the URL/text as a
    `jobs` row with status `new` (idempotent on canonical URL) plus a `job_sources` row.
  - `/api/health` → `{ ok, db }`.
  - Drizzle schema for every BRD §6 table plus `users`, with the first migration committed;
    `db:migrate` and `db:seed` scripts.
  - pg-boss worker stub ("worker ready"); `cron-discover` and `cron-digest` stubs that log and
    exit 0.
  - Railway IaC in `.railway/railway.ts`, `.env.example`, `docs/DEPLOY.md`.
  - Tests (38) cover migrations against PGlite, the allow-list, share-target auth and idempotency,
    URL canonicalisation, the env schema, the manifest, the proxy matcher, the cron stubs and the
    Railway config. Also checked by hand against a local Postgres: build, migrate, seed, worker,
    crons, sign-in redirects and the share flows.
  - **Next:** follow docs/DEPLOY.md and confirm `/api/health` shows `db: true`, phone sign-in and
    Add to Home Screen. Then M1: Profile Builder, evaluator agent, manual add → verdict card, and
    the `settings` table for weights, thresholds, models and cost caps.
