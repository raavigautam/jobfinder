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

| Milestone (BRD §9)                              | Status                                          | Verified by                                                              |
| ----------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------ |
| M0 Skeleton and deploy                          | **Done** (2026-12-01)                           | CI green; `/api/health` → `db: true`; Google sign-in and Android install |
| M1 Profile + Evaluator + manual add + discovery | **In progress**: M1a (settings + profile) built | M1a: end-to-end browser test locally; M1b: eval set (§4.2)               |
| M2 Discovery + digest + tracker                 | Not started                                     | Planned: 2 mornings with no duplicates                                   |
| M3 Tailoring, outreach, prep                    | Not started                                     | Planned: 5-role evidence-ID spot check                                   |
| M4 Gmail alerts, search queries, metrics        | Not started                                     | Planned: alert and search roles appear in the digest                     |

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
    WK["worker<br/>pg-boss consumer<br/>runs every agent"]
    CD["cron-discover<br/>0 14 * * * UTC"]
    CG["cron-digest<br/>0 15 * * * UTC"]
    PG[("Postgres<br/>17 tables + pg-boss schema")]
  end

  G["Google OAuth"]
  C["Claude API"]

  PWA -- "HTTPS" --> WEB
  SC -- "POST /api/share-target" --> WEB
  WEB <-- "sign-in" --> G
  WEB --> PG
  WK --> PG
  WEB -- "enqueue profile.build" --> PG
  WK -- "agents" --> C
  CD -. "enqueue (M2)" .-> PG
  CG -. "enqueue (M2)" .-> PG
```

Dotted arrows are still stubs. In M1c the discover cron starts enqueuing work for the worker,
as in BRD §6–§7. Since M1a, **every agent runs in the worker**: `web` only enqueues a pg-boss job
and polls its state.

### 2.2 Components

| Component             | As built (M0)                                                                                                                                                                                                                                             | BRD reference |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `apps/web`            | Next.js 16 App Router; mobile-first shell with 5 tabs; `/api/health`, `/api/share-target`, `/api/auth/*`                                                                                                                                                  | §6, §9        |
| Auth                  | Auth.js v5, Google provider, JWT sessions, allow-list of one email checked at sign-in **and** on every request in `proxy.ts`                                                                                                                              | §8            |
| PWA                   | `manifest.webmanifest` (standalone, icons, `share_target`), `sw.js` (offline page only), iOS meta tags                                                                                                                                                    | §6            |
| `packages/db`         | Drizzle schema, committed SQL migrations, `migrate` and `seed` scripts, PGlite test helper                                                                                                                                                                | §6            |
| `packages/core`       | Env validation (Zod), allow-list and token checks, URL canonicalisation, `saveSharedJob`                                                                                                                                                                  | §5.2, §9      |
| `packages/agents`     | `src/runtime.ts` (shared runner: settings-driven model and effort, structured output, Zod validation with one retry, refusal fallback, daily cost cap, `agent_runs` logging); `profile-builder/` (prompt, schema, run, queue job). Other agents are stubs | §7            |
| `packages/sources`    | Stub Greenhouse / Lever / Ashby / Gmail / search / manual sources sharing one `Source` interface                                                                                                                                                          | §5.2          |
| `workers/queue.ts`    | Creates the queues and runs `profile.build` jobs; logs `worker ready`; shuts down gracefully on SIGTERM                                                                                                                                                   | §7            |
| `jobs/*.ts`           | Cron stubs that log and exit 0                                                                                                                                                                                                                            | §7            |
| `.railway/railway.ts` | Railway Infrastructure as Code for all 5 services, with secrets marked `preserve()`                                                                                                                                                                       | §6            |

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
- **Build the profile (M1a).**
  1. The Profile tab uploads a CV (plus an optional LinkedIn PDF) to `/api/profile/cv`.
  2. Text is extracted (unpdf for PDF, mammoth for DOCX); the file and text go into
     `cv_versions`.
  3. A `profile.build` job is enqueued, and the page polls the job state, auto-refreshing every
     5 s.
  4. The worker runs the Profile Builder (Opus 5.5, structured output) and saves the result as a
     **draft** version with questions.
  5. You tick each section, answer questions or correct sections, and **Update draft**, which
     queues a revision based on that draft.
  6. **Approve** needs every section ticked. It marks the version approved, which makes it the
     active profile, and mirrors STAR stories into `star_stories`.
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
- **Added in migration 0001 (M1):**
  - a `settings` table (one JSON row per user, Zod defaults);
  - `profile_versions.status` and `approved_at`;
  - CV file bytes in `cv_versions`;
  - the M1b/M1c columns on `jobs`, `companies`, `evaluations` and `agent_runs`.

### 2.5 Where the build differs from the BRD

| BRD said                                  | We did                                      | Why                                                          |
| ----------------------------------------- | ------------------------------------------- | ------------------------------------------------------------ |
| "Railway config-as-code" (`railway.json`) | `.railway/railway.ts` (Railway IaC)         | Railway deprecated `railway.json`; new services can't use it |
| Route list without `prep`                 | Added `/prep`                               | The §6 tab bar includes Prep                                 |
| "Three services: web, worker, two crons"  | Four app services plus Postgres             | Matches the §6 table                                         |
| `middleware.ts` (implied)                 | `proxy.ts`                                  | Next.js 16 renamed it                                        |
| No `users` table                          | Added `users`                               | `user_id` needs a referent                                   |
| Settings for weights, models and caps     | `settings` table (M1a)                      | CLAUDE.md requires settings, not constants                   |
| Forced `submit_*` tool for agent output   | Structured outputs (`output_config.format`) | Current Sonnet and Opus models reject forced `tool_choice`   |
| Profile Builder as a chat-style API route | Queue job run by the worker                 | Opus calls take minutes; jobs survive a locked phone         |
| Discovery in M2, search in M4             | Both moved into M1 (M1c)                    | Your request: pull jobs automatically, sooner                |
| Search API to be chosen                   | Claude web search tool                      | No extra provider; domain allow-list                         |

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

**Automated checks.** CI runs lint, typecheck and test on every push and PR. There are 66
tests. The model is always a fake client in tests, so CI never calls or pays for the API.

| Area             | File                                        | Tests | What it proves                                                                                                                                                     |
| ---------------- | ------------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Database         | `packages/db/src/db.test.ts`                |     6 | Migrations create every §6 table plus `users`; all have non-null `user_id`; seed is idempotent; health ping handles a down or hanging DB                           |
| Share-target API | `apps/web/lib/share-target.test.ts`         |     8 | 401 without auth; wrong or unset token rejected; Android 303; iOS 201/200; empty share 400                                                                         |
| Share saving     | `packages/core/src/share.test.ts`           |     5 | Saves URL or text with status `new`; idempotent on canonical URL; empty share rejected                                                                             |
| URLs             | `packages/core/src/url.test.ts`             |     5 | Canonicalisation (tracking params, `www.`, fragment) and extracting a URL from shared text                                                                         |
| Auth helpers     | `packages/core/src/auth.test.ts`            |     4 | Allow-list fails closed; token comparison is constant-time and exact                                                                                               |
| Env              | `packages/core/src/env.test.ts`             |     2 | Every bad or missing variable is named                                                                                                                             |
| PWA and routes   | `apps/web/pwa.test.ts`                      |     5 | Manifest is installable and has a share target; the proxy matcher protects pages and APIs and leaves health, auth and assets public                                |
| Crons            | `jobs/jobs.test.ts`                         |     2 | Both stubs log and exit 0                                                                                                                                          |
| Infrastructure   | `.railway/compile.test.ts`                  |     1 | The IaC file defines the 5 services with the right schedules and web settings                                                                                      |
| Settings         | `packages/core/src/settings.test.ts`        |     6 | BRD defaults; stored overrides; bad values rejected; cost maths from the price table; save/load                                                                    |
| CV extraction    | `packages/core/src/cv.test.ts`              |     4 | Real PDF and DOCX files are read; wrong type, empty or scanned files are rejected with a clear message                                                             |
| Profile          | `packages/core/src/profile.test.ts`         |     3 | Schema; every citable ID collected; duplicate IDs found; deterministic markdown with `[id]` tags                                                                   |
| Profile store    | `packages/core/src/profile-store.test.ts`   |     4 | Versions numbered; no active profile until approved; approval needs every section; STAR stories mirrored, idempotently                                             |
| Agent runtime    | `packages/agents/src/runtime.test.ts`       |     6 | Model from settings; tokens, cost and prompt version logged; one retry on bad output; refusal surfaced; cost cap blocks the call; no fallback params sent to Haiku |
| Profile Builder  | `packages/agents/profile-builder/*.test.ts` |     5 | Uses the Opus model from settings; rejects duplicate IDs; revisions send the previous draft, answers and corrections; the queue job saves v1, then v2 based on v1  |

**Deploy smoke checks.** These are run by hand or through the Railway connector after any deploy
or infrastructure change:

1. Pre-deploy logs show `[db:migrate] migrations applied` and `[db:seed] user ready`.
2. `/api/health` returns `{"ok":true,"db":true}`.
3. The worker log shows `worker ready`. A manual cron run logs its stub line and exits 0.
4. Sign-in works and lands on Inbox. Signing in with a different account is refused.
5. All five tabs render on a phone (375 px) with no horizontal scroll.

### 4.2 Planned evals (from the BRD)

| Eval                     | BRD source            | Metric and threshold                                                                                     | How it will be measured                                                                                                                                                                                                                                | Milestone |
| ------------------------ | --------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| **Evaluator agreement**  | §9 M1, §9 acceptance  | ≥ 8/10 hand-picked JDs at M1; **≥ 16/20** labelled JDs for v1                                            | **Built (M1b):** your verdicts on role cards are the eval set; Settings → Evaluator agreement shows agreement, a confusion matrix and the disagreements; _Re-run evaluator on labelled roles_ re-scores them. `pnpm eval` adds `evals/fixtures/*.json` | M1        |
| Hard gates               | §5.3                  | 100% of gate cases forced to SKIP (deal-breaker, location, level, agency, age > 45 days)                 | Fixtures with one gate each; unit tests on server-side scoring                                                                                                                                                                                         | M1        |
| Score determinism        | §7                    | The server computes the score from `dimension_scores` and the weights; same input gives the same verdict | Unit tests in `packages/core` scoring                                                                                                                                                                                                                  | M1        |
| Verdict latency          | §8, §9                | Paste or share → verdict **< 40 s** (p90)                                                                | `agent_runs.latency_ms` plus a timer on the client                                                                                                                                                                                                     | M1        |
| Grounding (no invention) | §7, §9 M3, acceptance | Every claim cites a profile item ID; **0 unsupported** claims in a 5-role (M3) / 10-role (v1) spot check | Schema requires `evidence_ids`; validator flags any claim without an ID                                                                                                                                                                                | M1–M3     |
| Override rate            | §1 metrics, §5.3      | ≥ 80% of verdicts kept unchanged                                                                         | `overrides` ÷ `evaluations` on the metrics page                                                                                                                                                                                                        | M2–M4     |
| Digest correctness       | §9 M2, acceptance     | Arrives by 07:15 PT, **no duplicate roles**, on 5 straight weekdays                                      | Unique `digests` per day; dedupe-hash tests; daily log check                                                                                                                                                                                           | M2        |
| Cron idempotency         | §8                    | Re-running a day creates no duplicates                                                                   | Run `discover` twice in a test; compare row counts                                                                                                                                                                                                     | M2        |
| Cost                     | §8, acceptance        | < $100 per month; daily cap (default $10) pauses the queue                                               | `agent_runs.cost_usd` totals on the settings page                                                                                                                                                                                                      | M2–M4     |
| Safety                   | §8, acceptance        | Nothing can send, submit or post for the user                                                            | Code review checklist; no send or submit integrations exist                                                                                                                                                                                            | Always    |

The eval set will grow from real use: every JD I evaluate and every override I make can become a
labelled fixture.

---

## 5. Journal

Newest first. Each entry covers what we set out to do, what happened, how we adapted, and the
takeaways.

### 2026-12-02: LinkedIn without copy-paste

**What happened:** you pointed out that LinkedIn is where most roles are, and that pasting every
job doesn't scale. You chose to remove the LinkedIn guardrail from CLAUDE.md.

**How we adapted (and what we didn't do):**

- **Built:** for a job you share, the app reads LinkedIn's **public, logged-out** job page. That
  is one request, with no login, no cookies, no search and no crawling.
- **Deliberately not built:** signed-in scraping or a "LinkedIn MCP". Community LinkedIn MCPs
  drive a browser signed in as you, and LinkedIn restricts accounts it catches doing that. This is
  the account you're job hunting with, so that stays a separate decision. LinkedIn has no public
  job-search API (its job APIs are for approved partners only).
- **Fallback chain:**
  1. LinkedIn's public page.
  2. If LinkedIn refuses (likely from server IPs), the same role on the company's Greenhouse,
     Lever or Ashby board. The company and title come from LinkedIn's share caption ("Check out
     this job at Acme: Senior PM"), the board name is guessed from the company and the title is
     fuzzy-matched. The apply link then goes to the company directly.
  3. Ask for screenshots.
- **Screenshots:** share images straight to JobPilot, or upload them on the Jobs tab or the card.
  A new **transcriber** agent (Haiku 5.5, vision) turns them into posting text, then parse and
  evaluate run as usual.
- Share captions next to a link are no longer mistaken for the job description.
- The card shows where its text came from, e.g. "Read from LinkedIn's public job page".

**Tested:**

- 115 tests: link parsing, caption parsing, the public-page parser, refusals, the board match,
  each fallback branch and transcription.
- A browser pass in which the sandbox blocks linkedin.com, so the refusal path ran for real: the
  title came from the caption, the board lookup came up empty, and the card asked for
  screenshots with an upload field.
- **Not tested from here:** whether LinkedIn serves Railway's IP. Your first share will tell us.

### 2026-12-02: M1b built: evaluator, role card, Edit profile, eval in the app

**Goal:** paste or share a role and get an APPLY / MAYBE / SKIP card grounded in your profile.

**Product rethinks before coding:**

- **Edit profile.** An approved profile couldn't be changed: a gap you found in use. _Edit profile_
  copies the active version into a new draft, with no model call and its open questions kept, so
  you can correct sections, answer questions and approve v2.
- **The eval set comes from your labels, not pasted JDs.** Pasting 10 job descriptions from a
  phone is friction. Every card has **Your verdict**. Every label is stored, all labelled roles
  form the eval set, and _Settings → Evaluator agreement_ shows agreement, a confusion matrix and
  each disagreement with its reason. _Re-run evaluator on labelled roles_ is the in-app eval run.
  `pnpm eval` stays for prompt work.

**What we built:**

- **`job.evaluate` worker job** (3 at a time, BRD §7):
  1. Fetch the posting: Greenhouse, Lever and Ashby through their public APIs; other careers
     pages reduced to text; LinkedIn, Indeed and Glassdoor never fetched.
  2. Parse with Haiku 5.5 into `ParsedJob`.
  3. Evaluate with Sonnet 5.5, with the profile as the cached prefix and the last 20
     disagreements as calibration.
  4. **Server-side scoring** with the BRD weights, thresholds and gates.
- **Grounding:** every cited ID is checked against the profile version used. Unknown IDs are
  shown as _unsupported_, and a deal-breaker only counts if it cites a real `deal_*` ID, so the
  filter never hides a good role on an ungrounded claim.
- **Role card:**
  - verdict and score, the one-line why and confidence, and the CV variant to lead with;
  - gates, the score breakdown, requirements (strong / partial / missing, with evidence chips
    such as `star_03 · Assistant launch`), gaps, pros and cons, and red flags;
  - your verdict, the posting text, provenance (model, prompt version, profile version) and
    Re-evaluate.
- **Jobs list:** sorted APPLY → MAYBE → SKIP, with _Paste text_ on roles that need your input,
  and an add form taking a URL or pasted text. Shared roles now open their card and are
  evaluated straight away.
- **Settings & usage:** spend today and this month against the cap, broken down by agent with
  average latency; evaluator agreement; read-only settings.

**Tested:**

- 102 tests. Scoring covers thresholds, gates, ungrounded deal-breakers, posting age and
  unsupported IDs. The pipeline test covers the Greenhouse fetch, the cached prefix,
  calibration, the LinkedIn guard and retries.
- A browser pass at 375 px: list, card, labelling, agreement, Edit profile, and add → queue →
  worker error shown on the card.

### 2026-12-01: first real draft, and typed answers lost on the review form

**What happened:**

- Your first real profile build succeeded: draft v1 in about 3 minutes, with no grammar error.
- While reviewing it you typed long answers, ticked some sections and tapped Approve, and every
  answer vanished.
- **Why:** Approve posted the whole form to the server, the server refused because some sections
  were still unticked, and it redirected back. A redirect reloads the page, and a reload throws
  away whatever was typed in the form. Android killing the app in the background would have lost
  them the same way.

**How we adapted:**

- **Autosave:** every answer, correction and tick is saved to this device as you type, and saved
  straight away when the app goes to the background. It is restored on reload, with a
  "Restored your unsent answers" note.
- **Approve checks before it submits:** the button shows _Approve (3/11)_ until every section is
  ticked. A tap shows how many are left and scrolls to the first unticked section, so nothing is
  posted.
- **Unsent answers:** approving while answers are unsent asks for confirmation first, because
  approval doesn't use them.
- **Update draft won't submit an empty form.**

**Tested** at 375 px:

- tick 3 sections, tap Approve: blocked, answers kept;
- reload: answers and ticks restored;
- tick all, then Approve with unsent answers: the confirmation appears;
- Update draft: answers reach the job.

### 2026-12-01: LinkedIn screenshots as a profile source

**Goal:** you suggested a LinkedIn URL or screenshots as profile sources, since the LinkedIn app
has no PDF export on phones.

**Decision:**

- **URL: no.** The app fetching a LinkedIn page would be scraping, which is a CLAUDE.md guardrail,
  and LinkedIn blocks it anyway.
- **Screenshots: yes.** They are your own data, uploaded by you, the same as a CV. Claude reads
  them as images.

**What we built:**

- Up to 10 screenshots per upload. The type is checked by magic bytes and each file is capped at
  5 MB, the API's image limit.
- Screenshots are stored with the CV, sent to the Profile Builder as image blocks ahead of the
  text, and carried into revisions.
- A profile can now start from any mix of CV, LinkedIn PDF and screenshots.
- The prompt says to record only text it can actually read, to ask when something is cut off,
  and to prefer the CV when the two disagree.

**You also asked:** does the size limit break job descriptions? No. The limit applies to the
output schema, not to input text. Even so, the runtime now catches the "grammar too large" error
and retries in `json_prompt` mode automatically, so no agent can fail this way again.

**Tested:** 78 tests pass. In the browser at 375 px, a screenshots-only upload was stored and
queued, and the worker sent it on to the API.

### 2026-12-01: first live profile build failed — schema too large

**Goal:** build your real profile on the live app.

**What happened:** the upload and the queue worked, but the Claude API rejected the request in
about a second with 400 _"The compiled grammar is too large"_. Structured outputs compile the
output schema into a grammar, and the full career profile (11 nested sections) is over the limit.
The automatic retry failed the same way. No tokens were generated, so the failed attempts cost
nothing, and the uploaded CV stayed saved.

**Why the tests missed it:** the tests use a fake model client, which can't enforce limits that
exist only on the API side.

**How we adapted:**

- The runtime gained a `json_prompt` mode for large schemas. The JSON Schema (about 1.3k tokens)
  goes in the system prompt, Zod validates the reply, and a bad reply is retried once with the
  exact validation errors.
- Small schemas, such as the evaluator in M1b, keep the strict `structured` mode.
- New tests cover both modes and the retry that carries the errors.

### 2026-12-01: M1 plan approved, M1a (settings + profile) built

**Goal:** start M1 with what everything else depends on: settings, and an approved, versioned
profile with citable IDs.

**What happened and how we adapted:**

1. **The plan changed scope at your request.** You asked why jobs couldn't be pulled
   automatically, and whether Claude itself could run the daily search. Discovery (ATS fetchers
   and the daily cron) and Claude web search moved into M1, so M1 now ships as three PRs.
2. **Prices and parameters came from the live docs.** Claude's web search costs $10 per 1,000
   searches, plus result tokens. It filters by `allowed_domains` but has no recency parameter.
   Both facts shaped the M1c design, and both are recorded in the plan and in settings.
3. **The BRD's "forced tool call" no longer works** on current Sonnet and Opus models, which
   reject forced `tool_choice`. Structured outputs give the same schema guarantee, and the BRD §7
   text is updated.
4. **Agents moved to the worker.** An Opus profile draft can take minutes. Running it inside a web
   request would fail whenever the phone locks, so web now enqueues a job and polls it.
5. **Tested end to end locally**, at 375 px against real Postgres, the real worker and a real
   Claude API call made with a deliberately invalid key. The run went upload → extract → queue →
   worker → API (401) → a friendly error in the UI. Review, partial approval (refused), revision
   (queued with answers) and full approval were tested with a seeded draft.
6. **Two UI fixes came out of that test.** A raw API error overflowed the 375 px screen, so it is
   now a plain-language message with details collapsed. The sticky action bar took too much
   space, so its buttons sit side by side.

**Result:** M1a is code-complete with 66 tests passing. It goes live once `ANTHROPIC_API_KEY` is
set on the worker.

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
12. **Put slow model calls behind a queue from day one.** A phone UI can't hold a multi-minute
    request open. _(12-01, M1a)_
13. **Re-check model API assumptions against current docs before writing code.** Forced tool
    choice, thinking controls and server-tool prices had all changed since the spec. _(12-01,
    M1a)_
14. **Test the error path in the real UI, not only in unit tests.** The first real failure
    overflowed the phone screen. _(12-01, M1a)_
15. **A PWA was enough of an app for one user**: no store, no review, one codebase. _(12-01)_
16. **Plan first.** Ambiguities are cheapest to fix before any code exists. _(11-30)_
17. **Re-run the check after every fix**, and confirm you're testing the build you think you
    are. _(11-30)_
18. **In-process Postgres (PGlite) makes migration tests free in CI.** _(11-30)_
19. **Fakes can't catch provider limits.** Unit tests with a fake client passed, but the real API rejected the schema's size. Make the first real call early and cheap, and keep a fallback path. _(12-01, M1a)_
20. **Never let a server round-trip be the only place a long form is checked.** On a phone, validate before submitting and autosave what's typed; a reload or a background kill must not cost the user their writing. _(12-01, M1a)_
21. **Turn the user's natural actions into the eval set.** Labelling roles you're already triaging beats a separate "paste 10 JDs" chore, and the eval set keeps growing. _(12-02, M1b)_
22. **Never lock user data behind approval.** Every approved artefact needs an edit path. _(12-02, M1b)_
23. **Where a role is discovered isn't where it lives.** Most LinkedIn postings mirror the company's own ATS; resolving to the source gets the full JD and a better apply link. _(12-02)_
24. **When the user overrides a guardrail, implement the narrowest version that meets the need** and surface the remaining risk (here: never use their logged-in account without asking). _(12-02)_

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
