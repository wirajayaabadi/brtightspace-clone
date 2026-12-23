/**
 * Allocation ledger: the single place that answers "is this physical space committed for this period".
 *
 * A unit is a set of physical cells. A commitment (a hold during a negotiation, later a contract)
 * blocks the cells, not the unit label. So a hold on unit A blocks the combined unit A+B and leaves B free.
 *
 * Atomic: every cell of every requested unit is allocated, or nothing is. The database refuses an
 * overlap by itself (exclusion constraint), so two requests arriving together cannot both win.
 * Since M5 reservations and contracts write to it through `allocateIn`, `releaseIn` and
 * `convertHoldIn`, inside the transaction that also writes the reservation or the contract, so a
 * commitment and its ledger rows are committed together or not at all.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { syncHolds } from "../../governance/index.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type ContractStatus, contractStatus, type ReservationStatus } from "../domain/unit.ts";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const requestSchema = z.object({
  unitIds: z.array(uuid).min(1).max(20),
  /** Period [from, to): `to` is the first day that is free again. */
  from: day,
  to: day,
  kind: z.enum(["hold", "contract"]),
  commitmentKind: z.enum(["fixture", "reservation", "contract"]),
  commitmentRef: z.string().regex(/^[A-Za-z0-9_.:-]{8,128}$/, "validation.invalid"),
  holdExpiresAt: z.coerce.date({ error: "validation.invalid" }).nullable().optional(),
  actorId: uuid.nullable().optional(),
}).refine((r) => r.from < r.to, { message: "validation.period", path: ["to"] });
export type AllocationRequest = z.input<typeof requestSchema>;
export type AllocationResult = { allocationIds: string[]; cells: number; replayed: boolean };

/** The exclusion constraint of the ledger refused an overlap. Callers that run `allocateIn` in their own transaction map it with this. */
export const isExclusionViolation = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: string }).code === "23P01";

/**
 * An imported unit has no cell map yet. Before it can be committed it gets one area and one cell of
 * its own (Unverified): one listing is taken as one physical space until a person maps it properly.
 * Units held back by an open duplicate issue never reach this point.
 */
async function ensureCells(tx: Db, unit: { id: string; station_id: string; space_code: string; size_m2: string | null }): Promise<void> {
  const [has] = await tx.query("SELECT 1 FROM unit_cell WHERE unit_id = $1 LIMIT 1", [unit.id]);
  if (has) return;
  const [area] = await tx.query<{ id: string }>("INSERT INTO area (station_id, label, size_m2, is_synthetic) VALUES ($1, $2, $3, (SELECT is_synthetic FROM station WHERE id = $1)) RETURNING id", [unit.station_id, unit.space_code, unit.size_m2]);
  const [cell] = await tx.query<{ id: string }>("INSERT INTO cell (area_id, label, size_m2) VALUES ($1, $2, $3) RETURNING id", [area.id, unit.space_code, unit.size_m2]);
  // The unit is its own cell and always was: the map carries no start date, so an earlier period can be recorded too.
  await tx.query("INSERT INTO unit_cell (unit_id, cell_id, valid_from) VALUES ($1, $2, '-infinity')", [unit.id, cell.id]);
  await tx.query("UPDATE unit SET area_id = $2 WHERE id = $1 AND area_id IS NULL", [unit.id, area.id]);
}

/** Allocates all cells of the given units for the period, or none. Replaying the same commitment returns the first result. */
export async function allocate(input: AllocationRequest, ctx: RequestContext = {}): Promise<AllocationResult> {
  try {
    return await transaction((tx) => allocateIn(tx, input, ctx));
  } catch (e) {
    // Last line of defence: the exclusion constraint refused an overlap that slipped past the check.
    if (isExclusionViolation(e)) throw new AppError("allocation_conflict");
    throw e;
  }
}

/**
 * The same, inside the caller's transaction: the commitment (a reservation, a contract) and its
 * ledger rows are written together. A failure here must roll the caller's transaction back; an
 * exclusion violation surfaces as the database error, which the caller maps with `isExclusionViolation`.
 * Lock order: the units, then their cells, each sorted, so concurrent requests queue instead of deadlocking.
 */
export async function allocateIn(tx: Tx, input: AllocationRequest, ctx: RequestContext = {}): Promise<AllocationResult> {
  const r = parse(requestSchema, input);
  const unitIds = [...new Set(r.unitIds)].sort();
  const units = await tx.query<{ id: string; station_id: string; space_code: string; size_m2: string | null; lifecycle: string; reconciliation_hold: boolean }>(
    "SELECT id, station_id, space_code, size_m2, lifecycle, reconciliation_hold FROM unit WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [unitIds]);
  if (units.length !== unitIds.length) throw new AppError("not_found");
  const existing = await tx.query<{ id: string; unit_id: string; from: string; to: string; kind: string }>(
    "SELECT id, unit_id, to_char(lower(span), 'YYYY-MM-DD') AS from, to_char(upper(span), 'YYYY-MM-DD') AS to, kind FROM allocation WHERE active AND commitment_kind = $1 AND commitment_ref = $2",
    [r.commitmentKind, r.commitmentRef]);
  if (existing.length > 0) {
    const sameUnits = [...new Set(existing.map((e) => e.unit_id))].sort().join() === unitIds.join();
    if (sameUnits && existing.every((e) => e.from === r.from && e.to === r.to && e.kind === r.kind)) return { allocationIds: existing.map((e) => e.id), cells: existing.length, replayed: true };
    throw new AppError("conflict", { detail: "commitment reference already used for another allocation" });
  }
  if (units.some((u) => u.lifecycle !== "active")) throw new AppError("unit_retired");
  // A unit under reconciliation is not committed: which physical space it stands for is not settled yet (BR-029).
  if (units.some((u) => u.reconciliation_hold)) throw new AppError("unit_on_hold");
  for (const u of units) await ensureCells(tx, u);

  const map = await tx.query<{ unit_id: string; cell_id: string }>(
    `SELECT unit_id, cell_id FROM unit_cell WHERE unit_id = ANY($1::uuid[]) AND valid_from <= $2::date AND (valid_to IS NULL OR valid_to >= $3::date) ORDER BY cell_id`,
    [unitIds, r.from, r.to]);
  if (unitIds.some((u) => !map.some((m) => m.unit_id === u))) throw new AppError("allocation_conflict", { detail: "a unit has no cell map for the whole period" });
  const cellIds = map.map((m) => m.cell_id);
  // Two requested units sharing a cell (A and A+B) cannot both be committed for the same period.
  if (new Set(cellIds).size !== cellIds.length) throw new AppError("allocation_conflict", { detail: "requested units share a physical cell" });
  // Same lock order for every request, so concurrent requests queue instead of deadlocking.
  await tx.query("SELECT id FROM cell WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [cellIds]);
  // A hold whose time has run out blocks nothing, whether or not the periodic check has reached it yet.
  await tx.query("UPDATE allocation SET active = false, released_at = now(), release_reason = 'hold_expired' WHERE active AND kind = 'hold' AND cell_id = ANY($1::uuid[]) AND hold_expires_at IS NOT NULL AND hold_expires_at <= now()", [cellIds]);
  const [taken] = await tx.query<{ n: string }>("SELECT count(*) AS n FROM allocation WHERE active AND cell_id = ANY($1::uuid[]) AND span && daterange($2::date, $3::date, '[)')", [cellIds, r.from, r.to]);
  if (Number(taken.n) > 0) throw new AppError("allocation_conflict");

  const rows = await tx.query<{ id: string }>(
    `INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref, hold_expires_at, created_by)
     SELECT t.cell_id, t.unit_id, daterange($2::date, $3::date, '[)'), $4, $5, $6, $7, $8
     FROM jsonb_to_recordset($1::jsonb) AS t(unit_id uuid, cell_id uuid) RETURNING id`,
    [JSON.stringify(map), r.from, r.to, r.kind, r.commitmentKind, r.commitmentRef, r.kind === "hold" ? r.holdExpiresAt ?? null : null, r.actorId ?? null]);
  await recordAudit(tx, { action: "allocation.commit", objectType: "allocation", objectId: null, actor: r.actorId ? { accountId: r.actorId, role: "system" } : null, metadata: { kind: r.kind, commitment: r.commitmentRef, units: unitIds.length, cells: rows.length, from: r.from, to: r.to }, requestId: ctx.requestId });
  return { allocationIds: rows.map((x) => x.id), cells: rows.length, replayed: false };
}

type CommitmentRef = { commitmentKind: "fixture" | "reservation" | "contract"; commitmentRef: string };

/** Ends a commitment. The rows stay in the ledger as history; only `active` changes. */
export async function releaseCommitment(input: CommitmentRef & { reason: string }, ctx: RequestContext = {}): Promise<{ released: number }> {
  return transaction((tx) => releaseIn(tx, input, ctx));
}

/** The same, inside the caller's transaction. */
export async function releaseIn(tx: Tx, input: CommitmentRef & { reason: string }, ctx: RequestContext = {}): Promise<{ released: number }> {
  const rows = await tx.query("UPDATE allocation SET active = false, released_at = now(), release_reason = $3 WHERE active AND commitment_kind = $1 AND commitment_ref = $2 RETURNING id", [input.commitmentKind, input.commitmentRef, input.reason]);
  if (rows.length > 0) await recordAudit(tx, { action: "allocation.release", objectType: "allocation", actor: null, reason: input.reason, metadata: { commitment: input.commitmentRef, cells: rows.length }, requestId: ctx.requestId });
  return { released: rows.length };
}

export type CommitmentState = {
  /** Ledger rows of the commitment that still block their cells. */
  cells: number; units: string[]; kind: "hold" | "contract" | null; from: string | null; to: string | null;
  /** For a hold: when it runs out. A hold past this moment is no longer valid, whatever `cells` says. */
  holdExpiresAt: Date | null;
  /** A hold that has not run out, or a contract allocation. */
  valid: boolean;
};

/**
 * What the ledger holds for a commitment right now. With `lock`, the cells and the rows are locked
 * first, so what is read here stays true until the caller's transaction ends.
 */
export async function commitmentState(tx: Tx, c: CommitmentRef, lock = false): Promise<CommitmentState> {
  if (lock) {
    const cells = await tx.query<{ cell_id: string }>("SELECT cell_id FROM allocation WHERE commitment_kind = $1 AND commitment_ref = $2", [c.commitmentKind, c.commitmentRef]);
    await tx.query("SELECT id FROM cell WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [cells.map((x) => x.cell_id)]);
  }
  const rows = await tx.query<{ unit_id: string; kind: "hold" | "contract"; from: string; to: string; hold_expires_at: Date | null; live: boolean }>(
    `SELECT unit_id, kind, to_char(lower(span), 'YYYY-MM-DD') AS from, to_char(upper(span), 'YYYY-MM-DD') AS to, hold_expires_at, (kind = 'contract' OR hold_expires_at IS NULL OR hold_expires_at > now()) AS live
     FROM allocation WHERE active AND commitment_kind = $1 AND commitment_ref = $2 ORDER BY id ${lock ? "FOR UPDATE" : ""}`, [c.commitmentKind, c.commitmentRef]);
  return {
    cells: rows.length, units: [...new Set(rows.map((r) => r.unit_id))].sort(), kind: rows[0]?.kind ?? null, from: rows[0]?.from ?? null, to: rows[0]?.to ?? null,
    holdExpiresAt: rows[0]?.hold_expires_at ?? null, valid: rows.length > 0 && rows.every((r) => r.live),
  };
}

/**
 * Turns the hold of a reservation into the allocation of a contract, in place: the same ledger
 * rows change their kind, so there is no moment at which the cells are free and nobody else can
 * slip in between the hold and the contract. Refused when the hold is gone or has run out, or when
 * it does not cover exactly the units and the period the contract is for.
 */
export async function convertHoldIn(tx: Tx, input: { reservationRef: string; contractRef: string; unitIds: string[]; from: string; to: string }, ctx: RequestContext = {}): Promise<{ cells: number }> {
  const hold = await commitmentState(tx, { commitmentKind: "reservation", commitmentRef: input.reservationRef }, true);
  const units = [...new Set(input.unitIds)].sort();
  if (!hold.valid || hold.kind !== "hold") throw new AppError("allocation_missing", { detail: hold.cells === 0 ? "no_hold" : "hold_expired" });
  if (hold.units.join() !== units.join() || hold.from !== input.from || hold.to !== input.to) throw new AppError("allocation_missing", { detail: "hold_differs" });
  const rows = await tx.query("UPDATE allocation SET kind = 'contract', commitment_kind = 'contract', commitment_ref = $2, hold_expires_at = NULL WHERE active AND commitment_kind = 'reservation' AND commitment_ref = $1 RETURNING id", [input.reservationRef, input.contractRef]);
  await recordAudit(tx, { action: "allocation.convert", objectType: "allocation", actor: null, metadata: { reservation: input.reservationRef, contract: input.contractRef, cells: rows.length, from: input.from, to: input.to }, requestId: ctx.requestId });
  return { cells: rows.length };
}

export type Commitments = { contract: ContractStatus; reservation: ReservationStatus; contractEnds: string | null; blockedBy: string[] };
const NONE: Commitments = { contract: "none", reservation: "none", contractEnds: null, blockedBy: [] };

/**
 * Contract and reservation status per unit on `today`, read through the cells: a unit is blocked
 * by a commitment on any of its cells, also when that commitment was made on another unit.
 */
export async function commitmentsOf(q: Db, unitIds: string[] | null, today: string): Promise<Map<string, Commitments>> {
  const rows = await q.query<{ unit_id: string; kind: string; from: string; to: string; active: boolean; by_unit: string; hold_expires_at: Date | null }>(
    `SELECT uc.unit_id, a.kind, to_char(lower(a.span), 'YYYY-MM-DD') AS from, to_char(upper(a.span), 'YYYY-MM-DD') AS to, a.active, a.unit_id AS by_unit, a.hold_expires_at
     FROM unit_cell uc JOIN allocation a ON a.cell_id = uc.cell_id
     WHERE ($1::uuid[] IS NULL OR uc.unit_id = ANY($1::uuid[])) AND (a.active OR a.release_reason = 'expired')`, [unitIds]);
  const byUnit = new Map<string, typeof rows>();
  for (const r of rows) (byUnit.get(r.unit_id) ?? byUnit.set(r.unit_id, []).get(r.unit_id)!).push(r);
  const out = new Map<string, Commitments>();
  for (const [unitId, list] of byUnit) {
    const active = list.filter((r) => r.active);
    const contracts = list.filter((r) => r.kind === "contract").map((r) => ({ from: r.from, to: r.to, active: r.active }));
    // A released contract counts only as history ("expired"); it no longer blocks anything.
    const live = contracts.filter((c) => c.active);
    const status = live.length > 0 ? contractStatus(live, today) : contracts.length > 0 ? "expired" : "none";
    const running = live.filter((c) => c.from <= today && today < c.to).map((c) => c.to).sort();
    const held = active.some((r) => r.kind === "hold" && r.from <= today && today < r.to && (!r.hold_expires_at || r.hold_expires_at.getTime() > Date.now()));
    out.set(unitId, { contract: status, reservation: held ? "held" : "none", contractEnds: running.at(-1) ?? null, blockedBy: [...new Set(active.filter((r) => r.by_unit !== unitId).map((r) => r.by_unit))] });
  }
  return out;
}
export const noCommitments = (): Commitments => ({ ...NONE, blockedBy: [] });

/**
 * A contract ended on a space that is still reported as occupied: the unit does NOT become
 * available. It goes to "needs confirmation" and a verification task is opened for a physical
 * check (BR-020, BR-084). Returns true when a new task was opened.
 */
async function flagStillOccupied(tx: Tx, unitId: string, ends: string): Promise<boolean> {
  const [unit] = await tx.query<{ id: string; station_id: string; space_code: string; occupancy_state: string; availability: string }>("SELECT id, station_id, space_code, occupancy_state, availability FROM unit WHERE id = $1 FOR UPDATE", [unitId]);
  if (!unit || unit.occupancy_state !== "occupied") return false;
  await tx.query("UPDATE unit SET availability = 'needs_confirmation', availability_verified = false, availability_note = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [unitId, `contract_ended:${ends}`]);
  await tx.query(
    `INSERT INTO change_history (object_type, object_id, field, old_value, new_value, change_kind, effective_date, actor_role, reason)
     VALUES ('unit', $1, 'availability', $2, '"needs_confirmation"', 'update', $3::date, 'system', 'contract_ended_space_still_occupied')`, [unitId, JSON.stringify(unit.availability), ends]);
  const created = await tx.query<{ id: string }>(
    `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, group_key, summary, blocks)
     VALUES ('occupancy_after_expiry', 'high', 'unit', $1, $2, $3, $4, ARRAY['availability', 'allocation'])
     ON CONFLICT (kind, group_key) WHERE group_key IS NOT NULL DO NOTHING RETURNING id`,
    [unitId, unit.station_id, `${unitId}|${ends}`, JSON.stringify({ code: unit.space_code, contractEnded: ends })]);
  if (!created[0]) return false;
  await tx.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, 'unit', $2)", [created[0].id, unitId]);
  return true;
}

/**
 * Ends the allocation of a contract on `endsOn` (the first day the space is no longer committed),
 * inside the caller's transaction. Used for a termination before the agreed end.
 * - A period that has not started is released whole.
 * - Otherwise the rows are shortened to end on that day: the ledger keeps saying the space was committed until then.
 * - When that day has come, the rows stop blocking and a space still reported as occupied is sent to a physical check.
 */
export async function endCommitmentIn(tx: Tx, input: { commitmentRef: string; endsOn: string; reason: string }, ctx: RequestContext = {}): Promise<{ cells: number; released: boolean; verificationTasks: number }> {
  parse(day, input.endsOn);
  const cells = await tx.query<{ cell_id: string }>("SELECT cell_id FROM allocation WHERE active AND commitment_kind = 'contract' AND commitment_ref = $1", [input.commitmentRef]);
  await tx.query("SELECT id FROM cell WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE", [cells.map((c) => c.cell_id)]);
  const rows = await tx.query<{ id: string; unit_id: string; starts: string; ends: string }>(
    "SELECT id, unit_id, to_char(lower(span), 'YYYY-MM-DD') AS starts, to_char(upper(span), 'YYYY-MM-DD') AS ends FROM allocation WHERE active AND commitment_kind = 'contract' AND commitment_ref = $1 ORDER BY id FOR UPDATE", [input.commitmentRef]);
  if (rows.length === 0) return { cells: 0, released: false, verificationTasks: 0 };
  const [{ today }] = await tx.query<{ today: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS today");
  const notStarted = rows.every((r) => input.endsOn <= r.starts);
  if (!notStarted) await tx.query("UPDATE allocation SET span = daterange(lower(span), $2::date, '[)') WHERE active AND commitment_kind = 'contract' AND commitment_ref = $1 AND upper(span) > $2::date", [input.commitmentRef, input.endsOn]);
  const over = notStarted || input.endsOn <= today;
  let tasks = 0;
  if (over) {
    await tx.query("UPDATE allocation SET active = false, released_at = now(), release_reason = $2 WHERE active AND commitment_kind = 'contract' AND commitment_ref = $1", [input.commitmentRef, input.reason]);
    if (!notStarted) for (const unitId of new Set(rows.map((r) => r.unit_id))) if (await flagStillOccupied(tx, unitId, input.endsOn)) tasks += 1;
    if (tasks > 0) await syncHolds(tx);
  }
  await recordAudit(tx, { action: "allocation.end", objectType: "allocation", actor: null, reason: input.reason, metadata: { commitment: input.commitmentRef, cells: rows.length, endsOn: input.endsOn, released: over, tasks }, requestId: ctx.requestId });
  return { cells: rows.length, released: over, verificationTasks: tasks };
}

export type ExpiryResult = { contractsEnded: number; holdsEnded: number; verificationTasks: number };

/**
 * Closes commitments whose period is over on `asOf` (YYYY-MM-DD).
 * A contract that ended does NOT reopen the space: when the space is still reported as occupied,
 * the unit goes to "needs confirmation" and a verification task is opened for a physical check (BR-020).
 */
export async function processExpiries(asOf: string, ctx: RequestContext = {}): Promise<ExpiryResult> {
  parse(day, asOf);
  return transaction(async (tx) => {
    const holds = await tx.query("UPDATE allocation SET active = false, released_at = now(), release_reason = 'hold_expired' WHERE active AND kind = 'hold' AND (upper(span) <= $1::date OR hold_expires_at <= now()) RETURNING id", [asOf]);
    const ended = await tx.query<{ unit_id: string; ends: string }>(
      "UPDATE allocation SET active = false, released_at = now(), release_reason = 'expired' WHERE active AND kind = 'contract' AND upper(span) <= $1::date RETURNING unit_id, to_char(upper(span), 'YYYY-MM-DD') AS ends", [asOf]);
    const units = new Map(ended.map((e) => [e.unit_id, e.ends]));
    let tasks = 0;
    for (const [unitId, ends] of units) if (await flagStillOccupied(tx, unitId, ends)) tasks += 1;
    if (tasks > 0) await syncHolds(tx);
    await recordAudit(tx, { action: "allocation.expire", objectType: "allocation", actor: null, metadata: { asOf, contracts: ended.length, holds: holds.length, tasks }, requestId: ctx.requestId });
    return { contractsEnded: ended.length, holdsEnded: holds.length, verificationTasks: tasks };
  });
}

/**
 * The expiry check as an Officer runs it from the data quality page, for today. The same check
 * runs from the command line (`npm run db:expiries`) so that it can be scheduled; it is idempotent.
 */
export async function runExpiryCheck(actor: SessionActor, ctx: RequestContext = {}): Promise<ExpiryResult> {
  await authorize(db, actor, "expiry.process", {}, ctx, { type: "allocation" });
  return processExpiries(new Date().toISOString().slice(0, 10), ctx);
}
