/**
 * Technical administration of accounts (ADM-01). The administrator creates, activates and
 * deactivates accounts and helps restore access. None of this grants a business right:
 * the administrator never sees a password and never acts on the account's objects.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { config } from "../../../shared/config.ts";
import { db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { email, parse, personName, reason, uuid, z } from "../../../shared/validation.ts";
import { type AccountState, type Role, ROLES } from "../domain/roles.ts";
import { authorize, issueLink, queueMail, type RequestContext, revokeSessions, type SessionActor } from "./support.ts";

export type AccountListItem = {
  id: string; name: string; email: string; role: Role; state: AccountState; createdAt: Date; isSynthetic: boolean;
  organizationName: string | null; isPic: boolean; version: number; invitationExpiresAt: Date | null;
};

export async function listAccounts(actor: SessionActor, ctx: RequestContext = {}): Promise<AccountListItem[]> {
  await authorize(db, actor, "account.list", {}, ctx);
  const rows = await db.query<Record<string, never>>(
    `SELECT a.id, a.name, a.email::text AS email, a.role, a.state, a.created_at, a.is_synthetic, a.row_version, o.name AS organization_name, COALESCE(m.is_pic, false) AS is_pic,
            (SELECT max(l.expires_at) FROM auth_link l WHERE l.account_id = a.id AND l.kind = 'invitation' AND l.consumed_at IS NULL) AS invitation_expires_at
     FROM account a
     LEFT JOIN membership m ON m.account_id = a.id AND m.ends_at IS NULL
     LEFT JOIN organization o ON o.id = m.organization_id
     ORDER BY a.created_at, a.email`,
  );
  return rows.map((r: Record<string, unknown>) => ({
    id: r.id as string, name: r.name as string, email: r.email as string, role: r.role as Role, state: r.state as AccountState, createdAt: r.created_at as Date,
    isSynthetic: r.is_synthetic as boolean, organizationName: r.organization_name as string | null, isPic: r.is_pic as boolean, version: r.row_version as number,
    invitationExpiresAt: r.invitation_expires_at as Date | null,
  }));
}

const invitationSchema = z.object({ email, role: z.enum(ROLES, { error: "validation.role" }), name: personName.optional() });

/**
 * Invites a person to an account with a fixed role. The invitation is bound to the invited
 * address. Internal roles (Manager, Officer, Admin) can only be created this way.
 */
export async function inviteAccount(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ invitationId: string; accountId: string; expiresAt: Date }> {
  await authorize(db, actor, "account.invite", {}, ctx);
  const data = parse(invitationSchema, input);
  return transaction(async (tx) => {
    let accountId: string;
    const name = data.name ?? data.email.split("@")[0].slice(0, 80).padEnd(2, "_");
    try {
      [{ id: accountId }] = await tx.query<{ id: string }>(
        "INSERT INTO account (email, name, role, state, created_by) VALUES ($1, $2, $3, 'invited', $4) RETURNING id",
        [data.email, name, data.role, actor.accountId],
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("email_taken", { fieldErrors: { email: "validation.email_taken" } });
      throw e;
    }
    if (data.role === "tenant" || data.role === "dealer") await tx.query("INSERT INTO onboarding (account_id) VALUES ($1)", [accountId]);
    const link = await issueLink(tx, { accountId, kind: "invitation", ttlMinutes: config().invitationTtlHours * 60, createdBy: actor.accountId });
    await queueMail(tx, { kind: "invitation", to: data.email, locale: config().defaultLocale, name, link: link.url, params: { role: data.role } });
    await recordAudit(tx, { action: "account.invite", objectType: "account", objectId: accountId, actor, metadata: { role: data.role }, requestId: ctx.requestId });
    return { invitationId: accountId, accountId, expiresAt: link.expiresAt };
  });
}

/** Sends a new invitation link when the previous one expired or was lost. The old link stops working. */
export async function resendInvitation(actor: SessionActor, accountId: unknown, ctx: RequestContext = {}): Promise<{ expiresAt: Date }> {
  await authorize(db, actor, "account.invite", {}, ctx);
  const id = parse(uuid, accountId);
  return transaction(async (tx) => {
    const [account] = await tx.query<{ email: string; name: string; role: Role; state: AccountState; locale: string }>("SELECT email::text AS email, name, role, state, locale FROM account WHERE id = $1 FOR UPDATE", [id]);
    if (!account) throw new AppError("not_found");
    if (account.state !== "invited") throw new AppError("conflict", { detail: "account_already_activated" });
    const link = await issueLink(tx, { accountId: id, kind: "invitation", ttlMinutes: config().invitationTtlHours * 60, createdBy: actor.accountId });
    await queueMail(tx, { kind: "invitation", to: account.email, locale: account.locale, name: account.name, link: link.url, params: { role: account.role } });
    await recordAudit(tx, { action: "account.resend_invitation", objectType: "account", objectId: id, actor, requestId: ctx.requestId });
    return { expiresAt: link.expiresAt };
  });
}

const statusSchema = z.object({ active: z.boolean({ error: "validation.invalid" }), reason });

/**
 * Activates or deactivates an account. Deactivation ends every open session in the same
 * transaction (BR-006). The administrator cannot deactivate itself or the last active admin.
 */
export async function setAccountStatus(actor: SessionActor, accountId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: AccountState }> {
  await authorize(db, actor, "account.set_status", {}, ctx);
  const id = parse(uuid, accountId);
  const data = parse(statusSchema, input);
  return transaction(async (tx) => {
    const [account] = await tx.query<{ role: Role; state: AccountState; password_hash: string | null; row_version: number }>("SELECT role, state, password_hash, row_version FROM account WHERE id = $1 FOR UPDATE", [id]);
    if (!account) throw new AppError("not_found");
    if (expectedVersion !== undefined && expectedVersion !== account.row_version) throw new AppError("version_mismatch");
    let next: AccountState;
    if (data.active) {
      if (account.state !== "deactivated") throw new AppError("conflict", { detail: "account_not_deactivated" });
      next = account.password_hash ? "active" : "invited";
      await tx.query("UPDATE account SET state = $2, deactivated_at = NULL, deactivated_reason = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, next]);
    } else {
      if (id === actor.accountId) throw new AppError("self_action");
      if (account.state === "deactivated") throw new AppError("conflict", { detail: "account_already_deactivated" });
      if (account.role === "admin") {
        const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM account WHERE role = 'admin' AND state = 'active' AND id <> $1", [id]);
        if (n < 1) throw new AppError("last_admin");
      }
      next = "deactivated";
      await tx.query("UPDATE account SET state = 'deactivated', deactivated_at = now(), deactivated_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, data.reason]);
      await revokeSessions(tx, id, "account_deactivated");
      await tx.query("UPDATE auth_link SET consumed_at = now() WHERE account_id = $1 AND consumed_at IS NULL", [id]);
    }
    await recordAudit(tx, { action: data.active ? "account.activate_by_admin" : "account.deactivate", objectType: "account", objectId: id, actor, reason: data.reason, requestId: ctx.requestId });
    return { state: next };
  });
}

/** Helps a user regain access: sends a reset link to the user's own address. The admin never sees it. */
export async function sendResetLink(actor: SessionActor, accountId: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "account.send_reset", {}, ctx);
  const id = parse(uuid, accountId);
  await transaction(async (tx) => {
    const [account] = await tx.query<{ email: string; name: string; state: AccountState; locale: string }>("SELECT email::text AS email, name, state, locale FROM account WHERE id = $1", [id]);
    if (!account) throw new AppError("not_found");
    if (account.state !== "active") throw new AppError("conflict", { detail: "account_not_active" });
    const link = await issueLink(tx, { accountId: id, kind: "password_reset", ttlMinutes: config().authLinkTtlMinutes, createdBy: actor.accountId });
    await queueMail(tx, { kind: "password_reset", to: account.email, locale: account.locale, name: account.name, link: link.url });
    await recordAudit(tx, { action: "account.send_reset_by_admin", objectType: "account", objectId: id, actor, requestId: ctx.requestId });
  });
}
