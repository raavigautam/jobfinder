import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Prep" };

export default function PrepPage() {
  return (
    <>
      <PageHeader title="Prep" />
      <main className="app-main">
        <section className="card">
          <h2>Interview prep packs</h2>
          <p className="muted small">
            Company brief, likely questions and matched STAR stories per round. Coming in M3.
          </p>
        </section>
      </main>
    </>
  );
}
