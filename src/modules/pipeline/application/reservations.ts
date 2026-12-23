/**
 * Reservations (M5-3 • AST-05, AST-06).
 *
 * A reservation holds the physical cells of the agreed units for the agreed period, for a limited
 * time. It is made from an agreement that is complete and still stands, never from an interest, a
 * survey or an approval of one side (AC-021).
 *
 * One transaction writes the reservation, every ledger row of every unit and the status of the
 * opportunity. When any cell is taken for any part of the period nothing is written at all, and the
 * request is answered with a conflict (AC-022). The database refuses an overlap by itself
 * (exclusion constraint on the ledger), so two requests arriving together cannot both win, whatever
 * the application checked before.
 *
 * Lock order: the opportunity, its agreed offer, the units (sorted), the cells (sorted).
 * Time: the hold starts and ends on the clock of the database server. A hold whose time has run
 * out blocks nothing from that moment on, whether or not the periodic check has reached it.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { allocateIn, isExclusionViolation } from "../../inventory/index.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { isAgreed } from "../domain/negotiation.ts";
import { holdProblem, type ReservationState } from "../domain/reservation.ts";
import { endHold } from "./commercial-state.ts";
import { standing, transactionParameters } from "./offers.ts";
import { addEvent, MANDATE_OPEN, opportunityAccess, opportunityScope, type OpportunityScope, partiesOf, systemTransition } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const link = (opportunityId: string) => `/dashboard/pipeline/${opportunityId}#reservasi`;

async function tell(tx: Tx, opportunityId: string, except: string | null, key: string, params: Record<string, string | number> = {}): Promise<void> {
  const p = await partiesOf(tx, opportunityId);
  for (const a of new Set([p.owner, p.tenantPic, ...p.dealers.map((d) => d.accountId)].filter((x): x is string => !!x && x !== except))) await notify(tx, a, key, params, link(opportunityId));
}

// ------------------------------------------------------------------ the agreement a hold stands on

type Agreement = {
  versionId: string | null; versionNo: number | null; offerId: string | null; offerState: string | null; versionState: string | null;
  from: string | null; to: string | null; annualRent: number | null; unitIds: string[]; stationIds: string[];
  approvalsComplete: boolean; mandatesStand: boolean; unitsUnchanged: boolean;
};

/** Reads the agreed version of an opportunity with everything a hold depends on. With `lock`, the offer is locked. */
async function agreementOf(q: Db, opportunityId: string, lock = false): Promise<Agreement> {
  const [o] = await q.query<{ agreed_version_id: string | null }>("SELECT agreed_version_id FROM opportunity WHERE id = $1", [opportunityId]);
  const none: Agreement = { versionId: null, versionNo: null, offerId: null, offerState: null, versionState: null, from: null, to: null, annualRent: null, unitIds: [], stationIds: [], approvalsComplete: false, mandatesStand: false, unitsUnchanged: false };
  if (!o?.agreed_version_id) return none;
  const [v] = await q.query<Raw>(
    `SELECT v.id, v.version_no, v.state, v.annual_rent, v.offer_id, to_char(v.period_from, 'YYYY-MM-DD') AS d_from, to_char(v.period_to, 'YYYY-MM-DD') AS d_to FROM offer_version v WHERE v.id = $1`, [o.agreed_version_id]);
  if (!v) return none;
  const [offer] = await q.query<{ status: string }>(`SELECT status FROM offer WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [v.offer_id]);
  const lines = await q.query<{ unit_id: string; station_id: string }>("SELECT unit_id, station_id FROM offer_version_unit WHERE version_id = $1 ORDER BY unit_id", [v.id]);
  const stationIds = [...new Set(lines.map((l) => l.station_id))];
  // Every approval is read with the mandate it was given under: a mandate that ended since then no longer carries the agreement (G02).
  const approvals = await q.query<{ side: "tenant" | "dealer"; station_id: string | null; decision: "approve" | "reject"; mandate_open: boolean }>(
    `SELECT ap.side, ap.station_id, ap.decision,
            (ap.side = 'tenant' OR EXISTS (SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.id = ap.mandate_id AND md.station_id = ap.station_id AND ${MANDATE_OPEN})) AS mandate_open
     FROM offer_approval ap WHERE ap.version_id = $1`, [v.id]);
  const current = (await q.query<{ unit_id: string }>("SELECT unit_id FROM opportunity_unit WHERE opportunity_id = $1 AND state = 'active' ORDER BY unit_id", [opportunityId])).map((r) => r.unit_id);
  const unitIds = lines.map((l) => l.unit_id);
  return {
    versionId: v.id as string, versionNo: v.version_no as number, offerId: v.offer_id as string, offerState: offer?.status ?? null, versionState: v.state as string,
    from: v.d_from as string, to: v.d_to as string, annualRent: Number(v.annual_rent), unitIds, stationIds,
    approvalsComplete: isAgreed(stationIds, approvals.map((a) => ({ side: a.side, stationId: a.station_id, decision: a.decision }))),
    mandatesStand: approvals.filter((a) => a.side === "dealer" && a.decision === "approve").every((a) => a.mandate_open),
    unitsUnchanged: unitIds.join() === current.join(),
  };
}

const problemOf = (s: OpportunityScope, a: Agreement) => holdProblem({
  opportunityState: s.status, agreedVersionId: a.versionId, offerState: a.offerState, versionState: a.versionState,
  approvalsComplete: a.approvalsComplete, mandatesStand: a.mandatesStand, unitsUnchanged: a.unitsUnchanged,
});

// ------------------------------------------------------------------ expiry

/**
 * Ends the hold of an opportunity when its time has run out: the ledger rows are released and the
 * case goes back to Selected, where a new hold can be asked for while the agreement stands.
 * The caller holds the lock on the opportunity. Returns true when a hold was ended.
 */
export async function settleHold(tx: Tx, opportunityId: string): Promise<boolean> {
  const [due] = await tx.query<{ id: string }>("SELECT id FROM reservation WHERE opportunity_id = $1 AND status = 'held' AND hold_expires_at <= now() FOR UPDATE", [opportunityId]);
  if (!due) return false;
  await endHold(tx, opportunityId, "expired", "hold_expired", null);
  const [o] = await tx.query<{ status: string; organization_id: string }>("SELECT status, organization_id FROM opportunity WHERE id = $1", [opportunityId]);
  if (o.status === "reserved") await systemTransition(tx, opportunityId, null, "selected", "reservation_expired", { reservation: due.id });
  await recordAudit(tx, { action: "reservation.expire", objectType: "reservation", objectId: due.id, actor: null, organizationId: o.organization_id, outcome: "success", metadata: { opportunity: opportunityId } });
  await tell(tx, opportunityId, null, "notification.reservation_expired");
  return true;
}

/** Settles the hold of one opportunity in a transaction of its own. Used before reads and decisions. */
async function settle(opportunityId: string): Promise<void> {
  const [due] = await db.query("SELECT 1 FROM reservation WHERE opportunity_id = $1 AND status = 'held' AND hold_expires_at <= now()", [opportunityId]);
  if (!due) return;
  await transaction(async (tx) => { await opportunityScope(tx, opportunityId, true); await settleHold(tx, opportunityId); });
}

/**
 * The periodic check: ends every hold whose time has run out, one opportunity per transaction.
 * Idempotent. Decisions do not depend on it: they read the clock themselves.
 */
export async function expireDueReservations(): Promise<{ expired: number }> {
  const due = await db.query<{ opportunity_id: string }>("SELECT opportunity_id FROM reservation WHERE status = 'held' AND hold_expires_at <= now() ORDER BY hold_expires_at");
  let expired = 0;
  for (const d of due) {
    const done = await transaction(async (tx) => { await opportunityScope(tx, d.opportunity_id, true); return settleHold(tx, d.opportunity_id); });
    if (done) expired += 1;
  }
  return { expired };
}

// ------------------------------------------------------------------ conflicts

export type AllocationConflict = {
  unitId: string; unitCode: string;
  /** The unit whose commitment blocks the space. The same unit, or another unit on the same physical cells. */
  blockedByCode: string; sameUnit: boolean; kind: "hold" | "contract"; from: string; to: string;
  /** For a hold: when it runs out, so the reader knows when asking again makes sense. */
  holdExpiresAt: Date | null;
};

/**
 * What blocks the given units for the period, right now. It names the space and the kind of
 * commitment, never the party behind it: who else is negotiating is not the reader's business.
 */
async function conflictsFor(q: Db, unitIds: string[], from: string, to: string, exceptRef: string | null = null): Promise<AllocationConflict[]> {
  if (unitIds.length === 0) return [];
  const rows = await q.query<Raw>(
    `SELECT DISTINCT u.id AS unit_id, u.space_code AS unit_code, bu.space_code AS blocked_by, (bu.id = u.id) AS same_unit, a.kind,
            to_char(lower(a.span), 'YYYY-MM-DD') AS d_from, to_char(upper(a.span), 'YYYY-MM-DD') AS d_to, a.hold_expires_at
     FROM unit_cell uc JOIN unit u ON u.id = uc.unit_id
     JOIN allocation a ON a.cell_id = uc.cell_id AND a.active AND a.span && daterange($2::date, $3::date, '[)') AND (a.kind = 'contract' OR a.hold_expires_at IS NULL OR a.hold_expires_at > now())
     JOIN unit bu ON bu.id = a.unit_id
     WHERE uc.unit_id = ANY($1::uuid[]) AND uc.valid_from <= $2::date AND (uc.valid_to IS NULL OR uc.valid_to >= $3::date) AND ($4::text IS NULL OR a.commitment_ref <> $4)
     ORDER BY u.space_code, d_from`, [unitIds, from, to, exceptRef]);
  return rows.map((r) => ({ unitId: r.unit_id as string, unitCode: r.unit_code as string, blockedByCode: r.blocked_by as string, sameUnit: r.same_unit as boolean, kind: r.kind as "hold" | "contract", from: r.d_from as string, to: r.d_to as string, holdExpiresAt: (r.hold_expires_at as Date) ?? null }));
}

// ------------------------------------------------------------------ making a hold

export type ReservationResult = { id: string; status: "held"; holdExpiresAt: Date; holdHours: number; units: number; cells: number; /** true when the opportunity already had this hold and nothing was written. */ replayed: boolean; opportunityState: "reserved" };

/**
 * Holds the space of an agreed opportunity (POST /reservations).
 *
 * - Only a complete agreement that still stands triggers it: the opportunity is Selected, the
 *   agreed version is in force, the tenant and the mandate holder of every station approved it, and
 *   every one of those mandates is still open at this moment.
 * - All units or none: the ledger rows of every unit are written in this transaction; one taken
 *   cell rolls everything back and the answer is `allocation_conflict`.
 * - Asking twice changes nothing: an opportunity has one live hold, and the second request is
 *   answered with the first one.
 * - The duration comes from the transaction parameters in force and is stored with the hold.
 */
export async function createReservation(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<ReservationResult> {
  const id = parse(uuid, opportunityId);
  const scope = await opportunityScope(db, id);
  const seen = await standing(db, actor, scope, ctx);
  await authorize(db, actor, "reservation.create", { organizationId: scope.organizationId, mandateActive: seen.mandates.size > 0 }, ctx, { type: "opportunity", id });
  let asked: { unitIds: string[]; from: string; to: string } | null = null;
  try {
    return await transaction(async (tx) => {
      const locked = await opportunityScope(tx, id, true);
      // The dealer's mandate is read again under the lock: one revoked a moment ago does not reserve (G02).
      const st = await standing(tx, actor, locked, ctx);
      if (st.side === "dealer" && st.mandates.size === 0) throw new AppError("mandate_invalid");
      if (st.side === "tenant" && !st.decides) throw new AppError("forbidden");
      await settleHold(tx, id);
      const s = await opportunityScope(tx, id);
      const a = await agreementOf(tx, id, true);

      const [live] = await tx.query<{ id: string; version_id: string; hold_expires_at: Date; hold_hours: number }>("SELECT id, version_id, hold_expires_at, hold_hours FROM reservation WHERE opportunity_id = $1 AND status = 'held' FOR UPDATE", [id]);
      if (live) {
        if (live.version_id !== a.versionId) throw new AppError("reservation_state", { detail: "held_for_other_version" });
        const [cells] = await tx.query<{ n: string }>("SELECT count(*) AS n FROM allocation WHERE active AND commitment_kind = 'reservation' AND commitment_ref = $1", [live.id]);
        return { id: live.id, status: "held" as const, holdExpiresAt: live.hold_expires_at, holdHours: live.hold_hours, units: a.unitIds.length, cells: Number(cells.n), replayed: true, opportunityState: "reserved" as const };
      }
      const problem = problemOf(s, a);
      if (problem === "mandate_ended") throw new AppError("mandate_invalid", { detail: "the mandate that approved the agreement has ended" });
      if (problem) throw new AppError("reservation_state", { detail: problem });
      const from = a.from as string, to = a.to as string, versionId = a.versionId as string;
      asked = { unitIds: a.unitIds, from, to };

      const p = await transactionParameters(tx);
      const [r] = await tx.query<{ id: string; hold_expires_at: Date }>(
        `INSERT INTO reservation (opportunity_id, organization_id, version_id, period_from, period_to, hold_expires_at, hold_hours, parameter_ref, created_by, is_synthetic)
         VALUES ($1, $2, $3, $4::date, $5::date, now() + make_interval(hours => $6::int), $6, $7, $8, $9) RETURNING id, hold_expires_at`,
        [id, s.organizationId, versionId, from, to, p.holdHours, p.ref, actor.accountId, s.synthetic]);
      // The ledger locks the units before anything refers to them, so two requests on the same unit queue up instead of blocking each other.
      const ledger = await allocateIn(tx, { unitIds: a.unitIds, from, to, kind: "hold", commitmentKind: "reservation", commitmentRef: r.id, holdExpiresAt: r.hold_expires_at, actorId: actor.accountId }, ctx);
      await tx.query("INSERT INTO reservation_unit (reservation_id, unit_id) SELECT $1, unnest($2::uuid[])", [r.id, a.unitIds]);
      await systemTransition(tx, id, actor, "reserved", "reservation_made", { reservation: r.id, version: a.versionNo, units: a.unitIds.length, holdHours: p.holdHours, parameter: p.ref });
      await recordAudit(tx, { action: "reservation.create", objectType: "reservation", objectId: r.id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId,
        metadata: { opportunity: id, version: a.versionNo, units: a.unitIds.length, cells: ledger.cells, from, to, holdHours: p.holdHours, parameter: p.ref, side: st.side } });
      await tell(tx, id, actor.accountId, "notification.reservation_made", { hours: p.holdHours });
      return { id: r.id, status: "held" as const, holdExpiresAt: r.hold_expires_at, holdHours: p.holdHours, units: a.unitIds.length, cells: ledger.cells, replayed: false, opportunityState: "reserved" as const };
    });
  } catch (e) {
    const conflict = isExclusionViolation(e) || (e instanceof AppError && e.code === "allocation_conflict");
    if (!conflict) throw e;
    // Everything above was rolled back. What is kept is the fact that the request was refused, and why.
    const wanted = asked as { unitIds: string[]; from: string; to: string } | null;
    const blocking = wanted ? await conflictsFor(db, wanted.unitIds, wanted.from, wanted.to) : [];
    await addEvent(db, { opportunityId: id, kind: "reservation_conflict", actor, payload: { units: blocking.length, blockedBy: [...new Set(blocking.map((b) => b.blockedByCode))].join(", ").slice(0, 200) } });
    await recordAudit(db, { action: "reservation.create", objectType: "opportunity", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "failed", reason: "allocation_conflict", requestId: ctx.requestId, metadata: { conflicts: blocking.length } });
    throw new AppError("allocation_conflict", { detail: blocking.map((b) => `${b.unitCode}: ${b.kind} ${b.from}..${b.to}${b.sameUnit ? "" : ` (${b.blockedByCode})`}`).join("; ") || undefined });
  }
}

// ------------------------------------------------------------------ release

const releaseSchema = z.object({ reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason") });

/**
 * Gives a hold up before its time (POST /reservations/{id}/release). NFR, the tenant's PIC or the
 * dealer that holds the mandate may do so, with a reason. The space is free again in the same
 * commit and the opportunity returns to Selected: the agreement itself is not undone here.
 */
export async function releaseReservation(actor: SessionActor, reservationId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: "released"; opportunityState: string }> {
  const rid = parse(uuid, reservationId);
  const v = parse(releaseSchema, input);
  const [head] = await db.query<{ opportunity_id: string }>("SELECT opportunity_id FROM reservation WHERE id = $1", [rid]);
  if (!head) throw new AppError("not_found");
  const scope = await opportunityScope(db, head.opportunity_id);
  const seen = await standing(db, actor, scope, ctx);
  await authorize(db, actor, "reservation.release", { organizationId: scope.organizationId, mandateActive: seen.mandates.size > 0 }, ctx, { type: "reservation", id: rid });
  const outcome = await transaction(async (tx): Promise<{ status: "released"; opportunityState: string } | "expired"> => {
    const s = await opportunityScope(tx, head.opportunity_id, true);
    const st = await standing(tx, actor, s, ctx);
    if (st.side === "dealer" && st.mandates.size === 0) throw new AppError("mandate_invalid");
    if (await settleHold(tx, s.id)) return "expired";
    const [r] = await tx.query<{ status: ReservationState; row_version: number }>("SELECT status, row_version FROM reservation WHERE id = $1 FOR UPDATE", [rid]);
    if (r.status !== "held") throw new AppError("reservation_state", { detail: r.status });
    if (expectedVersion !== undefined && expectedVersion !== r.row_version) throw new AppError("version_mismatch");
    await endHold(tx, s.id, "released", v.reason, actor.accountId);
    await systemTransition(tx, s.id, actor, "selected", "reservation_released", { reservation: rid });
    await recordAudit(tx, { action: "reservation.release", objectType: "reservation", objectId: rid, actor: who(actor), organizationId: s.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { opportunity: s.id, side: st.side } });
    await tell(tx, s.id, actor.accountId, "notification.reservation_released");
    return { status: "released" as const, opportunityState: "selected" };
  });
  if (outcome === "expired") throw new AppError("reservation_state", { detail: "expired" });
  return outcome;
}

// ------------------------------------------------------------------ reading

export type ReservationView = {
  id: string; status: ReservationState; from: string; to: string; versionNo: number; annualRent: number;
  holdHours: number; parameterRef: string; holdExpiresAt: Date; createdAt: Date; createdByName: string | null;
  endedAt: Date | null; endReason: string | null; units: { unitId: string; code: string; stationNumber: string }[]; cells: number;
};
export type ReservationPanel = {
  opportunityId: string; opportunityState: string; now: Date;
  /** The duration a new hold would get, and whether that number is a demo value or an approved one. */
  holdHours: number; parameterRef: string; parameterLabel: "demo" | "approved";
  current: ReservationView | null; history: ReservationView[];
  /** Why no hold can be made now, or null when one can. */
  problem: string | null;
  /** What blocks the agreed units for the agreed period at this moment. Empty when the space is free or held by this case. */
  conflicts: AllocationConflict[];
  can: { create: boolean; release: boolean };
};

/** The hold of an opportunity as its parties see it (GET /opportunities/{id}/reservation). */
export async function getReservationPanel(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<ReservationPanel> {
  const id = parse(uuid, opportunityId);
  await settle(id);
  const s = await opportunityScope(db, id);
  const access = await opportunityAccess(db, actor, s, ctx);
  const st = await standing(db, actor, s, ctx);
  const p = await transactionParameters();
  const a = await agreementOf(db, id);
  const rows = await db.query<Raw>(
    `SELECT r.*, to_char(r.period_from, 'YYYY-MM-DD') AS d_from, to_char(r.period_to, 'YYYY-MM-DD') AS d_to, v.version_no, v.annual_rent, ac.name AS created_by_name,
            (SELECT count(*) FROM allocation al WHERE al.active AND al.commitment_kind = 'reservation' AND al.commitment_ref = r.id::text) AS cells
     FROM reservation r JOIN offer_version v ON v.id = r.version_id LEFT JOIN account ac ON ac.id = r.created_by WHERE r.opportunity_id = $1 ORDER BY r.created_at DESC`, [id]);
  const units = await db.query<{ reservation_id: string; unit_id: string; space_code: string; number: string; station_id: string }>(
    `SELECT ru.reservation_id, ru.unit_id, u.space_code, st.number, u.station_id FROM reservation_unit ru JOIN unit u ON u.id = ru.unit_id JOIN station st ON st.id = u.station_id WHERE ru.reservation_id = ANY($1::uuid[]) ORDER BY u.space_code`, [rows.map((r) => r.id)]);
  // A dealer sees the units of its own stations only, like everywhere else in the case.
  const visible = (stationId: string) => access.stations === null || access.stations.includes(stationId);
  const views: ReservationView[] = rows.map((r) => ({
    id: r.id as string, status: r.status as ReservationState, from: r.d_from as string, to: r.d_to as string, versionNo: r.version_no as number, annualRent: Number(r.annual_rent),
    holdHours: r.hold_hours as number, parameterRef: r.parameter_ref as string, holdExpiresAt: r.hold_expires_at as Date, createdAt: r.created_at as Date, createdByName: (r.created_by_name as string) ?? null,
    endedAt: (r.ended_at as Date) ?? null, endReason: (r.end_reason as string) ?? null, cells: Number(r.cells),
    units: units.filter((u) => u.reservation_id === r.id && visible(u.station_id)).map((u) => ({ unitId: u.unit_id, code: u.space_code, stationNumber: u.number })),
  }));
  const current = views.find((v) => v.status === "held") ?? null;
  const problem = current ? null : problemOf(s, a);
  const conflicts = a.versionId && a.from && a.to && !current && s.status === "selected" ? await conflictsFor(db, a.unitIds, a.from, a.to) : [];
  const acts = st.side === "nfr" || st.decides;
  const [now] = await db.query<{ at: Date }>("SELECT now() AS at");
  return {
    opportunityId: id, opportunityState: s.status, now: now.at, holdHours: p.holdHours, parameterRef: p.ref, parameterLabel: p.label,
    current, history: views.filter((v) => v.status !== "held"), problem, conflicts,
    can: { create: acts && !current && problem === null, release: acts && !!current },
  };
}

/** The opportunity whose agreed version this is, for POST /reservations. Says nothing about who may act on it. */
export async function opportunityOfAgreedVersion(versionId: unknown): Promise<string> {
  const [o] = await db.query<{ id: string }>("SELECT id FROM opportunity WHERE agreed_version_id = $1", [parse(uuid, versionId)]);
  if (!o) throw new AppError("not_found");
  return o.id;
}

/** The opportunity a reservation belongs to, for POST /contracts. */
export async function opportunityOfReservation(reservationId: unknown): Promise<{ opportunityId: string; from: string }> {
  const [r] = await db.query<{ opportunity_id: string; d_from: string }>("SELECT opportunity_id, to_char(period_from, 'YYYY-MM-DD') AS d_from FROM reservation WHERE id = $1", [parse(uuid, reservationId)]);
  if (!r) throw new AppError("not_found");
  return { opportunityId: r.opportunity_id, from: r.d_from };
}
