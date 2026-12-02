import Link from "next/link";
import { agreementStats, loadSettings, spendSummary, VERDICTS } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { PageHeader } from "@/components/PageHeader";
import { currentUserId } from "@/lib/user";

export const metadata = { title: "Settings & usage" };
export const dynamic = "force-dynamic";

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ rerun?: string }>;
}) {
  const { rerun } = await searchParams;
  const db = getDb();
  const userId = await currentUserId();
  const [settings, spend, agreement] = await Promise.all([
    loadSettings(db, userId),
    spendSummary(db, userId),
    agreementStats(db, userId),
  ]);
  const today = spend.reduce((a, r) => a + r.todayUsd, 0);
  const month = spend.reduce((a, r) => a + r.monthUsd, 0);
  const pct = agreement.labelled ? Math.round((agreement.agreed / agreement.labelled) * 100) : null;

  return (
    <>
      <PageHeader title="Settings & usage" />
      <main className="app-main">
        <p className="small">
          <Link href="/profile">← Profile</Link>
        </p>

        <section className="card">
          <h2>Evaluator agreement</h2>
          {agreement.labelled ? (
            <>
              <p>
                <strong>
                  {agreement.agreed}/{agreement.labelled}
                </strong>{" "}
                roles ({pct}%) match your verdict.{" "}
                <span className="muted small">Target ≥ 8/10 for M1, ≥ 16/20 for v1.</span>
              </p>
              <table className="matrix small">
                <thead>
                  <tr>
                    <th>Evaluator ↓ · You →</th>
                    {VERDICTS.map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {VERDICTS.map((e) => (
                    <tr key={e}>
                      <th>{e}</th>
                      {VERDICTS.map((y) => (
                        <td key={y} className={e === y ? "diag" : ""}>
                          {agreement.matrix[e][y]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {agreement.disagreements.length ? (
                <ul className="job-list small">
                  {agreement.disagreements.map((d) => (
                    <li key={d.jobId}>
                      <Link href={`/jobs/${d.jobId}`}>{d.title ?? "Untitled role"}</Link>: evaluator{" "}
                      {d.evaluator}, you {d.yours}
                      {d.reason ? <span className="muted"> · “{d.reason}”</span> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="muted small">
              No labelled roles yet. On each role card, pick <b>Your verdict</b>. Every label is
              part of the eval set.
            </p>
          )}
          {rerun ? <p className="small">Re-running {rerun} labelled role(s)…</p> : null}
          <form action="/api/settings/reevaluate-labelled" method="post">
            <button type="submit" className="btn btn-block" disabled={!agreement.labelled}>
              Re-run evaluator on labelled roles
            </button>
          </form>
          <p className="muted small">
            Use after approving a new profile or a prompt change. Costs one evaluation per role.
          </p>
        </section>

        <section className="card">
          <h2>Spend</h2>
          <p>
            Today <strong>{usd(today)}</strong> of {usd(settings.costCapUsdPerDay)} cap · this month{" "}
            <strong>{usd(month)}</strong>
          </p>
          {spend.length ? (
            <table className="matrix small">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Runs</th>
                  <th>Failed</th>
                  <th>Month</th>
                  <th>Avg time</th>
                </tr>
              </thead>
              <tbody>
                {spend.map((r) => (
                  <tr key={r.agent}>
                    <th>{r.agent}</th>
                    <td>{r.runs}</td>
                    <td>{r.failed}</td>
                    <td>{usd(r.monthUsd)}</td>
                    <td>{r.avgLatencyMs ? `${(r.avgLatencyMs / 1000).toFixed(1)}s` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted small">No agent runs this month.</p>
          )}
        </section>

        <section className="card">
          <h2>Settings</h2>
          <p className="muted small">
            Read-only for now. Models, weights and thresholds come from settings, not code.
          </p>
          <ul className="plain small">
            {Object.entries(settings.agents).map(([k, v]) => (
              <li key={k}>
                {k}: <code>{v.model}</code> · effort {v.effort}
              </li>
            ))}
            <li>
              Weights:{" "}
              {Object.entries(settings.weights)
                .map(([k, v]) => `${k} ${v}`)
                .join(" · ")}
            </li>
            <li>
              Verdicts: APPLY ≥ {settings.thresholds.apply} · MAYBE ≥ {settings.thresholds.maybe} ·
              postings older than {settings.gates.maxPostingAgeDays} days are skipped
            </li>
          </ul>
        </section>
      </main>
    </>
  );
}
