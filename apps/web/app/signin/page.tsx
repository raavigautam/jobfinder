import { redirect } from "next/navigation";
import { auth, isAllowedSession, signIn } from "@/auth";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  AccessDenied: "That Google account isn’t allowed to use JobPilot.",
  Configuration: "Sign-in is misconfigured. Check the AUTH_* variables on Railway.",
};

/** Only same-site relative paths, so callbackUrl can't redirect off-site. */
function safeCallback(value: string | undefined): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/inbox";
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; error?: string }>;
}) {
  const { callbackUrl, error } = await searchParams;
  const redirectTo = safeCallback(callbackUrl);

  const session = await auth();
  if (isAllowedSession(session?.user?.email)) redirect(redirectTo);

  return (
    <main className="signin">
      <div className="card signin-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" width={72} height={72} />
        <h1>JobPilot</h1>
        <p className="muted">Private job-search co-pilot.</p>
        {error ? (
          <p className="error small" role="alert">
            {ERRORS[error] ?? "Sign-in failed. Please try again."}
          </p>
        ) : null}
        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo });
          }}
        >
          <button type="submit" className="btn btn-primary btn-block">
            Sign in with Google
          </button>
        </form>
      </div>
    </main>
  );
}
