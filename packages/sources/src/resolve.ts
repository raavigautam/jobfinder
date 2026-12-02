/**
 * Find a job on the company's own ATS board (Greenhouse, Lever, Ashby) from
 * its title and company: the usual home of a role first seen on LinkedIn.
 * Board names are guessed from the company name; titles are fuzzy-matched.
 */
const UA = "JobPilot/1.0 (personal job-search assistant)";

const ABBREV: Record<string, string> = {
  sr: "senior",
  snr: "senior",
  jr: "junior",
  pm: "product manager",
  tpm: "technical program manager",
  mgr: "manager",
  eng: "engineering",
  ml: "machine learning",
  ai: "ai",
  gen: "generative",
};

export function normaliseTitle(t: string): string[] {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => (ABBREV[w] ?? w).split(" "))
    .filter((w) => !["the", "a", "an", "of", "and", "for", "to", "remote", "hybrid"].includes(w));
}

/** Token overlap (Jaccard) between two titles, 0–1. */
export function titleSimilarity(a: string, b: string): number {
  const A = new Set(normaliseTitle(a));
  const B = new Set(normaliseTitle(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Likely board slugs for a company name: "Acme AI, Inc." → acmeai, acme-ai, acme. */
export function slugCandidates(company: string): string[] {
  const base = company
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company|technologies|labs?)\b\.?/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!base.length) return [];
  const out = [base.join(""), base.join("-"), base[0]!];
  return [...new Set(out)].slice(0, 3);
}

interface Candidate {
  title: string;
  url: string;
}

async function json(f: typeof fetch, url: string): Promise<unknown | null> {
  try {
    const r = await f(url, { headers: { "user-agent": UA, accept: "application/json" } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

async function boardJobs(f: typeof fetch, slug: string): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const gh = (await json(f, `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`)) as {
    jobs?: { title?: string; absolute_url?: string }[];
  } | null;
  for (const j of gh?.jobs ?? [])
    if (j.title && j.absolute_url) out.push({ title: j.title, url: j.absolute_url });
  const lever = (await json(f, `https://api.lever.co/v0/postings/${slug}?mode=json`)) as
    { text?: string; hostedUrl?: string }[] | null;
  if (Array.isArray(lever))
    for (const j of lever) if (j.text && j.hostedUrl) out.push({ title: j.text, url: j.hostedUrl });
  const ashby = (await json(f, `https://api.ashbyhq.com/posting-api/job-board/${slug}`)) as {
    jobs?: { title?: string; jobUrl?: string }[];
  } | null;
  for (const j of ashby?.jobs ?? [])
    if (j.title && j.jobUrl) out.push({ title: j.title, url: j.jobUrl });
  return out;
}

/** Best match on the company's ATS boards, or null. At most 9 small requests. */
export async function findOnCompanyAts(
  title: string,
  company: string,
  f: typeof fetch = fetch,
  minSimilarity = 0.6,
): Promise<{ url: string; title: string; similarity: number } | null> {
  let best: { url: string; title: string; similarity: number } | null = null;
  for (const slug of slugCandidates(company)) {
    for (const c of await boardJobs(f, slug)) {
      const similarity = titleSimilarity(title, c.title);
      if (similarity >= minSimilarity && (!best || similarity > best.similarity)) {
        best = { url: c.url, title: c.title, similarity };
      }
    }
    if (best && best.similarity >= 0.9) break;
  }
  return best;
}
