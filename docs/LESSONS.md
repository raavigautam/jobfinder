# Lessons learned

A running log of what surprised us, what broke and what we'd do differently while building
JobPilot. It serves two purposes:

1. **Engineering memory.** Read it before similar work so the same trap isn't hit twice.
2. **Raw material for a build-in-public LinkedIn post** (see the end of this file).

Claude Code adds to this file at the end of any task that taught something non-obvious (see
CLAUDE.md). Newest milestone first. Each lesson records **what happened**, **why**, **the fix** and
**the takeaway**.

Related files: decisions are in [DECISIONS.md](DECISIONS.md), the timeline is in
[PROGRESS.md](PROGRESS.md), and deploy steps are in [DEPLOY.md](DEPLOY.md).

---

## M0: Skeleton and deploy (30 Nov – 1 Dec 2026)

### Platform and tooling

**1. Railway's config format was deprecated under us.**

- **What happened:** the plan said "Railway config-as-code" (`railway.json`). Railway now marks
  that format deprecated: new services can't use it, and it stops working on 2027-01-01.
- **Why:** platforms move faster than specs and model training data.
- **Fix:** switched to Railway's Infrastructure-as-Code file `.railway/railway.ts`. Railway's docs
  site was blocked from the build sandbox, so the API was read from the type definitions in the
  `railway` npm package itself.
- **Takeaway:** check that the platform feature a spec names still exists before building on it.
  When the docs are out of reach, the package's own types are a reliable source.

**2. The "latest" versions of tools didn't fit together.**

- **What happened:** TypeScript 7 was the latest release, but the lint tooling (typescript-eslint)
  only supports up to 6.0. Next.js 16 had also renamed `middleware.ts` to `proxy.ts` and removed
  `next lint`.
- **Fix:** pinned TypeScript 5.9 and ESLint 9, and used `proxy.ts`.
- **Takeaway:** pick versions by checking peer-dependency ranges, not by taking whatever is newest.

**3. Tests that need Postgres don't need a Postgres server.**

- **Fix:** PGlite (Postgres compiled to WebAssembly) runs the real committed migrations inside the
  test process.
- **Takeaway:** CI has no database service to manage, and migrations are tested on every push.

### Running behind a proxy

**4. Inside the container, the app thinks it lives at `localhost:8080`.**

The same root cause surfaced twice:

- **Local testing:** the sign-in redirect pointed at `localhost` even when a public Host header was
  sent. `req.nextUrl` reports the server's listen address. Fixed by rebuilding the public origin
  from the `x-forwarded-host` / `host` headers in `proxy.ts`.
- **Production:** Google sign-in failed with `error=Configuration`, and the browser landed on
  `localhost:8080`. The logs showed `redirect_uri_mismatch`: Auth.js had sent Google a callback URL
  built from the internal origin. Fixed by setting `AUTH_URL` to the public URL.
- **Takeaway:** behind any proxy (Railway, Vercel, Cloudflare), set the app's public URL
  explicitly. Don't trust what the server infers about its own address.

**5. A friendly error page can hide the real error.**

- **What happened:** the UI said "Configuration", but the actual cause was `redirect_uri_mismatch`.
- **Takeaway:** go straight to the server logs, which named the cause in one line.

### Deployment operations

**6. Railway's Raw Editor replaces the whole variable list.**

- **What happened:** pasting five secrets into the Raw Editor silently deleted the three variables
  already set, including `DATABASE_URL`. The next deploy failed with `DATABASE_URL is not set`.
- **Fix:** restored the three variables, and added a warning to DEPLOY.md.
- **Takeaway:** a "paste everything" editor is a replace operation. After every change, check the
  variable **names** (not values) on the service.

**7. Check the region before creating anything.**

- **What happened:** the new Postgres landed in Amsterdam by default, far from a Seattle user.
- **Fix:** moved everything to `us-west2` while the database was still empty. During the move, the
  worker's connections timed out and the first migration failed. The worker's "always restart"
  policy brought it back on its own.
- **Takeaway:** set the region on day one. Moving later means downtime and copying data.

**8. A green "SUCCESS" doesn't mean the service works.**

- **What happened:** the worker and cron services build with only an `echo`. When pointed at a
  `main` branch that didn't contain the code yet, their builds still reported SUCCESS.
- **Takeaway:** verify behaviour, not status. Here that meant the log line `worker ready` and the
  cron's stub output.

**9. Fail fast and loudly with a precise message.**

- **What happened:** the pre-deploy step (`db:migrate && db:seed`) stopped a deploy with
  `ALLOWED_EMAIL is not set` instead of shipping a broken app.
- **Takeaway:** every failure named its own cause, which made the deploy debuggable from logs
  alone.

**10. Verify on the real deploy target as early as possible.**

- **What happened:** we pointed the services at the PR branch first, proved the build and the
  migrations worked on Railway, and only then switched them to `main`.
- **Takeaway:** this caught the region and variable issues before the user was waiting on them.

### Human steps (Google Cloud, phone)

**11. Use a dedicated Google Cloud project per app.**

- **Why:** a Google Cloud project has a single OAuth consent screen, so reusing another app's project
  would show the wrong app name at sign-in and mix the two apps' settings.
- **Also seen:** two identical OAuth clients were created by clicking Create twice. Keep one and
  delete the other, so IDs and secrets don't get mixed up.

**12. Secrets never went through the chat.**

- **How:** the user generated the random values (`openssl rand -base64 33`) and pasted them
  straight into Railway. The assistant only checked that the variable names existed.
- **Takeaway:** an AI assistant can run a deploy end to end without ever seeing a credential.

**13. A PWA is "an app" for practical purposes.**

- **What happened:** on Android, Chrome's menu item is called **Install and create shortcut**,
  not "Add to Home screen". Once installed, the app opens full screen and appears in the Share
  menu.
- **Caveat:** changing the icon later doesn't update the installed copy straight away. Chrome
  refreshes it within about a day, or immediately if you reinstall.
- **Takeaway:** no app store, no review and no separate codebase, which was the right call for a
  single user.

### Working with an AI coding agent

**14. A plan-first rule pays off.**

- **What happened:** CLAUDE.md requires a written plan and approval before coding. The plan
  surfaced seven spec ambiguities up front (missing `users` table, missing Prep route, service
  count, settings storage…), each resolved and logged in DECISIONS.md.

**15. Check that each edit actually landed.**

- **What happened:** a scripted edit silently did nothing because Prettier had reformatted the
  file. Separately, a local test hit a stale server still running the old build.
- **Takeaway:** re-run the check after every fix, and confirm you're testing the build you think
  you are.

---

## LinkedIn post material

The source of inspiration is a post about using Claude to rule roles **out** (222 → 29
applications, app-to-interview rate 8% → 21%). JobPilot turns that workflow into a product. See
BRD §2.

### Story beats so far

- **Spec before code.** A BRD written with Claude, then a CLAUDE.md that makes the agent plan,
  ask and log decisions before writing code.
- **Day 1:** M0 scaffolded and tested: a pnpm monorepo, 16 tables, 38 tests and CI.
- **Day 2:** deployed on Railway by the agent through its Railway connector: 5 services, Postgres
  and 2 crons. Signed in on a phone and installed it as an app. Managed entirely from a phone and
  desktop, with no local dev environment.
- **The real work was integration, not code.** The bugs were a deprecated config format, a proxy
  hiding the public URL, a dashboard editor that wiped variables, and a database in the wrong
  region.
- **Guardrails as features.** It never submits applications or sends messages for you, never
  invents experience, never scrapes LinkedIn, and secrets never pass through the AI.

### Numbers to track (fill in as milestones land)

| Metric                                   | Value                        |
| ---------------------------------------- | ---------------------------- |
| Days from spec to a live app on phone    | 2 (30 Nov → 1 Dec 2026)      |
| Railway services                         | 5 (web, worker, 2 crons, DB) |
| Tests at M0                              | 38                           |
| Monthly cost                             | _TBD after week 1_           |
| Roles evaluated / APPLY / applied        | _from M1–M2_                 |
| Evaluator agreement with my own verdicts | _M1 eval set, target ≥ 80%_  |
| Interviews / offer                       | _the real goal_              |

### Screenshots to capture

- [x] Phone home screen with the JobPilot icon
- [x] The Inbox with the five-tab bar on the phone
- [x] `/api/health` → `{"ok":true,"db":true}`
- [ ] The Railway project canvas showing all 5 services
- [ ] The first APPLY / MAYBE / SKIP verdict card (M1)
- [ ] The first morning digest email (M2)

### Possible hooks

- "I let an AI agent build and deploy my job-search app. The code was the easy part."
- "Five things that broke between 'tests pass' and 'it works on my phone'."
- "The best AI job-search feature is the one that tells you **not** to apply."
