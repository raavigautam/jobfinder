/** Query parameters that only track the click, never identify the posting. */
const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "gh_src",
  "lever-source",
  "lever-origin",
  "mc_cid",
  "mc_eid",
  "ref",
  "refid",
  "src",
  "source",
  "trk",
  "trackingid",
]);

const URL_RE = /https?:\/\/[^\s<>"']+/i;

/** First http(s) URL in free text (Android often puts the shared link in `text`). */
export function extractFirstUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = URL_RE.exec(text);
  if (!match) return null;
  // Strip trailing punctuation that is usually sentence, not URL.
  return match[0].replace(/[),.;:!?\]]+$/, "");
}

/**
 * Canonical form used for de-duplication (BRD §5.2 step 3): lower-case host,
 * no `www.`, no fragment, no tracking params, sorted query, no trailing slash.
 * Returns null for anything that is not an http(s) URL.
 */
export function canonicalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  url.protocol = "https:";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  url.hash = "";
  url.port = "";

  const kept = [...url.searchParams.entries()]
    .filter(([key]) => {
      const k = key.toLowerCase();
      return !k.startsWith("utm_") && !TRACKING_PARAMS.has(k);
    })
    .sort(([a], [b]) => a.localeCompare(b));
  url.search = new URLSearchParams(kept).toString();

  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString();
}
