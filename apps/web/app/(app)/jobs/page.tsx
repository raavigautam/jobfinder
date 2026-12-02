import Link from "next/link";
import { listJobs } from "@jobpilot/core";
import { getDb } from "@jobpilot/db";
import { AutoRefresh } from "@/components/AutoRefresh";
import { PageHeader } from "@/components/PageHeader";
import { PENDING, statusLabel, VerdictChip } from "@/components/VerdictChip";
import { currentUserId } from "@/lib/user";

export const metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

const age = (d: Date | null) => {
  if (!d) return null;
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  return days <= 0 ? "today" : `${days}d ago`;
};

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const items = await listJobs(getDb(), await currentUserId());
  const pending = items.some((i) => PENDING.has(i.job.status));
  const counts = { APPLY: 0, MAYBE: 0, SKIP: 0 };
  for (const i of items) if (i.verdict) counts[i.verdict]++;

  return (
    <>
      <PageHeader title="Jobs" />
      <main className="app-main">
        {pending ? <AutoRefresh seconds={4} /> : null}
        {error ? (
          <section className="card error-card" role="alert">
            <p className="small">{error}</p>
          </section>
        ) : null}

        <section className="card">
          <h2>Add a role</h2>
          <form action="/api/jobs" method="post" encType="multipart/form-data" className="stack">
            <label className="field">
              <span>Job link</span>
              <input type="url" name="url" inputMode="url" placeholder="https://jobs.lever.co/…" />
            </label>
            <details>
              <summary className="small">…or paste the job description</summary>
              <textarea name="text" rows={6} placeholder="Paste the full posting" />
            </details>
            <details>
              <summary className="small">…or add screenshots of the posting</summary>
              <input type="file" name="images" accept="image/png,image/jpeg,image/webp" multiple />
              <p className="muted small">
                Up to 10. Scroll through the job and screenshot each part.
              </p>
            </details>
            <button type="submit" className="btn btn-primary btn-block">
              Evaluate
            </button>
            <p className="muted small">
              LinkedIn, Greenhouse, Lever, Ashby and most careers pages are read from the link. If
              LinkedIn won’t load, JobPilot looks for the same role on the company’s careers site,
              then asks for screenshots. Tip: in the LinkedIn app, Share → JobPilot.
            </p>
          </form>
        </section>

        {items.length ? (
          <section className="card">
            <h2>
              Roles{" "}
              <span className="muted small">
                APPLY {counts.APPLY} · MAYBE {counts.MAYBE} · SKIP {counts.SKIP}
              </span>
            </h2>
            <ul className="job-list">
              {items.map(({ job, verdict, fitScore, oneLineWhy, yourVerdict }) => (
                <li key={job.id}>
                  <Link href={`/jobs/${job.id}`} className="job-row">
                    <div className="job-row-main">
                      <strong>{job.title ?? job.canonicalUrl ?? "Untitled role"}</strong>
                      <div className="muted small">
                        {[job.companyName, job.location, age(job.postedAt)]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      <div className="small">
                        {verdict ? oneLineWhy : statusLabel(job.status)}
                        {job.status === "error" && job.error ? (
                          <span className="error"> {job.error}</span>
                        ) : null}
                      </div>
                      {yourVerdict ? <div className="muted small">You: {yourVerdict}</div> : null}
                    </div>
                    <VerdictChip verdict={verdict} score={fitScore} status={job.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="card">
            <p className="muted small">
              No roles yet. Add a link above, or share a job to JobPilot from your phone.
            </p>
          </section>
        )}
      </main>
    </>
  );
}
