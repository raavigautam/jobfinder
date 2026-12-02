import { describe, expect, it, vi } from "vitest";
import { fetchJobPosting } from "./fetch-job";
import {
  fetchLinkedInJob,
  LinkedInBlockedError,
  linkedinJobId,
  parseLinkedInShareText,
  relativeToIso,
} from "./linkedin";
import { findOnCompanyAts, slugCandidates, titleSimilarity } from "./resolve";

const page = `
<section class="top-card-layout">
  <h2 class="top-card-layout__title font-sans">Senior Product Manager, Generative AI</h2>
  <a class="topcard__org-name-link topcard__flavor--black-link" href="#">Acme AI</a>
  <span class="topcard__flavor topcard__flavor--bullet">Seattle, WA</span>
  <span class="posted-time-ago__text topcard__flavor--metadata">2 weeks ago</span>
</section>
<div class="show-more-less-html__markup relative">
  <p>We are hiring a Senior PM to lead our LLM assistant.</p><ul><li>5+ years of product management</li>
  <li>Shipped ML or LLM products</li></ul>${"<p>More detail about the role and team. </p>".repeat(8)}
</div>
<button class="show-more-less-html__button">Show more</button>`;

describe("linkedin", () => {
  it("finds the job ID in every link shape", () => {
    expect(linkedinJobId("https://www.linkedin.com/jobs/view/4012345678/?trk=share")).toBe(
      "4012345678",
    );
    expect(linkedinJobId("https://www.linkedin.com/jobs/view/senior-pm-at-acme-4012345678")).toBe(
      "4012345678",
    );
    expect(
      linkedinJobId(
        "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678",
      ),
    ).toBe("4012345678");
    expect(linkedinJobId("https://www.linkedin.com/in/someone")).toBeNull();
    expect(linkedinJobId("https://example.com/jobs/view/4012345678")).toBeNull();
  });

  it("reads title and company from LinkedIn's share text", () => {
    expect(
      parseLinkedInShareText(
        "Check out this job at Acme AI: Senior Product Manager https://www.linkedin.com/jobs/view/1",
      ),
    ).toEqual({ company: "Acme AI", title: "Senior Product Manager" });
    expect(parseLinkedInShareText("Senior Product Manager at Acme AI | LinkedIn")).toEqual({
      title: "Senior Product Manager",
      company: "Acme AI",
    });
    expect(parseLinkedInShareText("https://www.linkedin.com/jobs/view/1")).toEqual({
      title: null,
      company: null,
    });
  });

  it("parses the public job page with one request", async () => {
    const f = vi.fn(async () => new Response(page));
    const j = await fetchLinkedInJob("4012345678", f as never, new Date("2026-12-02T00:00:00Z"));
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/4012345678",
    );
    expect(j).toMatchObject({
      title: "Senior Product Manager, Generative AI",
      company: "Acme AI",
      location: "Seattle, WA",
      postedAt: "2026-11-18",
      sourceRef: "linkedin:4012345678",
    });
    expect(j.text).toContain("5+ years of product management");
    expect(j.text).not.toContain("Show more");
  });

  it("reports a refusal or an empty page as LinkedInBlockedError", async () => {
    await expect(
      fetchLinkedInJob("1", (async () => new Response("", { status: 999 })) as never),
    ).rejects.toBeInstanceOf(LinkedInBlockedError);
    await expect(
      fetchLinkedInJob("1", (async () => new Response("<html>sign in</html>")) as never),
    ).rejects.toBeInstanceOf(LinkedInBlockedError);
  });

  it("is used by fetchJobPosting for LinkedIn links", async () => {
    const p = await fetchJobPosting(
      "https://www.linkedin.com/jobs/view/4012345678",
      (async () => new Response(page)) as never,
    );
    expect(p.source).toBe("linkedin");
  });

  it("converts 'N units ago' to a date", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    expect(relativeToIso("3 days ago", now)).toBe("2026-11-29");
    expect(relativeToIso("1 month ago", now)).toBe("2026-11-02");
    expect(relativeToIso("Reposted", now)).toBeNull();
  });
});

describe("find on the company's ATS", () => {
  it("guesses board slugs and matches titles loosely", () => {
    expect(slugCandidates("Acme AI, Inc.")).toEqual(["acmeai", "acme-ai", "acme"]);
    expect(
      titleSimilarity("Sr. PM, Generative AI", "Senior Product Manager - Generative AI"),
    ).toBeGreaterThan(0.8);
    expect(titleSimilarity("Senior PM, Ads", "Staff Software Engineer")).toBeLessThan(0.2);
  });

  it("returns the best-matching posting on Greenhouse, Lever or Ashby", async () => {
    const f = vi.fn(async (url: string) => {
      if (url.includes("boards-api.greenhouse.io/v1/boards/acmeai/jobs")) {
        return Response.json({
          jobs: [
            {
              title: "Senior Product Manager, Generative AI",
              absolute_url: "https://job-boards.greenhouse.io/acmeai/jobs/7",
            },
            { title: "Staff Engineer", absolute_url: "https://x/8" },
          ],
        });
      }
      return new Response("not found", { status: 404 });
    });
    const hit = await findOnCompanyAts(
      "Senior Product Manager, Generative AI",
      "Acme AI",
      f as never,
    );
    expect(hit?.url).toBe("https://job-boards.greenhouse.io/acmeai/jobs/7");
    expect(await findOnCompanyAts("Head of Sales", "Acme AI", f as never)).toBeNull();
  });
});
