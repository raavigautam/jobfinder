import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

describe("PWA manifest", () => {
  const manifest = JSON.parse(readFileSync(here("./public/manifest.webmanifest"), "utf8"));

  it("is installable as a standalone app named JobPilot", () => {
    expect(manifest.name).toBe("JobPilot");
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    for (const icon of manifest.icons) expect(existsSync(here(`./public${icon.src}`))).toBe(true);
  });

  it("has a share_target that POSTs to /api/share-target", () => {
    expect(manifest.share_target).toMatchObject({
      action: "/api/share-target",
      method: "POST",
      params: { title: "title", text: "text", url: "url" },
    });
  });
});

describe("proxy matcher", () => {
  const src = readFileSync(here("./proxy.ts"), "utf8");
  const pattern = /matcher:\s*\[\s*"([^"]+)"/.exec(src)?.[1];
  const protectedPath = (p: string) => new RegExp(`^${pattern}$`).test(p);

  it("protects pages and API routes", () => {
    expect(pattern).toBeDefined();
    for (const p of ["/", "/inbox", "/jobs", "/tracker", "/prep", "/profile", "/api/jobs"]) {
      expect(protectedPath(p), p).toBe(true);
    }
  });

  it("leaves health, sign-in, auth callbacks and PWA assets public", () => {
    for (const p of [
      "/api/health",
      "/signin",
      "/api/auth/callback/google",
      "/manifest.webmanifest",
      "/sw.js",
      "/icons/icon-192.png",
    ]) {
      expect(protectedPath(p), p).toBe(false);
    }
  });

  it("leaves share-target to its own session-or-token check", () => {
    expect(protectedPath("/api/share-target")).toBe(false);
  });
});
