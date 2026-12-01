import {
  EmptyShareError,
  tokenMatches,
  type SharePayload,
  type SaveShareResult,
} from "@jobpilot/core";

export const SHARE_TOKEN_HEADER = "x-share-token";

export interface ShareDeps {
  /** Email of the signed-in, allow-listed user, or null. */
  getSessionEmail: () => Promise<string | null>;
  shareToken: string | undefined;
  save: (payload: SharePayload) => Promise<SaveShareResult>;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Accepts the PWA share_target form post, JSON (iOS Shortcut) or plain text. */
export async function readSharePayload(req: Request): Promise<SharePayload> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return { title: str(body.title), text: str(body.text), url: str(body.url) };
  }
  if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData();
    return {
      title: str(form.get("title")),
      text: str(form.get("text")),
      url: str(form.get("url")),
    };
  }
  return { text: await req.text() };
}

/** Relative Location, so the redirect never leaks Railway's internal host. */
const seeOther = (location: string) =>
  new Response(null, { status: 303, headers: { Location: location } });

const isFormPost = (req: Request) => {
  const type = req.headers.get("content-type") ?? "";
  return type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded");
};

/**
 * POST /api/share-target. Auth: a valid session for ALLOWED_EMAIL, or the
 * SHARE_TOKEN header. Browser form posts get a 303 to the Jobs tab; API
 * callers get JSON.
 */
export async function handleShareTarget(req: Request, deps: ShareDeps): Promise<Response> {
  const viaToken = tokenMatches(req.headers.get(SHARE_TOKEN_HEADER), deps.shareToken);
  const viaSession = viaToken ? false : Boolean(await deps.getSessionEmail());
  const browser = !viaToken && isFormPost(req);

  if (!viaToken && !viaSession) {
    if (browser) return seeOther("/signin?callbackUrl=/jobs");
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let result: SaveShareResult;
  try {
    result = await deps.save(await readSharePayload(req));
  } catch (err) {
    if (err instanceof EmptyShareError) {
      return Response.json({ ok: false, error: err.message }, { status: 400 });
    }
    throw err;
  }

  if (browser) {
    return seeOther(`/jobs?shared=${result.jobId}`);
  }
  return Response.json(
    { ok: true, id: result.jobId, created: result.created },
    { status: result.created ? 201 : 200 },
  );
}
