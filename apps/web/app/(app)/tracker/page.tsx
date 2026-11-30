import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Tracker" };

export default function TrackerPage() {
  return (
    <>
      <PageHeader title="Tracker" />
      <main className="app-main">
        <section className="card">
          <h2>Pipeline</h2>
          <p className="muted small">
            Shortlisted → Applied → Interviewing → Offer, with reminders. Coming in M2.
          </p>
        </section>
      </main>
    </>
  );
}
