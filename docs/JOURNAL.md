# JobPilot: implementation journal

This is a living record of how the [BRD](BRD.md) is being built: what the system looks like as
built, how it is tested and evaluated, and a dated journal of what happened, what surprised us,
and how we adapted. It is written to be useful both to the next build session and as source
material for a build-in-public write-up.

| File                         | Holds                                                        |
| ---------------------------- | ------------------------------------------------------------ |
| [BRD.md](BRD.md)             | What we intend to build (source of truth for scope)          |
| **JOURNAL.md** (this file)   | What we actually built, why it differs, how we know it works |
| [DECISIONS.md](DECISIONS.md) | One row per decision that changes or refines the BRD         |
| [PROGRESS.md](PROGRESS.md)   | Short status table and log                                   |
| [DEPLOY.md](DEPLOY.md)       | Step-by-step deploy and recovery runbook                     |

**How to keep it current** (per CLAUDE.md). At the end of each task:

- add a journal entry;
- update §2–§4 if the architecture, the evals or the gaps against the BRD changed;
- add a takeaway to §6 for anything non-obvious;
- refresh §7 when a milestone produces a new number, screenshot or story.

---

## 1. Status at a glance

| Milestone (BRD §9)                       | Status                | Verified by                                                              |
| ---------------------------------------- | --------------------- | ------------------------------------------------------------------------ |
| M0 Skeleton and deploy                   | **Done** (2026-12-01) | CI green; `/api/health` → `db: true`; Google sign-in and Android install |
| M1 Profile + Evaluator + manual add      | Next                  | Planned: evaluator eval set (§4.2)                                       |
| M2 Discovery + digest + tracker          | Not started           | Planned: 2 mornings with no duplicates                                   |
| M3 Tailoring, outreach, prep             | Not started           | Planned: 5-role evidence-ID spot check                                   |
| M4 Gmail alerts, search queries, metrics | Not started           | Planned: alert and search roles appear in the digest                     |

**Live:** `https://web-production-0360dbc7.up.railway.app`. It's installed as a PWA on Android.

---

## 2. Architecture as built

### 2.1 System view

```mermaid
flowchart LR
  subgraph Phone["Phone / desktop"]
    PWA["Installed PWA<br/>(manifest + service worker)"]
    SC["iOS Shortcut<br/>(x-share-token)"]
  end

  subgraph Railway["Railway project: jobpilot (us-west2)"]
    WEB["web<br/>Next.js 16 · Auth.js<br/>pre-deploy: migrate + seed"]
    WK["worker<br/>pg-boss consumer"]
    CD["cron-discover<br/>0 14 * * * UTC"]
    CG["cron-digest<br/>0 15 * * * UTC"]
    PG[("Postgres<br/>16 tables + pg-boss schema")]
  end

  G["Google OAuth"]

  PWA -- "HTTPS" --> WEB
  SC -- "POST /api/share-target" --> WEB
  WEB <-- "sign-in" --> G
  WEB --> PG
  WK --> PG
  CD -. "enqueue (M2)" .-> PG
  CG -. "enqueue (M2)" .-> PG
```

Dotted arrows are stubs in M0. From M2 the crons only enqueue work and the worker does it, as in
BRD §6–§7.

### 2.2 Components

| Component             | As built (M0)                                                                                                                | BRD reference |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/web`            | Next.js 16 App Router; mobile-first shell with 5 tabs; `/api/health`, `/api/share-target`, `/api/auth/*`                     | §6, §9        |
| Auth                  | Auth.js v5, Google provider, JWT sessions, allow-list of one email checked at sign-in **and** on every request in `proxy.ts` | §8            |
| PWA                   | `manifest.webmanifest` (standalone, icons, `share_target`), `sw.js` (offline page only), iOS meta tags                       | §6            |
| `packages/db`         | Drizzle schema, committed SQL migrations, `migrate` and `seed` scripts, PGlite test helper                                   | §6            |
| `packages/core`       | Env validation (Zod), allow-list and token checks, URL canonicalisation, `saveSharedJob`                                     | §5.2, §9      |
| `packages/agents`     | Folder stubs for the 7 agents                                                                                                | §7            |
| `packages/sources`    | Stub Greenhouse / Lever / Ashby / Gmail / search / manual sources sharing one `Source` interface                             | §5.2          |
| `workers/queue.ts`    | Starts pg-boss, logs `worker ready`, shuts down gracefully on SIGTERM                                                        | §7            |
| `jobs/*.ts`           | Cron stubs that log and exit 0                                                                                               | §7            |
| `.railway/railway.ts` | Railway Infrastructure as Code for all 5 services, with secrets marked `preserve()`                                          | §6            |

### 2.3 Key request flows

- **Sign-in.**
  1. `proxy.ts` sees no session and redirects to `/signin`.
  2. The server action calls `signIn("google")`. Google returns to `/api/auth/callback/google`.
  3. The `signIn` callback checks that the email is verified and equals `ALLOWED_EMAIL`.
  4. A JWT cookie is set and the user lands on `/inbox`.
  5. `AUTH_URL` pins the public origin (see 2026-12-01 in §5).
- **Share a job.** Android's share sheet (a form POST with the session cookie) or the iOS Shortcut
  (JSON with `x-share-token`) calls `/api/share-target`.
  1. The URL is canonicalised: tracking parameters, fragment and `www.` are dropped.
  2. A `jobs` row is inserted with status `new`, plus a `job_sources` row. This is idempotent on
     (`user_id`, `canonical_url`).
  3. Android gets a 303 redirect to `/jobs?shared=…`; the Shortcut gets JSON 201 (new) or 200
     (duplicate).
- **Deploy.**
  1. A push to `main` triggers Railway to build `web` (Railpack).
  2. Pre-deploy runs `db:migrate && db:seed`, which is idempotent and fails loudly.
  3. Railway's health check calls `/api/health`, and the new deploy goes live.
  4. The worker and crons run TypeScript directly with `tsx`, so they have no build step.

### 2.4 Data model notes

All 15 tables from BRD §6 are built, plus a `users` table. Every table has a non-null `user_id`
foreign key. The deviations, all logged in DECISIONS.md:

- **`users`:** the table every `user_id` points to; seeded from `ALLOWED_EMAIL`.
- **`agent_runs`:** added `model` and `prompt_version`, which CLAUDE.md and §7 require.
- **`job_sources` and `overrides`:** given `id` primary keys.
- **`applications`:** added `recruiter` (§5.5 lists it as a field).
- **`jobs`:**
  - `title`, `company_id` and `jd_text` are nullable until the job is parsed;
  - a unique index on (`user_id`, `canonical_url`);
  - `status` is free text for now.
- **`digests`:** unique on (`user_id`, `date`), so the digest cron is idempotent.
- **Timestamps:** `created_at` on every table and `updated_at` on tables that change.

### 2.5 Where the build differs from the BRD

| BRD said                                  | We did                              | Why                                                          |
| ----------------------------------------- | ----------------------------------- | ------------------------------------------------------------ |
| "Railway config-as-code" (`railway.json`) | `.railway/railway.ts` (Railway IaC) | Railway deprecated `railway.json`; new services can't use it |
| Route list without `prep`                 | Added `/prep`                       | The §6 tab bar includes Prep                                 |
| "Three services: web, worker, two crons"  | Four app services plus Postgres     | Matches the §6 table                                         |
| `middleware.ts` (implied)                 | `proxy.ts`                          | Next.js 16 renamed it                                        |
| No `users` table                          | Added `users`                       | `user_id` needs a referent                                   |
| Settings for weights, models and caps     | Deferred to M1 (`settings` table)   | Nothing reads them until the evaluator exists                |

---

## 3. Stack and versions

| Layer           | Choice                                            | Note                                          |
| --------------- | ------------------------------------------------- | --------------------------------------------- |
| Runtime         | Node 22, pnpm 10 workspaces                       | pg-boss 12 needs Node ≥ 22.12                 |
| Web             | Next.js 16.4 (App Router, Turbopack)              | `proxy.ts`; no `next lint`                    |
| Auth            | Auth.js (next-auth 5 beta)                        | JWT sessions, no database adapter             |
| Database        | Postgres (Railway), Drizzle ORM 0.45, postgres.js | PGlite in tests                               |
| Queue           | pg-boss 12                                        | Postgres-backed, so no Redis                  |
| Language / lint | TypeScript 5.9 strict, ESLint 9, Prettier         | Not TS 7: typescript-eslint supports TS < 6.1 |
| Tests / CI      | Vitest 4, GitHub Actions                          | lint + typecheck + test on every push and PR  |
| Hosting         | Railway (Railpack builder), us-west2              | 5 services                                    |

---

## 4. Quality and evals

### 4.1 What runs today

**Automated checks.** CI runs lint, typecheck and test on every push and PR. The 38 tests:

| Area             | File                                | Tests | What it proves                                                                                                                           |
| ---------------- | ----------------------------------- | ----: | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Database         | `packages/db/src/db.test.ts`        |     6 | Migrations create every §6 table plus `users`; all have non-null `user_id`; seed is idempotent; health ping handles a down or hanging DB |
| Share-target API | `apps/web/lib/share-target.test.ts` |     8 | 401 without auth; wrong or unset token rejected; Android 303; iOS 201/200; empty share 400                                               |
| Share saving     | `packages/core/src/share.test.ts`   |     5 | Saves URL or text with status `new`; idempotent on canonical URL; empty share rejected                                                   |
| URLs             | `packages/core/src/url.test.ts`     |     5 | Canonicalisation (tracking params, `www.`, fragment) and extracting a URL from shared text                                               |
| Auth helpers     | `packages/core/src/auth.test.ts`    |     4 | Allow-list fails closed; token comparison is constant-time and exact                                                                     |
| Env              | `packages/core/src/env.test.ts`     |     2 | Every bad or missing variable is named                                                                                                   |
| PWA and routes   | `apps/web/pwa.test.ts`              |     5 | Manifest is installable and has a share target; the proxy matcher protects pages and APIs and leaves health, auth and assets public      |
| Crons            | `jobs/jobs.test.ts`                 |     2 | Both stubs log and exit 0                                                                                                                |
| Infrastructure   | `.railway/compile.test.ts`          |     1 | The IaC file defines the 5 services with the right schedules and web settings                                                            |

**Deploy smoke checks.** These are run by hand or through the Railway connector after any deploy
or infrastructure change:

1. Pre-deploy logs show `[db:migrate] migrations applied` and `[db:seed] user ready`.
2. `/api/health` returns `{"ok":true,"db":true}`.
3. The worker log shows `worker ready`. A manual cron run logs its stub line and exits 0.
4. Sign-in works and lands on Inbox. Signing in with a different account is refused.
5. All five tabs render on a phone (375 px) with no horizontal scroll.

### 4.2 Planned evals (from the BRD)

| Eval                     | BRD source            | Metric and threshold                                                                                     | How it will be measured                                                                        | Milestone |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------- |
| **Evaluator agreement**  | §9 M1, §9 acceptance  | ≥ 8/10 hand-picked JDs at M1; **≥ 16/20** labelled JDs for v1                                            | `evals/fixtures/*.json` (JD + my verdict); `pnpm eval` prints agreement and a confusion matrix | M1        |
| Hard gates               | §5.3                  | 100% of gate cases forced to SKIP (deal-breaker, location, level, agency, age > 45 days)                 | Fixtures with one gate each; unit tests on server-side scoring                                 | M1        |
| Score determinism        | §7                    | The server computes the score from `dimension_scores` and the weights; same input gives the same verdict | Unit tests in `packages/core` scoring                                                          | M1        |
| Verdict latency          | §8, §9                | Paste or share → verdict **< 40 s** (p90)                                                                | `agent_runs.latency_ms` plus a timer on the client                                             | M1        |
| Grounding (no invention) | §7, §9 M3, acceptance | Every claim cites a profile item ID; **0 unsupported** claims in a 5-role (M3) / 10-role (v1) spot check | Schema requires `evidence_ids`; validator flags any claim without an ID                        | M1–M3     |
| Override rate            | §1 metrics, §5.3      | ≥ 80% of verdicts kept unchanged                                                                         | `overrides` ÷ `evaluations` on the metrics page                                                | M2–M4     |
| Digest correctness       | §9 M2, acceptance     | Arrives by 07:15 PT, **no duplicate roles**, on 5 straight weekdays                                      | Unique `digests` per day; dedupe-hash tests; daily log check                                   | M2        |
| Cron idempotency         | §8                    | Re-running a day creates no duplicates                                                                   | Run `discover` twice in a test; compare row counts                                             | M2        |
| Cost                     | §8, acceptance        | < $100 per month; daily cap (default $10) pauses the queue                                               | `agent_runs.cost_usd` totals on the settings page                                              | M2–M4     |
| Safety                   | §8, acceptance        | Nothing can send, submit or post for the user                                                            | Code review checklist; no send or submit integrations exist                                    | Always    |

The eval set will grow from real use: every JD I evaluate and every override I make can become a
labelled fixture.

---

## 5. Journal

Newest first. Each entry covers what we set out to do, what happened, how we adapted, and the
takeaways.

### 2026-12-01: deploy to Railway, first sign-in, installed on phone

**Goal:** get M0 live on Railway and pass the BRD check of "log in from your phone and Add to Home
Screen".

**What happened and how we adapted:**

1. **The database was created in Amsterdam.** Railway's default region was `ams`. We moved
   everything to `us-west2` while the database was still empty. During the move the worker's
   connections timed out and the first migration failed. The worker's "always restart" policy
   brought it back without help.
2. **We proved the build on the PR branch first.** The services were pointed at the PR branch,
   which showed that Railpack could build the monorepo and that migrations ran against Railway's
   Postgres. Only then did we switch them to `main` and merge.
3. **"SUCCESS" was misleading.** The worker and cron services build with only an `echo`, so they
   reported success even on a `main` branch that didn't contain the code yet. We now check
   behaviour (`worker ready`, cron output), not status.
4. **Railway's Raw Editor wiped the variables.** Pasting five secrets replaced the whole list and
   removed `DATABASE_URL`, `AUTH_TRUST_HOST` and `PORT`. The deploy failed with
   `DATABASE_URL is not set`. We restored them and added a warning to DEPLOY.md.
5. **Sign-in went to `localhost:8080`.** Google returned `redirect_uri_mismatch`, which the UI
   showed only as `error=Configuration`. Inside the container, Auth.js inferred its own origin as
   `http://localhost:8080`. **Fix:** set `AUTH_URL` to the public URL. The local version of the
   same bug had been fixed in `proxy.ts` the day before.
6. **Google Cloud setup.** We created a dedicated `JobPilot` project instead of reusing an
   existing one, because a project has a single OAuth consent screen. Two identical OAuth clients
   were created by accident; we kept one.
7. **Secrets never went through the chat.** You generated them with
   `openssl rand -base64 33` and pasted them into Railway yourself. The agent only checked that
   the variable names were present.
8. **Android install.** Chrome's menu item is called **Install and create shortcut**. Once
   installed, the app opens full screen and appears in the Share menu. We then swapped the
   paper-plane icon for a JP monogram. Installed copies take about a day to refresh their icon, or
   refresh immediately on reinstall.

**Result:** M0 accepted. Health shows `db: true`, sign-in works on desktop and phone, and the PWA
is installed.

### 2026-11-30: spec review, plan, M0 build

**Goal:** turn the BRD into a deployable skeleton without starting M1.

**What happened and how we adapted:**

1. **The plan came first.** CLAUDE.md requires a plan and approval before coding. The plan
   surfaced seven gaps in the spec:
   - the docs lived at the wrong path;
   - Prep was missing from the route list;
   - the service count didn't add up;
   - there was nowhere to store settings;
   - the health-check behaviour was unclear;
   - the cron times ignored daylight saving;
   - it wasn't clear who would set up Railway.

   Each one was resolved and logged.

2. **Railway's config format had been deprecated.** Railway's docs site was blocked from the build
   sandbox, so the new IaC API was read from the type definitions in the `railway` npm package.
3. **The newest tools didn't fit together.** TypeScript 7 is out but typescript-eslint supports up
   to 6.0, so we pinned 5.9. Next.js 16 renamed middleware to `proxy.ts`.
4. **Tests use PGlite**, an in-process Postgres, so CI exercises the real migrations without a
   database service.
5. **Redirect bug found in local testing.** Behind a proxy, `req.nextUrl` reports the server's
   own address. The redirect is now built from `x-forwarded-host`.
6. **Two process slips.** A scripted edit silently missed because Prettier had reformatted the
   file, and one local test hit a stale server. Since then we re-run each check after a fix.

**Result:**

- a monorepo with 16 tables, 38 tests and green CI;
- the 5 tabs checked at 375 px;
- a share target that is idempotent on canonical URL;
- DEPLOY.md written so it can be followed from a phone.

---

## 6. Lessons (running list)

Short takeaways, each linked to the journal entry it came from.

1. **Check that the platform features the spec names still exist** before building on them. When
   the docs are unreachable, the package's own types are a reliable source. _(11-30)_
2. **Choose versions by peer-dependency ranges**, not by taking whatever is newest. _(11-30)_
3. **Behind any proxy, set the public URL explicitly** (`AUTH_URL`); never trust what the server
   infers about its own address. _(11-30, 12-01)_
4. **Friendly error pages hide root causes.** Go straight to the server logs. _(12-01)_
5. **A "paste all" editor is a replace operation.** Re-check variable names after every
   change. _(12-01)_
6. **Set the region on day one**; moving later costs downtime. _(12-01)_
7. **Verify behaviour, not status badges.** _(12-01)_
8. **Fail fast with a message that names the cause.** It makes deploys debuggable from logs
   alone. _(12-01)_
9. **Prove the build on the real target from a branch** before pointing production at
   it. _(12-01)_
10. **Use one cloud project per app**, so the consent screens, credentials and quotas stay
    separate. _(12-01)_
11. **An AI agent can run a deploy end to end without ever seeing a secret.** _(12-01)_
12. **A PWA was enough of an app for one user**: no store, no review, one codebase. _(12-01)_
13. **Plan first.** Ambiguities are cheapest to fix before any code exists. _(11-30)_
14. **Re-run the check after every fix**, and confirm you're testing the build you think you
    are. _(11-30)_
15. **In-process Postgres (PGlite) makes migration tests free in CI.** _(11-30)_

---

## 7. Build-in-public material

The inspiration is a LinkedIn post about using Claude to rule roles **out**: applications fell
from 222 to 29 and the app-to-interview rate rose from 8% to 21%. JobPilot turns that workflow into
a product (BRD §2).

### Story beats so far

- **Spec before code.** A BRD, then a CLAUDE.md that makes the agent plan, ask and log decisions
  before writing code.
- **Two days from spec to an app on the phone.** Day 1: skeleton, 16 tables, 38 tests, CI. Day 2:
  the agent set up 5 Railway services through its Railway connector; sign-in and install on the
  phone.
- **The hard part was integration, not code.** A deprecated config format, a proxy hiding the
  public URL, a dashboard editor that wiped variables, a database in the wrong region.
- **Guardrails as features.** It never submits applications or sends messages for you, never
  invents experience, never scrapes LinkedIn, and secrets never pass through the AI.

### Numbers to track

| Metric                                   | Value                        |
| ---------------------------------------- | ---------------------------- |
| Days from spec to a live app on phone    | 2 (30 Nov → 1 Dec 2026)      |
| Railway services                         | 5 (web, worker, 2 crons, DB) |
| Tests at M0                              | 38                           |
| Monthly cost                             | _TBD after week 1_           |
| Roles evaluated / APPLY / applied        | _from M1–M2_                 |
| Evaluator agreement with my own verdicts | _M1 eval set; target ≥ 80%_  |
| Interviews / offer                       | _the real goal_              |

### Screenshots

- [x] Phone home screen with the JobPilot icon
- [x] The Inbox with the five-tab bar on the phone
- [x] `/api/health` → `{"ok":true,"db":true}`
- [ ] The Railway project canvas showing all 5 services
- [ ] The first APPLY / MAYBE / SKIP verdict card (M1)
- [ ] The eval run output (`pnpm eval`) (M1)
- [ ] The first morning digest email (M2)

### Possible hooks

- "I let an AI agent build and deploy my job-search app. The code was the easy part."
- "Five things that broke between 'tests pass' and 'it works on my phone'."
- "The best AI job-search feature is the one that tells you **not** to apply."
