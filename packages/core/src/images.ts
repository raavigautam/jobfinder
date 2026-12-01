/**
 * Screenshots of the candidate's own LinkedIn profile (BRD §5.1 builder
 * sources). Not scraping: the user uploads images of their own page.
 * Limits follow the Claude API image limits.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGES = 10;

export type ImageMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export class ImageError extends Error {}

/** Detects the real type from magic bytes, not the (spoofable) file name. */
export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  const b = bytes;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (
    b.length >= 12 &&
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return "image/webp";
  return null;
}

export function validateScreenshots(
  files: { name: string; bytes: Uint8Array }[],
): { name: string; bytes: Uint8Array; mimeType: ImageMime }[] {
  if (files.length > MAX_IMAGES) {
    throw new ImageError(`Upload at most ${MAX_IMAGES} screenshots`);
  }
  return files.map((f) => {
    if (f.bytes.byteLength > MAX_IMAGE_BYTES) {
      throw new ImageError(`${f.name} is larger than 5 MB; crop it or take a smaller screenshot`);
    }
    const mimeType = sniffImageMime(f.bytes);
    if (!mimeType) throw new ImageError(`${f.name} isn't a PNG, JPEG, WebP or GIF image`);
    return { ...f, mimeType };
  });
}
