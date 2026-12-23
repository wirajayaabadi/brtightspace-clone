import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { touchCatalog } from "@/modules/inventory/index";
import { csrfTokenFor, type RequestContext, resolveSession, safeEqual, type SessionActor } from "@/modules/platform/index";
import { config } from "@/shared/config";
import { db } from "@/shared/db";
import { AppError, type ErrorCode, isAppError, isUniqueViolation } from "@/shared/errors";
import { isLocale, LOCALE_COOKIE, type Translate, translator } from "@/shared/i18n/index";
import { log } from "@/shared/logger";
import { KUKI } from "./kuki";

/**
 * Shared frame of every `/api/v1` Route Handler, so each operation only maps the request to a
 * use case. It provides, in this order: request id, language, session, CSRF check, JSON body,
 * If-Match, Idempotency-Key replay, and the error body of the contract
 * (`{ code, message, requestId, fields? }`, `fields` being the names of the refused fields). Authorisation itself stays in the use case.
 */

export type ApiContext<P> = {
  request: Request;
  url: URL;
  params: P;
  /** Signed-in account. Never null when the operation was declared with `auth: true`. */
  actor: SessionActor | null;
  sessionToken: string | null;
  ctx: RequestContext;
  body: Record<string, unknown>;
  /** Version from If-Match, when the operation asks for one. */
  version: number | undefined;
  t: Translate;
};

type Options = {
  /** A session is required (401 without one). */
  auth?: boolean;
  /** State-changing operation: JSON body, CSRF protection and, with a session, Idempotency-Key. */
  mutation?: boolean;
  /** Set to false for mutations where a replay is harmless and nothing is worth storing (logout). */
  idempotent?: boolean;
  /** The operation changes an existing object and needs its version in If-Match. */
  ifMatch?: boolean;
  /** Success status. Default 200. */
  status?: number;
};

const json = (body: unknown, status: number, requestId: string): Response =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Request-Id": requestId } });

function errorResponse(code: ErrorCode | "internal", status: number, t: Translate, requestId: string, fields?: Record<string, string>): Response {
  // The contract's Error schema carries the names of the refused fields, nothing else.
  const names = fields ? Object.keys(fields) : [];
  return json({ code, message: code === "internal" ? t("error.unexpected") : t.dynamic(`error.${code}`, undefined, t("error.unexpected")), requestId, ...(names.length ? { fields: names } : {}) }, status, requestId);
}

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

export function endpoint<P = Record<string, never>>(options: Options, handler: (c: ApiContext<P>) => Promise<unknown>) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const started = Date.now();
    const url = new URL(request.url);
    const jar = await cookies();
    const cookieLocale = jar.get(LOCALE_COOKIE)?.value;
    const t = translator(isLocale(cookieLocale) ? cookieLocale : /^en\b/i.test(request.headers.get("accept-language") ?? "") ? "en" : "id");
    let response: Response;
    let pending: { accountId: string; key: string } | null = null;
    try {
      const sessionToken = jar.get(KUKI)?.value ?? null;
      const actor = sessionToken ? await resolveSession(sessionToken) : null;
      if (options.auth && !actor) throw new AppError("unauthenticated");

      let body: Record<string, unknown> = {};
      let version: number | undefined;
      if (options.mutation) {
        if (actor && sessionToken) {
          // Cookie session: the caller proves it can read the token issued at login.
          if (!safeEqual(request.headers.get("x-csrf-token") ?? "", csrfTokenFor(sessionToken))) throw new AppError("csrf");
        } else {
          // No session yet (registration, login, recovery): a cross-site browser request is refused by origin.
          const origin = request.headers.get("origin");
          if (origin && origin !== new URL(config().appBaseUrl).origin && origin !== url.origin) throw new AppError("csrf");
        }
        const text = await request.text();
        if (text) {
          let parsed: unknown;
          try { parsed = JSON.parse(text); } catch { return errorResponse("invalid_input", 400, t, requestId, { _: "validation.json" }); }
          if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return errorResponse("invalid_input", 400, t, requestId, { _: "validation.json" });
          body = parsed as Record<string, unknown>;
        }
        if (options.ifMatch) {
          const match = /^(?:W\/)?"?(\d+)"?$/.exec(request.headers.get("if-match") ?? "");
          if (!match) return errorResponse("invalid_input", 400, t, requestId, { "If-Match": "validation.if_match" });
          version = Number(match[1]);
        }
        if (actor && options.idempotent !== false) {
          const key = request.headers.get("idempotency-key") ?? "";
          if (!IDEMPOTENCY_KEY.test(key)) return errorResponse("invalid_input", 400, t, requestId, { "Idempotency-Key": "validation.idempotency_key" });
          const hash = crypto.createHash("sha256").update(`${request.method} ${url.pathname}\n${request.headers.get("if-match") ?? ""}\n${JSON.stringify(body)}`).digest("hex");
          try {
            await db.query("INSERT INTO idempotency_key (account_id, key, request_hash) VALUES ($1, $2, $3)", [actor.accountId, key, hash]);
            pending = { accountId: actor.accountId, key };
          } catch (e) {
            if (!isUniqueViolation(e)) throw e;
            const [stored] = await db.query<{ request_hash: string; status: number | null; response: unknown }>("SELECT request_hash, status, response FROM idempotency_key WHERE account_id = $1 AND key = $2", [actor.accountId, key]);
            // Same key, other request, or the first request has not finished: never run the effect twice.
            if (!stored || stored.request_hash !== hash || stored.status === null) throw new AppError("conflict", { detail: "idempotency_key_reused" });
            const replay = json(stored.response, stored.status, requestId);
            replay.headers.set("Idempotent-Replay", "true");
            return replay;
          }
        }
      }

      const result = await handler({ request, url, params: await context.params, actor, sessionToken, ctx: { requestId, userAgent: request.headers.get("user-agent") }, body, version, t });
      // A write may have changed what the public catalogue shows: the next read checks its version at once.
      if (options.mutation) touchCatalog();
      const status = options.status ?? 200;
      response = json(result ?? null, status, requestId);
      if (pending) await db.query("UPDATE idempotency_key SET status = $3, response = $4 WHERE account_id = $1 AND key = $2", [pending.accountId, pending.key, status, JSON.stringify(result ?? null)]);
    } catch (e) {
      // A failed request leaves no key behind, so the caller can correct it and retry with the same key.
      if (pending) await db.query("DELETE FROM idempotency_key WHERE account_id = $1 AND key = $2", [pending.accountId, pending.key]).catch(() => undefined);
      if (isAppError(e)) response = errorResponse(e.code, e.status, t, requestId, e.fieldErrors);
      else {
        log.error("api request failed", { requestId, path: url.pathname, error: e });
        response = errorResponse("internal", 500, t, requestId);
      }
    }
    log.info("api", { requestId, method: request.method, path: url.pathname, status: response.status, ms: Date.now() - started });
    return response;
  };
}

/** Reads a string field of the JSON body; anything else becomes undefined and fails validation in the use case. */
export const text = (body: Record<string, unknown>, name: string): string | undefined => (typeof body[name] === "string" ? (body[name] as string) : undefined);


/**
 * Frame of the few operations whose body is not JSON: the content of a private file. A session is
 * always required; a write also needs the CSRF token. Errors use the contract's error body.
 * The handler builds the response itself.
 */
export function binaryEndpoint<P = Record<string, never>>(options: { write?: boolean }, handler: (c: { request: Request; params: P; actor: SessionActor; ctx: RequestContext }) => Promise<Response>) {
  return async (request: Request, context: { params: Promise<P> }): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const started = Date.now();
    const url = new URL(request.url);
    const jar = await cookies();
    const cookieLocale = jar.get(LOCALE_COOKIE)?.value;
    const t = translator(isLocale(cookieLocale) ? cookieLocale : /^en\b/i.test(request.headers.get("accept-language") ?? "") ? "en" : "id");
    let response: Response;
    try {
      const sessionToken = jar.get(KUKI)?.value ?? null;
      const actor = sessionToken ? await resolveSession(sessionToken) : null;
      if (!actor || !sessionToken) throw new AppError("unauthenticated");
      if (options.write && !safeEqual(request.headers.get("x-csrf-token") ?? "", csrfTokenFor(sessionToken))) throw new AppError("csrf");
      response = await handler({ request, params: await context.params, actor, ctx: { requestId, userAgent: request.headers.get("user-agent") } });
      response.headers.set("X-Request-Id", requestId);
    } catch (e) {
      if (isAppError(e)) response = errorResponse(e.code, e.status, t, requestId, e.fieldErrors);
      else {
        log.error("api request failed", { requestId, path: url.pathname, error: e });
        response = errorResponse("internal", 500, t, requestId);
      }
    }
    log.info("api", { requestId, method: request.method, path: url.pathname, status: response.status, ms: Date.now() - started });
    return response;
  };
}

/** Response that hands out a private file: never cached, never sniffed, never run as a page. */
export function fileResponse(bytes: Buffer, file: { name: string; mediaType: string }): Response {
  const ascii = file.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Response(new Uint8Array(bytes), { status: 200, headers: {
    "Content-Type": file.mediaType, "Content-Length": String(bytes.length), "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}
