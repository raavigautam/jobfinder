# JobPilot — BRD & Build Spec: AI Job-Search System

Nov 30, 2026 · @Gautam

## 1. Executive summary

JobPilot is a personal, phone-friendly web app (PWA) on Railway that finds fresh PM roles every morning, scores each one APPLY / MAYBE / SKIP against a detailed career profile, and helps tailor, track and prepare for every one worth pursuing. It turns the Claude Project + Skill + Artifact workflow from the LinkedIn post into a product with its own agents, database and daily schedule.

**Problem.** A manual search wastes most of its time on roles that were never a fit: generic agency posts, wrong level, wrong location, roles that close before you see them. Re-explaining your background to an AI for every posting adds friction.

**Goal.** Get a new job — an accepted offer in a target track — as fast as possible. There is **no cap on applications or companies**: apply to every role that clears the bar, as soon after posting as possible, with a CV that emphasises the right experience. The filter exists to remove poor fits and wasted effort, never to limit good ones. Every final decision and every submitted word stays yours.

**Target role tracks (v1):** LLM/AI product PM · Consumer growth / e-commerce PM · Launch / TPM / ops roles. Preferred locations: Seattle/Kirkland, Bay Area, or remote.

### Success metrics (one 3-month search)

| Metric | Target | How it is measured |
| --- | --- | --- |
| **Accepted offer in a target track (north star)** | Within \~3 months of launch | Tracker: Accepted stage |
| Interviews started | As many as possible; ≥ 2 new per week | Tracker stages |
| Coverage | Every APPLY role applied to; no good-fit role missed for lack of time | APPLY roles vs Applied |
| Application-to-interview rate | ≥ 20% (post achieved 6/29 ≈ 21%) — a quality check, not a cap | Tracker stages |
| Applications submitted | No cap — volume follows the number of qualifying roles | Tracker |
| Companies covered | No cap — watchlist grows automatically | Companies table |
| Time from posting to application | < 48 hours for APPLY roles | Posting date vs applied date |
| Time to evaluate one role | < 60 seconds on phone | Paste → verdict latency |
| Evaluator agreement | ≥ 80% of verdicts you keep unchanged | Override rate in tracker |

## 2. Source inspiration: the LinkedIn post

The post's author cut applications 87% (222 → 29) and raised application-to-interview from about 8% to about 21% by using Claude to rule roles out, not to mass-apply. Its four building blocks map one-to-one onto JobPilot agents.

### Results reported in the post

| Search | Duration | Applications | Interviews | Offers | App → interview |
| --- | --- | --- | --- | --- | --- |
| 2026 (with Claude system) | \~3 months | 29 | 6 | 1 accepted (+1 final round cancelled) | \~21% |
| 2024 (manual) | \~3 months | 222 | 18 | 2 | \~8% |

### The four building blocks and where they land

| Post component | What it did | JobPilot equivalent |
| --- | --- | --- |
| Dedicated Claude Project | Deep context doc: background, skills, STAR stories, goals, preferences, boundaries — not just a CV | **Profile Store** (§5.1), injected into every agent |
| `/lets-apply` Skill | Paste a JD → APPLY / MAYBE / SKIP, requirement match, skill gaps, pros/cons, red flags | **Fit Evaluator agent** (§5.3) |
| CV tailoring, not generation | Pointed to which real experience to emphasise; author wrote final wording | **Tailoring agent** (§5.4) — suggests emphasis, never invents |
| Job-search Artifact | Built advanced Google queries (title variants, language, recency, off-board sources) | **Discovery agent + Query Builder** (§5.2), run daily |

### Principles carried over

- **Quality filter, no quantity cap.** The post's win came from filtering out unsuitable roles fast. JobPilot keeps that filter but aims it at getting hired: it removes poor fits so the time saved goes into applying to every good fit, across as many companies as the market offers. Scoring must be calibrated and explain itself.
- **Human decides.** The system recommends; you decide, edit and submit. No auto-apply.
- **Context once, reused everywhere.** The profile is written once in depth and kept current.
- **Skip low-signal sources.** Flag generic recruitment agencies and fully automated screening funnels.
- **Speed to apply.** Find postings early so you are among the first applicants.
- **AI suggests emphasis, you write.** Tailored CV and cover letters are drafts and pointers, not final copy.

The author noted that clearer goals and market knowledge also drove the result, so the profile's "what I don't want" section matters as much as the agents.

## 3. Product or script? Decision and scope

**Decision: build a small single-user product (a web app), not a script.** A script can evaluate a JD, but your requirements — phone access, a daily background scan, an email digest, a tracker you update on the go, and several agents sharing one profile — need a hosted app with a database and a scheduler. Railway fits: one project holds the web app, Postgres and cron jobs.

| Option | Phone access | Daily scan | Tracker + history | Effort | Verdict |
| --- | --- | --- | --- | --- | --- |
| Claude Project + Skill (as in the post) | Yes, via Claude app | No | Manual | Hours | Good starting point; keep as fallback |
| Local Python script | No | Only if laptop on | CSV | 1–2 days | Too limited |
| **Hosted web app / PWA on Railway** | **Yes, add to home screen** | **Yes, cron** | **Yes, Postgres** | **2–4 weekends** | **Chosen** |
| Native iOS/Android | Yes | Yes | Yes | Weeks + store review | Not worth it for one user |

### Decisions log (from Q&A, 30 Nov 2026)

| Question | Decision |
| --- | --- |
| Who is it for | Just Gautam first; schema keeps a `user_id` so it can go multi-user later |
| Agents in v1 | Fit Evaluator, Discovery + query builder, CV/cover tailoring, Tracker + outreach + interview prep |
| Mobile | Responsive web app installed as a PWA |
| Automation | Daily scan + ranked digest; you decide and apply manually |
| Stack | Next.js (TypeScript) + Postgres on Railway |
| Job sources | Company ATS feeds, web search queries, manual paste/share, Gmail job-alert emails |
| Digest delivery | Morning email + in-app inbox |
| Role tracks | LLM/AI product PM; consumer growth / e-commerce; launch / TPM / ops |

**Volume principle (added 30 Nov 2026).** The goal is an accepted offer, so nothing in the system limits how many roles you apply to or how many companies it watches. Fewer applications in the post was a side effect of better filtering, not a target.

### In scope (v1)

- Profile store with background, STAR stories, goals and hard boundaries
- Daily discovery from ATS feeds, search queries and Gmail alerts; manual add from phone
- Fit evaluation with APPLY / MAYBE / SKIP and a full rationale
- Tailoring suggestions for CV emphasis and cover-letter angles
- Pipeline tracker, outreach drafts, interview prep packs, follow-up reminders
- Morning email digest and in-app inbox

### Out of scope (v1)

- Auto-submitting applications or sending messages for you
- Scraping Indeed or Glassdoor pages directly (terms of service; blocked). *LinkedIn removed from this list on 2026-12-02 by user decision: the app reads LinkedIn's public job page for a job you share.*
- Multi-user accounts, billing, public sign-up
- Native mobile apps

## 4. User and core journeys

There is one user: a Senior PM job-hunting while working full-time. He triages on his phone in short gaps and does deeper work (tailoring, prep) on a laptop in the evening.

### J1 — Morning triage (phone, \~10 min)

1. At 7:00 am PT an email digest arrives: "6 new roles — 2 APPLY, 3 MAYBE, 1 SKIP".
2. Tapping a role opens the PWA card: verdict, fit score, top 3 matches, top gaps, red flags, posting age.
3. He swipes or taps **Shortlist**, **Not for me** (with a one-tap reason), or **Snooze**.
4. A verdict he overrides is logged as feedback for the evaluator.

### J2 — Spot a role anywhere (phone, < 60 s)

1. He sees a role on LinkedIn or in an email and uses the phone's Share menu → JobPilot (PWA share target), or pastes a URL or JD text.
2. The app fetches and parses the JD, de-duplicates it, and runs the evaluator.
3. The verdict appears in about 20–40 seconds.

### J3 — Prepare an application (laptop, \~30 min)

1. From a shortlisted role he opens **Tailor**.
2. The tailoring agent lists which experiences and STAR stories to lead with, which CV bullets to reorder, which keywords are missing, and two or three cover-letter angles.
3. He edits his CV in his own tool, uploads or links the final version, and marks the role **Applied**.
4. The outreach agent drafts a referral ask or a recruiter note; he copies, edits and sends it himself.

### J4 — Interview coming up

1. He moves a role to **Interviewing** and adds the date and round type.
2. The prep agent builds a pack: company and product brief, likely questions by round, matched STAR stories, questions to ask.
3. Reminders fire for prep, thank-you notes and follow-ups.

### J5 — Keep the profile current

1. He adds a new STAR story or changes a boundary ("no roles requiring relocation").
2. The next evaluation run uses the new profile version; older verdicts show which version they used.

## 5. Functional requirements by agent

JobPilot has seven agents plus a profile store; each agent is a focused Claude call (or short tool loop) with its own prompt, inputs and JSON output schema. P0 = needed for the first usable version, P1 = second milestone, P2 = later.

| # | Component | Job | Trigger | Priority |
| --- | --- | --- | --- | --- |
| 5.1 | Profile Store + Profile Builder | Holds the deep context doc; interviews you to build it | Setup, edits | P0 |
| 5.2 | Discovery agent + Query Builder | Finds new postings from all sources, normalises, de-duplicates | Daily cron, manual add | P0 (ATS + paste), P1 (Gmail, search) |
| 5.3 | Fit Evaluator (`/lets-apply`) | APPLY / MAYBE / SKIP with rationale | Every new posting | P0 |
| 5.4 | Tailoring agent | CV emphasis and cover-letter angles | On demand | P0 |
| 5.5 | Tracker | Pipeline stages, notes, reminders | Always | P0 |
| 5.6 | Outreach agent | Referral, recruiter and follow-up drafts | On demand, reminders | P1 |
| 5.7 | Interview Prep agent | Prep pack per round | Stage = Interviewing | P1 |
| 5.8 | Digest agent | Morning ranked summary by email + in-app | Daily cron | P0 |

### 5.1 Profile Store and Profile Builder

The profile is the "Claude Project" from the post: one structured, versioned document every agent reads.

- **Sections:** summary; work history by role with outcomes and metrics; skills (tool, domain, leadership); 10–20 STAR stories tagged by competency; target role tracks with level and pay floor; location rules; must-haves; deal-breakers ("what I don't want"); companies to prioritise or avoid; visa/relocation constraints if any; writing-voice notes.
- **Builder flow (P0):** upload CV (PDF/DOCX) and/or a LinkedIn profile PDF export and/or up to 10 screenshots of your own LinkedIn profile (added 2026-12-01) → agent drafts the profile → asks 10–15 follow-up questions to fill gaps (metrics, STAR details, deal-breakers) → you approve each section.
- **Storage:** markdown body + JSON fields; every save creates a new version; each evaluation records the profile version it used. Builder output is saved as a `draft` version; approving every section makes it `approved`, and the latest approved version is the active profile. Every citable item has a stable ID (`role_01`, `role_01_o1`, `skill_01`, `star_01`, `must_01`, `deal_01`). The original CV file is stored in Postgres (`cv_versions.file_data`).
- **Base CV(s):** store one master CV and optional per-track variants (AI PM, Growth, Launch/TPM).

### 5.2 Discovery agent and Query Builder

Discovery runs daily at about 6:00 am PT and finds postings from four sources, then hands only new, pre-filtered roles to the evaluator.

| Source | How it works | Notes |
| --- | --- | --- |
| Company ATS feeds (P0) | Watchlist of companies with their ATS and board slug. Greenhouse: `GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`. Lever: `GET api.lever.co/v0/postings/{slug}?mode=json`. Ashby: `GET api.ashbyhq.com/posting-api/job-board/{name}?includeCompensation=true` | Public, keyless, read-only JSON; best freshness. Workday and Google Careers have no public feed → cover with search queries |
| Manual add (P0) | Paste a URL or JD text, share a link or screenshots from the phone (PWA share target), or upload screenshots | Fetch page server-side (LinkedIn: public job page; if blocked, the same role on the company's ATS); fall back to screenshots or pasted text |
| Gmail job alerts (P1) | Gmail API, read-only scope, label filter (e.g. `JobAlerts`) for LinkedIn/Indeed/Google alert emails; extract role links and titles | You set up the alerts in those sites; JobPilot never logs into them |
| Web search queries (P1 → moved to M1) | Query Builder generates operator queries; Claude's web search tool runs them daily for the last 24–72 hours | Decided: Claude's web search tool (`web_search_20260209`) with `allowed_domains` limited to ATS and careers sites; Indeed and Glassdoor are never included |

**Unlimited company coverage.** The watchlist has no size limit. A **Company Finder** step grows it automatically: any company seen in a Gmail alert, a search result or a manual add is checked for a Greenhouse, Lever or Ashby board and added if found. Seed it with 100+ companies across the three tracks (AI labs, big tech, AI hardware, e-commerce and marketplace companies), and review new additions weekly.

**Query Builder (the post's Artifact).** A page where you pick role tracks, title variants, locations, seniority, recency and exclusions, and it emits saved queries such as `("product manager" OR "senior product manager") (LLM OR "generative AI") (Seattle OR Kirkland OR remote) site:job-boards.greenhouse.io OR site:jobs.ashbyhq.com OR site:jobs.lever.co -intern`. Saved queries run daily and can be copied to run by hand.

**Pipeline steps**

1. Fetch each source; store raw payload.
2. Normalise to one `job` record: company, title, location(s), remote flag, posted/updated date, comp range if listed, JD text, apply URL, source.
3. De-duplicate on canonical URL and on a hash of company + normalised title + location; link duplicates across sources.
4. Rule pre-filter (no LLM cost): title keywords per track, seniority floor (e.g. exclude "Associate", "Intern"), location rules, company avoid-list, staffing-agency domain list.
5. Survivors go to the evaluator queue.

### 5.3 Fit Evaluator (`/lets-apply`)

The evaluator is the core of the product and reproduces the post's skill output, with a calibrated rubric and no quota: every role is judged on its merits, and MAYBE roles stay one tap from "apply anyway".

**Output (per role):**

- Verdict: APPLY / MAYBE / SKIP, plus a 0–100 fit score and confidence
- Requirements table: each stated requirement → Strong / Partial / Missing, with the profile evidence (role, STAR story) behind it
- Skill and experience gaps, and whether each is closable in an interview narrative
- Pros and cons for you specifically (role track, scope, level, team, comp, location)
- Red flags and risks
- One-line "why" for the digest; recommended track CV variant

**Rubric (weights editable in settings):**

| Dimension | Default weight |
| --- | --- |
| Core requirements match | 35% |
| Role-track and domain fit (AI/LLM, growth/e-commerce, launch/TPM) | 20% |
| Level and scope match (Senior PM / Principal / Group PM) | 15% |
| Location and work model | 10% |
| Company and team quality signals | 10% |
| Compensation vs floor | 10% |

**Hard gates (force SKIP regardless of score):** any deal-breaker from the profile; location not allowed; level below floor; staffing agency without a named client; posting older than a set age (default 45 days).

**Verdict thresholds:** APPLY ≥ 75 and no gate hit; MAYBE 55–74; SKIP < 55 or any gate.

**Red-flag checks:** generic agency or AI-generated listing; vague role with no team or product named; reposted or open > 60 days (possible ghost job); no pay range on a Washington-located posting; contradictory level vs requirements; fully automated screening with no human contact named.

**Feedback loop:** each override (you mark an APPLY as "Not for me" or a SKIP as worth applying) stores your reason; the last 20 overrides are added to the evaluator prompt as calibration examples. *As built (2026-12-02):* every role card has **Your verdict** (APPLY / MAYBE / SKIP + reason); all labels are stored, disagreements are the calibration examples, and all labelled roles form the eval set (Settings → Evaluator agreement). A deal-breaker gate only counts when it cites a real `deal_*` profile ID.

### 5.4 Tailoring agent

It points to what to emphasise; it never writes a full CV or invents experience.

- Ranks your experiences and STAR stories by relevance to this JD, with the requirement each one answers
- Suggests CV bullet re-ordering and which bullets to cut for this role
- Lists JD keywords missing from your CV that you can truthfully add
- Offers 2–3 cover-letter angles (hook, proof point, why this company) and an optional outline
- Flags any claim it cannot trace back to the profile as "unsupported"
- Output stored per application; you upload or link the final CV you sent

### 5.5 Tracker

A simple pipeline with history, not an agent.

- **Stages:** New → Shortlisted → Preparing → Applied → Recruiter screen → Interviewing → Offer → Accepted / Rejected / Withdrawn / Not for me
- Fields: applied date, CV version sent, referral contact, recruiter, next step and date, notes, interview rounds
- Views: kanban (desktop), list grouped by stage (phone), and a funnel chart of stage counts
- Reminders: follow up 7 days after applying with no reply; thank-you note within 24 hours of an interview; prep pack 2 days before an interview
- Metrics page: applications, interviews, app-to-interview rate, median days posting → applied, override rate

### 5.6 Outreach agent

- Drafts: referral request to a connection, cold note to a hiring manager or recruiter, follow-up after applying, thank-you after interview
- Inputs: role, your profile, a contact name and relationship you provide
- Drafts are shown with a copy button and a "mark as sent" action; JobPilot never sends messages

### 5.7 Interview Prep agent

- Company and product brief from the JD and a web search (with links)
- Likely questions by round type: product sense, execution/metrics, leadership/behavioural, technical/AI depth, case
- Each behavioural question matched to 1–2 STAR stories, with the gap it does not cover
- Questions to ask the interviewer; a one-page cheat sheet view for the phone
- After the interview: a debrief form; the agent updates which stories worked

### 5.8 Digest agent

- Runs after discovery and evaluation finish (about 7:00 am PT)
- Email (via Resend or Postmark) + in-app inbox: counts by verdict; APPLY roles first with score, one-line why, posting age and a deep link; MAYBE roles collapsed; SKIP roles listed by title only with the gate or reason
- Also lists due reminders (follow-ups, interviews this week)
- No email when nothing is new and nothing is due

## 6. System architecture, Railway, mobile and data model

Yes, use Railway: one project holds a Next.js web service, a background worker, two cron services and Postgres, so the whole system deploys from one GitHub repo for roughly $5–15 a month.

&#91;embedded content: JobPilot architecture · 5 Railway services, 3 external APIs\]

The crons only enqueue work; the worker does every scheduled agent call and sends the digest, while the web service runs the on-demand agents. Web, worker and crons all share the same Postgres over Railway's private network.

### Railway services

| Service | Runs | Start command | Schedule |
| --- | --- | --- | --- |
| `web` | Next.js UI + API routes; public domain | `pnpm --filter web start` | Always on |
| `worker` | pg-boss consumer for agent jobs | `pnpm worker` | Always on |
| `cron-discover` | Fetch sources, dedupe, pre-filter, enqueue | `pnpm job:discover` (exits when done) | `0 14 * * *` UTC (06:00 PST) |
| `cron-digest` | Enqueue digest build + send | `pnpm job:digest` (exits when done) | `0 15 * * *` UTC (07:00 PST) |
| `postgres` | Railway Postgres with volume | managed | — |

Railway cron schedules are in UTC and can drift by a few minutes, which is fine for a morning digest.

Service settings are kept as code in `.railway/railway.ts` (Railway Infrastructure as Code, applied with `railway config apply`). Railway's older `railway.json` Config as Code is deprecated and cannot be used for new services (decision 2026-11-30). The `web` pre-deploy command is `pnpm db:migrate && pnpm db:seed`; the health check is `/api/health`.

### Phone access (PWA)

- Responsive, mobile-first UI; bottom tab bar: **Inbox · Jobs · Tracker · Prep · Profile**
- `manifest.webmanifest` + service worker → "Add to Home Screen" on iPhone and Android; opens full-screen like an app
- **Android:** Web Share Target in the manifest, so Share → JobPilot sends a job URL straight in
- **iPhone:** Safari does not support share targets; add an iOS Shortcut (Share Sheet → "Get URL" → POST to `/api/share-target` with a personal token) or paste the link
- Offline cache of shortlisted roles and prep packs for reading on the go

### Data model (Postgres, via Drizzle)

| Table | Key fields |
| --- | --- |
| `users` | id, email (unique), created\_at — the row every `user_id` references; created by `db:seed` from `ALLOWED_EMAIL` |
| `profile_versions` | id, version, markdown, json (tracks, floors, deal-breakers), created\_at |
| `star_stories` | id, title, situation, task, action, result, metrics, competencies\[\] |
| `cv_versions` | id, track, file\_url, text, is\_master |
| `companies` | id, name, ats (greenhouse/lever/ashby/other), board\_slug, priority, avoid |
| `saved_queries` | id, query\_text, tracks\[\], recency\_days, active |
| `jobs` | id, company\_id, title, location, remote, posted\_at, comp\_min, comp\_max, jd\_text, apply\_url, canonical\_url, dedupe\_hash, status (title/company\_id/jd\_text nullable until parsed; unique per user on canonical\_url) |
| `job_sources` | id, job\_id, source (ats/gmail/search/manual), raw\_payload, fetched\_at |
| `evaluations` | id, job\_id, profile\_version, verdict, fit\_score, dimension\_scores, output\_json, model, prompt\_version |
| `overrides` | id, evaluation\_id, your\_verdict, reason, created\_at |
| `applications` | id, job\_id, stage, applied\_at, cv\_version\_id, referral\_contact, recruiter, next\_step, next\_step\_at, notes |
| `interviews` | id, application\_id, round\_type, scheduled\_at, debrief |
| `artifacts` | id, application\_id, kind (tailoring/outreach/prep), output\_json, created\_at |
| `reminders` | id, application\_id, kind, due\_at, done |
| `agent_runs` | id, agent, input\_ref, model, prompt\_version, tokens\_in, tokens\_out, cost\_usd, latency\_ms, status, error |
| `digests` | id, date, html, sent\_at |
| `job_files` | id, job\_id, mime\_type, file\_data — screenshots of a posting (added 2026-12-02) |
| `settings` | user\_id (PK), json: models per agent, rubric weights, thresholds, gates, daily cost cap, prices, search config — added 2026-12-01 |

Every table also carries `user_id`, so adding more users later needs no migration of existing data. All tables also have `created_at`; mutable ones have `updated_at`.

## 7. Agent design: models, prompts, schemas, orchestration

Every agent is a TypeScript module that calls the Claude API with a cached profile prefix and returns JSON validated by a Zod schema; a Postgres-backed job queue (pg-boss) runs them in order and retries failures.

### Agent registry

| Agent | Model (default) | Tools it can call | Output schema | Runs as |
| --- | --- | --- | --- | --- |
| JD Parser | `claude-haiku-5-5` | none | `ParsedJob` | Queue job per posting |
| Fit Evaluator | `claude-sonnet-5-5` | none (profile in context) | `Evaluation` | Queue job per posting |
| Tailoring | `claude-opus-5-5` | `get_profile_section`, `get_cv` | `TailoringPlan` | API route, on demand |
| Outreach | `claude-sonnet-5-5` | none | `OutreachDraft[]` | API route, on demand |
| Interview Prep | `claude-opus-5-5` | web search, `get_star_stories` | `PrepPack` | Queue job on stage change |
| Digest | `claude-haiku-5-5` | none | `Digest` | Cron after evaluation |
| Profile Builder | `claude-opus-5-5` | none (structured output) | `ProfileDraft` | Queue job (`profile.build`) on upload or revision |

Model names are settings, not code constants, so you can swap tiers as costs and quality change.

**As built (2026-12-01):** every agent runs in the `worker` service; `web` only enqueues jobs and shows their status, so slow calls survive a locked phone or a web redeploy.

### Shared conventions

- **Profile as cached prefix.** System prompt = agent instructions + the full profile markdown, marked for prompt caching so repeated evaluations reuse it cheaply.
- **Structured output.** Each agent's output schema is a Zod schema passed as a structured-output format (`output_config.format`), so the API guarantees JSON in that shape; the response is validated again with Zod and retried once on failure. (Originally: a forced `submit_*` tool. Current Sonnet and Opus models reject forced `tool_choice`, so structured outputs replace it.) Schemas too large for the structured-output grammar (the full profile) use `json_prompt` mode instead: the JSON Schema goes in the system prompt, Zod validates, and a failed reply is retried once with the exact validation errors.
- **Refusal fallback.** Sonnet and Opus calls send the server-side refusal fallback (`fallbacks: "default"`); a declined request is logged as a failed run, never silently dropped.
- **Cost cap.** Before every call the runtime checks today's spend in `agent_runs` against `settings.costCapUsdPerDay` and refuses once it is reached.
- **Grounding rule.** Any claim about you must cite a profile item ID (role, STAR story, skill); uncited claims are flagged "unsupported".
- **Versioning.** Store prompt version, model, profile version, tokens and cost on every agent run.
- **Batching (optional).** The daily evaluation run can use the Message Batches API for lower cost, since results are not needed until the digest.

### Evaluator output schema (`Evaluation`)

```json
{
  "verdict": "APPLY | MAYBE | SKIP",
  "fit_score": 0,
  "confidence": "high | medium | low",
  "track": "ai_pm | growth_ecom | launch_tpm",
  "hard_gates_hit": ["string"],
  "requirements": [
    { "requirement": "string", "match": "strong | partial | missing", "evidence_ids": ["star_07"], "note": "string" }
  ],
  "gaps": [ { "gap": "string", "closable": true, "how": "string" } ],
  "pros": ["string"],
  "cons": ["string"],
  "red_flags": [ { "flag": "string", "severity": "low | medium | high" } ],
  "dimension_scores": { "requirements": 0, "track_fit": 0, "level": 0, "location": 0, "company": 0, "comp": 0 },
  "one_line_why": "string",
  "recommended_cv_variant": "string"
}
```

The server, not the model, computes the final score from `dimension_scores` and the weights, and applies hard gates and thresholds, so verdicts stay consistent.

### Evaluator prompt skeleton

```text
You are a strict job-fit evaluator for one candidate. Your goal is to get the
candidate hired: find every role worth applying to and rule out the rest.
There is no quota; rate each role on its merits.

<profile version="{{profile_version}}">{{profile_markdown}}</profile>
<calibration>{{last_20_overrides_with_reasons}}</calibration>
<job>{{parsed_job_json}}</job>

Rules:
1. List every explicit requirement in the JD; match each to profile evidence IDs.
2. Check every deal-breaker and location rule; list any hit in hard_gates_hit.
3. Score each dimension 0-100. Do not compute the overall score.
4. Flag red flags: agency without named client, vague role, ghost-job signs,
   missing pay range where law requires it, level mismatch.
5. Never invent experience. If evidence is missing, mark it missing.
Call submit_evaluation exactly once.
```

### Orchestration

1. **06:00 PT cron `discover`** → fetch sources → normalise → de-duplicate → rule pre-filter → enqueue `parse` + `evaluate` per new job.
2. **Worker** drains the queue with concurrency 3, retry with back-off, and a daily cost cap.
3. **07:00 PT cron `digest`** → reads today's evaluations + due reminders → builds email + inbox items.
4. **On demand** (API routes): manual add → parse + evaluate synchronously and stream status to the UI; tailor; outreach; prep.
5. **Events:** stage change to Interviewing enqueues `prep`; Applied schedules a follow-up reminder.

## 8. Non-functional requirements, security, cost and guardrails

The app must be private to you, affordable at any volume (target under $100/month all-in), and must never act in your name without you.

### Non-functional

| Area | Requirement |
| --- | --- |
| Performance | Manual add → verdict in < 40 s (p90); dashboard loads < 2 s on 4G |
| Mobile | Usable at 375 px width; installable PWA; share target; works offline for read-only views of shortlisted roles and prep packs |
| Reliability | Cron jobs idempotent (re-running a day creates no duplicates); failed agent runs retried twice, then shown in an Errors view |
| Observability | Agent run log (model, tokens, cost, latency, prompt version); Railway logs; daily cost total on the settings page |
| Data | Daily Postgres backup (Railway volume snapshot or `pg_dump` cron to object storage) |

### Security and privacy

- **Single-user auth:** Auth.js with Google sign-in restricted to an allow-list of one email; all routes protected; session cookies `HttpOnly`, `Secure`.
- **Secrets:** Anthropic key, Gmail OAuth client, email-provider key and DB URL stored as Railway service variables, never in the repo.
- **Gmail scope:** `gmail.readonly`, limited by query to the job-alert label; tokens encrypted at rest.
- **Database:** reached over Railway's private network; no public DB URL in production.
- **Personal data:** profile, CVs and notes stay in your Postgres; nothing is shared outside the Claude API calls needed to run the agents.

### Guardrails (non-negotiable)

- JobPilot never submits an application, sends an email or LinkedIn message, or accepts anything on your behalf.
- No scraping of Indeed or Glassdoor pages; use their alert emails instead. (LinkedIn restriction removed 2026-12-02 by user decision; see DECISIONS.)
- Respect source rate limits: one fetch per board per day, a descriptive User-Agent, back-off on errors.
- Agents may not invent experience, metrics or titles; unsupported claims are flagged in the UI.
- A daily LLM spend cap (default $10, adjustable) pauses the queue and alerts you in the digest; queued roles are evaluated the next run, never dropped.

### Estimated monthly cost

| Item | Estimate | Basis |
| --- | --- | --- |
| Railway (web + worker + cron + Postgres) | $5–15 | Hobby plan is $5/month including $5 of usage; small always-on web + Postgres may run slightly over |
| Claude API | $20–60 | \~50–150 evaluations/day with a cached profile, plus on-demand tailoring and prep; verify against current pricing |
| Email (Resend or Postmark) | $0 | Free tier covers one daily email |
| Search API (P1) | $0–10 | Depends on provider and query count |
| **Total** | **\~$25–90** | Estimate; check the cost view after week 1 |

## 9. Build plan for Claude Code

Build in four milestones of about one weekend each; M1 alone already replaces the post's Claude Project + `/lets-apply` skill and works on your phone.

### Milestones

1. **M0 — Skeleton and deploy (day 1).** Next.js app, Postgres, Drizzle schema, Auth.js single-user login, PWA manifest, deployed to Railway with a domain.
   - Done when: you can log in from your phone and "Add to Home Screen".
2. **M1 — Profile + Evaluator + manual add + discovery (weekend 1).** Profile Builder from CV upload, profile editor with versions, paste/share a JD, parse, evaluate, role card UI. **Moved in (2026-12-01):** Greenhouse/Lever/Ashby fetchers for a starter watchlist, Claude web-search queries, de-dupe and pre-filter, and the daily `cron-discover` run. Delivered as three PRs: M1a settings + profile, M1b evaluate, M1c discover.
   - Done when: a pasted JD returns a verdict card in < 40 s, and 10 hand-picked JDs get verdicts you agree with at least 8 times; plus a fetch + search run produces evaluated roles, re-running adds no duplicates, and the first scheduled run exits 0.
3. **M2 — Digest + tracker (weekend 2).** Company Finder that grows the watchlist automatically, email digest, tracker stages and reminders. (Fetchers, de-dupe, pre-filter, worker queue and the discover cron moved to M1.)
   - Done when: two consecutive mornings deliver a digest with no duplicates, and stage changes persist.
4. **M3 — Tailoring, outreach, prep (weekend 3).** Tailoring plan, outreach drafts, interview prep packs, feedback loop from overrides.
   - Done when: each output cites profile evidence IDs and has no unsupported claims in a 5-role spot check.
5. **M4 — Gmail alerts, Query Builder, metrics (weekend 4).** Gmail read-only ingestion, Query Builder page (daily search runs moved to M1), metrics page with funnel chart, cost view.
   - Done when: alert-email roles and search-found roles appear in the digest alongside ATS roles.

### Repository structure

```text
jobpilot/
  CLAUDE.md                  # this BRD's key rules for Claude Code
  docs/BRD.md                # export of this document
  docs/PROGRESS.md, DECISIONS.md, DEPLOY.md
  .railway/railway.ts        # Railway Infrastructure as Code (all five services)
  apps/web/                  # Next.js (App Router), UI + API routes
    app/(app)/inbox|jobs|tracker|prep|profile|queries|settings
    app/api/health|auth|jobs|evaluate|tailor|outreach|prep|share-target
    proxy.ts                 # auth gate for every page/API route (Next 16 "proxy")
    public/manifest.webmanifest, sw.js
  packages/agents/           # one folder per agent: prompt.md, schema.ts, run.ts
    parser/ evaluator/ tailoring/ outreach/ prep/ digest/ profile-builder/
  packages/sources/          # greenhouse.ts lever.ts ashby.ts gmail.ts search.ts manual.ts
  packages/db/               # drizzle schema, migrations, seed
  packages/core/             # scoring, gates, dedupe, prefilter, cost cap
  workers/queue.ts           # pg-boss worker (Railway service: worker)
  jobs/discover.ts           # Railway cron service: 0 14 * * *  (06:00 PST)
  jobs/digest.ts             # Railway cron service: 0 15 * * *  (07:00 PST)
  evals/fixtures/*.json      # 20 labelled JDs for evaluator regression tests
```

Railway cron runs in UTC; the schedules above are for Pacific Standard Time and shift one hour during daylight time unless you adjust them.

### Kick-off prompts for Claude Code

**Prompt 1 — scaffold (M0):**

```text
Read docs/BRD.md. Scaffold the monorepo in section 9 using Next.js (App Router,
TypeScript), Drizzle + Postgres, Auth.js with Google sign-in limited to
ALLOWED_EMAIL, and a PWA manifest + service worker with a share_target that posts
to /api/share-target. Create the tables in section 6. Add a Railway config for
four services (web, worker, two cron jobs) plus Postgres. Do not build agents yet.
```

**Prompt 2 — evaluator (M1):**

```text
Implement packages/agents/evaluator per section 7: Zod schema `Evaluation`,
forced tool call `submit_evaluation`, cached profile prefix, server-side scoring
with weights and hard gates from section 5.3. Add evals/ with 20 labelled JDs and
a `pnpm eval` script that prints verdict agreement. Build the role card UI
(mobile first) showing verdict, score, requirements table, gaps, red flags.
```

**Prompt 3 — discovery (M2):**

```text
Implement packages/sources for Greenhouse, Lever and Ashby public job-board APIs,
normalise to the `jobs` table, dedupe per section 5.2, run the rule pre-filter,
and enqueue parse+evaluate jobs with pg-boss. Add jobs/discover.ts and
jobs/digest.ts as one-shot scripts that exit when done (Railway cron). Digest email
via Resend with deep links to /jobs/[id].
```

### Acceptance criteria (v1 done)

- [ ] Evaluator agrees with your own verdict on ≥ 16 of 20 labelled JDs
- [ ] Morning digest arrives by 07:15 PT on 5 straight weekdays with no duplicate roles
- [ ] Share from phone → verdict in < 40 s
- [ ] No agent output contains an unsupported claim in a 10-role spot check
- [ ] Nothing in the app can send, submit or post on your behalf
- [ ] Monthly cost view shows < $100

## 10. Risks, open questions and sources

The biggest risk is a miscalibrated evaluator: too strict hides roles that could get you hired, too lenient wastes effort. The labelled eval set and override feedback catch both early.

### Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Evaluator too lenient or inconsistent | Good roles hidden as SKIP, or effort wasted on poor fits | Server-side scoring, hard gates, 20-JD eval set, override calibration; weekly skim of SKIP titles |
| Key companies use Workday or custom careers sites | Missed roles | Search queries + Gmail alerts cover them; add per-company fetchers later |
| Job pages block server-side fetch | Manual add fails | Fall back to pasted JD text from the share sheet |
| Profile goes stale | Wrong verdicts | Monthly reminder to review; versioned profile |
| Agent invents experience in tailoring | Credibility damage | Evidence IDs required; unsupported claims flagged; you write final copy |
| Costs creep | Bill surprise | Daily spend cap, cost view, cheaper model for parsing and digest |
| Build time competes with the job search | Delay | M1 is usable alone; keep the Claude Project + Skill as fallback until M2 ships |

### Open questions

- [ ] Initial company watchlist (e.g. Anthropic, OpenAI, Google, Amazon peers, AI hardware startups) and each one's ATS
- [ ] Pay floor and level floor per track
- [ ] Whether to include a relocation option beyond Seattle/Kirkland, Bay Area and remote
- [ ] Which search API to use for Query Builder runs
- [ ] Whether to open-source the toolkit later (the post's author is considering the same)

### Quick start before the app exists

You can use the post's setup today while JobPilot is built: create a Claude Project with your profile document, add a `/lets-apply` skill using the evaluator prompt in §7, and use the Query Builder queries by hand. Every JD you evaluate there can become a labelled fixture for `evals/`.

### Sources

- [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html) — public list-jobs endpoint, `content=true`
- [Ashby Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api) — public job-board endpoint
- [Railway cron jobs](https://docs.railway.com/reference/cron-jobs) — cron services run in UTC
- [Railway cron vs workers vs queues](https://docs.railway.com/guides/cron-workers-queues) — minimum 5-minute interval
- [Railway pricing plans](https://docs.railway.com/pricing/plans) — Hobby $5/month with $5 usage included
- Lever postings endpoint `api.lever.co/v0/postings/{slug}?mode=json` — confirm in build
