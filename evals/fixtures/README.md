# Evaluator eval fixtures

One JSON file per labelled job description (BRD §9: 20 labelled JDs for v1).

```json
{
  "id": "anthropic-senior-pm-claude",
  "my_verdict": "APPLY",
  "why": "LLM product, Seattle hybrid, senior level, pay listed above my floor",
  "title": "Senior Product Manager, Claude",
  "company": "Anthropic",
  "text": "…the full job description…"
}
```

The easier way to build the set is in the app: pick **Your verdict** on each role card. Every
labelled role counts towards **Settings → Evaluator agreement**, and **Re-run evaluator on
labelled roles** re-scores them all after a prompt or profile change. `pnpm eval` runs these
fixture files plus your labelled roles from the database:

```bash
DATABASE_URL=… ANTHROPIC_API_KEY=… pnpm eval
```

It uses your active profile, spends real API money (one parse + one evaluation per fixture), and
writes nothing except `agent_runs` rows.
