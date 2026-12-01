# JobPilot

A private, phone-first PWA that finds PM roles daily, scores them APPLY / MAYBE / SKIP against a
career profile, and helps tailor, track and prep. Spec: [docs/BRD.md](docs/BRD.md). Status:
[docs/PROGRESS.md](docs/PROGRESS.md). Deploy: [docs/DEPLOY.md](docs/DEPLOY.md).
Decisions: [docs/DECISIONS.md](docs/DECISIONS.md). Implementation journal (architecture, evals, lessons): [docs/JOURNAL.md](docs/JOURNAL.md).

## Local development

Requires Node 22.12+, pnpm 10 and a Postgres database.

```bash
pnpm install
cp .env.example .env   # fill in values; export them in your shell
pnpm db:migrate && pnpm db:seed
pnpm dev               # http://localhost:3000
```

| Script                             | What it does                                           |
| ---------------------------------- | ------------------------------------------------------ |
| `pnpm lint` / `typecheck` / `test` | ESLint, TypeScript (strict), Vitest (CI runs all)      |
| `pnpm db:generate`                 | New migration from `packages/db/src/schema.ts`         |
| `pnpm db:migrate` / `db:seed`      | Apply migrations / create the `ALLOWED_EMAIL` user     |
| `pnpm worker`                      | pg-boss worker (Railway `worker`)                      |
| `pnpm job:discover` / `job:digest` | Cron scripts (Railway `cron-discover` / `cron-digest`) |

Tests use an in-process Postgres (PGlite), so they need no database.
