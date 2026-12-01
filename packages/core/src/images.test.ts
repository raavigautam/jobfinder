import { describe, expect, it } from "vitest";
import { ImageError, MAX_IMAGES, sniffImageMime, validateScreenshots } from "./images";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");

describe("screenshots", () => {
  it("detects the real type from magic bytes, ignoring the file name", () => {
    expect(sniffImageMime(png)).toBe("image/png");
    expect(sniffImageMime(jpeg)).toBe("image/jpeg");
    expect(sniffImageMime(webp)).toBe("image/webp");
    expect(sniffImageMime(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    const [v] = validateScreenshots([{ name: "shot.png", bytes: jpeg }]);
    expect(v?.mimeType).toBe("image/jpeg");
  });

  it("rejects non-images, oversized files and too many files", () => {
    expect(() =>
      validateScreenshots([{ name: "cv.pdf", bytes: new Uint8Array([1, 2, 3]) }]),
    ).toThrow(ImageError);
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(png);
    expect(() => validateScreenshots([{ name: "big.png", bytes: big }])).toThrow(
      "larger than 5 MB",
    );
    const many = Array.from({ length: MAX_IMAGES + 1 }, (_, i) => ({
      name: `${i}.png`,
      bytes: png,
    }));
    expect(() => validateScreenshots(many)).toThrow("at most 10");
  });
});
