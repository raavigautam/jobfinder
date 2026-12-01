/**
 * CV / LinkedIn-export text extraction (BRD §5.1 builder flow).
 * PDFs via unpdf, DOCX via mammoth, plain text as-is. Runs server-side only.
 */
export const MAX_CV_BYTES = 10 * 1024 * 1024;

export type CvKind = "pdf" | "docx" | "txt";

export class CvError extends Error {}

export function detectCvKind(fileName: string, mimeType: string | null | undefined): CvKind {
  const name = fileName.toLowerCase();
  if (mimeType === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx")
  )
    return "docx";
  if (mimeType === "text/plain" || name.endsWith(".txt") || name.endsWith(".md")) return "txt";
  throw new CvError("Upload a PDF, DOCX or TXT file");
}

/** Collapse runs of blank lines/spaces so token counts stay low; keeps line structure. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function extractCvText(
  bytes: Uint8Array,
  fileName: string,
  mimeType?: string | null,
): Promise<{ kind: CvKind; text: string }> {
  if (bytes.byteLength === 0) throw new CvError("The file is empty");
  if (bytes.byteLength > MAX_CV_BYTES) throw new CvError("The file is larger than 10 MB");
  const kind = detectCvKind(fileName, mimeType);

  let text: string;
  if (kind === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const res = await extractText(pdf, { mergePages: true });
    text = Array.isArray(res.text) ? res.text.join("\n") : res.text;
  } else if (kind === "docx") {
    const mammoth = await import("mammoth");
    const res = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    text = res.value;
  } else {
    text = new TextDecoder().decode(bytes);
  }

  const clean = normalizeText(text);
  if (clean.length < 200) {
    throw new CvError(
      "Couldn't read enough text from that file (is it a scanned image?). Try a text-based PDF or DOCX.",
    );
  }
  return { kind, text: clean };
}
