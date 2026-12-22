/** Read models for the workspace shell: overview counters, notifications, audit view, sandbox mailbox. */
import { config } from "../../../shared/config.ts";
import { db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "./support.ts";

export type Overview = {
  unreadNotifications: number;
  /** Open claims waiting for an NFR decision (reviewers) or submitted by the actor (external roles). */
  openClaims: number;
  openTransfers: number;
  activeMandates: number;
  accounts: { total: number; invited: number; deactivated: number } | null;
};

export async function getOverview(actor: SessionActor): Promise<Overview> {
  const nfr = actor.role === "manager" || actor.role === "officer";
  const one = async (sql: string, params: unknown[] = []): Promise<number> => ((await db.query<{ n: number }>(sql, params))[0]?.n ?? 0);
  const unreadNotifications = await one("SELECT count(*)::int AS n FROM notification WHERE account_id = $1 AND read_at IS NULL", [actor.accountId]);
  if (actor.role === "admin") {
    const [a] = await db.query<{ total: number; invited: number; deactivated: number }>(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE state = 'invited')::int AS invited, count(*) FILTER (WHERE state = 'deactivated')::int AS deactivated FROM account");
    return { unreadNotifications, openClaims: 0, openTransfers: 0, activeMandates: 0, accounts: a };
  }
  const openClaims = nfr
    ? await one("SELECT count(*)::int AS n FROM claim WHERE status = 'submitted' AND account_id <> $1", [actor.accountId])
    : await one("SELECT count(*)::int AS n FROM claim WHERE status = 'submitted' AND account_id = $1", [actor.accountId]);
  const openTransfers = actor.role === "manager"
    ? await one("SELECT count(*)::int AS n FROM pic_transfer WHERE status IN ('requested', 'accepted')")
    : actor.organizationId ? await one("SELECT count(*)::int AS n FROM pic_transfer WHERE status IN ('requested', 'accepted') AND organization_id = $1", [actor.organizationId]) : 0;
  const valid = "md.revoked_at IS NULL AND (md.ends_at IS NULL OR md.ends_at > now()) AND mb.ends_at IS NULL";
  const activeMandates = nfr
    ? await one(`SELECT count(*)::int AS n FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE ${valid}`)
    : actor.organizationId ? await one(`SELECT count(*)::int AS n FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.organization_id = $1 AND ${valid}`, [actor.organizationId]) : 0;
  return { unreadNotifications, openClaims, openTransfers, activeMandates, accounts: null };
}

export type NotificationItem = { id: string; messageKey: string; params: Record<string, string | number>; link: string | null; createdAt: Date; readAt: Date | null };

export async function listNotifications(actor: SessionActor, limit = 50): Promise<NotificationItem[]> {
  const rows = await db.query<{ id: string; message_key: string; params: Record<string, string | number>; link: string | null; created_at: Date; read_at: Date | null }>(
    "SELECT id, message_key, params, link, created_at, read_at FROM notification WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2", [actor.accountId, limit]);
  return rows.map((n) => ({ id: n.id, messageKey: n.message_key, params: n.params, link: n.link, createdAt: n.created_at, readAt: n.read_at }));
}

export const unreadNotificationCount = async (actor: SessionActor): Promise<number> =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM notification WHERE account_id = $1 AND read_at IS NULL", [actor.accountId]))[0].n;

/** Marks one notification, or all of the actor's notifications, as read. Other accounts' rows are untouched. */
export async function markNotificationsRead(actor: SessionActor, notificationId?: unknown): Promise<void> {
  if (notificationId === undefined) {
    await db.query("UPDATE notification SET read_at = now() WHERE account_id = $1 AND read_at IS NULL", [actor.accountId]);
    return;
  }
  const rows = await db.query("UPDATE notification SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND account_id = $2 RETURNING id", [parse(uuid, notificationId), actor.accountId]);
  if (!rows.length) throw new AppError("not_found");
}

export type AuditItem = { id: string; recordedAt: Date; actorName: string | null; actorRole: string | null; action: string; objectType: string; objectId: string | null; outcome: string; reason: string | null };

/**
 * Audit view (ADM-02). The administrator sees technical events (accounts, sessions, sign-in).
 * The Manager sees review decisions (claims, PIC transfers, mandates, organisations).
 * Metadata is not returned: the list shows who, what, when and the outcome only.
 */
export async function listAuditEvents(actor: SessionActor, limit = 100, ctx: RequestContext = {}): Promise<AuditItem[]> {
  await authorize(db, actor, "audit.view", {}, ctx, { type: "audit_event" });
  const scope = actor.role === "admin" ? "^(account|auth|session)\\." : "^(claim|pic_transfer|mandate|organization)\\.";
  const rows = await db.query<Record<string, unknown>>(
    `SELECT e.id, e.recorded_at, a.name AS actor_name, e.actor_role, e.action, e.object_type, e.object_id, e.outcome, e.reason
     FROM audit_event e LEFT JOIN account a ON a.id = e.actor_account WHERE e.action ~ $1 ORDER BY e.recorded_at DESC LIMIT $2`, [scope, Math.min(limit, 500)]);
  return rows.map((r) => ({
    id: r.id as string, recordedAt: r.recorded_at as Date, actorName: r.actor_name as string | null, actorRole: r.actor_role as string | null, action: r.action as string,
    objectType: r.object_type as string, objectId: r.object_id as string | null, outcome: r.outcome as string, reason: r.reason as string | null,
  }));
}

export type SandboxMail = { id: string; kind: string; to: string; locale: string; name: string; link: string | null; params: Record<string, string>; createdAt: Date };

/**
 * Local sandbox mailbox. Mail is never sent in development; it is listed here instead.
 * Not available in production, because the links carry one-time tokens.
 */
export async function listSandboxMail(recipient?: string, limit = 50): Promise<SandboxMail[]> {
  if (!config().sandboxMailboxEnabled) throw new AppError("not_found");
  const rows = await db.query<{ id: string; topic: string; payload: { to: string; locale: string; name: string; link: string | null; params: Record<string, string> }; created_at: Date }>(
    "SELECT id, topic, payload, created_at FROM outbox_event WHERE topic LIKE 'mail.%' AND status = 'sandboxed' AND ($1::text IS NULL OR object_ref = $1) ORDER BY created_at DESC LIMIT $2",
    [recipient?.trim().toLowerCase() || null, limit]);
  return rows.map((r) => ({ id: r.id, kind: r.topic.slice(5), to: r.payload.to, locale: r.payload.locale, name: r.payload.name, link: r.payload.link, params: r.payload.params ?? {}, createdAt: r.created_at }));
}
