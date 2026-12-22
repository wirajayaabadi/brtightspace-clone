/** Random tokens for sessions and one-time links. Only the SHA-256 digest is ever stored. */
import crypto from "node:crypto";

export const newToken = (): string => crypto.randomBytes(32).toString("hex");
export const isTokenShaped = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
export const digest = (token: string): string => crypto.createHash("sha256").update(token).digest("hex");
/** CSRF token bound to the session: derivable from the session cookie, useless without it. */
export const csrfTokenFor = (sessionToken: string): string => crypto.createHash("sha256").update(`csrf:${sessionToken}`).digest("hex");
export const safeEqual = (a: string, b: string): boolean => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
