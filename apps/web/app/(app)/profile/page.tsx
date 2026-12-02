import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { listVersions, PROFILE_SECTIONS, QUEUES, type ProfileVersionRow } from "@jobpilot/core";
import { agentRuns, getDb } from "@jobpilot/db";
import { auth, signOut } from "@/auth";
import { AutoRefresh } from "@/components/AutoRefresh";
import { DraftFormGuard } from "@/components/DraftFormGuard";
import { PageHeader } from "@/components/PageHeader";
import { ProfileSection } from "@/components/ProfileSection";
import { getJobState } from "@/lib/queue";
import { currentUserId } from "@/lib/user";

export const metadata = { title: "Profile" };
export const dynamic = "force-dynamic";

type Search = { job?: string; error?: string; approved?: string; editing?: string };

async function buildStatus(userId: string, jobId: string | undefined) {
  const db = getDb();
  const [lastRun] = await db
    .select({ status: agentRuns.status, error: agentRuns.error, createdAt: agentRuns.createdAt })
    .from(agentRuns)
    .where(and(eq(agentRuns.userId, userId), eq(agentRuns.agent, "profile-builder")))
    .orderBy(desc(agentRuns.createdAt))
    .limit(1);
  let job = null;
  if (jobId) {
    try {
      job = await getJobState(QUEUES.profileBuild, jobId);
    } catch (err) {
      console.error("[profile] job lookup failed", err);
    }
  }
  const busy =
    job?.state === "created" ||
    job?.state === "active" ||
    job?.state === "retry" ||
    lastRun?.status === "running";
  const failed = job?.state === "failed" || (!busy && jobId && lastRun?.status === "failed");
  return { busy, failed, error: lastRun?.error ?? null };
}

function UploadForm({ first }: { first: boolean }) {
  return (
    <form action="/api/profile/cv" method="post" encType="multipart/form-data" className="stack">
      <label className="field">
        <span>CV (PDF, DOCX or TXT)</span>
        <input type="file" name="cv" accept=".pdf,.docx,.txt,application/pdf" />
      </label>
      <label className="field">
        <span>
          LinkedIn profile PDF{" "}
          <span className="muted">(optional: LinkedIn → More → Save to PDF)</span>
        </span>
        <input type="file" name="linkedin" accept=".pdf,application/pdf" />
      </label>
      <label className="field">
        <span>
          LinkedIn screenshots{" "}
          <span className="muted">(optional: up to 10, from the LinkedIn app)</span>
        </span>
        <input
          type="file"
          name="linkedin_images"
          accept="image/png,image/jpeg,image/webp"
          multiple
        />
        <span className="muted small">
          Scroll through your profile and screenshot each part: About, Experience (tap “Show all”),
          Skills, Education. Only your own profile; JobPilot never opens LinkedIn itself.
        </span>
      </label>
      <button type="submit" className="btn btn-primary btn-block">
        {first ? "Build my profile" : "Upload and redraft"}
      </button>
      <p className="muted small">
        Add at least one: your CV, your LinkedIn PDF or LinkedIn screenshots. More sources make a
        better first draft. The Profile Builder drafts your profile only from these files and your
        answers. It never invents experience or metrics, and asks instead.
      </p>
    </form>
  );
}

function DraftReview({ draft }: { draft: ProfileVersionRow }) {
  const { profile, questions, notes } = draft.data;
  return (
    <form id="draft-review" method="post" className="stack">
      <input type="hidden" name="versionId" value={draft.id} />
      <section className="card notice">
        <h2>Draft v{draft.version}: review it section by section</h2>
        <p className="muted small">
          Tick each section that is right. Use “Correct this” for anything wrong or missing, answer
          the questions, then <b>Update draft</b>. When every section is ticked, <b>Approve</b>{" "}
          makes it the profile every evaluation uses.
        </p>
        {notes ? <p className="small">{notes}</p> : null}
      </section>

      {PROFILE_SECTIONS.map((s) => (
        <section key={s.key} className="card">
          <div className="section-head">
            <h2>{s.label}</h2>
            <label className="tick">
              <input type="checkbox" name="approve" value={s.key} /> Looks right
            </label>
          </div>
          <ProfileSection profile={profile} section={s.key} />
          <details className="correct">
            <summary className="small">Correct this</summary>
            <textarea
              name={`correction_${s.key}`}
              rows={3}
              placeholder="What's wrong or missing?"
            />
          </details>
        </section>
      ))}

      {questions.length ? (
        <section className="card">
          <h2>Questions ({questions.length})</h2>
          <p className="muted small">Answer what you can; skip the rest.</p>
          {questions.map((q) => (
            <label key={q.id} className="field">
              <span>{q.question}</span>
              <span className="muted small">{q.why}</span>
              <textarea name={`answer_${q.id}`} rows={2} />
            </label>
          ))}
        </section>
      ) : null}

      <DraftFormGuard
        formId="draft-review"
        versionId={draft.id}
        version={draft.version}
        totalSections={PROFILE_SECTIONS.length}
      />
    </form>
  );
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const session = await auth();
  const userId = await currentUserId();
  const versions = await listVersions(getDb(), userId);
  const status = await buildStatus(userId, params.job);

  const latest = versions[0];
  const active = versions.find((v) => v.status === "approved") ?? null;
  const draft = latest?.status === "draft" ? latest : null;

  return (
    <>
      <PageHeader title="Profile" />
      <main className="app-main">
        {status.busy ? (
          <section className="card notice" role="status">
            <AutoRefresh />
            <h2>Drafting your profile…</h2>
            <p className="muted small">
              This usually takes 1–3 minutes. You can leave this page; the draft will be here when
              you come back.
            </p>
          </section>
        ) : null}
        {status.failed ? (
          <section className="card error-card" role="alert">
            <h2>The draft didn’t finish</h2>
            <p className="small">
              {status.error?.includes("authentication_error")
                ? "The Claude API key is missing or invalid. Set ANTHROPIC_API_KEY on the worker service in Railway, then upload again."
                : status.error?.includes("cost cap")
                  ? status.error
                  : "Something went wrong while drafting. Try again; if it keeps failing, check the worker logs."}
            </p>
            {status.error ? (
              <details>
                <summary className="small">Details</summary>
                <pre className="small wrap">{status.error}</pre>
              </details>
            ) : null}
          </section>
        ) : null}
        {params.error ? (
          <section className="card error-card" role="alert">
            <p className="small">{params.error}</p>
          </section>
        ) : null}
        {params.approved ? (
          <section className="card notice" role="status">
            <h2>Profile v{params.approved} approved</h2>
            <p className="muted small">Every evaluation now uses this version.</p>
          </section>
        ) : null}

        {!latest && !status.busy ? (
          <section className="card">
            <h2>Build your career profile</h2>
            <p className="muted small">
              Upload your CV. The builder drafts your work history, skills, STAR stories, target
              tracks and deal-breakers, then asks 10–15 questions to fill the gaps.
            </p>
            <UploadForm first />
          </section>
        ) : null}

        {draft && !status.busy ? <DraftReview draft={draft} /> : null}

        {active ? (
          <section className="card">
            <h2>Active profile: v{active.version}</h2>
            <p className="muted small">
              Approved {active.approvedAt?.toISOString().slice(0, 10)} ·{" "}
              {active.data.profile.roles.length} roles · {active.data.profile.star_stories.length}{" "}
              STAR stories · {active.data.profile.skills.length} skills
            </p>
            {!draft ? (
              <form action="/api/profile/edit" method="post">
                <button type="submit" className="btn btn-block">
                  Edit profile
                </button>
              </form>
            ) : (
              <p className="muted small">Editing as draft v{draft.version} above.</p>
            )}
            <details>
              <summary className="small">View the full profile</summary>
              {PROFILE_SECTIONS.map((s) => (
                <div key={s.key} className="subsection">
                  <h3>{s.label}</h3>
                  <ProfileSection profile={active.data.profile} section={s.key} />
                </div>
              ))}
            </details>
          </section>
        ) : null}

        {latest ? (
          <section className="card">
            <details>
              <summary>
                <strong>Upload a new CV</strong>
              </summary>
              <UploadForm first={false} />
            </details>
          </section>
        ) : null}

        {versions.length ? (
          <section className="card">
            <h2>Versions</h2>
            <ul className="job-list">
              {versions.map((v) => (
                <li key={v.id}>
                  v{v.version} · {v.status === "approved" ? "approved" : "draft"}
                  {v.id === active?.id ? " (active)" : ""}
                  <div className="muted small">
                    {v.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                    {v.data.source.based_on_version
                      ? ` · revised from v${v.data.source.based_on_version}`
                      : ""}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="card">
          <Link href="/settings" className="btn btn-block">
            Settings, usage &amp; evaluator accuracy
          </Link>
        </section>

        <section className="card">
          <h2>Account</h2>
          <p className="muted small">Signed in as {session?.user?.email}</p>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/signin" });
            }}
          >
            <button type="submit" className="btn btn-block">
              Sign out
            </button>
          </form>
        </section>
      </main>
    </>
  );
}
