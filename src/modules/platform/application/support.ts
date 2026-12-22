/** Shared helpers for platform use cases: request context, mail outbox, notifications, auth links. */
import crypto from "node:crypto";
import { config } from "../../../shared/config.ts";
import type { Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { type Action, type Actor, decide, type Target } from "../domain/policy.ts";
import { recordAudit } from "../../../shared/audit.ts";
import { digest, newToken } from "../domain/tokens.ts";

export type RequestContext = { requestId?: string | null; userAgent?: string | null };

/** The signed-in account as use cases see it: policy facts plus display fields. */
export type SessionActor = Actor & {
  sessionId: string;
  name: string;
  email: string;
  locale: "id" | "en";
  organizationName: string | null;
  organizationVerification: "unverified" | "verified" | null;
  onboardingStep: string | null;
};

/**
 * Checks the policy and throws AppError("forbidden") when denied. A denial is audited,
 * because repeated denials are a signal worth reviewing.
 */
export async function authorize(db: Db, actor: Actor | null, action: Action, target: Target = {}, ctx: RequestContext = {}, object?: { type: string; id?: string | null }): Promise<void> {
  const decision = decide(actor, action, target);
  if (decision.allowed) return;
  if (actor) {
    await recordAudit(db, {
      action, objectType: object?.type ?? "policy", objectId: object?.id ?? null, actor: { accountId: actor.accountId, role: actor.role },
      organizationId: target.organizationId ?? null, outcome: "denied", reason: decision.reason, requestId: ctx.requestId,
    });
  }
  throw new AppError(actor ? "forbidden" : "unauthenticated", { detail: decision.reason });
}

export type MailKind = "verify_email" | "invitation" | "password_reset" | "pic_transfer" | "password_changed";

/**
 * Queues a mail in the transactional outbox. In local development nothing is sent: the row is
 * marked "sandboxed" and shown in the sandbox mailbox. The link carries a one-time token, which
 * is why the mailbox is disabled in production.
 */
export async function queueMail(db: Db, mail: { kind: MailKind; to: string; locale: string; name: string; link?: string; params?: Record<string, string> }): Promise<void> {
  const { mailMode } = config();
  await db.query(
    `INSERT INTO outbox_event (event_key, topic, object_ref, payload, status, processed_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'sandboxed' THEN now() END)`,
    [`mail:${crypto.randomUUID()}`, `mail.${mail.kind}`, mail.to,
      JSON.stringify({ to: mail.to, locale: mail.locale, name: mail.name, link: mail.link ?? null, params: mail.params ?? {} }),
      mailMode === "outbox" ? "sandboxed" : "pending"],
  );
}

export async function notify(db: Db, accountId: string, messageKey: string, params: Record<string, string | number> = {}, link: string | null = null): Promise<void> {
  await db.query("INSERT INTO notification (account_id, message_key, params, link) VALUES ($1, $2, $3, $4)", [accountId, messageKey, JSON.stringify(params), link]);
}

export async function notifyRole(db: Db, role: string, messageKey: string, params: Record<string, string | number> = {}, link: string | null = null): Promise<void> {
  await db.query(
    `INSERT INTO notification (account_id, message_key, params, link)
     SELECT id, $2, $3, $4 FROM account WHERE role = $1 AND state = 'active'`,
    [role, messageKey, JSON.stringify(params), link],
  );
}

export type LinkKind = "verify_email" | "invitation" | "password_reset" | "pic_transfer";
const LINK_PATH: Record<LinkKind, string> = { verify_email: "/auth/activate", invitation: "/auth/activate", pic_transfer: "/auth/activate", password_reset: "/auth/reset" };

/**
 * Creates a one-time link. Earlier unused links of the same kind for the account are closed first,
 * so only the newest link works. Returns the full URL; the token itself is never stored.
 */
export async function issueLink(db: Db, input: { accountId: string; kind: LinkKind; ttlMinutes: number; subjectRef?: string | null; createdBy?: string | null }): Promise<{ url: string; expiresAt: Date }> {
  await db.query("UPDATE auth_link SET consumed_at = now() WHERE account_id = $1 AND kind = $2 AND consumed_at IS NULL", [input.accountId, input.kind]);
  const token = newToken();
  const [row] = await db.query<{ expires_at: Date }>(
    `INSERT INTO auth_link (account_id, kind, token_digest, subject_ref, expires_at, created_by)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5), $6) RETURNING expires_at`,
    [input.accountId, input.kind, digest(token), input.subjectRef ?? null, input.ttlMinutes, input.createdBy ?? null],
  );
  return { url: `${config().appBaseUrl}${LINK_PATH[input.kind]}?token=${token}`, expiresAt: row.expires_at };
}

export async function revokeSessions(db: Db, accountId: string, reason: string, exceptSessionId: string | null = null): Promise<number> {
  const rows = await db.query(
    "UPDATE session SET revoked_at = now(), revoke_reason = $2 WHERE account_id = $1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id <> $3) RETURNING id",
    [accountId, reason, exceptSessionId],
  );
  return rows.length;
}
