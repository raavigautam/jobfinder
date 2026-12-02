import { describe, expect, it, vi } from "vitest";
import {
  BlockedSourceError,
  detectAts,
  fetchJobPosting,
  FetchJobError,
  htmlToText,
} from "./fetch-job";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("detectAts", () => {
  it("recognises Greenhouse, Lever and Ashby job links", () => {
    expect(detectAts(new URL("https://job-boards.greenhouse.io/anthropic/jobs/4012345"))).toEqual({
      kind: "greenhouse",
      board: "anthropic",
      id: "4012345",
    });
    expect(detectAts(new URL("https://jobs.lever.co/acme/1f2e-3d4c"))).toEqual({
      kind: "lever",
      company: "acme",
      id: "1f2e-3d4c",
    });
    expect(detectAts(new URL("https://jobs.ashbyhq.com/openai/abc-123"))).toEqual({
      kind: "ashby",
      org: "openai",
      id: "abc-123",
    });
    expect(detectAts(new URL("https://careers.example.com/job/1"))).toBeNull();
  });
});

describe("fetchJobPosting", () => {
  it("never fetches LinkedIn, Indeed or Glassdoor", async () => {
    const f = vi.fn();
    for (const u of [
      "https://www.linkedin.com/jobs/view/123",
      "https://uk.indeed.com/viewjob?jk=1",
      "https://www.glassdoor.com/job-listing/x",
    ]) {
      await expect(fetchJobPosting(u, f as never)).rejects.toBeInstanceOf(BlockedSourceError);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("uses the Greenhouse API and decodes its escaped HTML", async () => {
    const f = vi.fn(async () =>
      json({
        title: "Senior PM, Claude",
        company_name: "Anthropic",
        location: { name: "Seattle, WA" },
        content:
          "&lt;p&gt;Own the roadmap&lt;/p&gt;&lt;ul&gt;&lt;li&gt;5+ years PM&lt;/li&gt;&lt;/ul&gt;",
        absolute_url: "https://job-boards.greenhouse.io/anthropic/jobs/1",
        updated_at: "2026-11-20T00:00:00Z",
      }),
    );
    const p = await fetchJobPosting(
      "https://job-boards.greenhouse.io/anthropic/jobs/1",
      f as never,
    );
    expect(f).toHaveBeenCalledWith(
      "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/1",
      expect.anything(),
    );
    expect(p).toMatchObject({
      source: "greenhouse",
      title: "Senior PM, Claude",
      company: "Anthropic",
      location: "Seattle, WA",
    });
    expect(p.text).toContain("Own the roadmap");
    expect(p.text).toContain("• 5+ years PM");
  });

  it("finds the posting in an Ashby board", async () => {
    const f = vi.fn(async () =>
      json({
        jobs: [
          {
            id: "abc",
            title: "Group PM",
            descriptionPlain: "Lead growth",
            compensation: { compensationTierSummary: "$250K – $300K" },
          },
        ],
      }),
    );
    const p = await fetchJobPosting("https://jobs.ashbyhq.com/acme/abc", f as never);
    expect(p.text).toContain("Compensation: $250K – $300K");
  });

  it("reduces other careers pages to text and rejects pages with too little", async () => {
    const long =
      "<html><title>PM role</title><script>x()</script><p>" +
      "Real job text. ".repeat(60) +
      "</p></html>";
    const ok = await fetchJobPosting(
      "https://careers.example.com/1",
      (async () => new Response(long)) as never,
    );
    expect(ok.source).toBe("web");
    expect(ok.title).toBe("PM role");
    expect(ok.text).not.toContain("x()");
    await expect(
      fetchJobPosting(
        "https://careers.example.com/2",
        (async () => new Response("<div id=app></div>")) as never,
      ),
    ).rejects.toBeInstanceOf(FetchJobError);
  });

  it("reports HTTP errors", async () => {
    await expect(
      fetchJobPosting("https://jobs.lever.co/acme/1", (async () => json({}, 404)) as never),
    ).rejects.toThrow("404");
  });
});

describe("htmlToText", () => {
  it("strips tags, scripts and entities", () => {
    expect(htmlToText("<p>A &amp; B</p><script>evil()</script><br>C")).toBe("A & B\n\nC");
  });
});
