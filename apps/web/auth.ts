import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "@jobpilot/core";

/**
 * Auth.js v5 — Google sign-in limited to ALLOWED_EMAIL (BRD §8).
 * JWT sessions (no DB adapter): the only user row is created by db:seed.
 * Reads AUTH_SECRET, AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET from the environment.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  // Railway terminates TLS at its proxy and forwards the Host header.
  trustHost: true,
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider !== "google") return false;
      const verified = profile?.email_verified as boolean | undefined;
      return isAllowedEmail(profile?.email, process.env.ALLOWED_EMAIL, verified);
    },
  },
});

/** True when the session belongs to the allow-listed email (re-checked on every request). */
export function isAllowedSession(email: string | null | undefined): boolean {
  return isAllowedEmail(email, process.env.ALLOWED_EMAIL);
}
