/**
 * PIC transfer (ORG-02, ADM-02, design gap G01).
 *
 * 1. The current PIC names a successor by email and states the basis. A one-time invitation goes
 *    to that address only.
 * 2. The successor opens the link (activating the account if it is new). That is the proof of
 *    acceptance. The successor still has no access to the organisation.
 * 3. A Manager approves. One transaction then ends the old PIC's membership, ends the old PIC's
 *    sessions, makes the successor the PIC and closes mandates held through the old membership.
 *    There is never a moment with two active PICs, and never one where the old PIC still acts.
 *
 * History stays with the organisation: audit events keep the old PIC as the actor of past actions.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { config } from "../../../shared/config.ts";
import { db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { email, note, parse, reason, uuid, z } from "../../../shared/validation.ts";
import type { AccountState, OrganizationKind, Role } from "../domain/roles.ts";
import { authorize, issueLink, notify, notifyRole, queueMail, type RequestContext, revokeSessions, type SessionActor } from "./support.ts";

export type TransferStatus = "requested" | "accepted" | "approved" | "rejected" | "cancelled" | "expired";

export async function requestPicTransfer(actor: SessionActor, organizationId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ transferId: string; state: TransferStatus }> {
  const orgId = parse(uuid, organizationId);
  await authorize(db, actor, "pic_transfer.request", { organizationId: orgId }, ctx, { type: "organization", id: orgId });
  const data = parse(z.object({ successorEmail: email, evidenceNote: note }), input);
  if (data.successorEmail === actor.email.toLowerCase()) throw new AppError("successor_invalid", { fieldErrors: { successorEmail: "validation.successor_self" } });
  return transaction(async (tx) => {
    const [org] = await tx.query<{ name: string; row_version: number }>("SELECT name, row_version FROM organization WHERE id = $1 FOR UPDATE", [orgId]);
    if (!org) throw new AppError("not_found");
    if (expectedVersion !== undefined && expectedVersion !== org.row_version) throw new AppError("version_mismatch");
    let [successor] = await tx.query<{ id: string; role: Role; state: AccountState; name: string; locale: string; other_org: string | null }>(
      `SELECT a.id, a.role, a.state, a.name, a.locale, m.organization_id AS other_org
       FROM account a LEFT JOIN membership m ON m.account_id = a.id AND m.ends_at IS NULL WHERE a.email = $1 FOR UPDATE OF a`, [data.successorEmail]);
    if (successor) {
      // An existing account can succeed only if it is a tenant account that represents no other organisation.
      const usable = successor.role === "tenant" && (successor.state === "active" || successor.state === "invited") && (!successor.other_org || successor.other_org === orgId);
      if (!usable) throw new AppError("successor_invalid", { fieldErrors: { successorEmail: "validation.successor_invalid" } });
    } else {
      const name = data.successorEmail.split("@")[0].slice(0, 80).padEnd(2, "_");
      const [created] = await tx.query<{ id: string }>("INSERT INTO account (email, name, role, state, created_by) VALUES ($1, $2, 'tenant', 'invited', $3) RETURNING id", [data.successorEmail, name, actor.accountId]);
      // The successor joins an existing organisation, so there is no organisation step to complete.
      await tx.query("INSERT INTO onboarding (account_id, completed_at, current_step) VALUES ($1, now(), 'review')", [created.id]);
      successor = { id: created.id, role: "tenant", state: "invited", name, locale: config().defaultLocale, other_org: null };
    }
    let transferId: string;
    try {
      [{ id: transferId }] = await tx.query<{ id: string }>(
        "INSERT INTO pic_transfer (organization_id, from_account, successor_account, evidence_note) VALUES ($1, $2, $3, $4) RETURNING id",
        [orgId, actor.accountId, successor.id, data.evidenceNote],
      );
    } catch (e) {
      if (isUniqueViolation(e, "pic_transfer_one_open")) throw new AppError("transfer_open");
      throw e;
    }
    const link = await issueLink(tx, { accountId: successor.id, kind: "pic_transfer", ttlMinutes: config().invitationTtlHours * 60, subjectRef: transferId, createdBy: actor.accountId });
    await queueMail(tx, { kind: "pic_transfer", to: data.successorEmail, locale: successor.locale, name: successor.name, link: link.url, params: { organization: org.name } });
    await recordAudit(tx, { action: "pic_transfer.request", objectType: "pic_transfer", objectId: transferId, actor, organizationId: orgId, metadata: { successor: successor.id }, requestId: ctx.requestId });
    await notifyRole(tx, "manager", "notification.pic_transfer_requested", { organization: org.name }, "/dashboard/reviews");
    return { transferId, state: "requested" as const };
  });
}

export async function cancelPicTransfer(actor: SessionActor, transferId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, transferId);
  const [t] = await db.query<{ organization_id: string; from_account: string }>("SELECT organization_id, from_account FROM pic_transfer WHERE id = $1", [id]);
  if (!t || t.organization_id !== actor.organizationId) throw new AppError("not_found");
  await authorize(db, actor, "pic_transfer.cancel", { organizationId: t.organization_id }, ctx, { type: "pic_transfer", id });
  await transaction(async (tx) => {
    const rows = await tx.query("UPDATE pic_transfer SET status = 'cancelled', updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND status IN ('requested', 'accepted') RETURNING successor_account", [id]);
    if (!rows.length) throw new AppError("transfer_state");
    await tx.query("UPDATE auth_link SET consumed_at = now() WHERE subject_ref = $1 AND kind = 'pic_transfer' AND consumed_at IS NULL", [id]);
    await recordAudit(tx, { action: "pic_transfer.cancel", objectType: "pic_transfer", objectId: id, actor, organizationId: t.organization_id, requestId: ctx.requestId });
  });
}

/**
 * What a reviewer of a PIC transfer may see (BR-092): the parties and the stated basis of
 * authority. No business profile, no financial data, no other organisation data.
 */
export type TransferView = {
  id: string; status: TransferStatus; createdAt: Date; acceptedAt: Date | null; decidedAt: Date | null; decisionReason: string | null; version: number;
  evidenceNote: string;
  organization: { id: string; name: string; kind: OrganizationKind; verification: "unverified" | "verified" };
  currentPic: { name: string; email: string };
  successor: { name: string; email: string; state: AccountState };
};

const TRANSFER_SELECT = `
  SELECT t.id, t.status, t.created_at, t.accepted_at, t.decided_at, t.decision_reason, t.row_version, t.evidence_note,
         o.id AS org_id, o.name AS org_name, o.kind AS org_kind, o.verification AS org_verification,
         f.name AS from_name, f.email::text AS from_email, s.name AS successor_name, s.email::text AS successor_email, s.state AS successor_state
  FROM pic_transfer t JOIN organization o ON o.id = t.organization_id JOIN account f ON f.id = t.from_account JOIN account s ON s.id = t.successor_account`;

const toTransfer = (r: Record<string, unknown>): TransferView => ({
  id: r.id as string, status: r.status as TransferStatus, createdAt: r.created_at as Date, acceptedAt: r.accepted_at as Date | null, decidedAt: r.decided_at as Date | null,
  decisionReason: r.decision_reason as string | null, version: r.row_version as number, evidenceNote: r.evidence_note as string,
  organization: { id: r.org_id as string, name: r.org_name as string, kind: r.org_kind as OrganizationKind, verification: r.org_verification as "unverified" | "verified" },
  currentPic: { name: r.from_name as string, email: r.from_email as string },
  successor: { name: r.successor_name as string, email: r.successor_email as string, state: r.successor_state as AccountState },
});

export async function listTransfersForReview(actor: SessionActor, ctx: RequestContext = {}): Promise<TransferView[]> {
  await authorize(db, actor, "pic_transfer.review", {}, ctx, { type: "pic_transfer" });
  return (await db.query(`${TRANSFER_SELECT} WHERE t.status IN ('requested', 'accepted') ORDER BY t.created_at LIMIT 200`)).map(toTransfer);
}

/** Transfers of the actor's own organisation (current PIC and members). */
export async function listOrganizationTransfers(actor: SessionActor): Promise<TransferView[]> {
  if (!actor.organizationId) return [];
  return (await db.query(`${TRANSFER_SELECT} WHERE t.organization_id = $1 ORDER BY t.created_at DESC LIMIT 20`, [actor.organizationId])).map(toTransfer);
}

/**
 * Approves or rejects a transfer. Approval requires the successor's acceptance and performs the
 * switch atomically. Rows are locked in a fixed order (organisation, then memberships).
 */
export async function decidePicTransfer(actor: SessionActor, transferId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: TransferStatus }> {
  const id = parse(uuid, transferId);
  const data = parse(z.object({ decision: z.enum(["approve", "reject"], { error: "validation.required" }).default("approve"), reason }), input);
  const [peek] = await db.query<{ from_account: string; successor_account: string; organization_id: string }>("SELECT from_account, successor_account, organization_id FROM pic_transfer WHERE id = $1", [id]);
  if (!peek) throw new AppError("not_found");
  await authorize(db, actor, "pic_transfer.review", { accountId: peek.from_account }, ctx, { type: "pic_transfer", id });
  if (peek.successor_account === actor.accountId) throw new AppError("self_review");
  return transaction(async (tx) => {
    await tx.query("SELECT id FROM organization WHERE id = $1 FOR UPDATE", [peek.organization_id]);
    const [t] = await tx.query<{ status: TransferStatus; row_version: number }>("SELECT status, row_version FROM pic_transfer WHERE id = $1 FOR UPDATE", [id]);
    if (expectedVersion !== undefined && expectedVersion !== t.row_version) throw new AppError("version_mismatch");
    if (data.decision === "reject") {
      if (t.status !== "requested" && t.status !== "accepted") throw new AppError("transfer_state");
      await tx.query("UPDATE pic_transfer SET status = 'rejected', decided_by = $2, decided_at = now(), decision_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId, data.reason]);
      await tx.query("UPDATE auth_link SET consumed_at = now() WHERE subject_ref = $1 AND kind = 'pic_transfer' AND consumed_at IS NULL", [id]);
      await recordAudit(tx, { action: "pic_transfer.reject", objectType: "pic_transfer", objectId: id, actor, organizationId: peek.organization_id, reason: data.reason, requestId: ctx.requestId });
      await notify(tx, peek.from_account, "notification.pic_transfer_rejected", {}, "/dashboard/organization");
      return { state: "rejected" as const };
    }
    // Approval needs proof that the successor accepted (G01).
    if (t.status !== "accepted") throw new AppError("transfer_state", { detail: "successor_has_not_accepted" });
    const memberships = await tx.query<{ id: string; account_id: string; organization_id: string; is_pic: boolean }>(
      "SELECT id, account_id, organization_id, is_pic FROM membership WHERE ends_at IS NULL AND (organization_id = $1 OR account_id = $2) ORDER BY id FOR UPDATE", [peek.organization_id, peek.successor_account]);
    const oldPic = memberships.find((m) => m.organization_id === peek.organization_id && m.is_pic);
    if (!oldPic || oldPic.account_id !== peek.from_account) throw new AppError("transfer_state", { detail: "requester_is_no_longer_pic" });
    const [successor] = await tx.query<{ state: AccountState }>("SELECT state FROM account WHERE id = $1 FOR SHARE", [peek.successor_account]);
    const successorMembership = memberships.find((m) => m.account_id === peek.successor_account);
    if (successor?.state !== "active" || (successorMembership && successorMembership.organization_id !== peek.organization_id)) throw new AppError("successor_invalid");

    // The switch. Order matters for the "one active PIC" index: end the old PIC first.
    await tx.query("UPDATE membership SET ends_at = now(), end_reason = 'pic_transfer' WHERE id = $1", [oldPic.id]);
    const sessionsEnded = await revokeSessions(tx, peek.from_account, "pic_transfer");
    const closed = await tx.query("UPDATE mandate SET revoked_at = now(), revoked_by = $2, revoke_reason = 'pic_transfer' WHERE membership_id = $1 AND revoked_at IS NULL RETURNING id", [oldPic.id, actor.accountId]);
    if (successorMembership) await tx.query("UPDATE membership SET is_pic = true WHERE id = $1", [successorMembership.id]);
    else await tx.query("INSERT INTO membership (organization_id, account_id, is_pic) VALUES ($1, $2, true)", [peek.organization_id, peek.successor_account]);
    await tx.query("UPDATE organization SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [peek.organization_id]);
    await tx.query("UPDATE pic_transfer SET status = 'approved', decided_by = $2, decided_at = now(), decision_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId, data.reason]);
    await recordAudit(tx, {
      action: "pic_transfer.approve", objectType: "pic_transfer", objectId: id, actor, organizationId: peek.organization_id, reason: data.reason,
      metadata: { previousPic: peek.from_account, newPic: peek.successor_account, sessionsEnded, mandatesClosed: closed.length }, requestId: ctx.requestId,
    });
    await notify(tx, peek.successor_account, "notification.pic_transfer_approved_new", {}, "/dashboard/organization");
    await notify(tx, peek.from_account, "notification.pic_transfer_approved_old", {}, "/dashboard");
    return { state: "approved" as const };
  });
}
