/**
 * Economic contribution (M6-2 • BI-03, business rule 21).
 *
 * NFR records what Pertamina is entitled to under a contract (with its evidence) and the money a
 * source confirmed (an economic event with its payment reference). A second report of the same
 * payment is attached to the event it belongs to: the total of the Group does not move (BR-087).
 * A report that does not clearly match holds the event out of every total and opens an issue; a
 * Manager decides what it is. Reports read these rows and never change them.
 *
 * Estimated, simulated, contracted and realized values are computed side by side and are never
 * added to one another. The rent of a space stays with its holder unless an entitlement says otherwise.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { authorize, notifyRole, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  type Beneficiary, beneficiaryOf, canBook, contractedSplit, type ContractedSplit, type Entitlement, ENTITLEMENT_BASES, ENTITLEMENT_BENEFICIARIES, ENTITLEMENT_KINDS, entitlementPerYear, EVENT_KINDS, type EventKind,
  type EventState, type FeeScenario, type HoldReason, type KnownEvent, overPeriod, PAYMENT_SOURCES, type PaymentSource, type Realized, realizedTotals, reconcile, type Reference, type Resolution, resolutionProblem, simulatedFeePerYear,
} from "../domain/economics.ts";
import { authorizeScoped, contractRef, dbToday, isNfr, scopeSql, who } from "./scope.ts";

type Raw = Record<string, unknown>;
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const money = z.number({ error: "validation.number" }).int("validation.number").positive("validation.number").max(1_000_000_000_000, "validation.number");
const contractLink = (id: string) => `/dashboard/contracts/${id}`;

// ------------------------------------------------------------------ entitlement

const entitlementSchema = z.object({
  kind: z.enum(ENTITLEMENT_KINDS, { error: "validation.invalid" }), basis: z.enum(ENTITLEMENT_BASES, { error: "validation.invalid" }),
  amount: money.optional(), percent: z.number({ error: "validation.number" }).gt(0, "validation.percent").max(100, "validation.percent").optional(),
  beneficiary: z.enum(ENTITLEMENT_BENEFICIARIES, { error: "validation.invalid" }),
  evidence: z.string({ error: "validation.required" }).trim().min(5, "validation.too_short").max(500, "validation.too_long"),
});

/**
 * Records what Pertamina is entitled to under a contract: a management fee, a share, or the rent
 * itself. The evidence names where the right is written. One entitlement per kind is current; a
 * new one replaces it and the old one stays on record as superseded.
 */
export async function recordEntitlement(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; replaced: string | null }> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(entitlementSchema, input);
  await authorize(db, actor, "economic.record", {}, ctx, { type: "contract", id });
  if (v.basis === "fixed_per_year" ? v.amount === undefined : v.percent === undefined) throw new AppError("invalid_input", { fieldErrors: { [v.basis === "fixed_per_year" ? "amount" : "percent"]: "validation.required" } });
  if (v.kind === "rent" && v.basis !== "percent_of_rent") throw new AppError("invalid_input", { fieldErrors: { basis: "validation.entitlement_rent_basis" } });
  return transaction(async (tx) => {
    const c = await contractRef(tx, id, true);
    if (!canBook(c.status)) throw new AppError("contract_state", { detail: c.status });
    const [old] = await tx.query<{ id: string }>("UPDATE contract_entitlement SET status = 'superseded', superseded_at = now(), superseded_by = $3 WHERE contract_id = $1 AND kind = $2 AND status = 'current' RETURNING id", [id, v.kind, actor.accountId]);
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO contract_entitlement (contract_id, kind, basis, amount, percent, beneficiary, evidence, is_synthetic, recorded_by, recorded_role) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
      [id, v.kind, v.basis, v.basis === "fixed_per_year" ? v.amount : null, v.basis === "fixed_per_year" ? null : v.percent, v.beneficiary, v.evidence, c.synthetic, actor.accountId, actor.role]);
    // The audit row names the kind and the basis; the amounts stay in the entitlement itself.
    await recordAudit(tx, { action: "economic.entitlement", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { entitlement: row.id, kind: v.kind, basis: v.basis, replaced: old?.id ?? null } });
    return { id: row.id, replaced: old?.id ?? null };
  });
}

// ------------------------------------------------------------------ economic events

const eventSchema = z.object({
  kind: z.enum(EVENT_KINDS, { error: "validation.invalid" }), amount: money, source: z.enum(PAYMENT_SOURCES, { error: "validation.invalid" }),
  reference: z.string({ error: "validation.required" }).trim().min(3, "validation.too_short").max(120, "validation.too_long"), booked: day,
});

export type EventResult = {
  event: string; state: EventState;
  /** "created": a new event. "attached": another report of an event on record. "replayed": this very report was on record already. */
  outcome: "created" | "attached" | "replayed";
  holdReason: HoldReason | null;
};

async function knownEvents(tx: Db, contractId: string, kind: string, booked: string): Promise<KnownEvent[]> {
  const rows = await tx.query<Raw>(
    `SELECT e.id, e.seq, e.state, e.amount, coalesce((SELECT json_agg(json_build_object('source', r.source, 'reference', r.external_reference, 'amount', r.amount) ORDER BY r.created_at) FROM payment_ref r WHERE r.event_id = e.id AND r.active), '[]') AS refs
     FROM economic_event e WHERE e.contract_id = $1 AND e.kind = $2 AND e.booked_on = $3::date AND e.state <> 'void' ORDER BY e.seq`, [contractId, kind, booked]);
  return rows.map((r) => ({ id: r.id as string, seq: r.seq as number, state: r.state as EventState, amount: Number(r.amount), refs: (r.refs as Reference[]).map((x) => ({ ...x, amount: Number(x.amount) })) }));
}

/** Titles of the issues the system opens for a held receipt. Written in Indonesian only: the issue is a stored record, not interface text. */
const HOLD_TITLE: Record<HoldReason, string> = {
  amount_mismatch: "Penerimaan belum terekonsiliasi: nilai dari dua sumber berbeda",
  ambiguous_reference: "Penerimaan belum terekonsiliasi: rujukan cocok dengan lebih dari satu penerimaan",
};

async function openHoldIssue(tx: Tx, c: { id: string; number: string; rootId: string }, eventId: string, reason: HoldReason): Promise<void> {
  const [outlet] = await tx.query<{ id: string }>("SELECT id FROM outlet WHERE contract_id = $1", [c.rootId]);
  const made = await tx.query(
    `INSERT INTO commercial_issue (contract_id, outlet_id, event_id, kind, severity, title, description, side, raised_role)
     VALUES ($1, $2, $3, 'reconciliation', 'high', $4, $5, 'system', 'system') ON CONFLICT (event_id) WHERE event_id IS NOT NULL DO NOTHING RETURNING id`,
    [c.id, outlet?.id ?? null, eventId, HOLD_TITLE[reason], "Dua laporan atas penerimaan yang sama tidak cocok. Peristiwa ini ditahan dari semua total sampai Manager memutuskan."]);
  if (made.length) await notifyRole(tx, "manager", "notification.economic_held", { number: c.number }, contractLink(c.id));
}

/**
 * Records money a source confirmed (POST /contracts/{id}/economic-events). The answer names the
 * event the report belongs to and its state: a report of a payment already on record answers with
 * that event, so the caller can see that nothing was added. All reports on one contract are taken
 * one after another (the contract row is locked), so two entities reporting at the same moment
 * cannot create two events.
 */
export async function recordEconomicEvent(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<EventResult> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(eventSchema, input);
  await authorize(db, actor, "economic.record", {}, ctx, { type: "contract", id });
  try {
    return await transaction(async (tx) => {
      const c = await contractRef(tx, id, true);
      if (expectedVersion !== undefined) {
        const [row] = await tx.query<{ row_version: number }>("SELECT row_version FROM contract WHERE id = $1", [id]);
        if (row.row_version !== expectedVersion) throw new AppError("version_mismatch");
      }
      if (!canBook(c.status)) throw new AppError("contract_state", { detail: c.status });
      if (v.booked > (await dbToday(tx))) throw new AppError("invalid_input", { fieldErrors: { booked: "validation.date_not_future" } });
      if (c.signedOn && v.booked < c.signedOn) throw new AppError("invalid_input", { fieldErrors: { booked: "validation.booked_before_signature" } });
      // A reference of a source names one payment. Used elsewhere, it cannot also be this one.
      const [used] = await tx.query<Raw>(
        "SELECT r.amount, e.id, e.contract_id, e.kind, e.state, to_char(e.booked_on, 'YYYY-MM-DD') AS booked FROM payment_ref r JOIN economic_event e ON e.id = r.event_id WHERE r.active AND r.source = $1 AND lower(r.external_reference) = lower($2)", [v.source, v.reference]);
      if (used && (used.contract_id !== id || used.kind !== v.kind || used.booked !== v.booked)) throw new AppError("conflict", { detail: "payment_reference_used", fieldErrors: { reference: "validation.reference_used" } });
      const incoming: Reference = { source: v.source, reference: v.reference, amount: v.amount };
      const known = await knownEvents(tx, id, v.kind, v.booked);
      const decided = reconcile(known, incoming);
      if (decided.action === "refuse") throw new AppError("conflict", { detail: "payment_reference_amount", fieldErrors: { amount: "validation.reference_amount" } });
      if (decided.action === "replay") {
        const e = known.find((x) => x.id === decided.eventId)!;
        return { event: e.id, state: e.state, outcome: "replayed", holdReason: null };
      }
      const ref = async (eventId: string) => tx.query("INSERT INTO payment_ref (event_id, source, external_reference, amount, recorded_by, recorded_role) VALUES ($1, $2, $3, $4, $5, $6)", [eventId, v.source, v.reference, v.amount, actor.accountId, actor.role]);
      if (decided.action === "create") {
        const [ent] = await tx.query<{ id: string; kind: string }>("SELECT id, kind FROM contract_entitlement WHERE contract_id = $1 AND kind = $2 AND status = 'current'", [id, v.kind]);
        const beneficiary: Beneficiary = beneficiaryOf(v.kind as EventKind, v.kind === "rent" && !!ent);
        const [row] = await tx.query<{ id: string }>(
          "INSERT INTO economic_event (contract_id, kind, beneficiary, amount, booked_on, entitlement_id, is_synthetic, recorded_by, recorded_role) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9) RETURNING id",
          [id, v.kind, beneficiary, v.amount, v.booked, ent?.id ?? null, c.synthetic, actor.accountId, actor.role]);
        await ref(row.id);
        await recordAudit(tx, { action: "economic.event", objectType: "economic_event", objectId: row.id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { contract: id, kind: v.kind, source: v.source, outcome: "created", beneficiary } });
        return { event: row.id, state: "confirmed", outcome: "created", holdReason: null };
      }
      const target = known.find((x) => x.id === decided.eventId)!;
      await ref(target.id);
      let state: EventState = target.state;
      let holdReason: HoldReason | null = null;
      if (decided.held && target.state !== "held") {
        await tx.query("UPDATE economic_event SET state = 'held', hold_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [target.id, decided.held]);
        state = "held";
        holdReason = decided.held;
        await openHoldIssue(tx, c, target.id, decided.held);
      } else if (target.state === "held") {
        holdReason = decided.held;
        await tx.query("UPDATE economic_event SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [target.id]);
      }
      await recordAudit(tx, { action: "economic.event", objectType: "economic_event", objectId: target.id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { contract: id, kind: v.kind, source: v.source, outcome: "attached", state } });
      return { event: target.id, state, outcome: "attached", holdReason };
    });
  } catch (e) {
    if (isUniqueViolation(e, "payment_ref_identity_idx")) throw new AppError("conflict", { detail: "payment_reference_used", fieldErrors: { reference: "validation.reference_used" } });
    throw e;
  }
}

const resolveSchema = z.object({
  resolution: z.enum(["same_payment", "separate_payments", "void"], { error: "validation.invalid" }), amount: money.optional(),
  reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason"),
});

/**
 * A Manager decides an event (not the person who records receipts). "Same payment": the references
 * are one payment of the stated amount, which must be one a source reported. "Separate payments":
 * only when one source gave several references; each becomes its own event. "Void": the event was
 * recorded in error and leaves the totals for good. Every decision carries its reason.
 */
export async function resolveEconomicEvent(actor: SessionActor, eventId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: EventState; events: string[] }> {
  const id = parse(uuid, eventId).toLowerCase();
  const v = parse(resolveSchema, input);
  await authorize(db, actor, "economic.resolve", {}, ctx, { type: "economic_event", id });
  const [seen] = await db.query<{ contract_id: string }>("SELECT contract_id FROM economic_event WHERE id = $1", [id]);
  if (!seen) throw new AppError("not_found");
  return transaction(async (tx) => {
    const c = await contractRef(tx, seen.contract_id, true);
    const [e] = await tx.query<Raw>("SELECT e.*, to_char(e.booked_on, 'YYYY-MM-DD') AS booked FROM economic_event e WHERE e.id = $1 FOR UPDATE", [id]);
    if (expectedVersion !== undefined && e.row_version !== expectedVersion) throw new AppError("version_mismatch");
    const refs = await tx.query<Raw>("SELECT id, source, external_reference, amount FROM payment_ref WHERE event_id = $1 ORDER BY created_at, id", [id]);
    const list: Reference[] = refs.map((r) => ({ source: r.source as PaymentSource, reference: r.external_reference as string, amount: Number(r.amount) }));
    const problem = resolutionProblem(e.state as EventState, list, v.resolution as Resolution, v.amount ?? null);
    if (problem === "amount_required" || problem === "amount_unknown") throw new AppError("invalid_input", { fieldErrors: { amount: problem === "amount_required" ? "validation.required" : "validation.amount_not_reported" } });
    if (problem) throw new AppError("conflict", { detail: problem, fieldErrors: { resolution: `validation.resolution_${problem}` } });
    const done = "resolution = $2, resolution_reason = $3, resolved_by = $4, resolved_at = now(), updated_at = now(), row_version = row_version + 1";
    const events = [id];
    let state: EventState = "confirmed";
    if (v.resolution === "void") {
      state = "void";
      await tx.query(`UPDATE economic_event SET state = 'void', hold_reason = NULL, ${done} WHERE id = $1`, [id, v.resolution, v.reason, actor.accountId]);
      // The references stay as history and stop naming a payment: the right event may carry them.
      await tx.query("UPDATE payment_ref SET active = false WHERE event_id = $1", [id]);
    } else if (v.resolution === "same_payment") {
      await tx.query(`UPDATE economic_event SET state = 'confirmed', hold_reason = NULL, amount = $5, ${done} WHERE id = $1`, [id, v.resolution, v.reason, actor.accountId, v.amount]);
    } else {
      // One source, several references: the first stays on this event, each other one becomes an event of its own.
      await tx.query(`UPDATE economic_event SET state = 'confirmed', hold_reason = NULL, amount = $5, ${done} WHERE id = $1`, [id, v.resolution, v.reason, actor.accountId, list[0].amount]);
      const [top] = await tx.query<{ seq: number }>("SELECT max(seq)::int AS seq FROM economic_event WHERE contract_id = $1 AND kind = $2 AND booked_on = $3::date", [e.contract_id, e.kind, e.booked]);
      let seq = top.seq;
      for (const r of refs.slice(1)) {
        seq += 1;
        const [row] = await tx.query<{ id: string }>(
          `INSERT INTO economic_event (contract_id, kind, beneficiary, amount, booked_on, seq, entitlement_id, resolution, resolution_reason, resolved_by, resolved_at, is_synthetic, recorded_by, recorded_role)
           VALUES ($1, $2, $3, $4, $5::date, $6, $7, 'separate_payments', $8, $9, now(), $10, $11, $12) RETURNING id`,
          [e.contract_id, e.kind, e.beneficiary, r.amount, e.booked, seq, e.entitlement_id, v.reason, actor.accountId, e.is_synthetic, e.recorded_by, e.recorded_role]);
        await tx.query("UPDATE payment_ref SET event_id = $2 WHERE id = $1", [r.id, row.id]);
        events.push(row.id);
      }
    }
    await tx.query(
      "UPDATE commercial_issue SET status = 'resolved', resolution = $2, resolved_by = $3, resolved_at = now(), handled_by = $3, updated_at = now(), row_version = row_version + 1 WHERE event_id = $1 AND status <> 'resolved'",
      [id, `${v.resolution}: ${v.reason}`.slice(0, 2000), actor.accountId]);
    await recordAudit(tx, { action: "economic.resolve", objectType: "economic_event", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { resolution: v.resolution, events: events.length, from: e.state as string } });
    return { state, events };
  });
}

// ------------------------------------------------------------------ reading: one contract

export type EntitlementView = Entitlement & { id: string; beneficiary: string; evidence: string; status: "current" | "superseded"; perYear: number | null; recordedByName: string | null; createdAt: Date };
export type EconomicEventView = {
  id: string; kind: EventKind; beneficiary: Beneficiary; amount: number; bookedOn: string; seq: number; state: EventState; holdReason: HoldReason | null; hasEntitlement: boolean;
  references: { source: PaymentSource; reference: string; amount: number }[];
  resolution: string | null; resolutionReason: string | null; recordedByName: string | null; createdAt: Date; version: number;
};
export type ContractEconomics = {
  contractId: string; number: string; from: string; to: string; annualRent: number; units: number;
  /** Per year, by the contract and the entitlements on record. */
  contracted: ContractedSplit;
  /** Over the whole agreed period. */
  contractedPeriod: { rent: number; pertamina: number };
  entitlements: EntitlementView[];
  /** Fee scenarios of the active parameter, shown only while no fee entitlement is on record. Labelled simulation. */
  simulated: { key: string; label: string; perYear: number }[]; simulationRef: string | null; simulationLabel: "demo" | "approved" | null;
  realized: Realized; events: EconomicEventView[];
  can: { record: boolean; resolve: boolean };
  version: number;
};

const toEntitlement = (r: Raw, annualRent: number): EntitlementView => {
  const e: Entitlement = { kind: r.kind as Entitlement["kind"], basis: r.basis as Entitlement["basis"], amount: r.amount === null ? null : Number(r.amount), percent: r.percent === null ? null : Number(r.percent) };
  return { ...e, id: r.id as string, beneficiary: r.beneficiary as string, evidence: r.evidence as string, status: r.status as "current" | "superseded", perYear: entitlementPerYear(e, annualRent), recordedByName: (r.name as string) ?? null, createdAt: r.created_at as Date };
};

/** The economic record of one contract, for NFR: entitlements, the four kinds of value, every event with its references. */
export async function contractEconomics(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<ContractEconomics> {
  const id = parse(uuid, contractId).toLowerCase();
  await authorize(db, actor, "economic.read", {}, ctx, { type: "contract", id });
  const c = await contractRef(db, id);
  const [meta] = await db.query<{ row_version: number; units: number }>("SELECT c.row_version, (SELECT count(*)::int FROM contract_unit cu WHERE cu.contract_id = c.id) AS units FROM contract c WHERE c.id = $1", [id]);
  const ents = (await db.query<Raw>("SELECT e.*, a.name FROM contract_entitlement e LEFT JOIN account a ON a.id = e.recorded_by WHERE e.contract_id = $1 ORDER BY (e.status = 'current') DESC, e.created_at DESC", [id])).map((r) => toEntitlement(r, c.annualRent));
  const current = ents.filter((e) => e.status === "current");
  const rows = await db.query<Raw>(
    `SELECT e.*, to_char(e.booked_on, 'YYYY-MM-DD') AS booked, a.name,
            coalesce((SELECT json_agg(json_build_object('source', r.source, 'reference', r.external_reference, 'amount', r.amount) ORDER BY r.created_at) FROM payment_ref r WHERE r.event_id = e.id), '[]') AS refs
     FROM economic_event e LEFT JOIN account a ON a.id = e.recorded_by WHERE e.contract_id = $1 ORDER BY e.booked_on DESC, e.seq DESC LIMIT 500`, [id]);
  const events = rows.map((r): EconomicEventView => ({
    id: r.id as string, kind: r.kind as EventKind, beneficiary: r.beneficiary as Beneficiary, amount: Number(r.amount), bookedOn: r.booked as string, seq: r.seq as number, state: r.state as EventState, holdReason: (r.hold_reason as HoldReason) ?? null,
    hasEntitlement: r.entitlement_id !== null, references: (r.refs as Reference[]).map((x) => ({ source: x.source, reference: x.reference, amount: Number(x.amount) })),
    resolution: (r.resolution as string) ?? null, resolutionReason: (r.resolution_reason as string) ?? null, recordedByName: (r.name as string) ?? null, createdAt: r.created_at as Date, version: r.row_version as number,
  }));
  const split = contractedSplit(c.annualRent, current);
  const hasFee = current.some((e) => e.kind !== "rent");
  const fees = hasFee ? null : await activeParameter("fee_scenarios").catch(() => null);
  return {
    contractId: id, number: c.number, from: c.from, to: c.to, annualRent: c.annualRent, units: meta.units, contracted: split,
    contractedPeriod: { rent: overPeriod(c.annualRent, c.from, c.to), pertamina: overPeriod(split.pertamina, c.from, c.to) }, entitlements: ents,
    simulated: (fees?.params.scenarios ?? []).map((s) => ({ key: s.key, label: s.label, perYear: simulatedFeePerYear(s as FeeScenario, meta.units, c.annualRent) })), simulationRef: fees?.ref ?? null, simulationLabel: fees?.label ?? null,
    realized: realizedTotals(events.map((e) => ({ state: e.state, beneficiary: e.beneficiary, amount: e.amount, refAmounts: e.references.map((r) => r.amount) }))), events,
    can: { record: canBook(c.status), resolve: actor.role === "manager" }, version: meta.row_version,
  };
}

/** The day revenue was first realised on a contract: the booking day of its first confirmed event. A party sees rent only; fees are NFR's. */
export async function firstRealizedOn(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<string | null> {
  const c = await contractRef(db, parse(uuid, contractId).toLowerCase());
  await authorizeScoped(db, actor, "monitoring.read", c, ctx, { type: "contract", id: c.id });
  const [r] = await db.query<{ d: string | null }>(`SELECT to_char(min(booked_on), 'YYYY-MM-DD') AS d FROM economic_event WHERE contract_id = $1 AND state = 'confirmed' ${isNfr(actor) ? "" : "AND kind = 'rent'"}`, [c.id]);
  return r?.d ?? null;
}

// ------------------------------------------------------------------ reading: the portfolio

export type EconomicSummary = {
  asOf: string;
  /** Rent per year expected from open opportunities: the offer on the table, else the tariff the case was promoted on. Not a commitment. */
  estimated: { opportunities: number; rentPerYear: number; withoutFigure: number };
  /** Fee per year under the first labelled scenario, for contracts in force that have no fee entitlement on record. */
  simulated: { contracts: number; feePerYear: number; scenario: string | null; ref: string | null; label: "demo" | "approved" | null };
  /** Per year, contracts in force on the day. */
  contracted: { contracts: number; rentPerYear: number; mandateHolderPerYear: number; pertaminaPerYear: number; mandateHolderNetPerYear: number; withFeeEntitlement: number; valueUnknown: number };
  /** Confirmed events booked up to the day. */
  realized: Realized & { feesWithoutEntitlement: number };
};

/**
 * The four kinds of value over the reader's scope on a day. They are returned side by side and no
 * total of them exists. Pertamina's entitlement and fees are NFR's to read (business rule 21).
 */
export async function economicSummary(actor: SessionActor, filter: { asOf?: string; city?: string } = {}, ctx: RequestContext = {}): Promise<EconomicSummary> {
  await authorize(db, actor, "economic.read", {}, ctx, { type: "report" });
  const asOf = filter.asOf ? parse(day, filter.asOf) : await dbToday(db);
  const params: unknown[] = [asOf];
  let city = "";
  if (filter.city) { params.push(filter.city); city = `AND s.city_key = $${params.length}`; }
  const contracts = await db.query<Raw>(
    `SELECT c.id, c.annual_rent, (SELECT count(*)::int FROM contract_unit cu WHERE cu.contract_id = c.id) AS units,
            coalesce((SELECT json_agg(json_build_object('kind', e.kind, 'basis', e.basis, 'amount', e.amount, 'percent', e.percent)) FROM contract_entitlement e WHERE e.contract_id = c.id AND e.status = 'current'), '[]') AS ents
     FROM contract c JOIN station s ON s.id = c.station_id
     WHERE c.signed_on IS NOT NULL AND c.signed_on <= $1::date AND c.period_from <= $1::date AND c.period_to > $1::date AND c.status IN ('signed', 'active', 'expired', 'terminated') AND (c.ended_on IS NULL OR c.ended_on > $1::date) ${city}`, params);
  const fees = await activeParameter("fee_scenarios").catch(() => null);
  const scenario = (fees?.params.scenarios[0] as FeeScenario | undefined) ?? null;
  const contracted = { contracts: contracts.length, rentPerYear: 0, mandateHolderPerYear: 0, pertaminaPerYear: 0, mandateHolderNetPerYear: 0, withFeeEntitlement: 0, valueUnknown: 0 };
  const simulated = { contracts: 0, feePerYear: 0, scenario: scenario?.label ?? null, ref: fees?.ref ?? null, label: fees?.label ?? null };
  for (const c of contracts) {
    const ents = (c.ents as Raw[]).map((e): Entitlement => ({ kind: e.kind as Entitlement["kind"], basis: e.basis as Entitlement["basis"], amount: e.amount === null ? null : Number(e.amount), percent: e.percent === null ? null : Number(e.percent) }));
    const rent = Number(c.annual_rent);
    const split = contractedSplit(rent, ents);
    contracted.rentPerYear += rent;
    contracted.mandateHolderPerYear += split.mandateHolder;
    contracted.pertaminaPerYear += split.pertamina;
    contracted.mandateHolderNetPerYear += split.mandateHolderNet;
    contracted.valueUnknown += split.pertaminaUnknown;
    if (ents.some((e) => e.kind !== "rent")) contracted.withFeeEntitlement += 1;
    else if (scenario) { simulated.contracts += 1; simulated.feePerYear += simulatedFeePerYear(scenario, c.units as number, rent); }
  }
  const events = await db.query<Raw>(
    `SELECT e.state, e.beneficiary, e.amount, e.kind, e.entitlement_id, coalesce((SELECT array_agg(r.amount) FROM payment_ref r WHERE r.event_id = e.id), '{}') AS amounts
     FROM economic_event e JOIN contract c ON c.id = e.contract_id JOIN station s ON s.id = c.station_id WHERE e.booked_on <= $1::date AND e.state <> 'void' ${city}`, params);
  const realized = realizedTotals(events.map((e) => ({ state: e.state as EventState, beneficiary: e.beneficiary as Beneficiary, amount: Number(e.amount), refAmounts: (e.amounts as unknown[]).map(Number) })));
  // Open opportunities on the day: the rent of the offer on the table, else the tariff the case was promoted on. A unit without a figure is counted, not priced at zero.
  const open = await db.query<Raw>(
    `SELECT o.id, (SELECT v.annual_rent FROM offer f JOIN offer_version v ON v.id = f.current_version_id WHERE f.opportunity_id = o.id AND f.status IN ('open', 'agreed') ORDER BY f.created_at DESC LIMIT 1) AS offered,
            (SELECT sum(ou.annual_rent) FROM opportunity_unit ou WHERE ou.opportunity_id = o.id AND ou.state = 'active') AS listed,
            (SELECT count(*)::int FROM opportunity_unit ou WHERE ou.opportunity_id = o.id AND ou.state = 'active' AND ou.annual_rent IS NULL) AS unknown
     FROM opportunity o WHERE o.status IN ('qualified', 'proposed', 'negotiating', 'selected', 'reserved') AND o.created_at::date <= $1::date
       ${filter.city ? "AND EXISTS (SELECT 1 FROM opportunity_unit ou JOIN station s ON s.id = ou.station_id WHERE ou.opportunity_id = o.id AND s.city_key = $2)" : ""}`, params);
  const estimated = { opportunities: open.length, rentPerYear: 0, withoutFigure: 0 };
  for (const o of open) {
    if (o.offered !== null && o.offered !== undefined) estimated.rentPerYear += Number(o.offered);
    else if (o.listed !== null && o.listed !== undefined && (o.unknown as number) === 0) estimated.rentPerYear += Number(o.listed);
    else estimated.withoutFigure += 1;
  }
  return { asOf, estimated, simulated, contracted, realized: { ...realized, feesWithoutEntitlement: events.filter((e) => e.state === "confirmed" && e.kind !== "rent" && e.entitlement_id === null).length } };
}

export type PartyEconomics = {
  contracts: number;
  /** Rent per year of the contracts in force today in the reader's scope. For a dealer: what its spaces are contracted to earn. For a tenant: what it has committed to pay. */
  contractedRentPerYear: number;
  /** Rent receipts NFR confirmed for these contracts (for a mandate holder: those that are its own). Fees and Pertamina's entitlement are not part of what a party reads. */
  realizedRent: number; realizedEvents: number;
};

/** What a party reads about money: the rent of its own contracts, contracted and confirmed. Nothing about fees. */
export async function partyEconomics(actor: SessionActor): Promise<PartyEconomics> {
  if (actor.role !== "tenant" && actor.role !== "dealer") return { contracts: 0, contractedRentPerYear: 0, realizedRent: 0, realizedEvents: 0 };
  const scope = scopeSql(actor, "c.organization_id", "c.station_id", 1);
  const [c] = await db.query<Raw>(`SELECT count(*)::int AS n, coalesce(sum(c.annual_rent), 0) AS rent FROM contract c WHERE c.status IN ('signed', 'active') AND c.period_from <= current_date AND c.period_to > current_date AND ${scope.where}`, scope.params);
  // A tenant reads the rent it paid. A mandate holder reads the rent that is its own: rent Pertamina is entitled to is not the holder's income.
  const own = actor.role === "dealer" ? "AND e.beneficiary = 'mandate_holder'" : "";
  const [e] = await db.query<Raw>(`SELECT count(*)::int AS n, coalesce(sum(e.amount), 0) AS amount FROM economic_event e JOIN contract c ON c.id = e.contract_id WHERE e.kind = 'rent' AND e.state = 'confirmed' ${own} AND ${scope.where}`, scope.params);
  return { contracts: c.n as number, contractedRentPerYear: Number(c.rent), realizedRent: Number(e.amount), realizedEvents: e.n as number };
}
