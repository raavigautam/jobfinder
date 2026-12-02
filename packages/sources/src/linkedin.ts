/**
 * LinkedIn jobs (user decision 2026-12-02, see docs/DECISIONS.md).
 *
 * For a job the user shares, read LinkedIn's PUBLIC, logged-out job page:
 * one request, no login, no cookies, no searching or crawling. LinkedIn may
 * refuse requests from server IPs; callers then fall back to finding the
 * same posting on the company's own ATS, then to screenshots.
 */
import { htmlToText } from "./html";

export class LinkedInBlockedError extends Error {}

/** Job ID from any LinkedIn job link shape. */
export function linkedinJobId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
  const q = u.searchParams.get("currentJobId");
  if (q && /^\d{6,}$/.test(q)) return q;
  const m = /\/jobs\/view\/(?:[^/]*?-)?(\d{6,})/.exec(u.pathname);
  return m?.[1] ?? null;
}

/**
 * Title and company from the text LinkedIn's share sheet sends, e.g.
 * "Check out this job at Acme: Senior Product Manager https://…" or
 * "Senior Product Manager at Acme | LinkedIn".
 */
export function parseLinkedInShareText(text: string | null | undefined): {
  title: string | null;
  company: string | null;
} {
  const t = (text ?? "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return { title: null, company: null };
  let m = /check out this job at (.+?):\s*(.+?)(?:\s*\|\s*linkedin)?\s*$/i.exec(t);
  if (m) return { company: m[1]!.trim(), title: m[2]!.trim() };
  m = /^(.+?)\s+(?:at|@)\s+(.+?)(?:\s*\|\s*linkedin)?\s*$/i.exec(t);
  if (m) return { title: m[1]!.trim(), company: m[2]!.trim() };
  m = /^(.+?)\s+-\s+(.+?)(?:\s+-\s+.+)?\s*\|\s*linkedin\s*$/i.exec(t);
  if (m) return { company: m[1]!.trim(), title: m[2]!.trim() };
  return { title: null, company: null };
}

const pick = (html: string, re: RegExp) => {
  const m = re.exec(html);
  return m?.[1] ? htmlToText(m[1]).trim() || null : null;
};

/** Parses LinkedIn's public job-posting HTML. */
export function parseLinkedInJobHtml(html: string) {
  const title =
    pick(html, /<h2[^>]*top-card-layout__title[^>]*>([\s\S]*?)<\/h2>/i) ??
    pick(html, /<h1[^>]*top-card-layout__title[^>]*>([\s\S]*?)<\/h1>/i);
  const company =
    pick(html, /<a[^>]*topcard__org-name-link[^>]*>([\s\S]*?)<\/a>/i) ??
    pick(html, /<span[^>]*topcard__flavor[^>]*>([\s\S]*?)<\/span>/i);
  const location = pick(html, /<span[^>]*topcard__flavor--bullet[^>]*>([\s\S]*?)<\/span>/i);
  const posted = pick(html, /<span[^>]*posted-time-ago__text[^>]*>([\s\S]*?)<\/span>/i);
  const description = pick(
    html,
    /<div[^>]*show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>\s*(?:<button|<\/section|<\/div>)/i,
  );
  return { title, company, location, posted, description };
}

/** "2 weeks ago" → ISO date relative to now. */
export function relativeToIso(posted: string | null, now = new Date()): string | null {
  if (!posted) return null;
  const m = /(\d+)\s+(minute|hour|day|week|month)s?\s+ago/i.exec(posted);
  if (!m) return null;
  const n = Number(m[1]);
  const days = { minute: 0, hour: 0, day: 1, week: 7, month: 30 }[m[2]!.toLowerCase() as "day"] * n;
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

const UA = "JobPilot/1.0 (personal job-search assistant; one request per job the user shares)";

/** One request to LinkedIn's public job page for this ID. */
export async function fetchLinkedInJob(id: string, f: typeof fetch = fetch, now = new Date()) {
  const url = `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${id}`;
  let res: Response;
  try {
    res = await f(url, { headers: { "user-agent": UA, accept: "text/html" } });
  } catch (err) {
    throw new LinkedInBlockedError(
      `LinkedIn didn't respond (${err instanceof Error ? err.message : "network error"})`,
    );
  }
  if (!res.ok) throw new LinkedInBlockedError(`LinkedIn refused the request (${res.status})`);
  const p = parseLinkedInJobHtml(await res.text());
  if (!p.description || p.description.length < 200) {
    throw new LinkedInBlockedError("LinkedIn's public page didn't include the job description");
  }
  return {
    title: p.title,
    company: p.company,
    location: p.location,
    text: p.description,
    postedAt: relativeToIso(p.posted, now),
    applyUrl: `https://www.linkedin.com/jobs/view/${id}`,
    sourceRef: `linkedin:${id}`,
  };
}
