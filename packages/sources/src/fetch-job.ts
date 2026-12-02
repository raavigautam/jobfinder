/**
 * Fetch one job posting from a URL (BRD §5.2 manual add).
 *
 * Greenhouse, Lever and Ashby links go through their public JSON APIs
 * (exact JD, no HTML scraping). Any other careers page is fetched once and
 * reduced to text. LinkedIn, Indeed and Glassdoor are never fetched
 * (CLAUDE.md guardrail): the caller asks the user to paste the JD instead.
 */
export interface FetchedPosting {
  source: "greenhouse" | "lever" | "ashby" | "web";
  title: string | null;
  company: string | null;
  location: string | null;
  text: string;
  applyUrl: string;
  postedAt: string | null;
  sourceRef: string | null;
}

export class BlockedSourceError extends Error {
  constructor(host: string) {
    super(`JobPilot doesn't open ${host} pages. Paste the job description text instead.`);
  }
}
export class FetchJobError extends Error {}

const BLOCKED = ["linkedin.com", "indeed.com", "glassdoor.com", "glassdoor.co.uk"];
const UA = "JobPilot/1.0 (personal job-search assistant; one request per posting)";

export function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase();
  return BLOCKED.some((b) => h === b || h.endsWith(`.${b}`));
}

/** Decodes the few HTML entities that appear in ATS content, then strips tags. */
export function htmlToText(html: string): string {
  const decoded = html
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
  return decoded
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Fetch = typeof fetch;

async function getJson(f: Fetch, url: string): Promise<unknown> {
  const res = await f(url, { headers: { "user-agent": UA, accept: "application/json" } });
  if (!res.ok) throw new FetchJobError(`${new URL(url).host} returned ${res.status}`);
  return res.json();
}

/** Recognises ATS job links and returns which API to call. */
export function detectAts(
  url: URL,
):
  | { kind: "greenhouse"; board: string; id: string }
  | { kind: "lever"; company: string; id: string }
  | { kind: "ashby"; org: string; id: string }
  | null {
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (host.endsWith("greenhouse.io")) {
    // boards.greenhouse.io/{board}/jobs/{id} · job-boards.greenhouse.io/{board}/jobs/{id}
    const i = parts.indexOf("jobs");
    if (i >= 1 && parts[i + 1])
      return { kind: "greenhouse", board: parts[i - 1]!, id: parts[i + 1]! };
    const gh = url.searchParams.get("gh_jid");
    if (gh && parts[0]) return { kind: "greenhouse", board: parts[0], id: gh };
  }
  if (host === "jobs.lever.co" && parts.length >= 2) {
    return { kind: "lever", company: parts[0]!, id: parts[1]! };
  }
  if (host === "jobs.ashbyhq.com" && parts.length >= 2) {
    return { kind: "ashby", org: parts[0]!, id: parts[1]! };
  }
  return null;
}

export async function fetchJobPosting(rawUrl: string, f: Fetch = fetch): Promise<FetchedPosting> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new FetchJobError("That isn't a valid URL");
  }
  if (isBlockedHost(url.hostname)) throw new BlockedSourceError(url.hostname.replace(/^www\./, ""));

  const ats = detectAts(url);
  if (ats?.kind === "greenhouse") {
    const j = (await getJson(
      f,
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ats.board)}/jobs/${encodeURIComponent(ats.id)}`,
    )) as {
      title?: string;
      content?: string;
      location?: { name?: string };
      absolute_url?: string;
      updated_at?: string;
      company_name?: string;
    };
    return {
      source: "greenhouse",
      title: j.title ?? null,
      company: j.company_name ?? null,
      location: j.location?.name ?? null,
      text: htmlToText(j.content ?? ""),
      applyUrl: j.absolute_url ?? rawUrl,
      postedAt: j.updated_at ?? null,
      sourceRef: `greenhouse:${ats.board}:${ats.id}`,
    };
  }
  if (ats?.kind === "lever") {
    const j = (await getJson(
      f,
      `https://api.lever.co/v0/postings/${encodeURIComponent(ats.company)}/${encodeURIComponent(ats.id)}?mode=json`,
    )) as {
      text?: string;
      descriptionPlain?: string;
      lists?: { text?: string; content?: string }[];
      additionalPlain?: string;
      categories?: { location?: string };
      hostedUrl?: string;
      createdAt?: number;
    };
    const lists = (j.lists ?? [])
      .map((l) => `${l.text ?? ""}\n${htmlToText(l.content ?? "")}`)
      .join("\n\n");
    return {
      source: "lever",
      title: j.text ?? null,
      company: ats.company,
      location: j.categories?.location ?? null,
      text: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join("\n\n").trim(),
      applyUrl: j.hostedUrl ?? rawUrl,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      sourceRef: `lever:${ats.company}:${ats.id}`,
    };
  }
  if (ats?.kind === "ashby") {
    const board = (await getJson(
      f,
      `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(ats.org)}?includeCompensation=true`,
    )) as {
      jobs?: {
        id?: string;
        title?: string;
        location?: string;
        descriptionPlain?: string;
        descriptionHtml?: string;
        jobUrl?: string;
        publishedAt?: string;
        compensation?: { compensationTierSummary?: string };
      }[];
    };
    const job = board.jobs?.find((x) => x.id === ats.id);
    if (!job) throw new FetchJobError("That Ashby posting is no longer listed");
    const comp = job.compensation?.compensationTierSummary;
    return {
      source: "ashby",
      title: job.title ?? null,
      company: ats.org,
      location: job.location ?? null,
      text: [
        job.descriptionPlain ?? htmlToText(job.descriptionHtml ?? ""),
        comp ? `Compensation: ${comp}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      applyUrl: job.jobUrl ?? rawUrl,
      postedAt: job.publishedAt ?? null,
      sourceRef: `ashby:${ats.org}:${ats.id}`,
    };
  }

  // Any other careers page: one fetch, reduced to text.
  const res = await f(url.toString(), {
    headers: { "user-agent": UA, accept: "text/html" },
    redirect: "follow",
  });
  if (!res.ok) throw new FetchJobError(`${url.hostname} returned ${res.status}`);
  const html = await res.text();
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? null;
  const text = htmlToText(html).slice(0, 60_000);
  if (text.length < 400) {
    throw new FetchJobError(
      "Couldn't read the job description from that page (it may need JavaScript or a login). Paste the text instead.",
    );
  }
  return {
    source: "web",
    title: title ? htmlToText(title) : null,
    company: null,
    location: null,
    text,
    applyUrl: url.toString(),
    postedAt: null,
    sourceRef: null,
  };
}
