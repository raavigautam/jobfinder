import { auth, signOut } from "@/auth";
import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const session = await auth();
  return (
    <>
      <PageHeader title="Profile" />
      <main className="app-main">
        <section className="card">
          <h2>Career profile</h2>
          <p className="muted small">
            Background, STAR stories, goals and deal-breakers. The Profile Builder arrives in M1.
          </p>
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
