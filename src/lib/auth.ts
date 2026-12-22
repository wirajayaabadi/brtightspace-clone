import "server-only";
import crypto from "node:crypto";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { type Role, type RequestContext, resolveSession, type SessionActor } from "@/modules/platform/index";
import { log } from "@/shared/logger";
import { safeReturnPath } from "@/shared/return-path";
import { KUKI } from "./kuki";

export { KUKI, safeReturnPath };
export type { SessionActor };

/**
 * The signed-in account, or null. This is the single place where the session cookie is read
 * (Data Access Layer). Role, organisation and PIC status come from the database on every request,
 * so a revoked session or a PIC change takes effect at once; the result is deliberately not cached
 * across requests.
 *
 * Reads cookies, so the calling component must sit inside <Suspense>. `io()` defers the database
 * lookup to a real request: with Partial Prefetching `cookies()` may already resolve at prerender.
 */
export const getActor = cache(async (): Promise<SessionActor | null> => {
  const token = (await cookies()).get(KUKI)?.value;
  await io();
  if (!token) return null;
  try {
    return await resolveSession(token);
  } catch (e) {
    // Database unreachable: the marketplace stays usable, the visitor is treated as signed out.
    log.error("session lookup failed", { error: e });
    return null;
  }
});

const loginAddress = (returnTo?: string): string => (returnTo ? `/?masuk=1&kembali=${encodeURIComponent(returnTo)}` : "/?masuk=1");

/** For pages and actions that need a signed-in account. Redirects to the home page with the sign-in form open. */
export async function requireActor(returnTo?: string): Promise<SessionActor> {
  const actor = await getActor();
  if (!actor) redirect(loginAddress(returnTo));
  return actor;
}

/**
 * For every workspace page. A tenant or dealer whose basic profile is not finished is sent back
 * to the step where they stopped (BR-005).
 */
export async function requireWorkspaceActor(returnTo?: string): Promise<SessionActor> {
  const actor = await requireActor(returnTo);
  if (!actor.onboardingCompleted) redirect("/onboarding");
  return actor;
}

/** For pages of specific roles. Other roles are sent to their own overview, without details. */
export async function requireRole(roles: Role[], returnTo?: string): Promise<SessionActor> {
  const actor = await requireWorkspaceActor(returnTo);
  if (!roles.includes(actor.role)) redirect("/dashboard");
  return actor;
}

export async function requestContext(): Promise<RequestContext> {
  const h = await headers();
  return { requestId: crypto.randomUUID(), userAgent: h.get("user-agent") };
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(KUKI, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(KUKI);
}

export async function sessionToken(): Promise<string | undefined> {
  return (await cookies()).get(KUKI)?.value;
}
