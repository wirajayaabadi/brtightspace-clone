/**
 * Direct negotiation (NEG-01): the first offer, its validity, counter offers and revisions as new
 * versions, approval and refusal per version, withdrawal, comparison and the history of both.
 *
 * Three standings on one offer:
 * - the tenant: its PIC proposes and decides, its members read;
 * - a dealer: proposes and decides for the stations it holds a mandate for at that moment;
 * - NFR (Officer, Manager): writes a version down as facilitator and reads. It never approves:
 *   the rent is the dealer's commercial decision (business rule 24).
 * A version is agreed when the tenant and the mandate holder of every station have approved that
 * same version, and only that moves the opportunity to Selected. No hold exists yet at that point.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  isAgreed, mayWithdraw, missingApprovals, type OfferSide, type OfferState, PAYMENT_SCHEDULES, rentOverPeriod, revisionKind, termChanges, type Terms, type TransactionParameters,
  versionProblem, type VersionState,
} from "../domain/negotiation.ts";
import { endHold, hasBindingContract, inLiveRound, voidContracts } from "./commercial-state.ts";
import { addEvent, MANDATE_OPEN, OPPORTUNITY_UNIT_LIMIT, opportunityAccess, opportunityScope, type OpportunityScope, partiesOf, systemTransition } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const today = (): string => new Date().toISOString().slice(0, 10);
const money = z.number({ error: "validation.number" }).int("validation.number").positive("validation.number").max(1_000_000_000_000, "validation.number");
const optionalText = (max: number) => z.string().trim().max(max, "validation.too_long").optional().or(z.literal(""));

/** The numbers of the transaction rules in force. Demo values until NFR approves a version. */
export async function transactionParameters(q: Db = db): Promise<TransactionParameters & { ref: string; label: "demo" | "approved" }> {
  const p = await activeParameter("transaction", q);
  return { ...p.params, ref: p.ref, label: p.label };
}

// ------------------------------------------------------------------ standing

export type Standing = { side: OfferSide; /** May approve, refuse or take back for its side. */ decides: boolean; /** Dealer only: station → the mandate it holds there right now. */ mandates: Map<string, string> };

/** How the actor stands to the negotiation of an opportunity, or "not found" for an outsider. Read inside the transaction for anything that commits. */
export async function standing(q: Db, actor: SessionActor, scope: OpportunityScope, ctx: RequestContext = {}): Promise<Standing> {
  const access = await opportunityAccess(q, actor, scope, ctx);
  if (access.party === "nfr") return { side: "nfr", decides: false, mandates: new Map() };
  if (access.party !== "dealer") return { side: "tenant", decides: access.party === "tenant_pic", mandates: new Map() };
  const rows = await q.query<{ station_id: string; id: string }>(
    `SELECT md.station_id, md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id
     WHERE md.membership_id = $1 AND mb.is_pic AND md.station_id = ANY($2::uuid[]) AND ${MANDATE_OPEN}`, [actor.membershipId, access.stations ?? []]);
  return { side: "dealer", decides: rows.length > 0, mandates: new Map(rows.map((r) => [r.station_id, r.id])) };
}
const targetOf = (scope: OpportunityScope, st: Standing) => ({ organizationId: scope.organizationId, mandateActive: st.mandates.size > 0 });

async function tell(tx: Tx, opportunityId: string, actor: SessionActor, key: string, params: Record<string, string | number> = {}): Promise<void> {
  const p = await partiesOf(tx, opportunityId);
  for (const a of new Set([p.owner, p.tenantPic, ...p.dealers.map((d) => d.accountId)].filter((x): x is string => !!x && x !== actor.accountId))) await notify(tx, a, key, params, `/dashboard/pipeline/${opportunityId}#negosiasi`);
}

// ------------------------------------------------------------------ terms

const termsSchema = z.object({
  units: z.array(z.object({ unit: uuid, annualRent: money }), { error: "validation.required" }).min(1, "validation.required").max(OPPORTUNITY_UNIT_LIMIT, "validation.too_many"),
  start: day.optional().or(z.literal("")),
  end: day.optional().or(z.literal("")),
  paymentSchedule: z.enum(PAYMENT_SCHEDULES, { error: "validation.invalid" }),
  deposit: z.number({ error: "validation.number" }).int("validation.number").min(0, "validation.number").max(1_000_000_000_000, "validation.number").nullable().optional(),
  includedServices: optionalText(1000),
  conditions: optionalText(2000),
  validDays: z.number({ error: "validation.number" }).int("validation.number").min(1, "validation.number").max(365, "validation.number").optional(),
  note: optionalText(1000),
});
type TermsInput = z.infer<typeof termsSchema>;

type NegotiableUnit = { unit_id: string; station_id: string };

/** The units an offer must price: every unit still followed up, each confirmed by its dealer. */
async function negotiableUnits(tx: Db, opportunityId: string): Promise<NegotiableUnit[]> {
  const rows = await tx.query<{ unit_id: string; station_id: string; dealer_state: string; lifecycle: string; reconciliation_hold: boolean }>(
    `SELECT ou.unit_id, ou.station_id, ou.dealer_state, u.lifecycle, u.reconciliation_hold FROM opportunity_unit ou JOIN unit u ON u.id = ou.unit_id
     WHERE ou.opportunity_id = $1 AND ou.state = 'active' ORDER BY ou.position, ou.unit_id`, [opportunityId]);
  if (rows.length === 0) throw new AppError("opportunity_state", { detail: "no_active_unit" });
  // Nothing is priced on a space whose dealer has not said it may be offered (business rule 5).
  if (rows.some((r) => r.dealer_state !== "confirmed")) throw new AppError("unit_not_confirmed");
  if (rows.some((r) => r.lifecycle !== "active")) throw new AppError("unit_retired");
  if (rows.some((r) => r.reconciliation_hold)) throw new AppError("unit_on_hold");
  return rows;
}

/** Stores one version with its unit lines and the approval its author gives by writing it. */
async function writeVersion(tx: Tx, a: { offerId: string; versionNo: number; parentId: string | null; v: TermsInput; scope: OpportunityScope; actor: SessionActor; st: Standing; params: TransactionParameters }): Promise<string> {
  const { v, scope, st } = a;
  const units = await negotiableUnits(tx, scope.id);
  const lines = new Map(v.units.map((u) => [u.unit.toLowerCase(), u.annualRent]));
  if (lines.size !== v.units.length || lines.size !== units.length || units.some((u) => !lines.has(u.unit_id))) throw new AppError("invalid_input", { fieldErrors: { units: "validation.unit_unknown" } });
  const from = v.start || scope.from, to = v.end || scope.to;
  if (from >= to) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_order" } });
  if (to <= today()) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_past" } });
  const validDays = v.validDays ?? a.params.offerValidityDays;
  if (validDays > a.params.offerValidityMaxDays) throw new AppError("invalid_input", { fieldErrors: { validDays: "validation.offer_validity" } });
  // A dealer prices only what it answers for: a station without its mandate needs the dealer that holds it.
  if (st.side === "dealer" && !units.some((u) => st.mandates.has(u.station_id))) throw new AppError("mandate_invalid");

  const total = [...lines.values()].reduce((s, x) => s + x, 0);
  const [row] = await tx.query<{ id: string }>(
    `INSERT INTO offer_version (offer_id, version_no, parent_id, period_from, period_to, annual_rent, payment_schedule, deposit, included_services, conditions, valid_until, author_account, author_side, note)
     VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, $10, now() + make_interval(days => $11), $12, $13, $14) RETURNING id`,
    [a.offerId, a.versionNo, a.parentId, from, to, total, v.paymentSchedule, v.deposit ?? null, v.includedServices || null, v.conditions || null, validDays, a.actor.accountId, st.side, v.note || null]);
  await tx.query(
    `INSERT INTO offer_version_unit (version_id, unit_id, station_id, annual_rent) SELECT $1, t.unit_id, t.station_id, t.annual_rent FROM jsonb_to_recordset($2::jsonb) AS t(unit_id uuid, station_id uuid, annual_rent bigint)`,
    [row.id, JSON.stringify(units.map((u) => ({ unit_id: u.unit_id, station_id: u.station_id, annual_rent: lines.get(u.unit_id) })))]);
  if (st.side === "tenant") await tx.query("INSERT INTO offer_approval (version_id, side, actor_account, decision, basis) VALUES ($1, 'tenant', $2, 'approve', 'author')", [row.id, a.actor.accountId]);
  if (st.side === "dealer") {
    for (const stationId of new Set(units.map((u) => u.station_id))) {
      const mandate = st.mandates.get(stationId);
      if (mandate) await tx.query("INSERT INTO offer_approval (version_id, side, station_id, actor_account, mandate_id, decision, basis) VALUES ($1, 'dealer', $2, $3, $4, 'approve', 'author')", [row.id, stationId, a.actor.accountId, mandate]);
    }
  }
  return row.id;
}

// ------------------------------------------------------------------ reading one offer for a decision

type OfferHead = { id: string; opportunityId: string; organizationId: string; kind: "direct" | "bid"; status: OfferState; currentVersionId: string | null; version: number };
async function offerHead(q: Db, id: string, lock = false): Promise<OfferHead> {
  const [r] = await q.query<Raw>(`SELECT * FROM offer WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, opportunityId: r.opportunity_id as string, organizationId: r.organization_id as string, kind: r.kind as "direct" | "bid", status: r.status as OfferState, currentVersionId: (r.current_version_id as string) ?? null, version: r.row_version as number };
}
type VersionRow = { id: string; offer_id: string; version_no: number; state: VersionState; valid_until: Date; author_side: OfferSide };
const versionRow = async (q: Db, id: string, lock = false): Promise<VersionRow> => {
  const [r] = await q.query<VersionRow>(`SELECT id, offer_id, version_no, state, valid_until, author_side FROM offer_version WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return r;
};
const serverNow = async (q: Db): Promise<Date> => (await q.query<{ at: Date }>("SELECT now() AS at"))[0].at;

/** Marks a version whose validity has passed. The offer stays open: a new version may follow. */
async function markExpired(tx: Tx, o: OfferHead, v: VersionRow): Promise<void> {
  if (v.state !== "current") return;
  await tx.query("UPDATE offer_version SET state = 'expired', decided_at = now(), decided_reason = 'validity_passed' WHERE id = $1 AND state = 'current'", [v.id]);
  await addEvent(tx, { opportunityId: o.opportunityId, kind: "offer_expired", actor: null, payload: { offer: o.id, version: v.version_no } });
}

// ------------------------------------------------------------------ first offer, revision, counter offer

/**
 * Opens the direct negotiation of an opportunity with its first version. The opportunity must be
 * Negotiating: the tenant has accepted to discuss a sent proposal. One live negotiation per case.
 */
export async function openOffer(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; versionId: string; versionNo: number }> {
  const id = parse(uuid, opportunityId);
  const v = parse(termsSchema, input);
  const scope = await opportunityScope(db, id);
  await authorize(db, actor, "offer.propose", targetOf(scope, await standing(db, actor, scope, ctx)), ctx, { type: "opportunity", id });
  const params = await transactionParameters();
  try {
    return await transaction(async (tx) => {
      const s = await opportunityScope(tx, id, true);
      if (s.status !== "negotiating") throw new AppError("opportunity_state", { detail: s.status });
      // One commercial process per case: while the case is in a bidding round, its terms are set there.
      if (await inLiveRound(tx, id)) throw new AppError("offer_state", { detail: "in_bidding_round" });
      const st = await standing(tx, actor, s, ctx);
      const [offer] = await tx.query<{ id: string }>("INSERT INTO offer (opportunity_id, organization_id, kind, opened_by, opened_side, is_synthetic) VALUES ($1, $2, 'direct', $3, $4, $5) RETURNING id", [id, s.organizationId, actor.accountId, st.side, s.synthetic]);
      const versionId = await writeVersion(tx, { offerId: offer.id, versionNo: 1, parentId: null, v, scope: s, actor, st, params });
      await tx.query("UPDATE offer SET current_version_id = $2 WHERE id = $1", [offer.id, versionId]);
      await addEvent(tx, { opportunityId: id, kind: "offer_made", actor, payload: { offer: offer.id, version: 1, side: st.side } });
      await recordAudit(tx, { action: "offer.open", objectType: "offer", objectId: offer.id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: id, side: st.side, version: 1 } });
      await tell(tx, id, actor, "notification.offer_made");
      return { id: offer.id, versionId, versionNo: 1 };
    });
  } catch (e) {
    if (isUniqueViolation(e, "offer_live_direct_idx")) throw new AppError("offer_state", { detail: "offer_exists" });
    throw e;
  }
}

const reviseSchema = termsSchema.extend({ basedOn: uuid });

/**
 * Answers the version in force with a new one. Written by the same side it is a revision, by
 * another side a counter offer; either way the earlier version is replaced and its approvals do
 * not carry over. `basedOn` names the version the author was looking at: when another version has
 * arrived in between, nothing is written and the author is told to read the newer one.
 */
export async function reviseOffer(actor: SessionActor, offerId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ versionId: string; versionNo: number; kind: "revision" | "counter" }> {
  const id = parse(uuid, offerId);
  const v = parse(reviseSchema, input);
  const head = await offerHead(db, id);
  if (head.kind !== "direct") throw new AppError("not_found");
  const scope = await opportunityScope(db, head.opportunityId);
  await authorize(db, actor, "offer.propose", targetOf(scope, await standing(db, actor, scope, ctx)), ctx, { type: "offer", id });
  const params = await transactionParameters();
  return transaction(async (tx) => {
    // Lock order everywhere: the opportunity first, then its offer. Closing a case takes them in the same order.
    const s = await opportunityScope(tx, head.opportunityId, true);
    const o = await offerHead(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== o.version) throw new AppError("version_mismatch");
    if (o.status !== "open" || !o.currentVersionId) throw new AppError("offer_state", { detail: o.status });
    if (s.status !== "negotiating") throw new AppError("opportunity_state", { detail: s.status });
    if (v.basedOn !== o.currentVersionId) throw new AppError("offer_version_stale");
    const cur = await versionRow(tx, o.currentVersionId, true);
    const st = await standing(tx, actor, s, ctx);
    await tx.query("UPDATE offer_version SET state = CASE WHEN state = 'current' AND valid_until <= now() THEN 'expired' WHEN state = 'current' THEN 'superseded' ELSE state END, decided_at = coalesce(decided_at, now()) WHERE id = $1", [cur.id]);
    const versionId = await writeVersion(tx, { offerId: id, versionNo: cur.version_no + 1, parentId: cur.id, v, scope: s, actor, st, params });
    await tx.query("UPDATE offer SET current_version_id = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, versionId]);
    const kind = revisionKind(cur.author_side, st.side);
    await addEvent(tx, { opportunityId: s.id, kind: "offer_revised", actor, payload: { offer: id, version: cur.version_no + 1, kind, side: st.side } });
    await recordAudit(tx, { action: `offer.${kind}`, objectType: "offer", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: s.id, side: st.side, version: cur.version_no + 1, replaces: cur.version_no } });
    await tell(tx, s.id, actor, "notification.offer_revised", { version: cur.version_no + 1 });
    return { versionId, versionNo: cur.version_no + 1, kind };
  });
}

// ------------------------------------------------------------------ approval, refusal

const decideSchema = z.object({ decision: z.enum(["approve", "reject"], { error: "validation.invalid" }), reason: optionalText(1000) });
export type OfferDecision = { offerState: OfferState; versionState: VersionState; agreed: boolean; opportunityState: string };

/**
 * A party approves or refuses one version (POST /offer-versions/{id}/approvals). Only the version
 * in force, inside its validity, can be decided: an earlier version answers `offer_version_stale`
 * (AC-076), a version past its validity `offer_expired`. The dealer's mandate is read again inside
 * the transaction, so a mandate revoked a moment ago does not decide (G02). When the last missing
 * approval arrives the version is agreed and the opportunity becomes Selected, in the same commit.
 */
export async function decideOfferVersion(actor: SessionActor, versionId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<OfferDecision> {
  const vid = parse(uuid, versionId);
  const v = parse(decideSchema, input);
  const reason = (v.reason ?? "").trim();
  if (v.decision === "reject" && reason.length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  const seen = await versionRow(db, vid);
  const head = await offerHead(db, seen.offer_id);
  if (head.kind !== "direct") throw new AppError("not_found");
  const scope = await opportunityScope(db, head.opportunityId);
  await authorize(db, actor, "offer.decide", targetOf(scope, await standing(db, actor, scope, ctx)), ctx, { type: "offer", id: head.id });

  const outcome = await transaction(async (tx): Promise<OfferDecision | "expired"> => {
    const s = await opportunityScope(tx, head.opportunityId, true);
    const o = await offerHead(tx, head.id, true);
    if (expectedVersion !== undefined && expectedVersion !== o.version) throw new AppError("version_mismatch");
    const ver = await versionRow(tx, vid, true);
    const problem = versionProblem({ status: o.status, currentVersionId: o.currentVersionId }, { id: ver.id, state: ver.state, validUntil: ver.valid_until, authorSide: ver.author_side }, await serverNow(tx));
    if (problem === "version_expired") { await markExpired(tx, o, ver); return "expired"; }
    if (problem === "version_superseded") throw new AppError("offer_version_stale");
    if (problem) throw new AppError("offer_state", { detail: problem });
    if (s.status !== "negotiating") throw new AppError("opportunity_state", { detail: s.status });
    const st = await standing(tx, actor, s, ctx);
    if (!st.decides) throw new AppError("forbidden");

    const stations = [...new Set((await tx.query<{ station_id: string }>("SELECT station_id FROM offer_version_unit WHERE version_id = $1", [vid])).map((r) => r.station_id))];
    const given = await tx.query<{ side: "tenant" | "dealer"; station_id: string | null; decision: "approve" | "reject" }>("SELECT side, station_id, decision FROM offer_approval WHERE version_id = $1", [vid]);
    const mine = st.side === "tenant" ? [null] : stations.filter((x) => st.mandates.has(x));
    if (mine.length === 0) throw new AppError("mandate_invalid");
    for (const stationId of mine) {
      // Saying the same thing twice changes nothing.
      if (given.some((g) => g.side === st.side && g.station_id === stationId)) continue;
      await tx.query("INSERT INTO offer_approval (version_id, side, station_id, actor_account, mandate_id, decision, basis, reason) VALUES ($1, $2, $3, $4, $5, $6, 'explicit', $7)",
        [vid, st.side, stationId, actor.accountId, stationId ? st.mandates.get(stationId) : null, v.decision, reason || null]);
      given.push({ side: st.side as "tenant" | "dealer", station_id: stationId, decision: v.decision });
    }
    const meta = { opportunity: s.id, version: ver.version_no, side: st.side, decision: v.decision };
    if (v.decision === "reject") {
      await tx.query("UPDATE offer_version SET state = 'rejected', decided_at = now(), decided_reason = $2 WHERE id = $1", [vid, reason]);
      await tx.query("UPDATE offer SET status = 'rejected', closed_at = now(), closed_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [o.id, reason]);
      await addEvent(tx, { opportunityId: s.id, kind: "offer_rejected", actor, reason, payload: { offer: o.id, version: ver.version_no, side: st.side } });
      await recordAudit(tx, { action: "offer.reject", objectType: "offer", objectId: o.id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: meta });
      await tell(tx, s.id, actor, "notification.offer_rejected", { version: ver.version_no });
      return { offerState: "rejected", versionState: "rejected", agreed: false, opportunityState: s.status };
    }
    const agreed = isAgreed(stations, given.map((g) => ({ side: g.side, stationId: g.station_id, decision: g.decision })));
    await recordAudit(tx, { action: "offer.approve", objectType: "offer", objectId: o.id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { ...meta, agreed } });
    if (!agreed) {
      await addEvent(tx, { opportunityId: s.id, kind: "offer_approved", actor, payload: { offer: o.id, version: ver.version_no, side: st.side } });
      await tell(tx, s.id, actor, "notification.offer_approved", { version: ver.version_no });
      return { offerState: "open", versionState: "current", agreed: false, opportunityState: s.status };
    }
    await tx.query("UPDATE offer_version SET state = 'agreed', decided_at = now() WHERE id = $1", [vid]);
    await tx.query("UPDATE offer SET status = 'agreed', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [o.id]);
    await tx.query("UPDATE opportunity SET agreed_version_id = $2 WHERE id = $1", [s.id, vid]);
    // Selected is not exclusive: the space is held only by a reservation, which is a separate act.
    await systemTransition(tx, s.id, actor, "selected", "offer_agreed", { offer: o.id, version: ver.version_no });
    await tell(tx, s.id, actor, "notification.offer_agreed", { version: ver.version_no });
    return { offerState: "agreed", versionState: "agreed", agreed: true, opportunityState: "selected" };
  });
  if (outcome === "expired") throw new AppError("offer_expired");
  return outcome;
}

// ------------------------------------------------------------------ withdrawal

const withdrawSchema = z.object({ basedOn: uuid, reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason") });

/**
 * Takes an offer back. While it is open, only the side that wrote the version in force may do so.
 * After agreement and before a signed contract, either party may step back with a reason: the agreed
 * version is closed, a hold made on it is released in the same transaction and the opportunity
 * returns to Negotiating. A signed contract is not undone here.
 */
export async function withdrawOffer(actor: SessionActor, offerId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ offerState: "withdrawn"; opportunityState: string }> {
  const id = parse(uuid, offerId);
  const v = parse(withdrawSchema, input);
  const head = await offerHead(db, id);
  if (head.kind !== "direct") throw new AppError("not_found");
  const scope = await opportunityScope(db, head.opportunityId);
  await authorize(db, actor, "offer.propose", targetOf(scope, await standing(db, actor, scope, ctx)), ctx, { type: "offer", id });
  return transaction(async (tx) => {
    const s = await opportunityScope(tx, head.opportunityId, true);
    const o = await offerHead(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== o.version) throw new AppError("version_mismatch");
    if ((o.status !== "open" && o.status !== "agreed") || !o.currentVersionId) throw new AppError("offer_state", { detail: o.status });
    if (v.basedOn !== o.currentVersionId) throw new AppError("offer_version_stale");
    const ver = await versionRow(tx, o.currentVersionId, true);
    const st = await standing(tx, actor, s, ctx);
    if (o.status === "open" ? !mayWithdraw({ authorSide: ver.author_side }, st.side) || (st.side !== "nfr" && !st.decides) : !st.decides) throw new AppError("forbidden");
    // Once a contract is signed the agreement is no longer taken back here: that is the end of a contract.
    if (o.status === "agreed" && s.status !== "selected" && s.status !== "reserved") throw new AppError("opportunity_state", { detail: s.status });
    if (o.status === "agreed" && (await hasBindingContract(tx, s.id))) throw new AppError("contract_state", { detail: "binding_contract" });
    await tx.query("UPDATE offer_version SET state = 'withdrawn', decided_at = now(), decided_reason = $2 WHERE id = $1", [ver.id, v.reason]);
    await tx.query("UPDATE offer SET status = 'withdrawn', closed_at = now(), closed_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, v.reason]);
    await addEvent(tx, { opportunityId: s.id, kind: "offer_withdrawn", actor, reason: v.reason, payload: { offer: id, version: ver.version_no, side: st.side, afterAgreement: o.status === "agreed" } });
    let state: string = s.status;
    if (o.status === "agreed") {
      // A hold stood on this agreement: it is released in the same commit, so the space is never held for nothing.
      const held = await endHold(tx, s.id, "released", "agreement_withdrawn", actor.accountId);
      if (held) await addEvent(tx, { opportunityId: s.id, kind: "reservation_released", actor, reasonCode: "agreement_withdrawn", payload: { reservation: held } });
      if ((await voidContracts(tx, s.id, "agreement_withdrawn", who(actor))) > 0) await addEvent(tx, { opportunityId: s.id, kind: "contract_cancelled", actor, reasonCode: "agreement_withdrawn" });
      await tx.query("UPDATE opportunity SET agreed_version_id = NULL WHERE id = $1", [s.id]);
      await systemTransition(tx, s.id, actor, "negotiating", "transition", { reason: "agreement_withdrawn" });
      state = "negotiating";
    }
    await recordAudit(tx, { action: "offer.withdraw", objectType: "offer", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { opportunity: s.id, version: ver.version_no, side: st.side, afterAgreement: o.status === "agreed" } });
    await tell(tx, s.id, actor, "notification.offer_withdrawn", { version: ver.version_no });
    return { offerState: "withdrawn" as const, opportunityState: state };
  });
}

// ------------------------------------------------------------------ reading: comparison, version history, approval history

export type OfferUnitLine = { unitId: string; code: string; stationId: string; stationNumber: string; annualRent: number };
export type OfferApprovalView = { side: "tenant" | "dealer"; stationNumber: string | null; actorName: string | null; decision: "approve" | "reject"; basis: "author" | "explicit"; reason: string | null; at: Date };
export type OfferVersionView = {
  id: string; versionNo: number; state: VersionState; kind: "initial" | "revision" | "counter";
  from: string; to: string; annualRent: number; periodRent: number; paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null;
  validUntil: Date; expired: boolean; authorName: string | null; authorSide: OfferSide; note: string | null; receivedAt: Date; decidedAt: Date | null; decidedReason: string | null;
  /** Terms that differ from the version it answers. Empty for the first version. */
  changes: string[]; rentDelta: number | null;
  units: OfferUnitLine[]; approvals: OfferApprovalView[];
  /** What the version still needs to be agreed. Station numbers, not ids. */
  missing: { tenant: boolean; stations: string[] };
};
export type OfferView = {
  id: string; kind: "direct" | "bid"; status: OfferState; currentVersionId: string | null; openedSide: OfferSide; createdAt: Date; closedReason: string | null;
  /** A dealer of one station of a multi-station case sees its own lines only; totals then cover those lines. */
  partial: boolean;
  /** Newest first. */
  versions: OfferVersionView[];
};
export type NegotiationView = {
  opportunityId: string; opportunityState: string; side: OfferSide; offers: OfferView[];
  /** What the reader may do right now with the offer in force. */
  can: { open: boolean; revise: boolean; decide: boolean; withdraw: boolean };
  /** Why a first offer cannot be opened yet. */
  blockers: string[];
  /** Starting values for the form: the units to price with their published tariff, the period and the validity. */
  defaults: { from: string; to: string; validDays: number; maxValidDays: number; units: { unitId: string; code: string; stationNumber: string; annualRent: number | null }[] };
  parameters: { ref: string; label: "demo" | "approved" };
};

/** The negotiation of an opportunity as the reader may see it: every offer, every version, who approved what and what changed. */
export async function getNegotiation(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<NegotiationView> {
  const id = parse(uuid, opportunityId);
  const scope = await opportunityScope(db, id);
  const st = await standing(db, actor, scope, ctx);
  await authorize(db, actor, "offer.read", targetOf(scope, st), ctx, { type: "opportunity", id });
  const access = await opportunityAccess(db, actor, scope, ctx);
  const params = await transactionParameters();
  const now = await serverNow(db);
  // Direct negotiations, and a bid once it has been selected and accepted: from then on it is the agreed version of this case.
  const offers = await db.query<Raw>("SELECT * FROM offer WHERE opportunity_id = $1 AND (kind = 'direct' OR status = 'agreed') ORDER BY created_at DESC", [id]);
  const versions = await db.query<Raw>(
    `SELECT v.*, to_char(v.period_from, 'YYYY-MM-DD') AS d_from, to_char(v.period_to, 'YYYY-MM-DD') AS d_to, a.name AS author_name FROM offer_version v LEFT JOIN account a ON a.id = v.author_account
     WHERE v.offer_id = ANY($1::uuid[]) ORDER BY v.version_no DESC`, [offers.map((o) => o.id)]);
  const lines = await db.query<Raw>(
    `SELECT l.version_id, l.unit_id, l.station_id, l.annual_rent::float8 AS annual_rent, u.space_code, s.number FROM offer_version_unit l JOIN unit u ON u.id = l.unit_id JOIN station s ON s.id = l.station_id
     WHERE l.version_id = ANY($1::uuid[]) ORDER BY s.number, u.space_code`, [versions.map((v) => v.id)]);
  const approvals = await db.query<Raw>(
    `SELECT p.version_id, p.side, p.station_id, p.decision, p.basis, p.reason, p.at, a.name AS actor_name, s.number FROM offer_approval p LEFT JOIN account a ON a.id = p.actor_account LEFT JOIN station s ON s.id = p.station_id
     WHERE p.version_id = ANY($1::uuid[]) ORDER BY p.at`, [versions.map((v) => v.id)]);
  const mayStation = (stationId: string): boolean => access.stations === null || access.stations.includes(stationId);

  const termsOf = (v: Raw, own: Raw[]): Terms => ({ from: v.d_from as string, to: v.d_to as string, annualRent: Number(v.annual_rent), paymentSchedule: v.payment_schedule as string, deposit: v.deposit === null ? null : Number(v.deposit),
    includedServices: (v.included_services as string) ?? null, conditions: (v.conditions as string) ?? null, validUntil: (v.valid_until as Date).toISOString(), rents: Object.fromEntries(own.map((l) => [l.unit_id as string, l.annual_rent as number])) });
  const byId = new Map(versions.map((v) => [v.id as string, v]));
  const toVersion = (v: Raw, partial: boolean): OfferVersionView => {
    const all = lines.filter((l) => l.version_id === v.id);
    const own = all.filter((l) => mayStation(l.station_id as string));
    const parent = v.parent_id ? byId.get(v.parent_id as string) : undefined;
    const before = parent ? termsOf(parent, lines.filter((l) => l.version_id === parent.id)) : null;
    const rent = partial ? own.reduce((s, l) => s + (l.annual_rent as number), 0) : Number(v.annual_rent);
    const given = approvals.filter((p) => p.version_id === v.id);
    const missing = missingApprovals(all.map((l) => l.station_id as string), given.map((g) => ({ side: g.side as "tenant" | "dealer", stationId: (g.station_id as string) ?? null, decision: g.decision as "approve" | "reject" })));
    const numberOf = (stationId: string) => (all.find((l) => l.station_id === stationId)?.number as string) ?? "";
    return {
      id: v.id as string, versionNo: v.version_no as number, state: v.state as VersionState, kind: parent ? revisionKind(parent.author_side as OfferSide, v.author_side as OfferSide) : "initial",
      from: v.d_from as string, to: v.d_to as string, annualRent: rent, periodRent: rentOverPeriod(rent, v.d_from as string, v.d_to as string), paymentSchedule: v.payment_schedule as string, deposit: v.deposit === null ? null : Number(v.deposit),
      includedServices: (v.included_services as string) ?? null, conditions: (v.conditions as string) ?? null, validUntil: v.valid_until as Date,
      expired: v.state === "expired" || (v.state === "current" && now.getTime() >= (v.valid_until as Date).getTime()),
      authorName: (v.author_name as string) ?? null, authorSide: v.author_side as OfferSide, note: (v.note as string) ?? null, receivedAt: v.received_at as Date, decidedAt: (v.decided_at as Date) ?? null, decidedReason: (v.decided_reason as string) ?? null,
      changes: before ? termChanges(before, termsOf(v, all)) : [], rentDelta: before && !partial ? Number(v.annual_rent) - before.annualRent : null,
      units: own.map((l) => ({ unitId: l.unit_id as string, code: l.space_code as string, stationId: l.station_id as string, stationNumber: l.number as string, annualRent: l.annual_rent as number })),
      approvals: given.filter((g) => g.station_id === null || mayStation(g.station_id as string)).map((g) => ({ side: g.side as "tenant" | "dealer", stationNumber: (g.number as string) ?? null, actorName: (g.actor_name as string) ?? null, decision: g.decision as "approve" | "reject", basis: g.basis as "author" | "explicit", reason: (g.reason as string) ?? null, at: g.at as Date })),
      missing: { tenant: missing.tenant, stations: missing.stations.filter(mayStation).map(numberOf) },
    };
  };
  const views: OfferView[] = offers.map((o) => {
    const own = versions.filter((v) => v.offer_id === o.id);
    const partial = access.stations !== null && lines.some((l) => own.some((v) => v.id === l.version_id) && !mayStation(l.station_id as string));
    return { id: o.id as string, kind: o.kind as "direct" | "bid", status: o.status as OfferState, currentVersionId: (o.current_version_id as string) ?? null, openedSide: o.opened_side as OfferSide, createdAt: o.created_at as Date, closedReason: (o.closed_reason as string) ?? null, partial, versions: own.map((v) => toVersion(v, partial)) };
  });

  const units = await db.query<Raw>(
    `SELECT ou.unit_id, ou.station_id, ou.dealer_state, u.space_code, s.number, t.annual_amount::float8 AS annual_amount, t.mode FROM opportunity_unit ou JOIN unit u ON u.id = ou.unit_id JOIN station s ON s.id = ou.station_id
     LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL WHERE ou.opportunity_id = $1 AND ou.state = 'active' ORDER BY ou.position, u.space_code`, [id]);
  const blockers: string[] = [];
  if (scope.status !== "negotiating") blockers.push(`state_${scope.status}`);
  if (units.some((u) => u.dealer_state !== "confirmed")) blockers.push("unit_not_confirmed");
  const live = views.find((o) => o.status === "open" || o.status === "agreed");
  const current = live?.versions.find((v) => v.id === live.currentVersionId);
  const proposes = st.side === "nfr" || st.decides;
  return {
    opportunityId: id, opportunityState: scope.status, side: st.side, offers: views,
    can: {
      open: proposes && !live && blockers.length === 0,
      revise: proposes && live?.status === "open" && scope.status === "negotiating",
      decide: st.decides && live?.status === "open" && !!current && current.state === "current" && !current.expired && (st.side === "tenant" ? current.missing.tenant : current.missing.stations.length > 0),
      // A bid that was selected and accepted is taken back through its round, not here.
      withdraw: !!live && live.kind === "direct" && !!current && (live.status === "open" ? current.authorSide === st.side && (st.side === "nfr" || st.decides) : st.decides && scope.status === "selected"),
    },
    blockers,
    defaults: { from: scope.from, to: scope.to, validDays: params.offerValidityDays, maxValidDays: params.offerValidityMaxDays,
      units: units.filter((u) => mayStation(u.station_id as string)).map((u) => ({ unitId: u.unit_id as string, code: u.space_code as string, stationNumber: u.number as string, annualRent: u.mode === "fixed" ? ((u.annual_amount as number) ?? null) : null })) },
    parameters: { ref: params.ref, label: params.label },
  };
}

// ------------------------------------------------------------------ locators for the API

/** Where an offer version belongs: its offer, whether that is a bid, and the round and opportunity around it. Unknown ids are "not found". */
export async function locateVersion(versionId: unknown): Promise<{ versionId: string; offerId: string; kind: "direct" | "bid"; roundId: string | null; opportunityId: string; organizationId: string; state: string; /** A selection in force names this version. */ awarded: boolean }> {
  const id = parse(uuid, versionId);
  const [r] = await db.query<{ offer_id: string; kind: "direct" | "bid"; round_id: string | null; opportunity_id: string; organization_id: string; state: string; awarded: boolean }>(
    "SELECT v.offer_id, o.kind, o.round_id, o.opportunity_id, o.organization_id, v.state, EXISTS (SELECT 1 FROM award a WHERE a.version_id = v.id AND a.status IN ('selected', 'accepted')) AS awarded FROM offer_version v JOIN offer o ON o.id = v.offer_id WHERE v.id = $1", [id]);
  if (!r) throw new AppError("not_found");
  return { versionId: id, offerId: r.offer_id, kind: r.kind, roundId: r.round_id, opportunityId: r.opportunity_id, organizationId: r.organization_id, state: r.state, awarded: r.awarded };
}

/** The same for an offer, with the version in force. */
export async function locateOffer(offerId: unknown): Promise<{ offerId: string; kind: "direct" | "bid"; roundId: string | null; opportunityId: string; organizationId: string; currentVersionId: string | null }> {
  const o = await offerHead(db, parse(uuid, offerId));
  const [r] = await db.query<{ round_id: string | null }>("SELECT round_id FROM offer WHERE id = $1", [o.id]);
  return { offerId: o.id, kind: o.kind, roundId: r.round_id, opportunityId: o.opportunityId, organizationId: o.organizationId, currentVersionId: o.currentVersionId };
}

/**
 * The unit lines for a request that names one rent only: the single unit still followed up on the
 * opportunity. A case with several units needs its lines spelled out, so this returns none for it.
 */
export async function singleUnitLine(opportunityId: unknown, annualRent: unknown): Promise<{ unit: string; annualRent: unknown }[]> {
  const parsed = uuid.safeParse(opportunityId);
  if (!parsed.success) return [];
  const units = await db.query<{ unit_id: string }>("SELECT unit_id FROM opportunity_unit WHERE opportunity_id = $1 AND state = 'active'", [parsed.data]);
  return units.length === 1 ? [{ unit: units[0].unit_id, annualRent }] : [];
}
