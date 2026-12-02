import Link from "next/link";
import { notFound } from "next/navigation";
import {
  DIMENSIONS,
  GATE_LABEL,
  getActiveProfile,
  getJob,
  itemLabels,
  latestEvaluation,
  latestSourceNote,
  yourVerdictFor,
} from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { AutoRefresh } from "@/components/AutoRefresh";
import { PageHeader } from "@/components/PageHeader";
import { PENDING, statusLabel, VerdictChip } from "@/components/VerdictChip";
import { currentUserId } from "@/lib/user";

export const metadata = { title: "Role" };
export const dynamic = "force-dynamic";

const DIM_LABEL: Record<string, string> = {
  requirements: "Requirements",
  track_fit: "Track fit",
  level: "Level",
  location: "Location",
  company: "Company / team",
  comp: "Compensation",
};

function Evidence({ ids, labels }: { ids: string[]; labels: Map<string, string> }) {
  if (!ids.length) return null;
  return (
    <span className="evidence">
      {ids.map((id) => (
        <span
          key={id}
          className={`ev ${labels.has(id) ? "" : "ev-bad"}`}
          title={labels.get(id) ?? "Not in your profile"}
        >
          {id}
          {labels.has(id) ? ` · ${labels.get(id)}` : " · unsupported"}
        </span>
      ))}
    </span>
  );
}

export default async function RolePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { id } = await params;
  const { saved, error } = await searchParams;
  const db = getDb();
  const userId = await currentUserId();
  const job = await getJob(db, userId, id);
  if (!job) notFound();
  const [evaluation, mine, profile, sourceNote] = await Promise.all([
    latestEvaluation(db, userId, id),
    yourVerdictFor(db, userId, id),
    getActiveProfile(db, userId),
    latestSourceNote(db, userId, id),
  ]);
  const labels = profile ? itemLabels(profile.data.profile) : new Map<string, string>();
  const pending = PENDING.has(job.status);
  const o = evaluation?.output;
  const s = evaluation?.scored;

  return (
    <>
      <PageHeader title="Role" />
      <main className="app-main">
        {pending ? <AutoRefresh seconds={3} /> : null}
        <p className="small">
          <Link href="/jobs">← Jobs</Link>
        </p>

        <section className="card">
          <div className="role-head">
            <div>
              <h2>{job.title ?? "Untitled role"}</h2>
              <p className="muted small">
                {[
                  job.companyName,
                  job.location,
                  s?.postingAgeDays != null ? `posted ${s.postingAgeDays}d ago` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <VerdictChip verdict={evaluation?.verdict ?? null} score={evaluation?.fitScore} />
          </div>
          {o ? <p>{o.one_line_why}</p> : null}
          {o ? (
            <p className="muted small">
              Confidence {o.confidence} · lead with your{" "}
              {o.recommended_cv_variant === "master"
                ? "master"
                : o.recommended_cv_variant.replace("_", " ")}{" "}
              CV
            </p>
          ) : null}
          {sourceNote ? <p className="muted small">{sourceNote}</p> : null}
          {job.applyUrl ? (
            <a className="btn btn-block" href={job.applyUrl} target="_blank" rel="noreferrer">
              Open the posting ↗
            </a>
          ) : null}
        </section>

        {pending ? (
          <section className="card notice" role="status">
            <h2>{statusLabel(job.status)}</h2>
            <p className="muted small">Usually 20–40 seconds. This page updates itself.</p>
          </section>
        ) : null}

        {job.status === "error" ? (
          <section className="card error-card" role="alert">
            <h2>Needs attention</h2>
            <p className="small">{job.error}</p>
            <form
              action={`/api/jobs/${job.id}/reevaluate`}
              method="post"
              encType="multipart/form-data"
              className="stack"
            >
              <label className="field">
                <span>Screenshots of the posting</span>
                <input
                  type="file"
                  name="images"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                />
              </label>
              <textarea name="text" rows={5} placeholder="…or paste the job description here" />
              <button type="submit" className="btn btn-primary btn-block">
                Evaluate
              </button>
            </form>
          </section>
        ) : null}

        {error ? (
          <section className="card error-card" role="alert">
            <p className="small">{error}</p>
          </section>
        ) : null}

        {evaluation && o && s ? (
          <>
            {s.gatesHit.length ? (
              <section className="card error-card">
                <h2>Ruled out by a hard gate</h2>
                <ul>
                  {s.gatesHit.map((g) => {
                    const [key, ids] = g.split(":");
                    return (
                      <li key={g}>
                        {GATE_LABEL[key!] ?? key}
                        {ids ? <Evidence ids={ids.split(",")} labels={labels} /> : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            {s.unsupportedIds.length ? (
              <section className="card">
                <p className="small error">
                  {s.unsupportedIds.length} cited item(s) aren’t in your profile and were ignored:{" "}
                  {s.unsupportedIds.join(", ")}
                </p>
              </section>
            ) : null}

            <section className="card">
              <h2>Your verdict</h2>
              <p className="muted small">
                {mine
                  ? `You said ${mine.verdict}${mine.reason ? `: “${mine.reason}”` : ""}.`
                  : "Tell JobPilot what you think. Your verdicts measure and tune the evaluator."}
                {saved ? " Saved." : ""}
              </p>
              <form action={`/api/jobs/${job.id}/verdict`} method="post" className="stack">
                <div className="segmented" role="radiogroup" aria-label="Your verdict">
                  {(["APPLY", "MAYBE", "SKIP"] as const).map((v) => (
                    <label key={v} className={`seg seg-${v.toLowerCase()}`}>
                      <input
                        type="radio"
                        name="verdict"
                        value={v}
                        defaultChecked={(mine?.verdict ?? null) === v}
                        required
                      />
                      <span>{v}</span>
                    </label>
                  ))}
                </div>
                <textarea
                  name="reason"
                  rows={2}
                  placeholder="Why? (optional, but it teaches the evaluator)"
                  defaultValue={mine?.reason ?? ""}
                />
                <button type="submit" className="btn btn-block">
                  Save my verdict
                </button>
              </form>
            </section>

            <section className="card">
              <h2>Score breakdown</h2>
              <ul className="bars">
                {DIMENSIONS.map((d) => (
                  <li key={d}>
                    <span>{DIM_LABEL[d]}</span>
                    <span className="bar">
                      <span
                        style={{ width: `${Math.max(0, Math.min(100, o.dimension_scores[d]))}%` }}
                      />
                    </span>
                    <span className="num">{Math.round(o.dimension_scores[d])}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="card">
              <h2>Requirements</h2>
              <ul className="plain">
                {o.requirements.map((r, i) => (
                  <li key={i}>
                    <span className={`match match-${r.match}`}>{r.match}</span> {r.requirement}
                    {r.note ? <div className="muted small">{r.note}</div> : null}
                    <Evidence ids={r.evidence_ids} labels={labels} />
                  </li>
                ))}
              </ul>
            </section>

            {o.gaps.length ? (
              <section className="card">
                <h2>Gaps</h2>
                <ul className="plain">
                  {o.gaps.map((g, i) => (
                    <li key={i}>
                      {g.gap}{" "}
                      <span className="muted small">
                        ({g.closable ? "closable" : "hard to close"})
                      </span>
                      <div className="muted small">{g.how}</div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="card">
              <h2>For you</h2>
              <ul className="plain">
                {o.pros.map((p, i) => (
                  <li key={`p${i}`}>
                    <span className="match match-strong">pro</span> {p.text}
                    <Evidence ids={p.evidence_ids} labels={labels} />
                  </li>
                ))}
                {o.cons.map((c, i) => (
                  <li key={`c${i}`}>
                    <span className="match match-missing">con</span> {c.text}
                    <Evidence ids={c.evidence_ids} labels={labels} />
                  </li>
                ))}
              </ul>
            </section>

            {o.red_flags.length ? (
              <section className="card">
                <h2>Red flags</h2>
                <ul>
                  {o.red_flags.map((f, i) => (
                    <li key={i}>
                      <span
                        className={`match match-${f.severity === "high" ? "missing" : "partial"}`}
                      >
                        {f.severity}
                      </span>{" "}
                      {f.flag}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : null}

        <section className="card">
          {job.jdText ? (
            <details>
              <summary className="small">Posting text</summary>
              <pre className="small wrap">{job.jdText}</pre>
            </details>
          ) : null}
          {evaluation ? (
            <p className="muted small">
              Evaluated {evaluation.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC ·
              profile v{evaluation.profileVersion} · {evaluation.model} · {evaluation.promptVersion}
            </p>
          ) : null}
          {!pending ? (
            <form action={`/api/jobs/${job.id}/reevaluate`} method="post">
              <button type="submit" className="btn btn-block">
                Re-evaluate
              </button>
            </form>
          ) : null}
        </section>
      </main>
    </>
  );
}
