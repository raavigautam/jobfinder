import { timingSafeEqual } from "node:crypto";

/** Single-user allow-list (BRD §8). Case-insensitive; requires a verified email. */
export function isAllowedEmail(
  email: string | null | undefined,
  allowed: string | null | undefined,
  emailVerified: boolean | undefined = true,
): boolean {
  if (!email || !allowed || emailVerified === false) return false;
  return email.trim().toLowerCase() === allowed.trim().toLowerCase();
}

/** Constant-time comparison for the iOS Shortcut SHARE_TOKEN. */
export function tokenMatches(
  provided: string | null | undefined,
  expected: string | undefined,
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
