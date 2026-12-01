import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CvError, detectCvKind, extractCvText, normalizeText } from "./cv";

const fixture = (n: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`../test-fixtures/${n}`, import.meta.url))));

describe("extractCvText", () => {
  it("reads a text-based PDF", async () => {
    const { kind, text } = await extractCvText(fixture("cv.pdf"), "cv.pdf", "application/pdf");
    expect(kind).toBe("pdf");
    expect(text).toContain("Senior Product Manager");
    expect(text).toContain("one-click pay");
  });

  it("reads a DOCX", async () => {
    const { kind, text } = await extractCvText(fixture("cv.docx"), "CV.DOCX", null);
    expect(kind).toBe("docx");
    expect(text).toContain("Shopco");
  });

  it("rejects unsupported, empty and unreadable files", async () => {
    expect(() => detectCvKind("photo.png", "image/png")).toThrow(CvError);
    await expect(extractCvText(new Uint8Array(), "cv.pdf")).rejects.toThrow("empty");
    await expect(extractCvText(new TextEncoder().encode("too short"), "cv.txt")).rejects.toThrow(
      "Couldn't read enough text",
    );
  });
});

describe("normalizeText", () => {
  it("collapses whitespace but keeps line structure", () => {
    expect(normalizeText("a  \t b\r\n\n\n\n c ")).toBe("a b\n\nc");
  });
});
