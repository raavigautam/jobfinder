import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Inbox" };

export default function InboxPage() {
  return (
    <>
      <PageHeader title="Inbox" />
      <main className="app-main">
        <section className="card">
          <h2>Your morning digest lands here</h2>
          <p className="muted small">
            New roles ranked APPLY / MAYBE / SKIP, plus due reminders. Arrives with discovery and
            the digest in M2.
          </p>
        </section>
      </main>
    </>
  );
}
