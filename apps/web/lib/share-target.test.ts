import { describe, expect, it, vi } from "vitest";
import { EmptyShareError, type SharePayload } from "@jobpilot/core";
import { handleShareTarget, SHARE_TOKEN_HEADER, type ShareDeps } from "./share-target";

const TOKEN = "t".repeat(32);
const URL_BASE = "https://jobpilot.example/api/share-target";

function deps(overrides: Partial<ShareDeps> = {}) {
  const save = vi.fn(async (_p: SharePayload) => ({ jobId: "job-1", created: true }));
  return {
    save,
    deps: { getSessionEmail: async () => null, shareToken: TOKEN, save, ...overrides },
  };
}

function form(fields: Record<string, string>, headers: Record<string, string> = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request(URL_BASE, { method: "POST", body, headers });
}

function json(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_BASE, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("POST /api/share-target", () => {
  it("rejects API callers with no session and no token", async () => {
    const { deps: d, save } = deps();
    const res = await handleShareTarget(json({ url: "https://x.test/1" }), d);
    expect(res.status).toBe(401);
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects a wrong token", async () => {
    const { deps: d, save } = deps();
    const res = await handleShareTarget(
      json({ url: "https://x.test/1" }, { [SHARE_TOKEN_HEADER]: "nope" }),
      d,
    );
    expect(res.status).toBe(401);
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects any token when SHARE_TOKEN is unset", async () => {
    const { deps: d } = deps({ shareToken: undefined });
    const res = await handleShareTarget(
      json({ url: "https://x.test/1" }, { [SHARE_TOKEN_HEADER]: "" }),
      d,
    );
    expect(res.status).toBe(401);
  });

  it("sends a signed-out browser share to sign-in", async () => {
    const { deps: d } = deps();
    const res = await handleShareTarget(form({ url: "https://x.test/1" }), d);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/signin?callbackUrl=/jobs");
  });

  it("accepts the iOS Shortcut JSON post with the token", async () => {
    const { deps: d, save } = deps();
    const res = await handleShareTarget(
      json({ url: "https://x.test/1", title: "PM" }, { [SHARE_TOKEN_HEADER]: TOKEN }),
      d,
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true, id: "job-1", created: true });
    expect(save).toHaveBeenCalledWith({ url: "https://x.test/1", title: "PM", text: null });
  });

  it("returns 200 for a duplicate", async () => {
    const { deps: d } = deps({ save: async () => ({ jobId: "job-1", created: false }) });
    const res = await handleShareTarget(
      json({ url: "https://x.test/1" }, { [SHARE_TOKEN_HEADER]: TOKEN }),
      d,
    );
    expect(res.status).toBe(200);
  });

  it("redirects a signed-in Android share to the Jobs tab", async () => {
    const { deps: d, save } = deps({ getSessionEmail: async () => "me@example.com" });
    const res = await handleShareTarget(form({ title: "Senior PM", text: "https://x.test/2" }), d);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/jobs/job-1");
    expect(save).toHaveBeenCalledWith({
      title: "Senior PM",
      text: "https://x.test/2",
      url: null,
      images: [],
    });
  });

  it("returns 400 for an empty share", async () => {
    const { deps: d } = deps({
      getSessionEmail: async () => "me@example.com",
      save: async () => {
        throw new EmptyShareError();
      },
    });
    const res = await handleShareTarget(json({}), d);
    expect(res.status).toBe(400);
  });
});
