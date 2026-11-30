import { desc, eq } from "drizzle-orm";
import { getDb, jobs, users } from "@jobpilot/db";
import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Jobs" };
export const dynamic = "force-dynamic";

async function recentJobs() {
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  if (!process.env.DATABASE_URL || !allowed) return [];
  try {
    return await getDb()
      .select({
        id: jobs.id,
        title: jobs.title,
        url: jobs.canonicalUrl,
        jdText: jobs.jdText,
        status: jobs.status,
        createdAt: jobs.createdAt,
      })
      .from(jobs)
      .innerJoin(users, eq(users.id, jobs.userId))
      .where(eq(users.email, allowed))
      .orderBy(desc(jobs.createdAt))
      .limit(20);
  } catch (err) {
    console.error("[jobs] failed to load", err);
    return [];
  }
}

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ shared?: string }>;
}) {
  const { shared } = await searchParams;
  const rows = await recentJobs();

  return (
    <>
      <PageHeader title="Jobs" />
      <main className="app-main">
        {shared ? (
          <section className="card notice" role="status">
            <h2>Saved</h2>
            <p className="muted small">The shared role was added with status “new”.</p>
          </section>
        ) : null}
        <section className="card">
          <h2>Recently added</h2>
          {rows.length === 0 ? (
            <p className="muted small">
              Nothing yet. Share a job link to JobPilot from your phone. Parsing and verdicts arrive
              in M1.
            </p>
          ) : (
            <ul className="job-list">
              {rows.map((job) => (
                <li key={job.id}>
                  <div>{job.title ?? job.url ?? job.jdText?.slice(0, 80) ?? "Untitled"}</div>
                  <div className="muted small">
                    {job.status} · {job.createdAt.toISOString().slice(0, 10)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
