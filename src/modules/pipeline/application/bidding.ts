/**
 * Invitation-based bidding (NEG-02 .. NEG-05, G05): preparing a round, choosing its commercial
 * object, inviting participants, the terms, opening and the deadline, sealed bids with revision and
 * withdrawal, the comparison for evaluators, the recommendation, the selection by the mandate
 * holder, the acceptance by the selected tenant, results per participant and cancellation.
 *
 * Who stands where:
 * - the organiser: the dealer that holds the mandate of the station, or an NFR account preparing
 *   the round for a station whose mandate is on record. An Officer prepares and never selects;
 * - the evaluator: NFR or the mandate holder, and only after the deadline;
 * - the selector: the mandate holder, with a reason. The ranking recommends and binds nobody;
 * - a participant: the PIC of an invited tenant organisation. It reads its own bid and its own
 *   result, never an amount, a name or a count of the others.
 * Every deadline is compared with the clock of the database server.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  awardProblem, type BidFact, isLate, mayCancel, type ParticipantResult, participantResult, recommend, type Recommendation, type RoundOutcome, type RoundState, TIE_BREAKS, type TieBreak,
} from "../domain/bidding.ts";
import { PAYMENT_SCHEDULES } from "../domain/negotiation.ts";
import { endHold, hasBindingContract, voidContracts } from "./commercial-state.ts";
import { transactionParameters } from "./offers.ts";
import { addEvent, MANDATE_OPEN, OPPORTUNITY_UNIT_LIMIT, opportunityScope, type OpportunityScope, systemTransition } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const today = (): string => new Date().toISOString().slice(0, 10);
const money = z.number({ error: "validation.number" }).int("validation.number").positive("validation.number").max(1_000_000_000_000, "validation.number");
const optionalText = (max: number) => z.string().trim().max(max, "validation.too_long").optional().or(z.literal(""));
const longReason = z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(1000, "validation.note");
const clock = async (q: Db): Promise<Date> => (await q.query<{ at: Date }>("SELECT clock_timestamp() AS at"))[0].at;
const link = (roundId: string): string => `/dashboard/bidding/${roundId}`;
/** States of an opportunity in which it can still enter or win a round. */
const BIDDABLE = ["qualified", "proposed", "negotiating"];
const violates = (e: unknown, constraint: string): boolean => typeof e === "object" && e !== null && (e as { code?: string }).code === "23514" && (e as { constraint?: string }).constraint === constraint;

// ------------------------------------------------------------------ the round and the reader's standing

type RoundRow = {
  id: string; stationId: string; ownerAccount: string; organizerSide: "dealer" | "nfr"; mandateId: string | null; parentRoundId: string | null; title: string; from: string; to: string;
  paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null; selectionCriteria: string; minAnnualRent: number | null; tieBreak: TieBreak; bidValidDays: number;
  opensAt: Date | null; deadline: Date; status: RoundState; outcome: RoundOutcome | null; recommendedVersionId: string | null; evaluatedAt: Date | null; evaluatedBy: string | null; closedAt: Date | null;
  endReason: string | null; endedAt: Date | null; synthetic: boolean; version: number;
};

async function roundRow(q: Db, id: string, lock: "" | "FOR UPDATE" | "FOR SHARE" = ""): Promise<RoundRow> {
  const [r] = await q.query<Raw>(`SELECT r.*, to_char(r.period_from, 'YYYY-MM-DD') AS d_from, to_char(r.period_to, 'YYYY-MM-DD') AS d_to FROM bid_round r WHERE r.id = $1 ${lock}`, [id]);
  if (!r) throw new AppError("not_found");
  return {
    id: r.id as string, stationId: r.station_id as string, ownerAccount: r.owner_account as string, organizerSide: r.organizer_side as "dealer" | "nfr", mandateId: (r.mandate_id as string) ?? null, parentRoundId: (r.parent_round_id as string) ?? null,
    title: r.title as string, from: r.d_from as string, to: r.d_to as string, paymentSchedule: r.payment_schedule as string, deposit: r.deposit === null ? null : Number(r.deposit), includedServices: (r.included_services as string) ?? null,
    conditions: (r.conditions as string) ?? null, selectionCriteria: r.selection_criteria as string, minAnnualRent: r.min_annual_rent === null ? null : Number(r.min_annual_rent), tieBreak: r.tie_break as TieBreak, bidValidDays: r.bid_valid_days as number,
    opensAt: (r.opens_at as Date) ?? null, deadline: r.deadline as Date, status: r.status as RoundState, outcome: (r.outcome as RoundOutcome) ?? null, recommendedVersionId: (r.recommended_version_id as string) ?? null,
    evaluatedAt: (r.evaluated_at as Date) ?? null, evaluatedBy: (r.evaluated_by as string) ?? null, closedAt: (r.closed_at as Date) ?? null, endReason: (r.end_reason as string) ?? null, endedAt: (r.ended_at as Date) ?? null,
    synthetic: r.is_synthetic as boolean, version: r.row_version as number,
  };
}

type InvitationRow = { id: string; organizationId: string; opportunityId: string; state: "invited" | "declined" };
type Side = {
  nfr: boolean;
  /** The mandate the actor itself holds for the station, right now. */
  ownMandate: string | null;
  /** A mandate somebody holds for the station, right now. Without one nothing is published. */
  mandateOnRecord: string | null;
  /** The invitation of the actor's organisation. Null for everybody who is not a tenant. */
  invitation: InvitationRow | null;
};

async function stationMandates(q: Db, actor: SessionActor, stationId: string, lock = false): Promise<{ ownMandate: string | null; mandateOnRecord: string | null }> {
  const rows = await q.query<{ id: string; account_id: string; is_pic: boolean }>(
    `SELECT md.id, mb.account_id, mb.is_pic FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND ${MANDATE_OPEN} ORDER BY md.starts_at DESC, md.id ${lock ? "FOR SHARE OF md, mb" : ""}`, [stationId]);
  return { ownMandate: actor.role === "dealer" ? (rows.find((r) => r.account_id === actor.accountId && r.is_pic)?.id ?? null) : null, mandateOnRecord: rows[0]?.id ?? null };
}

async function sideOf(q: Db, actor: SessionActor, round: Pick<RoundRow, "id" | "stationId">): Promise<Side> {
  const m = await stationMandates(q, actor, round.stationId);
  let invitation: InvitationRow | null = null;
  if (actor.role === "tenant" && actor.organizationId) {
    const [i] = await q.query<Raw>("SELECT id, organization_id, opportunity_id, state FROM invitation WHERE round_id = $1 AND organization_id = $2", [round.id, actor.organizationId]);
    if (i) invitation = { id: i.id as string, organizationId: i.organization_id as string, opportunityId: i.opportunity_id as string, state: i.state as "invited" | "declined" };
  }
  return { nfr: actor.role === "officer" || actor.role === "manager", ...m, invitation };
}
const manageTarget = (s: Side) => ({ mandateActive: !!s.ownMandate, mandateOnRecord: !!s.mandateOnRecord });
/** An invitation counts once the round has been opened: a draft is nobody's business but the organiser's. */
const isInvited = (s: Side, round: Pick<RoundRow, "status">): boolean => !!s.invitation && round.status !== "draft";

/** Who may read the round at all. Everybody else is told "not found": the existence of a round is not public. */
async function readable(q: Db, actor: SessionActor, round: RoundRow, ctx: RequestContext): Promise<Side> {
  const side = await sideOf(q, actor, round);
  try {
    await authorize(q, actor, "round.read", { mandateActive: !!side.ownMandate, invited: isInvited(side, round) }, ctx, { type: "round", id: round.id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
  return side;
}

const picOf = async (q: Db, organizationId: string): Promise<string | null> =>
  (await q.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [organizationId]))[0]?.account_id ?? null;
/** The accounts on the organiser's side: who prepared the round and who holds the mandate of its station. */
async function organisers(q: Db, round: Pick<RoundRow, "ownerAccount" | "stationId">): Promise<string[]> {
  const holders = await q.query<{ account_id: string }>(`SELECT DISTINCT mb.account_id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND ${MANDATE_OPEN}`, [round.stationId]);
  return [...new Set([round.ownerAccount, ...holders.map((h) => h.account_id)])];
}
async function tellOrganisers(tx: Db, round: RoundRow, actor: SessionActor | null, key: string): Promise<void> {
  for (const a of await organisers(tx, round)) if (a !== actor?.accountId) await notify(tx, a, key, { title: round.title }, link(round.id));
}
async function tellParticipant(tx: Db, round: RoundRow, organizationId: string, key: string): Promise<void> {
  const pic = await picOf(tx, organizationId);
  if (pic) await notify(tx, pic, key, { title: round.title }, link(round.id));
}
const invitationsOf = (q: Db, roundId: string): Promise<{ id: string; organization_id: string; opportunity_id: string; state: "invited" | "declined" }[]> =>
  q.query("SELECT id, organization_id, opportunity_id, state FROM invitation WHERE round_id = $1 ORDER BY invited_at, id", [roundId]);

// ------------------------------------------------------------------ preparing a round: object and terms

const roundSchema = z.object({
  station: uuid,
  units: z.array(uuid, { error: "validation.required" }).min(1, "validation.required").max(OPPORTUNITY_UNIT_LIMIT, "validation.too_many"),
  start: day,
  end: day,
  title: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(200, "validation.too_long"),
  paymentSchedule: z.enum(PAYMENT_SCHEDULES, { error: "validation.invalid" }),
  deposit: z.number({ error: "validation.number" }).int("validation.number").min(0, "validation.number").max(1_000_000_000_000, "validation.number").nullable().optional(),
  includedServices: optionalText(1000),
  conditions: optionalText(2000),
  selectionCriteria: z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(2000, "validation.too_long"),
  minAnnualRent: money.nullable().optional(),
  deadline: z.coerce.date({ error: "validation.date" }),
  tieBreak: z.enum(TIE_BREAKS, { error: "validation.invalid" }).optional(),
  bidValidDays: z.number({ error: "validation.number" }).int("validation.number").min(1, "validation.number").max(365, "validation.number").optional(),
});
type RoundInput = z.infer<typeof roundSchema>;

/** Checks the terms that do not need the database and fills the defaults from the transaction parameters. */
async function checkedTerms(v: RoundInput): Promise<{ tieBreak: TieBreak; bidValidDays: number }> {
  if (v.start >= v.end) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_order" } });
  if (v.end <= today()) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_past" } });
  const params = await transactionParameters();
  const bidValidDays = v.bidValidDays ?? params.offerValidityDays;
  if (bidValidDays > params.offerValidityMaxDays) throw new AppError("invalid_input", { fieldErrors: { bidValidDays: "validation.offer_validity" } });
  const [t] = await db.query<{ future: boolean }>("SELECT $1::timestamptz > now() AS future", [v.deadline]);
  if (!t.future) throw new AppError("invalid_input", { fieldErrors: { deadline: "validation.bid_deadline" } });
  return { tieBreak: v.tieBreak ?? params.tieBreak, bidValidDays };
}

/** The commercial object: units of the one station, in use and free of a reconciliation hold. */
async function checkUnits(q: Db, stationId: string, unitIds: string[]): Promise<string[]> {
  const ids = [...new Set(unitIds.map((u) => u.toLowerCase()))];
  const rows = await q.query<{ id: string; station_id: string; lifecycle: string; reconciliation_hold: boolean }>("SELECT id, station_id, lifecycle, reconciliation_hold FROM unit WHERE id = ANY($1::uuid[])", [ids]);
  if (ids.length !== unitIds.length || rows.length !== ids.length || rows.some((r) => r.station_id !== stationId)) throw new AppError("invalid_input", { fieldErrors: { units: "validation.unit_unknown" } });
  if (rows.some((r) => r.lifecycle !== "active")) throw new AppError("unit_retired");
  if (rows.some((r) => r.reconciliation_hold)) throw new AppError("unit_on_hold");
  return ids.sort();
}

/** Prepares a round as a draft. Nothing is visible to any tenant until it is opened. */
export async function createRound(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const v = parse(roundSchema, input);
  const [station] = await db.query<{ id: string; is_synthetic: boolean }>("SELECT id, is_synthetic FROM station WHERE id = $1", [v.station]);
  if (!station) throw new AppError("not_found");
  const side = await sideOf(db, actor, { id: "00000000-0000-0000-0000-000000000000", stationId: v.station });
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "station", id: v.station });
  const terms = await checkedTerms(v);
  return transaction(async (tx) => {
    const units = await checkUnits(tx, v.station, v.units);
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO bid_round (station_id, owner_account, organizer_side, title, period_from, period_to, payment_schedule, deposit, included_services, conditions, selection_criteria, min_annual_rent, tie_break, bid_valid_days, deadline, is_synthetic)
       VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
      [v.station, actor.accountId, side.nfr ? "nfr" : "dealer", v.title, v.start, v.end, v.paymentSchedule, v.deposit ?? null, v.includedServices || null, v.conditions || null, v.selectionCriteria, v.minAnnualRent ?? null, terms.tieBreak, terms.bidValidDays, v.deadline, station.is_synthetic]);
    await tx.query("INSERT INTO round_unit (round_id, unit_id) SELECT $1, unnest($2::uuid[])", [row.id, units]);
    await recordAudit(tx, { action: "round.create", objectType: "round", objectId: row.id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { station: v.station, units: units.length, organizer: side.nfr ? "nfr" : "dealer" } });
    return { id: row.id };
  });
}

/** Changes the object or the terms of a draft. A change of units or period removes the invitations prepared so far: they named another object. */
export async function updateRound(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ version: number; invitationsRemoved: number }> {
  const id = parse(uuid, roundId);
  const v = parse(roundSchema, input);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  if (v.station !== round.stationId) throw new AppError("invalid_input", { fieldErrors: { station: "validation.invalid" } });
  const terms = await checkedTerms(v);
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "draft") throw new AppError("round_state", { detail: r.status });
    if (expectedVersion !== undefined && expectedVersion !== r.version) throw new AppError("version_mismatch");
    const units = await checkUnits(tx, r.stationId, v.units);
    const before = (await tx.query<{ unit_id: string }>("SELECT unit_id FROM round_unit WHERE round_id = $1 ORDER BY unit_id", [id])).map((u) => u.unit_id);
    const objectChanged = before.join() !== units.join() || r.from !== v.start || r.to !== v.end;
    let removed = 0;
    if (objectChanged) {
      removed = (await tx.query("DELETE FROM invitation WHERE round_id = $1 RETURNING id", [id])).length;
      await tx.query("DELETE FROM round_unit WHERE round_id = $1", [id]);
      await tx.query("INSERT INTO round_unit (round_id, unit_id) SELECT $1, unnest($2::uuid[])", [id, units]);
    }
    const [row] = await tx.query<{ row_version: number }>(
      `UPDATE bid_round SET title = $2, period_from = $3::date, period_to = $4::date, payment_schedule = $5, deposit = $6, included_services = $7, conditions = $8, selection_criteria = $9, min_annual_rent = $10,
         tie_break = $11, bid_valid_days = $12, deadline = $13, updated_at = now(), row_version = row_version + 1 WHERE id = $1 RETURNING row_version`,
      [id, v.title, v.start, v.end, v.paymentSchedule, v.deposit ?? null, v.includedServices || null, v.conditions || null, v.selectionCriteria, v.minAnnualRent ?? null, terms.tieBreak, terms.bidValidDays, v.deadline]);
    await recordAudit(tx, { action: "round.update", objectType: "round", objectId: id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { objectChanged, invitationsRemoved: removed } });
    return { version: row.row_version, invitationsRemoved: removed };
  });
}

// ------------------------------------------------------------------ participants

type InviteeProblem = "state" | "object" | "unit_not_confirmed" | "not_verified" | "in_negotiation" | "in_other_round";

/**
 * Why an opportunity cannot take part in the round, or null. A participant is a verified tenant
 * organisation that already follows exactly this object: the same units, each confirmed by the
 * dealer, for the same period, and with no other commercial process running on that case.
 */
async function inviteeProblem(tx: Db, round: RoundRow, s: OpportunityScope): Promise<InviteeProblem | null> {
  if (!BIDDABLE.includes(s.status)) return "state";
  const units = await tx.query<{ unit_id: string; dealer_state: string }>("SELECT unit_id, dealer_state FROM opportunity_unit WHERE opportunity_id = $1 AND state = 'active' ORDER BY unit_id", [s.id]);
  const object = (await tx.query<{ unit_id: string }>("SELECT unit_id FROM round_unit WHERE round_id = $1 ORDER BY unit_id", [round.id])).map((u) => u.unit_id);
  if (units.map((u) => u.unit_id).join() !== object.join() || s.from !== round.from || s.to !== round.to) return "object";
  if (units.some((u) => u.dealer_state !== "confirmed")) return "unit_not_confirmed";
  const [org] = await tx.query<{ kind: string; verification: string }>("SELECT kind, verification FROM organization WHERE id = $1", [s.organizationId]);
  if (!org || org.kind !== "corporate_tenant" || org.verification !== "verified") return "not_verified";
  if ((await tx.query("SELECT 1 FROM offer WHERE opportunity_id = $1 AND kind = 'direct' AND status IN ('open', 'agreed')", [s.id])).length > 0) return "in_negotiation";
  const other = await tx.query(
    `SELECT 1 FROM invitation i JOIN bid_round r ON r.id = i.round_id WHERE i.opportunity_id = $1 AND i.round_id <> $2 AND i.state = 'invited' AND r.status IN ('open', 'closed', 'evaluated', 'awarded')
       AND NOT EXISTS (SELECT 1 FROM award a WHERE a.round_id = r.id AND a.status = 'accepted' AND a.opportunity_id <> i.opportunity_id)`, [s.id, round.id]);
  return other.length > 0 ? "in_other_round" : null;
}

const inviteSchema = z.object({ opportunity: uuid, /** Optional cross-check of the API: the organisation the caller believes it invites. */ tenant: uuid.optional() });

/** Puts a tenant on the list of a draft round, through the opportunity it follows for this object. It is told when the round opens. */
export async function inviteToRound(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ invitationId: string; organizationId: string }> {
  const id = parse(uuid, roundId);
  const v = parse(inviteSchema, input);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  try {
    return await transaction(async (tx) => {
      const r = await roundRow(tx, id, "FOR UPDATE");
      if (expectedVersion !== undefined && expectedVersion !== r.version) throw new AppError("version_mismatch");
      if (r.status !== "draft") throw new AppError("round_state", { detail: r.status });
      const s = await opportunityScope(tx, v.opportunity, true);
      if (v.tenant && v.tenant.toLowerCase() !== s.organizationId) throw new AppError("invalid_input", { fieldErrors: { tenant: "validation.invitee.tenant_mismatch" } });
      const problem = await inviteeProblem(tx, r, s);
      if (problem) throw new AppError("invalid_input", { fieldErrors: { opportunity: `validation.invitee.${problem}` } });
      const [row] = await tx.query<{ id: string }>("INSERT INTO invitation (round_id, organization_id, opportunity_id, invited_by) VALUES ($1, $2, $3, $4) RETURNING id", [id, s.organizationId, s.id, actor.accountId]);
      await recordAudit(tx, { action: "round.invite", objectType: "round", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: s.id } });
      return { invitationId: row.id, organizationId: s.organizationId };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("invalid_input", { fieldErrors: { opportunity: "validation.invitee.duplicate" } });
    throw e;
  }
}

export type InvitationCandidate = { opportunityId: string; organizationName: string; brandName: string; formatName: string; state: string; /** Why this case cannot be invited now, or null. */ problem: string | null };

/**
 * The cases that follow a unit of a draft round, for its organiser: who can be put on the list,
 * and why somebody cannot. Only the organiser's side reads it; a round that is no longer a draft has none.
 */
export async function invitationCandidates(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}): Promise<InvitationCandidate[]> {
  const id = parse(uuid, roundId);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  if (round.status !== "draft" || !((side.nfr && !!side.mandateOnRecord) || !!side.ownMandate)) return [];
  const rows = await db.query<{ id: string; org: string; brand: string; format: string; status: string }>(
    `SELECT o.id, org.name AS org, br.name AS brand, f.name AS format, o.status
     FROM opportunity o JOIN organization org ON org.id = o.organization_id JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id
     WHERE o.status NOT IN ('lost', 'cancelled', 'won')
       AND EXISTS (SELECT 1 FROM opportunity_unit ou JOIN round_unit ru ON ru.unit_id = ou.unit_id AND ru.round_id = $1 WHERE ou.opportunity_id = o.id AND ou.state = 'active')
       AND NOT EXISTS (SELECT 1 FROM invitation i WHERE i.round_id = $1 AND i.opportunity_id = o.id)
     ORDER BY org.name, o.created_at LIMIT 100`, [id]);
  const out: InvitationCandidate[] = [];
  for (const r of rows) out.push({ opportunityId: r.id, organizationName: r.org, brandName: r.brand, formatName: r.format, state: r.status, problem: await inviteeProblem(db, round, await opportunityScope(db, r.id)) });
  return out;
}

/** Takes a tenant off the list of a draft round. */
export async function removeInvitation(actor: SessionActor, roundId: unknown, invitationId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, roundId), inv = parse(uuid, invitationId);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  await transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "draft") throw new AppError("round_state", { detail: r.status });
    const gone = await tx.query("DELETE FROM invitation WHERE id = $1 AND round_id = $2 RETURNING organization_id", [inv, id]);
    if (gone.length === 0) throw new AppError("not_found");
    await recordAudit(tx, { action: "round.uninvite", objectType: "round", objectId: id, actor: who(actor), outcome: "success", requestId: ctx.requestId });
  });
}

// ------------------------------------------------------------------ opening

/**
 * Opens the round for bids. Needs a mandate on record for the station, at least two participants
 * that are still eligible, a deadline that leaves the announced minimum time, and units that are
 * in no other round for an overlapping period. Every participant gets the same terms at the same moment.
 */
export async function openRound(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: "open"; opensAt: Date; deadline: Date; participants: number }> {
  const id = parse(uuid, roundId);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  const params = await transactionParameters();
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "draft") throw new AppError("round_state", { detail: r.status });
    if (expectedVersion !== undefined && expectedVersion !== r.version) throw new AppError("version_mismatch");
    // Read again at commit time: a mandate revoked a moment ago publishes nothing (G02).
    const m = await stationMandates(tx, actor, r.stationId, true);
    if (!m.mandateOnRecord || (actor.role === "dealer" && !m.ownMandate)) throw new AppError("mandate_invalid");
    const [t] = await tx.query<{ enough: boolean }>("SELECT $1::timestamptz >= now() + make_interval(hours => $2) AS enough", [r.deadline, params.bidMinOpenHours]);
    if (!t.enough) throw new AppError("invalid_input", { fieldErrors: { deadline: "validation.bid_deadline" } });
    // The unit rows are the lock that keeps two rounds on the same space from opening at the same moment.
    const units = (await tx.query<{ id: string }>("SELECT u.id FROM unit u JOIN round_unit ru ON ru.unit_id = u.id WHERE ru.round_id = $1 ORDER BY u.id FOR UPDATE OF u", [id])).map((u) => u.id);
    const clash = await tx.query(
      `SELECT 1 FROM bid_round o JOIN round_unit ru ON ru.round_id = o.id WHERE o.id <> $1 AND ru.unit_id = ANY($2::uuid[]) AND o.status IN ('open', 'closed', 'evaluated', 'awarded')
         AND daterange(o.period_from, o.period_to) && daterange($3::date, $4::date) LIMIT 1`, [id, units, r.from, r.to]);
    if (clash.length > 0) throw new AppError("round_state", { detail: "unit_in_other_round" });
    const invited = await invitationsOf(tx, id);
    if (invited.length < 2) throw new AppError("round_state", { detail: "too_few_participants" });
    for (const i of invited) {
      const problem = await inviteeProblem(tx, r, await opportunityScope(tx, i.opportunity_id, true));
      if (problem) throw new AppError("round_state", { detail: `invitee_${problem}` });
    }
    const [row] = await tx.query<{ opens_at: Date }>("UPDATE bid_round SET status = 'open', opens_at = now(), mandate_id = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1 RETURNING opens_at", [id, m.mandateOnRecord]);
    for (const i of invited) {
      await addEvent(tx, { opportunityId: i.opportunity_id, kind: "bid_invited", actor, payload: { round: id, deadline: r.deadline.toISOString() } });
      await tellParticipant(tx, r, i.organization_id, "notification.bid_invited");
    }
    await recordAudit(tx, { action: "round.open", objectType: "round", objectId: id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { participants: invited.length, mandate: m.mandateOnRecord, deadline: r.deadline.toISOString() } });
    return { status: "open" as const, opensAt: row.opens_at, deadline: r.deadline, participants: invited.length };
  });
}

// ------------------------------------------------------------------ closing at the deadline

async function closeIfDue(tx: Tx, where: string, params: unknown[]): Promise<number> {
  // The round closed at its deadline, whenever that is noticed.
  const closed = await tx.query<{ id: string }>(`UPDATE bid_round SET status = 'closed', closed_at = deadline, updated_at = now(), row_version = row_version + 1 WHERE status = 'open' AND deadline <= clock_timestamp() AND ${where} RETURNING id`, params);
  for (const c of closed) {
    const r = await roundRow(tx, c.id);
    for (const i of await invitationsOf(tx, c.id)) await addEvent(tx, { opportunityId: i.opportunity_id, kind: "round_closed", actor: null, payload: { round: c.id } });
    await tellOrganisers(tx, r, null, "notification.round_closed");
  }
  return closed.length;
}
/**
 * Brings the stored state of one round in line with the facts before anything reads or decides on
 * it: the deadline that has passed, and a selection whose bid has ended meanwhile because the
 * winner's case was closed or lost a unit. Such a round goes back to Evaluated; nobody moves up.
 */
async function settle(id: string): Promise<void> {
  await transaction(async (tx) => {
    await closeIfDue(tx, "id = $1", [id]);
    const orphans = await tx.query("SELECT a.id FROM award a JOIN offer o ON o.id = a.offer_id WHERE a.round_id = $1 AND a.status IN ('selected', 'accepted') AND o.status NOT IN ('open', 'agreed')", [id]);
    if (orphans.length === 0) return;
    await tx.query("SELECT id FROM bid_round WHERE id = $1 FOR UPDATE", [id]);
    await tx.query("UPDATE award a SET status = 'withdrawn', withdrawn_side = 'system', withdrawn_reason = 'bid_ended', withdrawn_at = now() FROM offer o WHERE o.id = a.offer_id AND a.round_id = $1 AND a.status IN ('selected', 'accepted') AND o.status NOT IN ('open', 'agreed')", [id]);
    await tx.query("UPDATE bid_round SET status = 'evaluated', outcome = NULL, recommended_version_id = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND status = 'awarded'", [id]);
  });
}
/** Closes every round whose deadline has passed. For the periodic job; reads and decisions do not depend on it. */
export const closeDueRounds = (): Promise<number> => transaction((tx) => closeIfDue(tx, "true", []));

// ------------------------------------------------------------------ bids

const bidSchema = z.object({
  units: z.array(z.object({ unit: uuid, annualRent: money }), { error: "validation.required" }).min(1, "validation.required").max(OPPORTUNITY_UNIT_LIMIT, "validation.too_many"),
  note: optionalText(1000),
});

type RefusalReason = "late" | "not_invited" | "round_not_open";
class Refusal extends Error {
  reason: RefusalReason; detail: string | undefined;
  constructor(reason: RefusalReason, detail?: string) { super(reason); this.reason = reason; this.detail = detail; }
}
/** Keeps a refused attempt (BR-077, BR-078). No amount is stored: a bid that was not taken stays unseen. */
async function refuse(roundId: string, actor: SessionActor, reason: RefusalReason, deadline: Date, ctx: RequestContext): Promise<void> {
  await db.query("INSERT INTO bid_refusal (round_id, organization_id, account_id, reason, deadline) VALUES ($1, $2, $3, $4, $5)", [roundId, actor.organizationId, actor.accountId, reason, deadline]);
  await recordAudit(db, { action: "bid.refused", objectType: "round", objectId: roundId, actor: who(actor), organizationId: actor.organizationId, outcome: "denied", reason, requestId: ctx.requestId });
}

export type BidReceipt = { offerId: string; versionId: string; versionNo: number; /** The same bid was sent again: nothing new was stored. */ replay: boolean };

/**
 * Submits a sealed bid, or replaces the earlier one with a new version (POST /bid-rounds/{id}/bids).
 * Only the PIC of an invited organisation, only while the round is open, and only before the
 * deadline by the clock of the database server: a bid received at the deadline is late, is refused
 * and the attempt is kept. The last version that was not withdrawn is the one that counts.
 */
export async function submitBid(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<BidReceipt> {
  const id = parse(uuid, roundId);
  const v = parse(bidSchema, input);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await sideOf(db, actor, round);
  const invited = isInvited(side, round) && side.invitation?.state === "invited";
  try {
    await authorize(db, actor, "bid.submit", { organizationId: invited ? side.invitation?.organizationId : null }, ctx, { type: "round", id });
  } catch (e) {
    // Knowing the round is not an invitation (BR-077).
    if (e instanceof AppError && e.code === "forbidden" && actor.role === "tenant" && !invited) {
      await refuse(id, actor, "not_invited", round.deadline, ctx);
      throw new AppError("not_invited");
    }
    throw e;
  }
  try {
    return await transaction(async (tx) => {
      // Shared lock: bids of several participants do not wait for each other, closing waits for all of them.
      const r = await roundRow(tx, id, "FOR SHARE");
      const now = await clock(tx);
      if (r.status !== "draft" && r.status !== "cancelled" && isLate(now, r.deadline)) throw new Refusal("late");
      if (r.status !== "open") throw new Refusal("round_not_open", r.status);
      const [mine] = await tx.query<{ opportunity_id: string }>("SELECT opportunity_id FROM invitation WHERE round_id = $1 AND organization_id = $2 AND state = 'invited' FOR UPDATE", [id, actor.organizationId]);
      if (!mine) throw new Refusal("not_invited");
      const s = await opportunityScope(tx, mine.opportunity_id, true);
      if (!BIDDABLE.includes(s.status)) throw new AppError("opportunity_state", { detail: s.status });

      const units = await tx.query<{ unit_id: string; station_id: string }>("SELECT ru.unit_id, u.station_id FROM round_unit ru JOIN unit u ON u.id = ru.unit_id WHERE ru.round_id = $1 ORDER BY ru.unit_id", [id]);
      const lines = new Map(v.units.map((u) => [u.unit.toLowerCase(), u.annualRent]));
      if (lines.size !== v.units.length || lines.size !== units.length || units.some((u) => !lines.has(u.unit_id))) throw new AppError("invalid_input", { fieldErrors: { units: "validation.unit_unknown" } });
      const total = [...lines.values()].reduce((a, b) => a + b, 0);
      if (r.minAnnualRent !== null && total < r.minAnnualRent) throw new AppError("invalid_input", { fieldErrors: { units: "validation.bid_below_minimum" } });

      let [offer] = await tx.query<{ id: string; status: string; row_version?: number }>("SELECT id, status, row_version FROM offer WHERE round_id = $1 AND organization_id = $2 AND kind = 'bid' FOR UPDATE", [id, actor.organizationId]);
      let versionNo = 1, parent: string | null = null;
      if (offer) {
        if (expectedVersion !== undefined && expectedVersion !== offer.row_version) throw new AppError("version_mismatch");
        const [last] = await tx.query<{ id: string; version_no: number; state: string }>("SELECT id, version_no, state FROM offer_version WHERE offer_id = $1 ORDER BY version_no DESC LIMIT 1 FOR UPDATE", [offer.id]);
        if (offer.status === "open" && last.state === "current") {
          const same = await tx.query<{ unit_id: string; annual_rent: string }>("SELECT unit_id, annual_rent FROM offer_version_unit WHERE version_id = $1", [last.id]);
          if (same.length === lines.size && same.every((l) => lines.get(l.unit_id) === Number(l.annual_rent))) return { offerId: offer.id, versionId: last.id, versionNo: last.version_no, replay: true };
        }
        // A bid that was withdrawn may be entered again before the deadline. A bid ended for another reason (the case changed) is not revived.
        if (offer.status !== "open" && offer.status !== "withdrawn") throw new AppError("offer_state", { detail: offer.status });
        await tx.query("UPDATE offer_version SET state = 'superseded', decided_at = now() WHERE id = $1 AND state = 'current'", [last.id]);
        versionNo = last.version_no + 1;
        parent = last.id;
      } else {
        [offer] = await tx.query<{ id: string; status: string }>("INSERT INTO offer (opportunity_id, organization_id, kind, round_id, opened_by, opened_side, is_synthetic) VALUES ($1, $2, 'bid', $3, $4, 'tenant', $5) RETURNING id, status", [s.id, s.organizationId, id, actor.accountId, r.synthetic]);
      }
      // The trigger stamps the time of receipt and refuses the row when the round is not open, the deadline has passed or the invitation is gone.
      const [ver] = await tx.query<{ id: string }>(
        `INSERT INTO offer_version (offer_id, version_no, parent_id, period_from, period_to, annual_rent, payment_schedule, deposit, included_services, conditions, valid_until, author_account, author_side, note)
         VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, $10, $11::timestamptz + make_interval(days => $12), $13, 'tenant', $14) RETURNING id`,
        [offer.id, versionNo, parent, r.from, r.to, total, r.paymentSchedule, r.deposit, r.includedServices, r.conditions, r.deadline, r.bidValidDays, actor.accountId, v.note || null]);
      await tx.query(
        "INSERT INTO offer_version_unit (version_id, unit_id, station_id, annual_rent) SELECT $1, t.unit_id, t.station_id, t.annual_rent FROM jsonb_to_recordset($2::jsonb) AS t(unit_id uuid, station_id uuid, annual_rent bigint)",
        [ver.id, JSON.stringify(units.map((u) => ({ unit_id: u.unit_id, station_id: u.station_id, annual_rent: lines.get(u.unit_id) })))]);
      await tx.query("INSERT INTO offer_approval (version_id, side, actor_account, decision, basis) VALUES ($1, 'tenant', $2, 'approve', 'author')", [ver.id, actor.accountId]);
      await tx.query("UPDATE offer SET current_version_id = $2, status = 'open', closed_at = NULL, closed_reason = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [offer.id, ver.id]);
      // The amount is in no log and in no notification: the audit trail says that a bid arrived, not what it says.
      await recordAudit(tx, { action: versionNo === 1 ? "bid.submit" : "bid.revise", objectType: "round", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { offer: offer.id, version: versionNo } });
      if (versionNo === 1) await tellOrganisers(tx, r, actor, "notification.bid_received");
      return { offerId: offer.id, versionId: ver.id, versionNo, replay: false };
    });
  } catch (e) {
    const reason: RefusalReason | null = e instanceof Refusal ? e.reason : violates(e, "bid_before_deadline") ? "late" : violates(e, "bid_round_open") ? "round_not_open" : violates(e, "bid_invited") ? "not_invited" : null;
    if (!reason) throw e;
    await refuse(id, actor, reason, round.deadline, ctx);
    if (reason === "late") { await settle(id); throw new AppError("bid_late"); }
    if (reason === "not_invited") throw new AppError("not_invited");
    throw new AppError("round_state", { detail: e instanceof Refusal ? (e.detail ?? "closed") : "closed" });
  }
}

const reasonSchema = z.object({ reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason") });

/** The participant's own invitation, for its own acts. Anybody else is told "not found". */
async function ownInvitation(actor: SessionActor, round: RoundRow, ctx: RequestContext): Promise<InvitationRow> {
  const side = await readable(db, actor, round, ctx);
  if (!side.invitation || !isInvited(side, round)) throw new AppError("not_found");
  await authorize(db, actor, "bid.submit", { organizationId: side.invitation.organizationId }, ctx, { type: "round", id: round.id });
  return side.invitation;
}

async function endBid(tx: Tx, roundId: string, organizationId: string, reason: string): Promise<string | null> {
  const [offer] = await tx.query<{ id: string }>(
    "UPDATE offer SET status = 'withdrawn', closed_at = now(), closed_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE round_id = $1 AND organization_id = $2 AND kind = 'bid' AND status = 'open' RETURNING id", [roundId, organizationId, reason]);
  if (!offer) return null;
  await tx.query("UPDATE offer_version SET state = 'withdrawn', decided_at = now(), decided_reason = $2 WHERE offer_id = $1 AND state = 'current'", [offer.id, reason]);
  return offer.id;
}

/**
 * Takes the bid back before the deadline. After the deadline a bid binds its author for the
 * validity announced with the round; the selected tenant steps back with `withdrawAward`.
 */
export async function withdrawBid(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ offerState: "withdrawn" }> {
  const id = parse(uuid, roundId);
  const v = parse(reasonSchema, input);
  await settle(id);
  const round = await roundRow(db, id);
  const inv = await ownInvitation(actor, round, ctx);
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR SHARE");
    if (r.status !== "open" || isLate(await clock(tx), r.deadline)) throw new AppError("round_state", { detail: r.status === "open" ? "closed" : r.status });
    const offerId = await endBid(tx, id, inv.organizationId, v.reason);
    if (!offerId) throw new AppError("offer_state", { detail: "no_bid" });
    await recordAudit(tx, { action: "bid.withdraw", objectType: "round", objectId: id, actor: who(actor), organizationId: inv.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { offer: offerId } });
    return { offerState: "withdrawn" as const };
  });
}

/** Declines the invitation while the round is open. A bid already sent is taken back with it. */
export async function declineInvitation(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: "declined" }> {
  const id = parse(uuid, roundId);
  const v = parse(reasonSchema, input);
  await settle(id);
  const round = await roundRow(db, id);
  const inv = await ownInvitation(actor, round, ctx);
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR SHARE");
    if (r.status !== "open" || isLate(await clock(tx), r.deadline)) throw new AppError("round_state", { detail: r.status === "open" ? "closed" : r.status });
    const done = await tx.query("UPDATE invitation SET state = 'declined', responded_at = now(), response_reason = $2 WHERE id = $1 AND state = 'invited' RETURNING id", [inv.id, v.reason]);
    if (done.length === 0) throw new AppError("round_state", { detail: "invitation_declined" });
    await endBid(tx, id, inv.organizationId, "invitation_declined");
    await recordAudit(tx, { action: "round.decline", objectType: "round", objectId: id, actor: who(actor), organizationId: inv.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId });
    await tellOrganisers(tx, r, actor, "notification.invitation_declined");
    return { state: "declined" as const };
  });
}

// ------------------------------------------------------------------ evaluation

type BidRow = BidFact & { offerId: string; opportunityId: string; versionNo: number; offerStatus: string };

/** The bid of every participant as it stands: the version in force, or the last one when the bid was taken back. */
async function loadBids(q: Db, roundId: string): Promise<BidRow[]> {
  const rows = await q.query<Raw>(
    `SELECT o.id AS offer_id, o.organization_id, o.opportunity_id, o.status, v.id AS version_id, v.version_no, v.annual_rent::float8 AS annual_rent, v.received_at, v.valid_until, v.state, i.state AS invitation_state
     FROM offer o JOIN offer_version v ON v.id = o.current_version_id LEFT JOIN invitation i ON i.round_id = o.round_id AND i.organization_id = o.organization_id
     WHERE o.round_id = $1 AND o.kind = 'bid' ORDER BY v.received_at, v.id`, [roundId]);
  return rows.map((r) => ({
    offerId: r.offer_id as string, opportunityId: r.opportunity_id as string, organizationId: r.organization_id as string, versionId: r.version_id as string, versionNo: r.version_no as number, annualRent: r.annual_rent as number,
    receivedAt: r.received_at as Date, validUntil: r.valid_until as Date, offerStatus: r.status as string, withdrawn: r.status !== "open" || r.state !== "current" || r.invitation_state !== "invited",
  }));
}
const evaluationOf = (rec: Recommendation, tieBreak: TieBreak, at: Date, basis: string): string => JSON.stringify({
  at: at.toISOString(), basis, outcome: rec.outcome, tieBreak, validBids: rec.ranking.length, recommended: rec.versionId, tied: rec.tied,
  ranking: rec.ranking.map((r) => ({ version: r.versionId, organization: r.organizationId, annualRent: r.annualRent, receivedAt: r.receivedAt.toISOString(), rank: r.rank })),
});

/** Ends every bid of the round that is still in force. The amounts stay where they are and are shown to nobody new. */
async function voidBids(tx: Tx, roundId: string, reason: string): Promise<void> {
  const offers = await tx.query<{ id: string }>("UPDATE offer SET status = 'void', closed_at = now(), closed_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE round_id = $1 AND kind = 'bid' AND status = 'open' RETURNING id", [roundId, reason]);
  if (offers.length > 0) await tx.query("UPDATE offer_version SET state = 'withdrawn', decided_at = now(), decided_reason = $2 WHERE offer_id = ANY($1::uuid[]) AND state = 'current'", [offers.map((o) => o.id), reason]);
}

/** Ends a round without a winner and tells every participant, without a number and without a name. */
async function endWithoutWinner(tx: Tx, r: RoundRow, actor: SessionActor | null, outcome: RoundOutcome, reason: string, other?: { organizationId: string; key: string }): Promise<void> {
  await tx.query("UPDATE bid_round SET status = 'no_award', outcome = $2, end_reason = $3, ended_by = $4, ended_at = now(), recommended_version_id = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [r.id, outcome, reason, actor?.accountId ?? null]);
  await voidBids(tx, r.id, `round_${outcome}`);
  for (const i of await invitationsOf(tx, r.id)) if (i.state === "invited") await tellParticipant(tx, r, i.organization_id, other?.organizationId === i.organization_id ? other.key : "notification.round_no_award");
}

/** Writes what the evaluation finds on the round. With no valid bid left the round ends here. */
async function recordEvaluation(tx: Tx, r: RoundRow, actor: SessionActor, basis: string): Promise<Recommendation> {
  const now = await clock(tx);
  const rec = recommend(await loadBids(tx, r.id), r.tieBreak, now);
  await tx.query("UPDATE bid_round SET evaluation = $2, evaluated_by = $3, evaluated_at = now() WHERE id = $1", [r.id, evaluationOf(rec, r.tieBreak, now, basis), actor.accountId]);
  if (rec.outcome === "no_valid_bid") {
    await endWithoutWinner(tx, r, actor, "no_valid_bid", "no_valid_bid");
    return rec;
  }
  await tx.query("UPDATE bid_round SET status = 'evaluated', outcome = $2, recommended_version_id = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [r.id, rec.outcome, rec.versionId]);
  return rec;
}

export type EvaluationResult = { status: RoundState; outcome: Recommendation["outcome"]; recommendedVersionId: string | null; validBids: number };

/**
 * Evaluates a closed round (NEG-04): compares the valid bids on the rental rate and records a
 * recommendation. It selects nobody. No valid bid ends the round without a winner; one valid bid
 * and a tie are left to the organiser's next step.
 */
export async function evaluateRound(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}): Promise<EvaluationResult> {
  const id = parse(uuid, roundId);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.evaluate", { mandateActive: !!side.ownMandate }, ctx, { type: "round", id });
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "closed" && r.status !== "evaluated") throw new AppError("round_state", { detail: r.status });
    const rec = await recordEvaluation(tx, r, actor, "evaluation");
    await recordAudit(tx, { action: "round.evaluate", objectType: "round", objectId: id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { outcome: rec.outcome, validBids: rec.ranking.length } });
    await tellOrganisers(tx, r, actor, "notification.round_evaluated");
    return { status: rec.outcome === "no_valid_bid" ? "no_award" : "evaluated", outcome: rec.outcome, recommendedVersionId: rec.versionId, validBids: rec.ranking.length };
  });
}

// ------------------------------------------------------------------ selection, acceptance, withdrawal

const awardSchema = z.object({ version: uuid, reason: longReason, /** Optional: the mandate the caller selects under. It must be the one in force. */ mandate: uuid.optional() });

/**
 * The mandate holder selects a bid (NEG-04, BR-079). The row keeps the bid version, the reason,
 * the actor and the mandate it held at that moment, and where the bid stood in the ranking. The
 * selection becomes final when the selected tenant accepts it. An Officer cannot select.
 */
export async function awardRound(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ awardId: string; versionId: string; recommended: boolean }> {
  const id = parse(uuid, roundId);
  const v = parse(awardSchema, input);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "offer.award", { mandateActive: !!side.ownMandate }, ctx, { type: "round", id });
  try {
    return await transaction(async (tx) => {
      const r = await roundRow(tx, id, "FOR UPDATE");
      if (expectedVersion !== undefined && expectedVersion !== r.version) throw new AppError("version_mismatch");
      // The mandate is read again inside the transaction: revoked a moment ago, it selects nobody (G02).
      const m = await stationMandates(tx, actor, r.stationId, true);
      if (!m.ownMandate || (v.mandate && v.mandate.toLowerCase() !== m.ownMandate)) throw new AppError("mandate_invalid");
      const bids = await loadBids(tx, id);
      const rec = recommend(bids, r.tieBreak, await clock(tx));
      const problem = awardProblem(r.status, rec, v.version);
      if (problem === "round_not_evaluated") throw new AppError("round_state", { detail: r.status });
      if (problem) throw new AppError("award_state", { detail: problem });
      const bid = bids.find((b) => b.versionId === v.version)!;
      const s = await opportunityScope(tx, bid.opportunityId, true);
      if (!BIDDABLE.includes(s.status)) throw new AppError("opportunity_state", { detail: s.status });
      const rank = rec.ranking.find((x) => x.versionId === v.version)!.rank;
      const recommended = rec.versionId === v.version;
      const [row] = await tx.query<{ id: string }>(
        "INSERT INTO award (round_id, version_id, offer_id, organization_id, opportunity_id, actor_account, actor_role, mandate_id, reason, basis) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
        [id, v.version, bid.offerId, bid.organizationId, bid.opportunityId, actor.accountId, actor.role, m.ownMandate, v.reason, JSON.stringify({ validBids: rec.ranking.length, rank, recommended, recommendedVersion: rec.versionId, tieBreak: r.tieBreak })]);
      // The mandate holder stands behind this version, like in a direct negotiation.
      await tx.query("INSERT INTO offer_approval (version_id, side, station_id, actor_account, mandate_id, decision, basis, reason) VALUES ($1, 'dealer', $2, $3, $4, 'approve', 'explicit', $5) ON CONFLICT DO NOTHING", [v.version, r.stationId, actor.accountId, m.ownMandate, v.reason]);
      await tx.query("UPDATE bid_round SET status = 'awarded', outcome = 'winner', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
      await addEvent(tx, { opportunityId: bid.opportunityId, kind: "award_recorded", actor, payload: { round: id, award: row.id } });
      await recordAudit(tx, { action: "round.award", objectType: "round", objectId: id, actor: who(actor), organizationId: bid.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { award: row.id, version: v.version, rank, recommended, mandate: m.ownMandate } });
      await tellParticipant(tx, r, bid.organizationId, "notification.award_selected");
      return { awardId: row.id, versionId: v.version, recommended };
    });
  } catch (e) {
    if (isUniqueViolation(e, "award_in_force_idx")) throw new AppError("award_state", { detail: "award_exists" });
    throw e;
  }
}

type AwardRow = { id: string; versionId: string; offerId: string; organizationId: string; opportunityId: string; actorAccount: string; status: "selected" | "accepted"; priorState: string | null };
async function awardInForce(q: Db, roundId: string, lock = false): Promise<AwardRow | null> {
  const [a] = await q.query<Raw>(`SELECT * FROM award WHERE round_id = $1 AND status IN ('selected', 'accepted') ${lock ? "FOR UPDATE" : ""}`, [roundId]);
  return a ? { id: a.id as string, versionId: a.version_id as string, offerId: a.offer_id as string, organizationId: a.organization_id as string, opportunityId: a.opportunity_id as string, actorAccount: a.actor_account as string, status: a.status as "selected" | "accepted", priorState: (a.prior_state as string) ?? null } : null;
}

/**
 * The selected tenant accepts (matrix: "Pilih atau setujui pihak • Tenant: Terima"). The bid
 * version becomes the agreed version of its opportunity and the opportunity becomes Selected, in
 * one commit. A bid that no longer binds cannot be accepted. Selected is not a hold.
 */
export async function acceptAward(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}, /** The bid version the tenant believes it accepts. Another one in force is refused. */ expectedVersionId?: string): Promise<{ awardState: "accepted"; opportunityId: string; opportunityState: "selected"; versionId: string }> {
  const id = parse(uuid, roundId);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  const seen = await awardInForce(db, id);
  // Accepting belongs to the selected tenant. Nobody accepts for it, and another participant does not learn whether anybody was selected.
  if (actor.role !== "tenant" || !side.invitation) { await authorize(db, actor, "offer.decide", {}, ctx, { type: "round", id }); throw new AppError("forbidden"); }
  if (!seen || seen.organizationId !== actor.organizationId) throw new AppError("award_state", { detail: "no_award" });
  await authorize(db, actor, "offer.decide", { organizationId: seen.organizationId }, ctx, { type: "round", id });
  const outcome = await transaction(async (tx): Promise<{ opportunityId: string; versionId: string } | "expired"> => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    const a = await awardInForce(tx, id, true);
    if (r.status !== "awarded" || !a || a.status !== "selected" || a.organizationId !== actor.organizationId) throw new AppError("award_state", { detail: a?.status ?? "no_award" });
    if (expectedVersionId !== undefined && expectedVersionId !== a.versionId) throw new AppError("offer_version_stale");
    // Lock order everywhere: round, award, opportunity, then the offer rows. Closing a case takes the opportunity first as well.
    const s = await opportunityScope(tx, a.opportunityId, true);
    const [offer] = await tx.query<{ status: string }>("SELECT status FROM offer WHERE id = $1 FOR UPDATE", [a.offerId]);
    const [ver] = await tx.query<{ state: string; valid_until: Date; version_no: number }>("SELECT state, valid_until, version_no FROM offer_version WHERE id = $1 FOR UPDATE", [a.versionId]);
    if (offer.status !== "open" || ver.state !== "current") throw new AppError("offer_state", { detail: offer.status });
    if (isLate(await clock(tx), ver.valid_until)) return "expired";
    if (!BIDDABLE.includes(s.status)) throw new AppError("opportunity_state", { detail: s.status });
    await tx.query("UPDATE award SET status = 'accepted', accepted_by = $2, accepted_at = now(), prior_state = $3 WHERE id = $1", [a.id, actor.accountId, s.status]);
    await tx.query("UPDATE offer_version SET state = 'agreed', decided_at = now() WHERE id = $1", [a.versionId]);
    await tx.query("UPDATE offer SET status = 'agreed', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [a.offerId]);
    await tx.query("UPDATE opportunity SET agreed_version_id = $2 WHERE id = $1", [s.id, a.versionId]);
    await systemTransition(tx, s.id, actor, "selected", "award_accepted", { round: id, award: a.id, version: ver.version_no });
    await tx.query("UPDATE bid_round SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await recordAudit(tx, { action: "round.award.accept", objectType: "round", objectId: id, actor: who(actor), organizationId: a.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { award: a.id, opportunity: s.id } });
    await tellOrganisers(tx, r, actor, "notification.award_accepted");
    // The result per participant: that it was not selected. No amount, no name (BR-078).
    for (const i of await invitationsOf(tx, id)) if (i.state === "invited" && i.organization_id !== a.organizationId) await tellParticipant(tx, r, i.organization_id, "notification.bid_not_selected");
    return { opportunityId: s.id, versionId: a.versionId };
  });
  if (outcome === "expired") throw new AppError("offer_expired");
  return { awardState: "accepted", opportunityId: outcome.opportunityId, opportunityState: "selected", versionId: outcome.versionId };
}

export type AwardWithdrawal = { awardState: "withdrawn"; side: "winner" | "organizer"; roundStatus: RoundState; outcome: RoundOutcome | null; /** A recommendation only: nobody is selected in the winner's place (BR-080). */ recommendedVersionId: string | null };

/**
 * Takes a selection back, with a reason (G05). The selected tenant may step back before and after
 * accepting; the mandate holder may do so as long as nothing is held or contracted. The round goes
 * back to Evaluated with the bids that still bind. Nobody moves up: a replacement is a new
 * selection by the mandate holder, which the next tenant must accept.
 */
export async function withdrawAward(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}): Promise<AwardWithdrawal> {
  const id = parse(uuid, roundId);
  const v = parse(reasonSchema, input);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  const seen = await awardInForce(db, id);
  if (!seen) throw new AppError("award_state", { detail: "no_award" });
  const by: "winner" | "organizer" = actor.role === "tenant" ? "winner" : "organizer";
  if (by === "winner") {
    // Another participant does not learn whether anybody was selected.
    if (seen.organizationId !== actor.organizationId) throw new AppError("award_state", { detail: "no_award" });
    await authorize(db, actor, "offer.decide", { organizationId: seen.organizationId }, ctx, { type: "round", id });
  } else {
    await authorize(db, actor, "offer.award", { mandateActive: !!side.ownMandate }, ctx, { type: "round", id });
  }
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    const a = await awardInForce(tx, id, true);
    if (r.status !== "awarded" || !a) throw new AppError("award_state", { detail: "no_award" });
    if (by === "organizer" && !(await stationMandates(tx, actor, r.stationId, true)).ownMandate) throw new AppError("mandate_invalid");
    const s = await opportunityScope(tx, a.opportunityId, true);
    // Once a contract is signed the selection is no longer taken back here: that is the end of a contract.
    if (a.status === "accepted" && s.status !== "selected" && s.status !== "reserved") throw new AppError("opportunity_state", { detail: s.status });
    if (a.status === "accepted" && (await hasBindingContract(tx, s.id))) throw new AppError("contract_state", { detail: "binding_contract" });
    await tx.query("UPDATE award SET status = 'withdrawn', withdrawn_by = $2, withdrawn_side = $3, withdrawn_reason = $4, withdrawn_at = now() WHERE id = $1", [a.id, actor.accountId, by, v.reason]);
    if (a.status === "accepted" || by === "winner") {
      // The winner's bid is gone with it. When the organiser takes back a selection nobody accepted yet, the bid still binds its author.
      await tx.query("UPDATE offer_version SET state = 'withdrawn', decided_at = now(), decided_reason = $2 WHERE id = $1", [a.versionId, v.reason]);
      await tx.query("UPDATE offer SET status = 'withdrawn', closed_at = now(), closed_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [a.offerId, v.reason]);
    }
    if (a.status === "accepted") {
      // The winner's hold is released with the selection. It is not handed to the next participant (AC-080):
      // whoever is selected next accepts, and asks for a hold of its own.
      const held = await endHold(tx, s.id, "released", "award_withdrawn", actor.accountId);
      if (held) await addEvent(tx, { opportunityId: s.id, kind: "reservation_released", actor, reasonCode: "award_withdrawn", payload: { reservation: held } });
      if ((await voidContracts(tx, s.id, "award_withdrawn", who(actor))) > 0) await addEvent(tx, { opportunityId: s.id, kind: "contract_cancelled", actor, reasonCode: "award_withdrawn" });
      await tx.query("UPDATE opportunity SET agreed_version_id = NULL WHERE id = $1", [s.id]);
      await systemTransition(tx, s.id, actor, (a.priorState ?? "negotiating") as "qualified" | "proposed" | "negotiating", "transition", { reason: "award_withdrawn" });
    }
    await addEvent(tx, { opportunityId: s.id, kind: "award_withdrawn", actor, reason: v.reason, payload: { round: id, award: a.id, side: by } });
    const rec = await recordEvaluation(tx, r, actor, "award_withdrawn");
    await recordAudit(tx, { action: "round.award.withdraw", objectType: "round", objectId: id, actor: who(actor), organizationId: a.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { award: a.id, side: by, afterAcceptance: a.status === "accepted", remainingValidBids: rec.ranking.length } });
    if (by === "winner") await tellOrganisers(tx, r, actor, "notification.award_withdrawn");
    else await tellParticipant(tx, r, a.organizationId, "notification.award_withdrawn");
    const after = await roundRow(tx, id);
    return { awardState: "withdrawn" as const, side: by, roundStatus: after.status, outcome: after.outcome, recommendedVersionId: after.recommendedVersionId };
  });
}

// ------------------------------------------------------------------ single bid, tie, no award, cancellation

/**
 * One valid bid is no competition (G05): the round ends without a winner and the bid becomes the
 * first version of a direct negotiation on the bidder's opportunity. No approval is carried over:
 * the tenant and the mandate holder both approve a version there, like in any direct negotiation.
 */
export async function convertToNegotiation(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}): Promise<{ opportunityId: string; offerId: string; versionId: string }> {
  const id = parse(uuid, roundId);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  const params = await transactionParameters();
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "evaluated") throw new AppError("round_state", { detail: r.status });
    const bids = await loadBids(tx, id);
    const rec = recommend(bids, r.tieBreak, await clock(tx));
    if (rec.outcome !== "single_bid") throw new AppError("round_state", { detail: `outcome_${rec.outcome}` });
    const bid = bids.find((b) => b.versionId === rec.ranking[0].versionId)!;
    const s = await opportunityScope(tx, bid.opportunityId, true);
    if (!BIDDABLE.includes(s.status)) throw new AppError("opportunity_state", { detail: s.status });
    const [src] = await tx.query<Raw>("SELECT * FROM offer_version WHERE id = $1", [bid.versionId]);
    await endWithoutWinner(tx, r, actor, "direct_negotiation", "single_valid_bid", { organizationId: bid.organizationId, key: "notification.bid_to_negotiation" });
    const [offer] = await tx.query<{ id: string }>("INSERT INTO offer (opportunity_id, organization_id, kind, origin_version_id, opened_by, opened_side, is_synthetic) VALUES ($1, $2, 'direct', $3, $4, 'tenant', $5) RETURNING id", [s.id, s.organizationId, bid.versionId, src.author_account, s.synthetic]);
    const [ver] = await tx.query<{ id: string }>(
      `INSERT INTO offer_version (offer_id, version_no, period_from, period_to, annual_rent, payment_schedule, deposit, included_services, conditions, valid_until, author_account, author_side, note)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(days => $9), $10, 'tenant', 'single_valid_bid') RETURNING id`,
      [offer.id, src.period_from, src.period_to, src.annual_rent, src.payment_schedule, src.deposit, src.included_services, src.conditions, params.offerValidityDays, src.author_account]);
    await tx.query("INSERT INTO offer_version_unit (version_id, unit_id, station_id, annual_rent) SELECT $1, unit_id, station_id, annual_rent FROM offer_version_unit WHERE version_id = $2", [ver.id, bid.versionId]);
    await tx.query("UPDATE offer SET current_version_id = $2 WHERE id = $1", [offer.id, ver.id]);
    await systemTransition(tx, s.id, actor, "negotiating", "transition", { reason: "single_valid_bid", round: id });
    await addEvent(tx, { opportunityId: s.id, kind: "offer_made", actor, payload: { offer: offer.id, version: 1, side: "tenant", round: id } });
    await recordAudit(tx, { action: "round.convert", objectType: "round", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: s.id, offer: offer.id } });
    return { opportunityId: s.id, offerId: offer.id, versionId: ver.id };
  });
}

/** The mandate holder ends an evaluated round without selecting anybody, with a reason. Announced as a possibility with every round. */
export async function endRoundWithoutAward(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ status: "no_award" }> {
  const id = parse(uuid, roundId);
  const v = parse(z.object({ reason: longReason }), input);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "offer.award", { mandateActive: !!side.ownMandate }, ctx, { type: "round", id });
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "evaluated") throw new AppError("round_state", { detail: r.status });
    if (!(await stationMandates(tx, actor, r.stationId, true)).ownMandate) throw new AppError("mandate_invalid");
    await endWithoutWinner(tx, r, actor, "not_awarded", v.reason);
    await recordAudit(tx, { action: "round.no_award", objectType: "round", objectId: id, actor: who(actor), outcome: "success", reason: v.reason, requestId: ctx.requestId });
    return { status: "no_award" as const };
  });
}

const additionalSchema = z.object({ deadline: z.coerce.date({ error: "validation.date" }) });

/**
 * Equal highest bids under the rule "additional round" (G05): a new round with the same object and
 * terms, open to the tied participants only, and no bid below the tied amount. The first round ends
 * without a winner. Nothing of the first round's bids is shown to anybody new.
 */
export async function openAdditionalRound(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; participants: number }> {
  const id = parse(uuid, roundId);
  const v = parse(additionalSchema, input);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  const params = await transactionParameters();
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (r.status !== "evaluated") throw new AppError("round_state", { detail: r.status });
    const bids = await loadBids(tx, id);
    const rec = recommend(bids, r.tieBreak, await clock(tx));
    if (rec.outcome !== "tie") throw new AppError("round_state", { detail: `outcome_${rec.outcome}` });
    const m = await stationMandates(tx, actor, r.stationId, true);
    if (!m.mandateOnRecord || (actor.role === "dealer" && !m.ownMandate)) throw new AppError("mandate_invalid");
    const [t] = await tx.query<{ enough: boolean }>("SELECT $1::timestamptz >= now() + make_interval(hours => $2) AS enough", [v.deadline, params.bidMinOpenHours]);
    if (!t.enough) throw new AppError("invalid_input", { fieldErrors: { deadline: "validation.bid_deadline" } });
    const tiedRent = rec.ranking[0].annualRent;
    const [next] = await tx.query<{ id: string }>(
      `INSERT INTO bid_round (station_id, owner_account, organizer_side, mandate_id, parent_round_id, title, period_from, period_to, payment_schedule, deposit, included_services, conditions, selection_criteria, min_annual_rent, tie_break, bid_valid_days, opens_at, deadline, status, is_synthetic)
       SELECT station_id, $2, $3, $4, id, title, period_from, period_to, payment_schedule, deposit, included_services, conditions, selection_criteria, $5, tie_break, bid_valid_days, now(), $6, 'open', is_synthetic FROM bid_round WHERE id = $1 RETURNING id`,
      [id, actor.accountId, side.nfr ? "nfr" : "dealer", m.mandateOnRecord, tiedRent, v.deadline]);
    await tx.query("INSERT INTO round_unit (round_id, unit_id) SELECT $2, unit_id FROM round_unit WHERE round_id = $1", [id, next.id]);
    const tied = (await invitationsOf(tx, id)).filter((i) => i.state === "invited" && rec.tied.includes(i.organization_id));
    // The first round ends before the new invitations are written: a participant is in one live round at a time.
    await tx.query("UPDATE bid_round SET status = 'no_award', outcome = 'additional_round', end_reason = 'tie', ended_by = $2, ended_at = now(), recommended_version_id = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId]);
    await voidBids(tx, id, "round_additional_round");
    const child = await roundRow(tx, next.id);
    for (const i of await invitationsOf(tx, id)) {
      if (i.state !== "invited") continue;
      if (!tied.some((x) => x.id === i.id)) { await tellParticipant(tx, r, i.organization_id, "notification.round_no_award"); continue; }
      await tx.query("INSERT INTO invitation (round_id, organization_id, opportunity_id, invited_by) VALUES ($1, $2, $3, $4)", [next.id, i.organization_id, i.opportunity_id, actor.accountId]);
      await addEvent(tx, { opportunityId: i.opportunity_id, kind: "bid_invited", actor, payload: { round: next.id, deadline: v.deadline.toISOString(), after: id } });
      await tellParticipant(tx, child, i.organization_id, "notification.round_additional");
    }
    await recordAudit(tx, { action: "round.additional", objectType: "round", objectId: id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { next: next.id, participants: tied.length } });
    return { id: next.id, participants: tied.length };
  });
}

/**
 * Cancels a round, with a reason, at any point before a selection has been accepted (G05). Bids
 * stay sealed for good: a cancelled round shows its amounts to nobody, the organiser included.
 */
export async function cancelRound(actor: SessionActor, roundId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: "cancelled" }> {
  const id = parse(uuid, roundId);
  const v = parse(z.object({ reason: longReason }), input);
  await settle(id);
  const round = await roundRow(db, id);
  const side = await readable(db, actor, round, ctx);
  await authorize(db, actor, "round.manage", manageTarget(side), ctx, { type: "round", id });
  return transaction(async (tx) => {
    const r = await roundRow(tx, id, "FOR UPDATE");
    if (expectedVersion !== undefined && expectedVersion !== r.version) throw new AppError("version_mismatch");
    const a = await awardInForce(tx, id, true);
    if (!mayCancel(r.status, a?.status === "accepted")) throw new AppError("round_state", { detail: a?.status === "accepted" ? "award_accepted" : r.status });
    if (a) await tx.query("UPDATE award SET status = 'withdrawn', withdrawn_by = $2, withdrawn_side = 'organizer', withdrawn_reason = $3, withdrawn_at = now() WHERE id = $1", [a.id, actor.accountId, v.reason]);
    await tx.query("UPDATE bid_round SET status = 'cancelled', end_reason = $2, ended_by = $3, ended_at = now(), recommended_version_id = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, v.reason, actor.accountId]);
    await voidBids(tx, id, "round_cancelled");
    if (r.status !== "draft") for (const i of await invitationsOf(tx, id)) if (i.state === "invited") await tellParticipant(tx, r, i.organization_id, "notification.round_cancelled");
    await recordAudit(tx, { action: "round.cancel", objectType: "round", objectId: id, actor: who(actor), outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { from: r.status } });
    return { status: "cancelled" as const };
  });
}

// ------------------------------------------------------------------ reading

export type RoundTerms = {
  id: string; title: string; status: RoundState; outcome: RoundOutcome | null; parentRoundId: string | null; organizerSide: "dealer" | "nfr";
  station: { id: string; number: string; name: string }; units: { unitId: string; code: string; label: string | null }[];
  from: string; to: string; paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null; selectionCriteria: string; minAnnualRent: number | null;
  sealed: true; tieBreak: TieBreak; bidValidDays: number; opensAt: Date | null; deadline: Date; closedAt: Date | null; endedAt: Date | null; endReason: string | null; version: number;
};
export type ComparisonRow = { offerId: string; versionId: string; organizationId: string; organizationName: string; annualRent: number; versionNo: number; receivedAt: Date; validUntil: Date; valid: boolean; rank: number | null; recommended: boolean };
export type AwardView = { id: string; organizationName: string; versionId: string; status: "selected" | "accepted" | "withdrawn"; reason: string; actorName: string | null; mandateId: string; rank: number | null; recommended: boolean; at: Date; acceptedAt: Date | null; withdrawnAt: Date | null; withdrawnSide: "winner" | "organizer" | "system" | null; withdrawnReason: string | null };
export type RoundOrganizerView = {
  viewer: "organizer"; round: RoundTerms;
  invitations: { id: string; organizationId: string; organizationName: string; opportunityId: string; state: "invited" | "declined" }[];
  /** How many bids are in. Before the deadline this is all an organiser learns. */
  bidCount: number;
  /** Null while the bids are sealed: before the deadline, and for good when the round was cancelled. */
  comparison: ComparisonRow[] | null;
  recommendation: { outcome: Recommendation["outcome"]; versionId: string | null; tied: string[]; evaluatedAt: Date | null } | null;
  awards: AwardView[];
  refusals: { reason: string; count: number }[];
  can: { edit: boolean; open: boolean; evaluate: boolean; award: boolean; convert: boolean; additionalRound: boolean; endWithoutAward: boolean; withdrawAward: boolean; cancel: boolean };
};
export type RoundParticipantView = {
  viewer: "participant"; round: RoundTerms;
  invitation: { state: "invited" | "declined"; opportunityId: string };
  /** The reader's own bid and its versions. Never another participant's. */
  bid: { offerId: string; status: string; versions: { id: string; versionNo: number; state: string; annualRent: number; receivedAt: Date; units: { unitId: string; annualRent: number }[] }[] } | null;
  result: ParticipantResult;
  can: { bid: boolean; withdrawBid: boolean; decline: boolean; accept: boolean; withdrawAward: boolean };
};
export type RoundView = RoundOrganizerView | RoundParticipantView;

async function termsOf(q: Db, r: RoundRow): Promise<RoundTerms> {
  const [st] = await q.query<{ id: string; number: string; name: string }>("SELECT id, number, name FROM station WHERE id = $1", [r.stationId]);
  const units = await q.query<{ unit_id: string; space_code: string; label: string | null }>("SELECT ru.unit_id, u.space_code, u.label FROM round_unit ru JOIN unit u ON u.id = ru.unit_id WHERE ru.round_id = $1 ORDER BY u.space_code", [r.id]);
  return {
    id: r.id, title: r.title, status: r.status, outcome: r.outcome, parentRoundId: r.parentRoundId, organizerSide: r.organizerSide, station: st, units: units.map((u) => ({ unitId: u.unit_id, code: u.space_code, label: u.label })),
    from: r.from, to: r.to, paymentSchedule: r.paymentSchedule, deposit: r.deposit, includedServices: r.includedServices, conditions: r.conditions, selectionCriteria: r.selectionCriteria, minAnnualRent: r.minAnnualRent,
    sealed: true, tieBreak: r.tieBreak, bidValidDays: r.bidValidDays, opensAt: r.opensAt, deadline: r.deadline, closedAt: r.closedAt, endedAt: r.endedAt, endReason: r.endReason, version: r.version,
  };
}

/** A round as the reader may see it: the organiser's working view, or a participant's own corner of it. */
export async function getRound(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}): Promise<RoundView> {
  const id = parse(uuid, roundId);
  await settle(id);
  const r = await roundRow(db, id);
  const side = await readable(db, actor, r, ctx);
  const terms = await termsOf(db, r);
  const now = await clock(db);
  const award = await awardInForce(db, id);

  if (actor.role === "tenant") {
    const inv = side.invitation!;
    const [offer] = await db.query<{ id: string; status: string }>("SELECT id, status FROM offer WHERE round_id = $1 AND organization_id = $2 AND kind = 'bid'", [id, inv.organizationId]);
    const versions = offer ? await db.query<Raw>("SELECT id, version_no, state, annual_rent::float8 AS annual_rent, received_at FROM offer_version WHERE offer_id = $1 ORDER BY version_no DESC", [offer.id]) : [];
    const lines = offer ? await db.query<Raw>("SELECT version_id, unit_id, annual_rent::float8 AS annual_rent FROM offer_version_unit WHERE version_id = ANY($1::uuid[])", [versions.map((v) => v.id)]) : [];
    const mine = !!award && award.organizationId === inv.organizationId;
    const [wasTied] = await db.query("SELECT 1 FROM invitation i JOIN bid_round c ON c.id = i.round_id WHERE c.parent_round_id = $1 AND i.organization_id = $2", [id, inv.organizationId]);
    const open = r.status === "open" && !isLate(now, r.deadline) && inv.state === "invited" && actor.isPic;
    return {
      viewer: "participant", round: terms, invitation: { state: inv.state, opportunityId: inv.opportunityId },
      bid: offer ? { offerId: offer.id, status: offer.status, versions: versions.map((v) => ({ id: v.id as string, versionNo: v.version_no as number, state: v.state as string, annualRent: v.annual_rent as number, receivedAt: v.received_at as Date,
        units: lines.filter((l) => l.version_id === v.id).map((l) => ({ unitId: l.unit_id as string, annualRent: l.annual_rent as number })) })) } : null,
      result: participantResult({ status: r.status, outcome: r.outcome, awardStatus: award?.status ?? null, isAwardee: mine, tied: !!wasTied }),
      can: { bid: open, withdrawBid: open && offer?.status === "open", decline: open, accept: actor.isPic && mine && award?.status === "selected", withdrawAward: actor.isPic && mine },
    };
  }

  const invitations = await db.query<Raw>("SELECT i.id, i.organization_id, i.opportunity_id, i.state, o.name FROM invitation i JOIN organization o ON o.id = i.organization_id WHERE i.round_id = $1 ORDER BY i.invited_at, i.id", [id]);
  const name = (organizationId: string): string => (invitations.find((i) => i.organization_id === organizationId)?.name as string) ?? "";
  const bids = await loadBids(db, id);
  // Sealed: amounts are read by an evaluator only once the deadline has passed, and never from a cancelled round.
  const unsealed = r.status === "closed" || r.status === "evaluated" || r.status === "awarded" || r.status === "no_award";
  const rec = unsealed ? recommend(bids, r.tieBreak, now) : null;
  const awards = await db.query<Raw>("SELECT a.*, o.name AS org_name, ac.name AS actor_name FROM award a JOIN organization o ON o.id = a.organization_id LEFT JOIN account ac ON ac.id = a.actor_account WHERE a.round_id = $1 ORDER BY a.created_at DESC", [id]);
  const refusals = await db.query<{ reason: string; n: number }>("SELECT reason, count(*)::int AS n FROM bid_refusal WHERE round_id = $1 GROUP BY reason ORDER BY reason", [id]);
  const manages = (side.nfr && !!side.mandateOnRecord) || !!side.ownMandate;
  const selects = !!side.ownMandate;
  const live = rec && r.status === "evaluated" ? rec.outcome : null;
  // While nothing is selected the recommendation follows the bids that still bind; afterwards it is the one the selection was made on.
  const recommendedId = r.status === "evaluated" ? (rec?.versionId ?? null) : r.recommendedVersionId;
  return {
    viewer: "organizer", round: terms,
    invitations: invitations.map((i) => ({ id: i.id as string, organizationId: i.organization_id as string, organizationName: i.name as string, opportunityId: i.opportunity_id as string, state: i.state as "invited" | "declined" })),
    bidCount: bids.filter((b) => b.offerStatus === "open" || unsealed).length,
    comparison: rec ? bids.map((b) => {
      const ranked = rec.ranking.find((x) => x.versionId === b.versionId);
      return { offerId: b.offerId, versionId: b.versionId, organizationId: b.organizationId, organizationName: name(b.organizationId), annualRent: b.annualRent, versionNo: b.versionNo, receivedAt: b.receivedAt, validUntil: b.validUntil, valid: !!ranked, rank: ranked?.rank ?? null, recommended: recommendedId === b.versionId };
    }).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.receivedAt.getTime() - b.receivedAt.getTime()) : null,
    recommendation: rec && r.evaluatedAt ? { outcome: rec.outcome, versionId: recommendedId, tied: rec.tied.map(name), evaluatedAt: r.evaluatedAt } : null,
    awards: awards.map((a) => {
      const basis = (a.basis ?? {}) as { rank?: number; recommended?: boolean };
      return { id: a.id as string, organizationName: a.org_name as string, versionId: a.version_id as string, status: a.status as AwardView["status"], reason: a.reason as string, actorName: (a.actor_name as string) ?? null, mandateId: a.mandate_id as string,
        rank: basis.rank ?? null, recommended: basis.recommended === true, at: a.created_at as Date, acceptedAt: (a.accepted_at as Date) ?? null, withdrawnAt: (a.withdrawn_at as Date) ?? null, withdrawnSide: (a.withdrawn_side as "winner" | "organizer" | "system") ?? null, withdrawnReason: (a.withdrawn_reason as string) ?? null };
    }),
    refusals: refusals.map((x) => ({ reason: x.reason, count: x.n })),
    can: {
      edit: manages && r.status === "draft", open: manages && r.status === "draft" && invitations.length >= 2, evaluate: (side.nfr || !!side.ownMandate) && r.status === "closed",
      award: selects && live === "winner", convert: manages && live === "single_bid", additionalRound: manages && live === "tie", endWithoutAward: selects && r.status === "evaluated",
      withdrawAward: selects && r.status === "awarded" && !!award, cancel: manages && mayCancel(r.status, award?.status === "accepted"),
    },
  };
}

export type RoundSummary = { id: string; title: string; status: RoundState; outcome: RoundOutcome | null; stationNumber: string; stationName: string; from: string; to: string; deadline: Date; viewer: "organizer" | "participant"; units: number };

/** Rounds the reader has a part in: NFR all of them, a dealer those of its stations, a tenant those it was invited to once they are open. */
export async function listRounds(actor: SessionActor, ctx: RequestContext = {}): Promise<RoundSummary[]> {
  await closeDueRounds();
  const base = `SELECT r.id, r.title, r.status, r.outcome, r.deadline, to_char(r.period_from, 'YYYY-MM-DD') AS d_from, to_char(r.period_to, 'YYYY-MM-DD') AS d_to, s.number, s.name,
    (SELECT count(*)::int FROM round_unit ru WHERE ru.round_id = r.id) AS units FROM bid_round r JOIN station s ON s.id = r.station_id`;
  let rows: Raw[];
  if (actor.role === "officer" || actor.role === "manager") {
    await authorize(db, actor, "round.read", {}, ctx, { type: "round" });
    rows = await db.query(`${base} ORDER BY r.created_at DESC LIMIT 200`);
  } else if (actor.role === "dealer") {
    rows = !actor.membershipId || !actor.isPic ? [] : await db.query(
      `${base} WHERE EXISTS (SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = r.station_id AND md.membership_id = $1 AND ${MANDATE_OPEN}) ORDER BY r.created_at DESC LIMIT 200`, [actor.membershipId]);
  } else if (actor.role === "tenant" && actor.organizationId) {
    rows = await db.query(`${base} JOIN invitation i ON i.round_id = r.id AND i.organization_id = $1 WHERE r.status <> 'draft' ORDER BY r.created_at DESC LIMIT 200`, [actor.organizationId]);
  } else {
    await authorize(db, actor, "round.read", {}, ctx, { type: "round" });
    rows = [];
  }
  return rows.map((r) => ({ id: r.id as string, title: r.title as string, status: r.status as RoundState, outcome: (r.outcome as RoundOutcome) ?? null, stationNumber: r.number as string, stationName: r.name as string, from: r.d_from as string, to: r.d_to as string,
    deadline: r.deadline as Date, viewer: actor.role === "tenant" ? "participant" : "organizer", units: r.units as number }));
}

/** The station a unit stands on, for a request that names the units of a round and nothing else. Unknown is left to the validation of the round. */
export async function stationOfUnit(unitId: unknown): Promise<string | undefined> {
  const parsed = uuid.safeParse(unitId);
  if (!parsed.success) return undefined;
  const [u] = await db.query<{ station_id: string }>("SELECT station_id FROM unit WHERE id = $1", [parsed.data]);
  return u?.station_id;
}
