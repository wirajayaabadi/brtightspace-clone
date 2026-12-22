/**
 * Claims and commercial mandates (ORG-03, ORG-04, design gap G02).
 *
 * A claim is a request, never a right. Rights start only when an independent NFR reviewer accepts
 * the claim. For a station, acceptance issues a mandate: who may act, on which station, for which
 * action, until when. Ownership data and a matching station number grant nothing (rules 5, 6, 7).
 *
 * Mandate lifecycle (G02): granted on acceptance, optionally with an end date; revoked by NFR
 * with a reason; relinquished by the holder; closed when its membership ends; and re-checked
 * inside the transaction of every action that relies on it (`assertMandate`).
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { note, parse, reason, uuid, z } from "../../../shared/validation.ts";
import type { Action } from "../domain/policy.ts";
import type { OrganizationKind } from "../domain/roles.ts";
import { authorize, notify, notifyRole, type RequestContext, type SessionActor } from "./support.ts";

export type MandateAction = "station.manage";
export type ClaimKind = "organization_identity" | "organization_membership" | "station_mandate";
export type ClaimStatus = "submitted" | "accepted" | "rejected" | "withdrawn";

export type StationRef = { id: string; number: string; name: string; city: string | null; numberConflict: boolean; isSynthetic: boolean; lat: number | null; lng: number | null };

/** Public, safe projection of stations for claim search. */
export async function searchStations(search: unknown, limit = 10): Promise<StationRef[]> {
  const term = parse(z.string().trim().min(2, "validation.search").max(80, "validation.search"), search);
  const digits = term.replace(/[^0-9]/g, "");
  const rows = await db.query<Record<string, unknown>>(
    `SELECT id, number, name, city, number_conflict, is_synthetic, latitude, longitude FROM station
     WHERE ($1 <> '' AND number LIKE $1 || '%') OR name ILIKE '%' || $2 || '%'
     ORDER BY is_synthetic DESC, number LIMIT $3`,
    [digits, term.replace(/[%_]/g, ""), Math.min(Math.max(limit, 1), 100)],
  );
  return rows.map(toStation);
}

const toStation = (r: Record<string, unknown>): StationRef => ({
  id: r.id as string, number: r.number as string, name: r.name as string, city: (r.city as string) ?? null, numberConflict: r.number_conflict as boolean,
  isSynthetic: r.is_synthetic as boolean, lat: (r.latitude as number) ?? null, lng: (r.longitude as number) ?? null,
});

/**
 * A dealer asks for the mandate on one station. The claim points at the existing station row:
 * two dealers claiming the same station produce two claims on one station, never a second
 * station (BR-009).
 */
export async function submitStationClaim(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ claimId: string; state: ClaimStatus }> {
  await authorize(db, actor, "claim.submit", {}, ctx, { type: "claim" });
  const data = parse(z.object({ stationId: uuid, evidenceNote: note }), input);
  if (actor.role !== "dealer") throw new AppError("forbidden", { detail: "station_claims_are_for_dealers" });
  if (!actor.organizationId || !actor.isPic) throw new AppError("not_pic");
  return transaction(async (tx) => {
    const [station] = await tx.query<{ id: string; number: string }>("SELECT id, number FROM station WHERE id = $1", [data.stationId]);
    if (!station) throw new AppError("not_found");
    let claimId: string;
    try {
      [{ id: claimId }] = await tx.query<{ id: string }>(
        "INSERT INTO claim (kind, account_id, organization_id, station_id, evidence_note) VALUES ('station_mandate', $1, $2, $3, $4) RETURNING id",
        [actor.accountId, actor.organizationId, station.id, data.evidenceNote],
      );
    } catch (e) {
      if (isUniqueViolation(e, "claim_one_open")) throw new AppError("claim_open");
      throw e;
    }
    await recordAudit(tx, { action: "claim.submit", objectType: "claim", objectId: claimId, actor, organizationId: actor.organizationId, metadata: { kind: "station_mandate", station: station.id }, requestId: ctx.requestId });
    await notifyRole(tx, "officer", "notification.claim_submitted", { name: actor.name }, "/dashboard/reviews");
    return { claimId, state: "submitted" as const };
  });
}

export type ClaimView = {
  id: string; kind: ClaimKind; status: ClaimStatus; createdAt: Date; decidedAt: Date | null; decisionReason: string | null; version: number;
  evidenceNote: string;
  claimant: { accountId: string; name: string; email: string };
  organization: { id: string; name: string; kind: OrganizationKind; verification: "unverified" | "verified" };
  station: StationRef | null;
  /** Other open claims on the same station: reviewers see possible duplicates side by side. */
  competingClaims: number;
  /** Organisations of the same kind with the same normalised name. */
  lookalikeOrganizations: number;
};

const CLAIM_SELECT = `
  SELECT c.id, c.kind, c.status, c.created_at, c.decided_at, c.decision_reason, c.row_version, c.evidence_note,
         a.id AS claimant_id, a.name AS claimant_name, a.email::text AS claimant_email,
         o.id AS org_id, o.name AS org_name, o.kind AS org_kind, o.verification AS org_verification,
         s.id AS station_id, s.number, s.name AS station_name, s.city, s.number_conflict, s.is_synthetic, s.latitude, s.longitude,
         (SELECT count(*)::int FROM claim x WHERE x.station_id = c.station_id AND x.status = 'submitted' AND x.id <> c.id) AS competing,
         (SELECT count(*)::int FROM organization y WHERE y.name_key = o.name_key AND y.kind = o.kind AND y.id <> o.id) AS lookalikes
  FROM claim c JOIN account a ON a.id = c.account_id JOIN organization o ON o.id = c.organization_id LEFT JOIN station s ON s.id = c.station_id`;

const toClaim = (r: Record<string, unknown>): ClaimView => ({
  id: r.id as string, kind: r.kind as ClaimKind, status: r.status as ClaimStatus, createdAt: r.created_at as Date, decidedAt: r.decided_at as Date | null,
  decisionReason: r.decision_reason as string | null, version: r.row_version as number, evidenceNote: r.evidence_note as string,
  claimant: { accountId: r.claimant_id as string, name: r.claimant_name as string, email: r.claimant_email as string },
  organization: { id: r.org_id as string, name: r.org_name as string, kind: r.org_kind as OrganizationKind, verification: r.org_verification as "unverified" | "verified" },
  station: r.station_id ? toStation({ id: r.station_id, number: r.number, name: r.station_name, city: r.city, number_conflict: r.number_conflict, is_synthetic: r.is_synthetic, latitude: r.latitude, longitude: r.longitude }) : null,
  competingClaims: r.competing as number, lookalikeOrganizations: r.lookalikes as number,
});

/** Claims submitted by the actor. */
export async function listMyClaims(actor: SessionActor): Promise<ClaimView[]> {
  return (await db.query(`${CLAIM_SELECT} WHERE c.account_id = $1 ORDER BY c.created_at DESC LIMIT 100`, [actor.accountId])).map(toClaim);
}

/** Review queue for NFR Officer and Manager. The actor's own claims are never listed for review. */
export async function listClaimsForReview(actor: SessionActor, status: ClaimStatus = "submitted", ctx: RequestContext = {}): Promise<ClaimView[]> {
  await authorize(db, actor, "claim.review", {}, ctx, { type: "claim" });
  return (await db.query(`${CLAIM_SELECT} WHERE c.status = $1 AND c.account_id <> $2 ORDER BY c.created_at LIMIT 200`, [status, actor.accountId])).map(toClaim);
}

const reviewSchema = z.object({
  decision: z.enum(["accept", "reject"], { error: "validation.required" }),
  reason,
  /** Optional end date of the mandate (YYYY-MM-DD). Empty means "until revoked". */
  validUntil: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date")]).optional().transform((v) => v || undefined),
});

/**
 * Decides a claim. The reviewer is an NFR Officer or Manager and never the claimant.
 * All effects happen in one transaction: organisation verified, membership created, or
 * mandate issued. A stale version, a decided claim or a conflicting mandate is a 4xx, not a silent overwrite.
 */
export async function reviewClaim(actor: SessionActor, claimId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: ClaimStatus; mandateId: string | null }> {
  const id = parse(uuid, claimId);
  const data = parse(reviewSchema, input);
  const [peek] = await db.query<{ account_id: string; organization_id: string }>("SELECT account_id, organization_id FROM claim WHERE id = $1", [id]);
  if (!peek) throw new AppError("not_found");
  await authorize(db, actor, "claim.review", { accountId: peek.account_id }, ctx, { type: "claim", id });
  return transaction(async (tx) => {
    const [c] = await tx.query<{ kind: ClaimKind; status: ClaimStatus; account_id: string; organization_id: string; station_id: string | null; row_version: number }>(
      "SELECT kind, status, account_id, organization_id, station_id, row_version FROM claim WHERE id = $1 FOR UPDATE", [id]);
    if (expectedVersion !== undefined && expectedVersion !== c.row_version) throw new AppError("version_mismatch");
    if (c.status !== "submitted") throw new AppError("claim_decided");
    let mandateId: string | null = null;
    if (data.decision === "accept") {
      const [claimant] = await tx.query<{ state: string }>("SELECT state FROM account WHERE id = $1 FOR SHARE", [c.account_id]);
      if (claimant?.state !== "active") throw new AppError("conflict", { detail: "claimant_not_active" });
      const [membership] = await tx.query<{ id: string; organization_id: string; is_pic: boolean }>("SELECT id, organization_id, is_pic FROM membership WHERE account_id = $1 AND ends_at IS NULL FOR SHARE", [c.account_id]);
      if (c.kind === "organization_identity") {
        if (membership?.organization_id !== c.organization_id || !membership.is_pic) throw new AppError("conflict", { detail: "claimant_no_longer_pic" });
        await tx.query("UPDATE organization SET verification = 'verified', verified_at = now(), verified_by = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [c.organization_id, actor.accountId]);
      } else if (c.kind === "organization_membership") {
        if (membership) throw new AppError("already_member");
        await tx.query("SELECT id FROM organization WHERE id = $1 FOR UPDATE", [c.organization_id]);
        const [pic] = await tx.query("SELECT 1 FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [c.organization_id]);
        // The first accepted member of an organisation without a PIC becomes its PIC. Later members join without PIC rights.
        await tx.query("INSERT INTO membership (organization_id, account_id, is_pic) VALUES ($1, $2, $3)", [c.organization_id, c.account_id, !pic]);
        // A prospect kept by NFR becomes a registered partner the moment its first account is accepted.
        await tx.query("UPDATE organization SET lifecycle = 'registered', updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND lifecycle = 'prospect'", [c.organization_id]);
      } else {
        if (membership?.organization_id !== c.organization_id || !membership.is_pic) throw new AppError("conflict", { detail: "claimant_no_longer_pic" });
        const [station] = await tx.query<{ number_conflict: boolean }>("SELECT number_conflict FROM station WHERE id = $1 FOR UPDATE", [c.station_id]);
        if (station.number_conflict) throw new AppError("station_conflict");
        await closeExpiredMandates(tx, c.station_id!);
        try {
          [{ id: mandateId }] = await tx.query<{ id: string }>(
            `INSERT INTO mandate (membership_id, organization_id, station_id, action, claim_id, ends_at, granted_by)
             VALUES ($1, $2, $3, 'station.manage', $4, $5::date, $6) RETURNING id`,
            [membership.id, c.organization_id, c.station_id, id, data.validUntil ?? null, actor.accountId],
          );
        } catch (e) {
          if (isUniqueViolation(e, "mandate_one_open")) throw new AppError("mandate_exists");
          if ((e as { code?: string }).code === "23514") throw new AppError("invalid_input", { fieldErrors: { validUntil: "validation.date_future" } });
          throw e;
        }
      }
    }
    const state: ClaimStatus = data.decision === "accept" ? "accepted" : "rejected";
    await tx.query("UPDATE claim SET status = $2, decided_by = $3, decided_at = now(), decision_reason = $4, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, state, actor.accountId, data.reason]);
    await recordAudit(tx, { action: `claim.${data.decision}`, objectType: "claim", objectId: id, actor, organizationId: c.organization_id, reason: data.reason, metadata: { kind: c.kind, version: c.row_version, mandate: mandateId }, requestId: ctx.requestId });
    await notify(tx, c.account_id, state === "accepted" ? "notification.claim_accepted" : "notification.claim_rejected", {}, c.kind === "station_mandate" ? "/dashboard/stations" : "/dashboard/organization");
    return { state, mandateId };
  });
}

export async function withdrawClaim(actor: SessionActor, claimId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, claimId);
  const [c] = await db.query<{ account_id: string; organization_id: string }>("SELECT account_id, organization_id FROM claim WHERE id = $1", [id]);
  // A claim of another account is reported as "not found", so its existence is not revealed.
  if (!c || c.account_id !== actor.accountId) throw new AppError("not_found");
  await authorize(db, actor, "claim.withdraw", { accountId: c.account_id }, ctx, { type: "claim", id });
  const rows = await db.query("UPDATE claim SET status = 'withdrawn', updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND status = 'submitted' RETURNING id", [id]);
  if (!rows.length) throw new AppError("claim_decided");
  await recordAudit(db, { action: "claim.withdraw", objectType: "claim", objectId: id, actor, organizationId: c.organization_id, requestId: ctx.requestId });
}

// ------------------------------------------------------------------ mandates

async function closeExpiredMandates(tx: Tx, stationId: string): Promise<void> {
  await tx.query("UPDATE mandate SET revoked_at = now(), revoke_reason = 'expired' WHERE station_id = $1 AND revoked_at IS NULL AND ends_at IS NOT NULL AND ends_at <= now()", [stationId]);
}

const MANDATE_VALID = "md.revoked_at IS NULL AND md.starts_at <= now() AND (md.ends_at IS NULL OR md.ends_at > now()) AND mb.ends_at IS NULL";

/** Is there a mandate for this membership, station and action that is valid right now? */
export async function hasActiveMandate(q: Db, membershipId: string | null, stationId: string, action: MandateAction = "station.manage"): Promise<boolean> {
  if (!membershipId) return false;
  const [row] = await q.query(`SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.membership_id = $1 AND md.station_id = $2 AND md.action = $3 AND ${MANDATE_VALID}`, [membershipId, stationId, action]);
  return !!row;
}

/**
 * Re-check at commit time (G02). Call this inside the transaction of any action that relies on a
 * mandate. It locks the mandate and membership rows, so a revocation or a PIC change that commits
 * first makes this action fail instead of slipping through.
 */
/**
 * Authorises an action on one station. The policy decides from the role and, for a dealer, from a
 * mandate that is valid right now: owning the station or knowing its number is never enough.
 * Call it with the pool (not a transaction) so that a denial stays in the audit trail.
 */
export async function authorizeStation(q: Db, actor: SessionActor, action: Action, stationId: string, ctx: RequestContext = {}): Promise<void> {
  const mandateActive = actor.role === "dealer" ? await hasActiveMandate(q, actor.membershipId, stationId) : false;
  await authorize(q, actor, action, { mandateActive }, ctx, { type: "station", id: stationId });
}

export async function assertMandate(tx: Tx, actor: SessionActor, stationId: string, action: MandateAction = "station.manage"): Promise<{ mandateId: string }> {
  const [row] = await tx.query<{ id: string }>(
    `SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id
     WHERE mb.account_id = $1 AND mb.is_pic AND md.station_id = $2 AND md.action = $3 AND ${MANDATE_VALID} FOR SHARE OF md, mb`,
    [actor.accountId, stationId, action],
  );
  if (!row) throw new AppError("mandate_invalid");
  return { mandateId: row.id };
}

export type MandateView = {
  id: string; action: MandateAction; station: StationRef; organizationId: string; organizationName: string; holderName: string;
  startsAt: Date; endsAt: Date | null; revokedAt: Date | null; revokeReason: string | null; status: "active" | "expired" | "revoked" | "membership_ended";
};

const MANDATE_SELECT = `
  SELECT md.id, md.action, md.starts_at, md.ends_at, md.revoked_at, md.revoke_reason, md.organization_id, o.name AS org_name, a.name AS holder_name,
         s.id AS station_id, s.number, s.name AS station_name, s.city, s.number_conflict, s.is_synthetic, s.latitude, s.longitude,
         CASE WHEN md.revoked_at IS NOT NULL THEN 'revoked' WHEN mb.ends_at IS NOT NULL THEN 'membership_ended'
              WHEN md.ends_at IS NOT NULL AND md.ends_at <= now() THEN 'expired' ELSE 'active' END AS status
  FROM mandate md JOIN membership mb ON mb.id = md.membership_id JOIN account a ON a.id = mb.account_id
  JOIN organization o ON o.id = md.organization_id JOIN station s ON s.id = md.station_id`;

const toMandate = (r: Record<string, unknown>): MandateView => ({
  id: r.id as string, action: r.action as MandateAction, organizationId: r.organization_id as string, organizationName: r.org_name as string, holderName: r.holder_name as string,
  station: toStation({ id: r.station_id, number: r.number, name: r.station_name, city: r.city, number_conflict: r.number_conflict, is_synthetic: r.is_synthetic, latitude: r.latitude, longitude: r.longitude }),
  startsAt: r.starts_at as Date, endsAt: r.ends_at as Date | null, revokedAt: r.revoked_at as Date | null, revokeReason: r.revoke_reason as string | null, status: r.status as MandateView["status"],
});

/** Mandates of the actor's organisation, or all mandates for NFR governance. */
export async function listMandates(actor: SessionActor): Promise<MandateView[]> {
  if (actor.role === "manager" || actor.role === "officer") return (await db.query(`${MANDATE_SELECT} ORDER BY md.created_at DESC LIMIT 200`)).map(toMandate);
  if (!actor.organizationId) return [];
  return (await db.query(`${MANDATE_SELECT} WHERE md.organization_id = $1 ORDER BY md.created_at DESC LIMIT 200`, [actor.organizationId])).map(toMandate);
}

/** Ends a mandate. NFR revokes with a reason; the holding PIC may give its own mandate back. */
export async function revokeMandate(actor: SessionActor, mandateId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, mandateId);
  const data = parse(z.object({ reason }), input);
  const [m] = await db.query<{ organization_id: string; holder: string }>("SELECT md.organization_id, mb.account_id AS holder FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.id = $1", [id]);
  const nfr = actor.role === "manager" || actor.role === "officer";
  if (!m || (!nfr && m.organization_id !== actor.organizationId)) throw new AppError("not_found");
  await authorize(db, actor, nfr ? "mandate.revoke" : "mandate.relinquish", { organizationId: m.organization_id }, ctx, { type: "mandate", id });
  await transaction(async (tx) => {
    const rows = await tx.query("UPDATE mandate SET revoked_at = now(), revoked_by = $2, revoke_reason = $3 WHERE id = $1 AND revoked_at IS NULL RETURNING id", [id, actor.accountId, data.reason]);
    if (!rows.length) throw new AppError("conflict", { detail: "mandate_already_ended" });
    await recordAudit(tx, { action: nfr ? "mandate.revoke" : "mandate.relinquish", objectType: "mandate", objectId: id, actor, organizationId: m.organization_id, reason: data.reason, requestId: ctx.requestId });
    if (nfr) await notify(tx, m.holder, "notification.mandate_revoked", {}, "/dashboard/stations");
  });
}
