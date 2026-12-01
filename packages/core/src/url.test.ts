import { describe, expect, it } from "vitest";
import { canonicalizeUrl, extractFirstUrl } from "./url";

describe("canonicalizeUrl", () => {
  it("strips tracking params, fragment, www and trailing slash", () => {
    expect(
      canonicalizeUrl("http://WWW.Example.com/jobs/123/?utm_source=x&gh_src=abc&b=2&a=1#apply"),
    ).toBe("https://example.com/jobs/123?a=1&b=2");
  });

  it("treats LinkedIn share links with tracking as the same posting", () => {
    const a = canonicalizeUrl("https://www.linkedin.com/jobs/view/4012345678/?trk=share&refId=xyz");
    const b = canonicalizeUrl("https://linkedin.com/jobs/view/4012345678");
    expect(a).toBe(b);
  });

  it("rejects non-http URLs and junk", () => {
    expect(canonicalizeUrl("javascript:alert(1)")).toBeNull();
    expect(canonicalizeUrl("not a url")).toBeNull();
    expect(canonicalizeUrl("")).toBeNull();
  });
});

describe("extractFirstUrl", () => {
  it("finds a URL inside shared text", () => {
    expect(extractFirstUrl("Check this role: https://jobs.lever.co/acme/abc-123. Thoughts?")).toBe(
      "https://jobs.lever.co/acme/abc-123",
    );
  });

  it("returns null when there is none", () => {
    expect(extractFirstUrl("Senior PM, Acme, Seattle")).toBeNull();
  });
});
