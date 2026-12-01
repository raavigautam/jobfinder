# Deploying JobPilot (M0)

## Current state (set up by Claude on 2026-12-01)

The Railway project **`jobpilot`** already exists, with everything in steps 1–3 and 7 done:

- **Services:** `Postgres`, `web`, `worker`, `cron-discover` (`0 14 * * *`) and `cron-digest`
  (`0 15 * * *`), all in region `us-west2` and configured as in the tables below.
- **Web domain:** `web-production-0360dbc7.up.railway.app` (port 8080).
- **Variables already set:**
  - every service: `DATABASE_URL=${{Postgres.DATABASE_URL}}`
  - `web` only: `AUTH_TRUST_HOST=true`, `PORT=8080` and
    `AUTH_URL=https://web-production-0360dbc7.up.railway.app`

**Status:** steps 4–6 and 8 were done on 2026-12-01 (live, signed in, installed on Android).
**Next for M1:** add `ANTHROPIC_API_KEY` (see "Claude API key (M1)" below).

The rest of this guide is kept as a reference for rebuilding the project from scratch.

---

Every step below works from a phone browser. Plan on about 30 minutes. You'll go back and forth
between three sites: **GitHub** (merge the PR), **Railway** (hosting) and **Google Cloud** (sign-in).

Throughout, `<domain>` means the Railway domain you generate in step 3, e.g.
`jobpilot-web-production.up.railway.app` (no `https://`, no trailing slash).

---

## 0. Merge the M0 pull request

Railway deploys from `main`. Merge the M0 PR on GitHub first.

## 1. Create the Railway project from GitHub

1. Go to **railway.com** and sign in with GitHub.
2. Tap **New Project**, then **Deploy from GitHub repo**.
3. If asked, tap **Configure GitHub App** and give Railway access to `raavigautam/jobfinder`.
4. Pick **raavigautam/jobfinder**. Railway creates one service and starts a build. That first
   build may fail, which is fine because nothing is configured yet.
5. Open the service, then **Settings**, then rename it to **`web`**.

## 2. Add Postgres

1. On the project canvas tap **+ Create**, then **Database**, then **PostgreSQL**.
2. Leave the name as **`Postgres`**. Later steps refer to it as `${{Postgres.DATABASE_URL}}`.

## 3. Configure the `web` service

Open **web → Settings** and set:

| Setting                   | Value                                       |
| ------------------------- | ------------------------------------------- |
| Source → Branch           | `main`                                      |
| Build → Builder           | Railpack (default)                          |
| Build → Custom Build Cmd  | `pnpm --filter web build`                   |
| Deploy → Custom Start Cmd | `pnpm --filter web start`                   |
| Deploy → Pre-deploy Cmd   | `pnpm db:migrate && pnpm db:seed`           |
| Deploy → Healthcheck Path | `/api/health`                               |
| Deploy → Restart Policy   | On Failure                                  |
| Networking → Public       | **Generate Domain** (accept suggested port) |

Write down the generated domain; this guide calls it `<domain>`.

## 4. Create two secrets on your phone

You need two long random strings. The easiest way on a phone is your password manager's
"generate password" feature (iPhone **Passwords** app, 1Password, Bitwarden…). Make them
**40+ characters, letters and digits only** and save both in the password manager:

- **AUTH_SECRET**: encrypts your login session.
- **SHARE_TOKEN**: lets the iOS Shortcut save jobs (step 9).

## 5. Create the Google OAuth client

1. Go to **console.cloud.google.com** and sign in with the Google account you will use for JobPilot.
2. Open the project picker at the top, tap **New project**, name it `JobPilot` and create it. Make
   sure it is selected.
3. Menu (☰) → **Google Auth Platform** (or **APIs & Services → OAuth consent screen**) →
   **Get started**:
   - App name: `JobPilot`; User support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree to the policy and tap **Create**.
4. **Audience** → under **Test users**, tap **Add users** and add your own Gmail address. (In
   "Testing" mode only listed test users can sign in, which is what we want.)
5. **Clients** → **Create client**:
   - Application type: **Web application**; Name: `JobPilot web`.
   - **Authorized JavaScript origins**: `https://<domain>`
   - **Authorized redirect URIs**: exactly
     ```
     https://<domain>/api/auth/callback/google
     ```
   - Tap **Create**. Copy the **Client ID** and **Client secret** into your password manager.

## 6. Set the variables

Open **web → Variables** and use **Raw Editor** (paste all at once), filling in your values.

> **Warning:** saving the Raw Editor replaces the service's whole variable list. Keep every
> existing line and add yours below them, or use **+ New Variable** for each one.

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
AUTH_SECRET=<from step 4>
AUTH_GOOGLE_ID=<client ID from step 5>
AUTH_GOOGLE_SECRET=<client secret from step 5>
ALLOWED_EMAIL=<your Gmail address>
SHARE_TOKEN=<from step 4>
AUTH_TRUST_HOST=true
AUTH_URL=https://<domain>
PORT=8080
```

`AUTH_URL` must be the public URL. Without it, Auth.js sees the container's internal
`localhost:8080`, so Google returns `redirect_uri_mismatch` and the browser is sent to
`localhost`.

`RESEND_API_KEY` (M2) is not needed yet. `ANTHROPIC_API_KEY` is needed from M1: see
"Claude API key (M1)" below.

Tap **Deploy** (or **Apply changes**). Then open **Deployments → latest → View logs**. The
pre-deploy logs should show:

```
[db:migrate] migrations applied
[db:seed] user ready (id …)
```

## 7. Add the worker and the two cron services

Each one is the same repo with a different start command. For each row in the table below:

1. **+ Create → GitHub Repo → raavigautam/jobfinder**.
2. **Settings**: rename it, set the commands, and set the schedule if it has one.
3. **Variables → Raw Editor**: `DATABASE_URL=${{Postgres.DATABASE_URL}}`. For the worker, also
   add `ALLOWED_EMAIL=<your Gmail address>`.
4. Do **not** generate a domain; these services are private.

| Service name    | Custom Build Cmd     | Custom Start Cmd    | Cron Schedule | Restart Policy |
| --------------- | -------------------- | ------------------- | ------------- | -------------- |
| `worker`        | `echo no build step` | `pnpm worker`       | —             | Always         |
| `cron-discover` | `echo no build step` | `pnpm job:discover` | `0 14 * * *`  | Never          |
| `cron-digest`   | `echo no build step` | `pnpm job:digest`   | `0 15 * * *`  | Never          |

Cron times are UTC: 06:00 and 07:00 Pacific Standard Time, or 07:00 and 08:00 during daylight time.

To check them:

- **worker → Deployments → View logs** should show `worker ready`.
- Cron services stay idle until their schedule fires. To test one now, open it and tap **Run now**
  (if offered) or **Redeploy**. The logs should show `[discover] stub run …` and the run should
  end with exit code 0.

## 8. Confirm it works on your phone

1. Open `https://<domain>/api/health`. You should see `{"ok":true,"db":true}`.
   - If it shows `"db":false`, `DATABASE_URL` on `web` is missing or wrong; recheck step 6.
2. Open `https://<domain>` and tap **Sign in with Google**. Pick your allowed account and you land
   on **Inbox**, with **Inbox · Jobs · Tracker · Prep · Profile** along the bottom.
3. Install it:
   - **iPhone (Safari):** Share → **Add to Home Screen** → Add.
   - **Android (Chrome):** ⋮ menu → **Install app** / **Add to Home screen**.
4. Open JobPilot from the home-screen icon. It opens full-screen with the five tabs.

## 9. (Optional) Share jobs into JobPilot

**Android:** once installed (step 8.3), **JobPilot** appears in the Share menu. Sharing a job link
saves it and opens the Jobs tab.

**iPhone:** Safari has no share targets, so use a Shortcut:

1. **Shortcuts** app → **+** → name it `Save to JobPilot`.
2. Tap the **ⓘ** (details) button → turn on **Show in Share Sheet**. Accept **URLs**, **Safari web
   pages** and **Text**.
3. Add the action **Get Contents of URL**:
   - URL: `https://<domain>/api/share-target`
   - Method: **POST**
   - Headers: add `x-share-token` = your **SHARE_TOKEN**
   - Request Body: **JSON**, add field `url` (Text) = **Shortcut Input**
4. Add the action **Show Notification** with text `Saved to JobPilot`.
5. Test it: in Safari on a job page, tap Share → **Save to JobPilot**, then open the app's **Jobs**
   tab.

The token in the header is the only credential this Shortcut needs. If you ever change
`SHARE_TOKEN` on Railway, update the Shortcut too.

---

## Claude API key (M1)

The agents call the Claude API from the **worker**; from M1c, the `cron-discover` service calls it
too.

1. Create a key at **console.anthropic.com** → **API keys** → **Create key**. Consider setting a
   monthly spend limit in the Console as a backstop; the app also has its own daily cap (default
   $10, in settings).
2. In Railway, open **worker** → **Variables** → **+ New Variable**: `ANTHROPIC_API_KEY` = your
   key. Use **+ New Variable**, not the Raw Editor, because saving the Raw Editor replaces the
   whole list.
3. Add the same variable to **cron-discover**, and to **web** (web doesn't call the API in M1a, but
   later steps may).
4. Check it: in the app, open **Profile** and upload your CV. Within about 1–3 minutes a draft
   appears. If you see "The Claude API key is missing or invalid", recheck step 2.

## Troubleshooting

| Symptom                                                      | Fix                                                                                                              |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Sign-in lands on `localhost:8080/signin?error=Configuration` | `AUTH_URL` is missing on `web`; set it to `https://<domain>`.                                                    |
| Google says `redirect_uri_mismatch`                          | The redirect URI in step 5 must be exactly `https://<domain>/api/auth/callback/google`, with no trailing slash.  |
| "That Google account isn't allowed"                          | `ALLOWED_EMAIL` doesn't match the account you picked. Also make sure that account is a **Test user** (step 5.4). |
| "Sign-in is misconfigured"                                   | `AUTH_SECRET`, `AUTH_GOOGLE_ID` or `AUTH_GOOGLE_SECRET` is missing on `web`.                                     |
| Deploy fails in pre-deploy                                   | Read the pre-deploy logs. `DATABASE_URL is not set` or `ALLOWED_EMAIL is not set` means a variable is missing.   |
| Health check fails / deploy never goes live                  | Check that the domain's port matches the port in the web logs (`- Local: http://localhost:XXXX`).                |
| No "Add to Home Screen" install prompt on Android            | Load the site once over `https://` while signed in, then use the ⋮ menu.                                         |

## Config as code (optional, for later)

`.railway/railway.ts` describes the same five services in code, using Railway's Infrastructure-as-Code
API. Railway deprecated `railway.json`, and new services can't use it. The code isn't applied
automatically on push; you apply it from any computer with the Railway CLI (v5.42.1 or later):

```bash
railway link
```

```bash
railway config plan
```

```bash
railway config apply
```

Secrets in that file use `preserve()`, so applying it never overwrites the values you set above.
You can also ask Claude Code to run the plan for you.
