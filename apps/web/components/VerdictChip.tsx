import type { Verdict } from "@jobpilot/core";

export function VerdictChip({
  verdict,
  score,
  status,
}: {
  verdict: Verdict | null;
  score?: number | null;
  status?: string;
}) {
  if (!verdict && status === "error") {
    return <span className="verdict verdict-attention">Paste text</span>;
  }
  if (!verdict) return <span className="verdict verdict-pending">…</span>;
  return (
    <span className={`verdict verdict-${verdict.toLowerCase()}`}>
      {verdict}
      {score != null ? ` ${score}` : ""}
    </span>
  );
}

/** Human label for a job's pipeline status. */
export function statusLabel(status: string): string {
  switch (status) {
    case "new":
      return "Queued";
    case "fetching":
      return "Reading the posting…";
    case "reading":
      return "Reading your screenshots…";
    case "resolving":
      return "Finding it on the company's careers site…";
    case "parsing":
      return "Extracting requirements…";
    case "evaluating":
      return "Scoring against your profile…";
    case "error":
      return "Needs attention";
    default:
      return status;
  }
}

export const PENDING = new Set([
  "new",
  "fetching",
  "reading",
  "resolving",
  "parsing",
  "evaluating",
]);
