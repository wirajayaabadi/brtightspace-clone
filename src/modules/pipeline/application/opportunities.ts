/**
 * Commercial opportunities (OPP-01 .. OPP-03, MAT-10): candidates, promotion, the dealer's word on
 * its own space, the owner, follow-up work, site surveys, transitions and the timeline.
 *
 * Three readers, three views of one case:
 * - NFR (Officer, Manager) manages every case and sees its internal notes;
 * - the tenant sees the cases of its own organisation, without NFR's internal notes;
 * - a dealer sees a case only through the units of stations it holds a mandate for, and only those units.
 * Anybody else is told "not found".
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { isFinalTariff } from "../../inventory/index.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  ACTIVITY_KINDS, CANCEL_REASONS, closureAfterUnits, combinationKey, isOpen, LEAD_SOURCES, LOST_REASONS, manualTransition, NOT_YET_AVAILABLE,
  type OpportunityState, type Party, promotionHolds, SURVEY_FINDINGS, SURVEY_RATINGS, SURVEY_RESULTS,
} from "../domain/lifecycle.ts";
import { endHold, hasBindingContract, voidContracts, voidOffers } from "./commercial-state.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";
const day = /^\d{4}-\d{2}-\d{2}$/;
const date = z.string({ error: "validation.date" }).regex(day, "validation.date");
const today = (): string => new Date().toISOString().slice(0, 10);
export const MANDATE_OPEN = "md.action = 'station.manage' AND md.revoked_at IS NULL AND md.starts_at <= now() AND (md.ends_at IS NULL OR md.ends_at > now()) AND mb.ends_at IS NULL";
export const OPPORTUNITY_UNIT_LIMIT = 12;

// ------------------------------------------------------------------ scope

export type OpportunityScope = {
  id: string; organizationId: string; brandId: string; formatId: string; briefId: string; briefVersion: number; ownerAccount: string;
  from: string; to: string; status: OpportunityState; version: number; synthetic: boolean;
};

export async function opportunityScope(q: Db, id: string, lock = false): Promise<OpportunityScope> {
  const [r] = await q.query<Raw>(
    `SELECT o.*, to_char(o.period_from, 'YYYY-MM-DD') AS d_from, to_char(o.period_to, 'YYYY-MM-DD') AS d_to FROM opportunity o WHERE o.id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, organizationId: r.organization_id as string, brandId: r.brand_id as string, formatId: r.format_id as string, briefId: r.brief_id as string, briefVersion: r.brief_version as number,
    ownerAccount: r.owner_account as string, from: r.d_from as string, to: r.d_to as string, status: r.status as OpportunityState, version: r.row_version as number, synthetic: r.is_synthetic as boolean };
}

/** Stations of an opportunity that the dealer holds a valid mandate for, right now. */
async function dealerStations(q: Db, actor: SessionActor, opportunityId: string): Promise<string[]> {
  if (actor.role !== "dealer" || !actor.membershipId || !actor.isPic) return [];
  return (await q.query<{ station_id: string }>(
    `SELECT DISTINCT ou.station_id FROM opportunity_unit ou JOIN mandate md ON md.station_id = ou.station_id JOIN membership mb ON mb.id = md.membership_id
     WHERE ou.opportunity_id = $1 AND md.membership_id = $2 AND ${MANDATE_OPEN}`, [opportunityId, actor.membershipId])).map((r) => r.station_id);
}

export type OpportunityAccess = { party: Party; /** For a dealer: the stations it may see. Null for everybody else: all of them. */ stations: string[] | null };

/**
 * Decides how the reader stands to the opportunity, or throws "not found". Used by every read and
 * by the other pipeline use cases (proposals, threads), so that one rule decides who is a party.
 */
export async function opportunityAccess(q: Db, actor: SessionActor, s: OpportunityScope, ctx: RequestContext = {}): Promise<OpportunityAccess> {
  const stations = await dealerStations(q, actor, s.id);
  try {
    await authorize(q, actor, "opportunity.read", { organizationId: s.organizationId, mandateActive: stations.length > 0 }, ctx, { type: "opportunity", id: s.id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
  if (isNfr(actor)) return { party: "nfr", stations: null };
  if (actor.role === "tenant") return { party: actor.isPic ? "tenant_pic" : "tenant_member", stations: null };
  return { party: "dealer", stations };
}

/** Appends one row to the timeline. Exported for the other pipeline use cases. */
export async function addEvent(tx: Db, e: {
  opportunityId: string; kind: string; actor: SessionActor | null; from?: string | null; to?: string | null; unitId?: string | null;
  reasonCode?: string | null; reason?: string | null; audience?: "parties" | "internal"; payload?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  await tx.query(
    `INSERT INTO opportunity_event (opportunity_id, kind, from_state, to_state, unit_id, actor_account, actor_role, reason_code, reason, audience, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [e.opportunityId, e.kind, e.from ?? null, e.to ?? null, e.unitId ?? null, e.actor?.accountId ?? null, e.actor?.role ?? null, e.reasonCode ?? null, e.reason ?? null, e.audience ?? "parties", JSON.stringify(e.payload ?? {})]);
}

/** Accounts to tell about a case: the owner, the tenant's PIC and, per station, the dealer that holds the mandate. */
export async function partiesOf(q: Db, opportunityId: string): Promise<{ owner: string; tenantPic: string | null; dealers: { accountId: string; stationId: string }[] }> {
  const [o] = await q.query<{ owner_account: string; pic: string | null }>(
    `SELECT o.owner_account, (SELECT mb.account_id FROM membership mb WHERE mb.organization_id = o.organization_id AND mb.is_pic AND mb.ends_at IS NULL) AS pic FROM opportunity o WHERE o.id = $1`, [opportunityId]);
  const dealers = await q.query<{ account_id: string; station_id: string }>(
    `SELECT DISTINCT mb.account_id, ou.station_id FROM opportunity_unit ou JOIN mandate md ON md.station_id = ou.station_id JOIN membership mb ON mb.id = md.membership_id
     WHERE ou.opportunity_id = $1 AND ou.state = 'active' AND ${MANDATE_OPEN}`, [opportunityId]);
  return { owner: o.owner_account, tenantPic: o.pic, dealers: dealers.map((d) => ({ accountId: d.account_id, stationId: d.station_id })) };
}

// ------------------------------------------------------------------ candidates

export type Candidate = {
  resultId: string; runId: string; briefId: string; score: number | null; rank: number | null;
  organization: { id: string; name: string }; brand: { id: string; name: string }; format: { id: string; name: string };
  unit: { id: string; code: string; label: string | null; sizeM2: number | null; synthetic: boolean };
  station: { id: string; number: string; name: string; city: string | null };
  annualRent: number | null; rentFinal: boolean | null;
  /** Why this candidate cannot be promoted yet. Empty: it can. */
  holds: string[];
};

/** SQL: the matching run was asked for by NFR (true) or by the tenant (false). */
const RUN_IS_NFR = "COALESCE(r.requested_role IN ('officer', 'manager'), false)";

/**
 * Candidates: Eligible results of the current official evaluation of each confirmed brief that
 * nobody has promoted. They are read from the matching results every time; nothing is stored, and
 * nothing here is an opportunity (BR-064). A tenant sees the candidates of its own briefs.
 *
 * Each side reads its own evaluation only: a tenant-side run applies the tenant's private
 * requirement and is never read by NFR, and an NFR-side run is NFR's own exploration. Only ranked
 * results are listed: an Eligible result without a score has no rank.
 */

export async function listCandidates(actor: SessionActor, options: { briefId?: string; limit?: number } = {}, ctx: RequestContext = {}): Promise<Candidate[]> {
  if (!isNfr(actor)) await authorize(db, actor, "opportunity.create", { organizationId: actor.organizationId }, ctx, { type: "opportunity" });
  const perBrief = Math.min(Math.max(options.limit ?? 10, 1), 50);
  const rows = await db.query<Raw>(
    `WITH current_run AS (
       SELECT DISTINCT ON (r.brief_id) r.id, r.brief_id, r.format_id, r.brand_id, r.organization_id
       FROM match_run r JOIN brief b ON b.id = r.brief_id AND b.status = 'confirmed' AND b.version_no = r.brief_version
       WHERE r.mode = 'official' AND r.status = 'completed' AND r.stale_at IS NULL
         AND ($1::uuid IS NULL OR r.organization_id = $1) AND ($2::uuid IS NULL OR r.brief_id = $2) AND ${RUN_IS_NFR} = $4
       ORDER BY r.brief_id, r.completed_at DESC)
     SELECT m.id AS result_id, m.score, m.rank, c.id AS run_id, c.brief_id, o.id AS organization_id, o.name AS organization_name, br.id AS brand_id, br.name AS brand_name, f.id AS format_id, f.name AS format_name,
            u.id AS unit_id, u.space_code, u.label, u.size_m2::float8 AS size_m2, u.is_synthetic, u.lifecycle, u.reconciliation_hold, u.availability,
            s.id AS station_id, s.number, s.name AS station_name, s.city, t.mode AS tariff_mode, t.annual_amount::float8 AS annual_amount,
            EXISTS (SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = s.id AND ${MANDATE_OPEN}) AS mandate_open
     FROM current_run c JOIN match_result m ON m.run_id = c.id AND m.eligibility = 'eligible' AND m.rank <= $3
     JOIN unit u ON u.id = m.unit_id JOIN station s ON s.id = m.station_id
     JOIN organization o ON o.id = c.organization_id JOIN brand br ON br.id = c.brand_id JOIN business_format f ON f.id = c.format_id
     LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
     WHERE NOT EXISTS (SELECT 1 FROM opportunity_unit ou JOIN opportunity op ON op.id = ou.opportunity_id
                       WHERE ou.unit_id = m.unit_id AND op.format_id = c.format_id AND op.status NOT IN ('won', 'lost', 'cancelled') AND ou.state = 'active')
     ORDER BY o.name, br.name, f.name, m.rank NULLS LAST, u.space_code LIMIT 300`,
    [isNfr(actor) ? null : actor.organizationId, options.briefId ?? null, perBrief, isNfr(actor)]);
  return rows.map((r) => ({
    resultId: r.result_id as string, runId: r.run_id as string, briefId: r.brief_id as string, score: r.score as number | null, rank: r.rank as number | null,
    organization: { id: r.organization_id as string, name: r.organization_name as string }, brand: { id: r.brand_id as string, name: r.brand_name as string }, format: { id: r.format_id as string, name: r.format_name as string },
    unit: { id: r.unit_id as string, code: r.space_code as string, label: (r.label as string) ?? null, sizeM2: r.size_m2 as number | null, synthetic: r.is_synthetic as boolean },
    station: { id: r.station_id as string, number: r.number as string, name: r.station_name as string, city: (r.city as string) ?? null },
    annualRent: r.annual_amount as number | null, rentFinal: r.tariff_mode ? isFinalTariff(r.tariff_mode as never) : null,
    holds: promotionHolds({ unitId: r.unit_id as string, lifecycle: r.lifecycle as string, onHold: r.reconciliation_hold as boolean, availability: r.availability as string, mandateOpen: r.mandate_open as boolean, eligibility: "eligible", resultStale: false, committed: false }),
  }));
}

// ------------------------------------------------------------------ promotion

const promoteSchema = z.object({
  brief: uuid,
  units: z.array(uuid, { error: "validation.required" }).min(1, "validation.required").max(OPPORTUNITY_UNIT_LIMIT, "validation.too_many"),
  start: date, end: date,
  owner: uuid,
  action: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(300, "validation.too_long"),
  actionDue: date.optional().or(z.literal("")),
  leadSource: z.enum(LEAD_SOURCES, { error: "validation.invalid" }).optional(),
});

export type PromotionResult = { id: string; state: OpportunityState; /** true when the combination already had an active case and only the interest was recorded. */ existing: boolean };

/**
 * Promotes candidates to an opportunity: the recorded step Candidate → Qualified. The caller names
 * the brief, the units, the period (start inclusive, end exclusive), the owner and the next action.
 *
 * Refused with `opportunity_hold` while something is unclear: a unit without a mandate holder, a
 * unit under review, an evaluation that is missing, stale or not Eligible, a period already under
 * contract. A second promotion of the same combination, in any unit order, opens the existing case
 * and records the new interest instead of creating a twin (BR-065).
 */
export async function promote(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<PromotionResult> {
  const v = parse(promoteSchema, input);
  if (v.start >= v.end) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_order" } });
  if (v.end <= today()) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_past" } });
  const units = [...new Set(v.units.map((u) => u.toLowerCase()))];

  const [b] = await db.query<Raw>(
    `SELECT b.id, b.status, b.version_no, f.id AS format_id, br.id AS brand_id, br.organization_id, br.is_synthetic, o.lifecycle
     FROM brief b JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id JOIN organization o ON o.id = br.organization_id WHERE b.id = $1`, [v.brief]);
  if (!b) throw new AppError("not_found");
  // Outside the transaction, so that a denial stays in the audit trail.
  try {
    await authorize(db, actor, "opportunity.create", { organizationId: b.organization_id as string }, ctx, { type: "brief", id: v.brief });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.role === "tenant") throw new AppError("not_found");
    throw e;
  }
  if (b.status !== "confirmed") throw new AppError("brief_not_confirmed");

  return transaction(async (tx) => {
    // The owner answers for the next step: an active NFR account, or the tenant's own PIC when the tenant states its interest.
    const [owner] = await tx.query<Raw>(
      `SELECT a.id, a.role, a.state, mb.organization_id, mb.is_pic FROM account a LEFT JOIN membership mb ON mb.account_id = a.id AND mb.ends_at IS NULL WHERE a.id = $1`, [v.owner]);
    const ownerIsNfr = owner && (owner.role === "officer" || owner.role === "manager");
    const ownerIsTenantPic = owner && owner.role === "tenant" && owner.organization_id === b.organization_id && owner.is_pic === true;
    if (!owner || owner.state !== "active" || !(ownerIsNfr || ownerIsTenantPic)) throw new AppError("invalid_input", { fieldErrors: { owner: "validation.owner" } });
    if (actor.role === "tenant" && v.owner !== actor.accountId && !ownerIsNfr) throw new AppError("invalid_input", { fieldErrors: { owner: "validation.owner" } });

    const key = combinationKey(b.format_id as string, v.start, v.end, units);
    const [existing] = await tx.query<Raw>("SELECT id, status FROM opportunity WHERE combination_key = $1 AND status NOT IN ('won', 'lost', 'cancelled') FOR UPDATE", [key]);
    if (existing) return recordInterest(tx, actor, existing.id as string, existing.status as OpportunityState, ctx);

    const facts = await tx.query<Raw>(
      `SELECT u.id, u.station_id, u.lifecycle, u.reconciliation_hold, u.availability, u.row_version, u.is_synthetic, t.id AS tariff_id, t.mode AS tariff_mode, t.annual_amount::float8 AS annual_amount,
              EXISTS (SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = u.station_id AND ${MANDATE_OPEN}) AS mandate_open,
              EXISTS (SELECT 1 FROM allocation al WHERE al.unit_id = u.id AND al.active AND al.kind = 'contract' AND al.span && daterange($2::date, $3::date)) AS committed,
              m.id AS result_id, m.eligibility, m.score, (run.stale_at IS NOT NULL) AS stale
       FROM unit u LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
       LEFT JOIN LATERAL (SELECT r.id, r.stale_at FROM match_run r WHERE r.brief_id = $4 AND r.brief_version = $5 AND r.mode = 'official' AND r.status = 'completed' AND ${RUN_IS_NFR} = $6 ORDER BY r.completed_at DESC LIMIT 1) run ON true
       LEFT JOIN match_result m ON m.run_id = run.id AND m.unit_id = u.id
       WHERE u.id = ANY($1::uuid[]) ORDER BY u.id FOR SHARE OF u`, [units, v.start, v.end, v.brief, b.version_no, isNfr(actor)]);
    if (facts.length !== units.length) throw new AppError("invalid_input", { fieldErrors: { units: "validation.unit_unknown" } });
    const holds = facts.flatMap((u) => promotionHolds({ unitId: u.id as string, lifecycle: u.lifecycle as string, onHold: u.reconciliation_hold as boolean, availability: u.availability as string,
      mandateOpen: u.mandate_open as boolean, eligibility: (u.eligibility as string) ?? null, resultStale: u.stale === true, committed: u.committed as boolean }).map((h) => `${h}@${u.id}`));
    if (holds.length) {
      await recordAudit(db, { action: "opportunity.promote", objectType: "brief", objectId: v.brief, actor: who(actor), organizationId: b.organization_id as string, outcome: "denied", reason: holds[0].split("@")[0], requestId: ctx.requestId, metadata: { holds: holds.length } });
      throw new AppError("opportunity_hold", { detail: holds.join(";"), fieldErrors: { units: `validation.hold.${holds[0].split("@")[0].split(":")[0]}` } });
    }

    const leadSource = v.leadSource ?? (actor.role === "tenant" ? "tenant_interest" : "matching");
    let row: { id: string };
    try {
      [row] = await tx.query<{ id: string }>(
        `INSERT INTO opportunity (organization_id, brand_id, format_id, brief_id, brief_version, owner_account, period_from, period_to, lead_source, next_action, next_action_due, combination_key, is_synthetic, created_by, created_role)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9, $10, $11::date, $12, $13, $14, $15) RETURNING id`,
        [b.organization_id, b.brand_id, b.format_id, v.brief, b.version_no, v.owner, v.start, v.end, leadSource, v.action, v.actionDue || null, key, b.is_synthetic === true || facts.every((u) => u.is_synthetic === true), actor.accountId, actor.role]);
    } catch (e) {
      // Another request promoted the same combination a moment ago.
      if (isUniqueViolation(e, "opportunity_active_combination_idx")) throw new AppError("conflict", { detail: "combination_promoted_concurrently" });
      throw e;
    }
    for (const [i, u] of facts.entries()) {
      await tx.query(
        `INSERT INTO opportunity_unit (opportunity_id, unit_id, station_id, position, result_id, eligibility, score, unit_version, tariff_id, tariff_mode, annual_rent) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [row.id, u.id, u.station_id, units.indexOf(u.id as string) >= 0 ? units.indexOf(u.id as string) : i, u.result_id, u.eligibility, u.score, u.row_version, u.tariff_id ?? null, u.tariff_mode ?? null, u.annual_amount ?? null]);
    }
    await addEvent(tx, { opportunityId: row.id, kind: "promoted", actor, to: "qualified", reason: v.action, payload: { units: facts.length, leadSource } });
    await recordAudit(tx, { action: "opportunity.promote", objectType: "opportunity", objectId: row.id, actor: who(actor), organizationId: b.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { units: facts.length, leadSource } });
    const parties = await partiesOf(tx, row.id);
    for (const d of new Set(parties.dealers.map((x) => x.accountId))) await notify(tx, d, "notification.opportunity_confirm_unit", {}, `/dashboard/pipeline/${row.id}`);
    for (const a of new Set([parties.owner, parties.tenantPic].filter((x): x is string => !!x && x !== actor.accountId))) await notify(tx, a, "notification.opportunity_created", {}, `/dashboard/pipeline/${row.id}`);
    return { id: row.id, state: "qualified" as const, existing: false };
  });
}

async function recordInterest(tx: Tx, actor: SessionActor, opportunityId: string, state: OpportunityState, ctx: RequestContext): Promise<PromotionResult> {
  await tx.query("UPDATE opportunity SET interest_count = interest_count + 1, updated_at = now() WHERE id = $1", [opportunityId]);
  await addEvent(tx, { opportunityId, kind: "interest", actor, payload: {} });
  const s = await opportunityScope(tx, opportunityId);
  await recordAudit(tx, { action: "opportunity.interest", objectType: "opportunity", objectId: opportunityId, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId });
  if (s.ownerAccount !== actor.accountId) await notify(tx, s.ownerAccount, "notification.opportunity_interest", {}, `/dashboard/pipeline/${opportunityId}`);
  return { id: opportunityId, state, existing: true };
}

// ------------------------------------------------------------------ reading

export type OpportunityUnit = {
  unitId: string; code: string; label: string | null; sizeM2: number | null; station: { id: string; number: string; name: string; city: string | null; lat: number | null; lng: number | null };
  state: "active" | "declined" | "rejected" | "withdrawn"; dealerState: "pending" | "confirmed" | "declined"; dealerReason: string | null; dealerAt: Date | null;
  eligibility: string | null; score: number | null;
  /** Rent per year as it stood at promotion. Null: unknown or on request, never zero. */
  annualRent: number | null; rentFinal: boolean | null;
  /** The unit or its tariff changed after promotion: what was agreed on is no longer what is listed (MAT-09). */
  changed: string[];
  /** For a dealer: may this reader decide on the unit. */
  mayDecide: boolean;
};
export type OpportunitySummary = {
  id: string; state: OpportunityState; organization: { id: string; name: string }; brand: { id: string; name: string }; format: { id: string; name: string };
  owner: { id: string; name: string }; from: string; to: string; leadSource: string; nextAction: string; nextActionDue: string | null; overdue: boolean;
  briefId: string; units: { id: string; code: string; stationName: string; state: string; dealerState: string }[]; unitsPending: number; annualRent: { known: number; unknown: number };
  interest: number; synthetic: boolean; updatedAt: Date; closedReasonCode: string | null; version: number;
};

const SUMMARY_SELECT = `
  SELECT o.id, o.brief_id, o.status, o.lead_source, o.next_action, to_char(o.next_action_due, 'YYYY-MM-DD') AS due, to_char(o.period_from, 'YYYY-MM-DD') AS d_from, to_char(o.period_to, 'YYYY-MM-DD') AS d_to,
         o.interest_count, o.is_synthetic, o.updated_at, o.closed_reason_code, o.row_version, org.id AS organization_id, org.name AS organization_name, br.id AS brand_id, br.name AS brand_name,
         f.id AS format_id, f.name AS format_name, a.id AS owner_id, a.name AS owner_name,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('id', ou.unit_id, 'code', u.space_code, 'stationName', s.name, 'state', ou.state, 'dealerState', ou.dealer_state, 'rent', ou.annual_rent, 'station', ou.station_id) ORDER BY ou.position), '[]'::jsonb)
          FROM opportunity_unit ou JOIN unit u ON u.id = ou.unit_id JOIN station s ON s.id = ou.station_id WHERE ou.opportunity_id = o.id) AS units
  FROM opportunity o JOIN organization org ON org.id = o.organization_id JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id JOIN account a ON a.id = o.owner_account`;

function toSummary(r: Raw, stations: string[] | null): OpportunitySummary {
  const all = r.units as { id: string; code: string; stationName: string; state: string; dealerState: string; rent: number | null; station: string }[];
  const units = stations ? all.filter((u) => stations.includes(u.station)) : all;
  const active = units.filter((u) => u.state === "active");
  return {
    id: r.id as string, state: r.status as OpportunityState, organization: { id: r.organization_id as string, name: r.organization_name as string }, brand: { id: r.brand_id as string, name: r.brand_name as string },
    format: { id: r.format_id as string, name: r.format_name as string }, owner: { id: r.owner_id as string, name: r.owner_name as string }, from: r.d_from as string, to: r.d_to as string,
    leadSource: r.lead_source as string, nextAction: r.next_action as string, nextActionDue: (r.due as string) ?? null, overdue: !!r.due && (r.due as string) < today() && isOpen(r.status as string),
    briefId: r.brief_id as string, units: units.map((u) => ({ id: u.id, code: u.code, stationName: u.stationName, state: u.state, dealerState: u.dealerState })), unitsPending: active.filter((u) => u.dealerState === "pending").length,
    annualRent: active.reduce((s, u) => (u.rent === null ? { ...s, unknown: s.unknown + 1 } : { ...s, known: s.known + Number(u.rent) }), { known: 0, unknown: 0 }),
    interest: r.interest_count as number, synthetic: r.is_synthetic as boolean, updatedAt: r.updated_at as Date, closedReasonCode: (r.closed_reason_code as string) ?? null, version: r.row_version as number,
  };
}

export type OpportunityFilter = { state?: string; owner?: string; organization?: string; open?: boolean; cursor?: number; limit?: number };

/** Opportunities the reader is a party to, newest change first. A dealer's rows show its own units only. */
export async function listOpportunities(actor: SessionActor, filter: OpportunityFilter = {}, ctx: RequestContext = {}): Promise<{ items: OpportunitySummary[]; next: number | null }> {
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 200);
  const offset = Math.max(filter.cursor ?? 0, 0);
  const params: unknown[] = [];
  const where: string[] = [];
  let mine: Map<string, string[]> | null = null;
  if (isNfr(actor)) { /* every case */ }
  else if (actor.role === "tenant" && actor.organizationId) { params.push(actor.organizationId); where.push(`o.organization_id = $${params.length}`); }
  else if (actor.role === "dealer" && actor.membershipId && actor.isPic) {
    const rows = await db.query<{ opportunity_id: string; station_id: string }>(
      `SELECT DISTINCT ou.opportunity_id, ou.station_id FROM opportunity_unit ou JOIN mandate md ON md.station_id = ou.station_id JOIN membership mb ON mb.id = md.membership_id WHERE md.membership_id = $1 AND ${MANDATE_OPEN}`, [actor.membershipId]);
    mine = new Map();
    for (const r of rows) mine.set(r.opportunity_id, [...(mine.get(r.opportunity_id) ?? []), r.station_id]);
    params.push([...mine.keys()]); where.push(`o.id = ANY($${params.length}::uuid[])`);
  } else {
    await authorize(db, actor, "opportunity.read", {}, ctx, { type: "opportunity" });
    return { items: [], next: null };
  }
  if (filter.state) { params.push(filter.state); where.push(`o.status = $${params.length}`); }
  if (filter.open) where.push("o.status NOT IN ('won', 'lost', 'cancelled')");
  if (filter.owner && isNfr(actor)) { params.push(filter.owner); where.push(`o.owner_account = $${params.length}`); }
  if (filter.organization && isNfr(actor)) { params.push(filter.organization); where.push(`o.organization_id = $${params.length}`); }
  params.push(limit + 1, offset);
  const rows = await db.query<Raw>(`${SUMMARY_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY o.updated_at DESC, o.id LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  return { items: rows.slice(0, limit).map((r) => toSummary(r, mine ? mine.get(r.id as string) ?? [] : null)), next: rows.length > limit ? offset + limit : null };
}

export type TimelineEntry = { id: string; kind: string; from: string | null; to: string | null; unitCode: string | null; actorName: string | null; actorRole: string | null; reasonCode: string | null; reason: string | null; internal: boolean; payload: Record<string, unknown>; at: Date };
export type Activity = {
  id: string; kind: string; title: string; detail: string | null; dueOn: string | null; assignee: { id: string; name: string } | null; status: "open" | "done" | "cancelled"; outcome: string | null; doneAt: Date | null;
  unitCode: string | null; unitId: string | null; surveyResult: string | null; surveyFindings: Record<string, unknown> | null; internal: boolean; overdue: boolean; createdBy: string; createdAt: Date; version: number;
};
export type OpportunityView = {
  summary: OpportunitySummary; brief: { id: string; version: number; title: string; status: string; current: boolean };
  units: OpportunityUnit[]; timeline: TimelineEntry[]; activities: Activity[]; party: Party;
  can: { manage: boolean; close: boolean; advance: boolean; cancel: boolean };
  /** Reasons the case cannot be offered yet. Empty when a proposal may be sent. */
  proposalBlockers: string[];
  /** For NFR: no account is a member of the tenant's organisation, so nobody can approve, hold or sign for it yet (DEC-429). */
  tenantWithoutAccount: boolean;
};

export async function getOpportunity(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<OpportunityView> {
  const id = parse(uuid, opportunityId);
  const s = await opportunityScope(db, id);
  const access = await opportunityAccess(db, actor, s, ctx);
  const nfr = access.party === "nfr";
  const [row] = await db.query<Raw>(`${SUMMARY_SELECT} WHERE o.id = $1`, [id]);
  const [brief] = await db.query<Raw>("SELECT b.id, b.version_no, b.title, b.status FROM brief b WHERE b.id = $1", [s.briefId]);
  const unitRows = await db.query<Raw>(
    `SELECT ou.*, u.space_code, u.label, u.size_m2::float8 AS size_m2, u.row_version AS unit_now, u.reconciliation_hold, u.lifecycle, s.number, s.name AS station_name, s.city, s.latitude, s.longitude,
            t.id AS tariff_now, t.mode AS mode_now, t.annual_amount::float8 AS rent_now,
            (SELECT ${RUN_IS_NFR} FROM match_result m JOIN match_run r ON r.id = m.run_id WHERE m.id = ou.result_id) AS result_is_nfr
     FROM opportunity_unit ou JOIN unit u ON u.id = ou.unit_id JOIN station s ON s.id = ou.station_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
     WHERE ou.opportunity_id = $1 ORDER BY ou.position, u.space_code`, [id]);
  const visible = unitRows.filter((u) => !access.stations || access.stations.includes(u.station_id as string));
  const units: OpportunityUnit[] = visible.map((u) => {
    const changed: string[] = [];
    if ((u.tariff_now ?? null) !== (u.tariff_id ?? null)) changed.push("tariff_changed");
    if (u.lifecycle !== "active") changed.push("unit_retired");
    if (u.reconciliation_hold === true) changed.push("unit_under_review");
    return {
      unitId: u.unit_id as string, code: u.space_code as string, label: (u.label as string) ?? null, sizeM2: u.size_m2 as number | null,
      station: { id: u.station_id as string, number: u.number as string, name: u.station_name as string, city: (u.city as string) ?? null, lat: u.latitude as number | null, lng: u.longitude as number | null },
      state: u.state as OpportunityUnit["state"], dealerState: u.dealer_state as OpportunityUnit["dealerState"], dealerReason: (u.dealer_reason as string) ?? null, dealerAt: (u.dealer_at as Date) ?? null,
      // The matching result is a reading of the brief: a dealer is not shown it. Promotion requires Eligible, so
      // both other parties see that. The score belongs to the side whose evaluation it was: a tenant-side score
      // rests on the tenant's private requirement and is not shown to NFR, and NFR's score is not shown to the tenant.
      eligibility: access.party === "dealer" ? null : (u.eligibility as string) ?? null,
      score: access.party === "dealer" || u.result_is_nfr === null || (u.result_is_nfr === true) !== nfr ? null : (u.score as number | null),
      annualRent: u.annual_rent === null ? null : Number(u.annual_rent), rentFinal: u.tariff_mode ? isFinalTariff(u.tariff_mode as never) : null, changed,
      mayDecide: access.party === "dealer" && isOpen(s.status) && u.state === "active" && u.dealer_state === "pending",
    };
  });
  const events = await db.query<Raw>(
    `SELECT e.*, a.name AS actor_name, u.space_code, ou.station_id FROM opportunity_event e LEFT JOIN account a ON a.id = e.actor_account LEFT JOIN unit u ON u.id = e.unit_id
     LEFT JOIN opportunity_unit ou ON ou.opportunity_id = e.opportunity_id AND ou.unit_id = e.unit_id
     WHERE e.opportunity_id = $1 ${nfr ? "" : "AND e.audience = 'parties'"} ORDER BY e.at DESC, e.id LIMIT 200`, [id]);
  // A dealer reads the events of the case as a whole and of its own units, not those of another dealer's unit.
  const timeline: TimelineEntry[] = events.filter((e) => !access.stations || !e.unit_id || access.stations.includes(e.station_id as string)).map((e) => ({
    id: e.id as string, kind: e.kind as string, from: (e.from_state as string) ?? null, to: (e.to_state as string) ?? null, unitCode: (e.space_code as string) ?? null,
    // Outside NFR a reader learns which side acted, not which NFR employee.
    actorName: nfr || e.actor_role === actor.role ? (e.actor_name as string) ?? null : null, actorRole: (e.actor_role as string) ?? null,
    reasonCode: (e.reason_code as string) ?? null, reason: (e.reason as string) ?? null, internal: e.audience === "internal", payload: (e.payload as Record<string, unknown>) ?? {}, at: e.at as Date,
  }));
  const acts = await db.query<Raw>(
    `SELECT x.*, to_char(x.due_on, 'YYYY-MM-DD') AS due, a.name AS assignee_name, c.name AS creator_name, u.space_code, ou.station_id
     FROM opportunity_activity x LEFT JOIN account a ON a.id = x.assigned_to JOIN account c ON c.id = x.created_by LEFT JOIN unit u ON u.id = x.unit_id
     LEFT JOIN opportunity_unit ou ON ou.opportunity_id = x.opportunity_id AND ou.unit_id = x.unit_id
     WHERE x.opportunity_id = $1 ${nfr ? "" : "AND x.audience = 'parties'"} ORDER BY (x.status = 'open') DESC, x.due_on NULLS LAST, x.created_at DESC LIMIT 200`, [id]);
  const activities: Activity[] = acts.filter((x) => !access.stations || !x.unit_id || access.stations.includes(x.station_id as string)).map((x) => ({
    id: x.id as string, kind: x.kind as string, title: x.title as string, detail: (x.detail as string) ?? null, dueOn: (x.due as string) ?? null,
    assignee: x.assigned_to ? { id: x.assigned_to as string, name: x.assignee_name as string } : null, status: x.status as Activity["status"], outcome: (x.outcome as string) ?? null, doneAt: (x.done_at as Date) ?? null,
    unitCode: (x.space_code as string) ?? null, unitId: (x.unit_id as string) ?? null, surveyResult: (x.survey_result as string) ?? null, surveyFindings: (x.survey_findings as Record<string, unknown>) ?? null,
    internal: x.audience === "internal", overdue: x.status === "open" && !!x.due && (x.due as string) < today(), createdBy: x.creator_name as string, createdAt: x.created_at as Date, version: x.row_version as number,
  }));
  const open = isOpen(s.status);
  const active = unitRows.filter((u) => u.state === "active");
  const blockers: string[] = [];
  if (active.some((u) => u.dealer_state !== "confirmed")) blockers.push("dealer_confirmation_pending");
  if (brief.status !== "confirmed" || brief.version_no !== s.briefVersion) blockers.push("brief_changed");
  if (active.some((u) => u.reconciliation_hold === true)) blockers.push("unit_under_review");
  return {
    summary: toSummary(row, access.stations), brief: { id: brief.id as string, version: s.briefVersion, title: brief.title as string, status: brief.status as string, current: brief.status === "confirmed" && brief.version_no === s.briefVersion },
    units, timeline, activities, party: access.party,
    can: { manage: nfr && open, close: open && (nfr || access.party === "tenant_pic"), advance: s.status === "proposed" && (nfr || access.party === "tenant_pic"), cancel: nfr && open },
    proposalBlockers: open ? blockers : ["closed"],
    tenantWithoutAccount: nfr && !(await db.query<{ yes: boolean }>("SELECT EXISTS (SELECT 1 FROM membership WHERE organization_id = $1 AND ends_at IS NULL) AS yes", [s.organizationId]))[0].yes,
  };
}

// ------------------------------------------------------------------ transitions

const transitionSchema = z.object({
  target: z.string({ error: "validation.required" }).trim().min(1, "validation.required"),
  reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason"),
  reasonCode: z.string().trim().max(60).optional().or(z.literal("")),
  evidence: uuid.optional().or(z.literal("")),
});

async function bump(tx: Tx, s: OpportunityScope, expectedVersion: number | undefined, set: string, params: unknown[]): Promise<number> {
  if (expectedVersion !== undefined && expectedVersion !== s.version) throw new AppError("version_mismatch");
  const [r] = await tx.query<{ row_version: number }>(`UPDATE opportunity SET ${set}, updated_at = now(), row_version = row_version + 1 WHERE id = $1 RETURNING row_version`, [s.id, ...params]);
  return r.row_version;
}

/** Closes a case inside a running transaction. Used by the manual transition and when the last unit is refused. */
async function closeCase(tx: Tx, s: OpportunityScope, actor: SessionActor | null, to: "lost" | "cancelled", code: string, reason: string, expectedVersion?: number): Promise<number> {
  // A signed contract binds: it is ended first, by the person allowed to end a contract. Closing the case does not undo it.
  if (await hasBindingContract(tx, s.id)) throw new AppError("contract_state", { detail: "binding_contract" });
  const version = await bump(tx, s, expectedVersion, "status = $2, closed_reason_code = $3, closed_reason = $4, closed_by = $5, closed_at = now()", [to, code, reason, actor?.accountId ?? null]);
  await addEvent(tx, { opportunityId: s.id, kind: "transition", actor, from: s.status, to, reasonCode: code, reason });
  // A closed case leaves no offer that somebody could still approve.
  if ((await voidOffers(tx, s.id, `opportunity_${to}`)) > 0) await addEvent(tx, { opportunityId: s.id, kind: "offer_void", actor, reasonCode: `opportunity_${to}` });
  // Nor a hold: the space of a closed case is free again in the same commit.
  const held = await endHold(tx, s.id, "released", `opportunity_${to}`, actor?.accountId ?? null);
  if (held) await addEvent(tx, { opportunityId: s.id, kind: "reservation_released", actor, reasonCode: `opportunity_${to}`, payload: { reservation: held } });
  // Nor a contract in the making.
  if ((await voidContracts(tx, s.id, `opportunity_${to}`, actor ? { accountId: actor.accountId, role: actor.role } : null)) > 0) await addEvent(tx, { opportunityId: s.id, kind: "contract_cancelled", actor, reasonCode: `opportunity_${to}` });
  return version;
}

/**
 * Manual transition (POST /opportunities/{id}/transitions). Only the moves a person may record by
 * hand: accepting to discuss, losing, cancelling. `proposed` comes from sending a proposal;
 * `selected`, `reserved` and `won` need the negotiation, allocation and contract of M5 and are
 * answered "not available" until then, so no status is ever set without the thing it stands for.
 */
export async function transitionOpportunity(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: OpportunityState; version: number }> {
  const id = parse(uuid, opportunityId);
  const v = parse(transitionSchema, input);
  const scope = await opportunityScope(db, id);
  const access = await opportunityAccess(db, actor, scope, ctx);
  const closing = v.target === "lost" || v.target === "cancelled";
  await authorize(db, actor, closing ? "opportunity.close" : "opportunity.advance", { organizationId: scope.organizationId }, ctx, { type: "opportunity", id });
  return transaction(async (tx) => {
    const s = await opportunityScope(tx, id, true);
    const check = manualTransition(s.status, v.target, access.party);
    if (!check.allowed) {
      if (NOT_YET_AVAILABLE.includes(check.problem)) throw new AppError("not_available", { detail: check.problem });
      throw new AppError(check.problem === "closed" ? "opportunity_state" : "transition_invalid", { detail: check.problem, fieldErrors: { target: `validation.transition.${check.problem}` } });
    }
    let version: number;
    if (closing) {
      const code = v.reasonCode || (access.party === "tenant_pic" ? "tenant_declined" : "other");
      if (check.reasonCodes && !check.reasonCodes.includes(code)) throw new AppError("invalid_input", { fieldErrors: { reasonCode: "validation.invalid" } });
      // The tenant speaks for itself only: it records that it declined, nothing else.
      if (access.party === "tenant_pic" && code !== "tenant_declined") throw new AppError("invalid_input", { fieldErrors: { reasonCode: "validation.invalid" } });
      version = await closeCase(tx, s, actor, v.target as "lost" | "cancelled", code, v.reason, expectedVersion);
    } else {
      version = await bump(tx, s, expectedVersion, "status = $2", [v.target]);
      await addEvent(tx, { opportunityId: id, kind: "transition", actor, from: s.status, to: v.target, reason: v.reason, payload: v.evidence ? { evidence: v.evidence } : {} });
    }
    await recordAudit(tx, { action: "opportunity.transition", objectType: "opportunity", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { from: s.status, to: v.target, reasonCode: v.reasonCode || null } });
    const parties = await partiesOf(tx, id);
    for (const a of new Set([parties.owner, parties.tenantPic, ...parties.dealers.map((d) => d.accountId)].filter((x): x is string => !!x && x !== actor.accountId))) await notify(tx, a, "notification.opportunity_state", { state: v.target }, `/dashboard/pipeline/${id}`);
    return { state: v.target as OpportunityState, version };
  });
}

/** Sets an opportunity to a state reached by something other than a hand-made transition (a sent proposal, a response). */
export async function systemTransition(tx: Tx, opportunityId: string, actor: SessionActor | null, to: OpportunityState, kind: string, payload: Record<string, string | number | boolean | null> = {}): Promise<void> {
  const s = await opportunityScope(tx, opportunityId, true);
  if (s.status === to) return;
  await bump(tx, s, undefined, "status = $2", [to]);
  await addEvent(tx, { opportunityId, kind, actor, from: s.status, to, payload });
}

// ------------------------------------------------------------------ the dealer's word, the tenant's refusal

const decisionSchema = z.object({
  decision: z.enum(["confirm", "decline"], { error: "validation.invalid" }),
  reason: z.string().trim().max(1000, "validation.too_long").optional().or(z.literal("")),
});

/**
 * The dealer confirms or declines its own space for the period (flow F01 step 05, OPP-03). A
 * refusal needs a reason, stops follow-up on that unit only and is told to the owner. When no unit
 * is left the case is closed as lost; the other units of a multi-unit case carry on otherwise.
 */
export async function decideUnit(actor: SessionActor, opportunityId: unknown, unitId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ dealerState: string; state: OpportunityState }> {
  const id = parse(uuid, opportunityId), unit = parse(uuid, unitId);
  const v = parse(decisionSchema, input);
  if (v.decision === "decline" && (v.reason ?? "").length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  const scope = await opportunityScope(db, id);
  await opportunityAccess(db, actor, scope, ctx);
  const [ou] = await db.query<{ station_id: string }>("SELECT station_id FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [id, unit]);
  if (!ou) throw new AppError("not_found");
  const stations = await dealerStations(db, actor, id);
  await authorize(db, actor, "opportunity.unit.decide", { mandateActive: stations.includes(ou.station_id) }, ctx, { type: "opportunity", id });
  return transaction(async (tx) => {
    const s = await opportunityScope(tx, id, true);
    if (!isOpen(s.status)) throw new AppError("opportunity_state", { detail: "closed" });
    // Re-check at commit time: a mandate revoked a moment ago must not decide (G02).
    const [md] = await tx.query(`SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND mb.is_pic AND md.station_id = $2 AND ${MANDATE_OPEN} FOR SHARE OF md, mb`, [actor.accountId, ou.station_id]);
    if (!md) throw new AppError("mandate_invalid");
    const [row] = await tx.query<{ state: string; dealer_state: string }>("SELECT state, dealer_state FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2 FOR UPDATE", [id, unit]);
    if (row.state !== "active" || row.dealer_state !== "pending") throw new AppError("opportunity_state", { detail: "unit_decided" });
    if (v.decision === "confirm") {
      await tx.query("UPDATE opportunity_unit SET dealer_state = 'confirmed', dealer_by = $3, dealer_at = now(), dealer_reason = $4 WHERE opportunity_id = $1 AND unit_id = $2", [id, unit, actor.accountId, v.reason || null]);
      await addEvent(tx, { opportunityId: id, kind: "unit_confirmed", actor, unitId: unit, reason: v.reason || null });
    } else {
      await tx.query("UPDATE opportunity_unit SET dealer_state = 'declined', state = 'declined', dealer_by = $3, dealer_at = now(), dealer_reason = $4, closed_reason = $4, closed_by = $3, closed_at = now() WHERE opportunity_id = $1 AND unit_id = $2", [id, unit, actor.accountId, v.reason]);
      await addEvent(tx, { opportunityId: id, kind: "unit_declined", actor, unitId: unit, reason: v.reason });
      // Follow-up that was planned for this unit stops with it.
      await tx.query("UPDATE opportunity_activity SET status = 'cancelled', outcome = coalesce(outcome, 'unit_declined'), row_version = row_version + 1 WHERE opportunity_id = $1 AND unit_id = $2 AND status = 'open'", [id, unit]);
      await unitSetChanged(tx, id, actor);
    }
    await tx.query("UPDATE opportunity SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    let state = s.status;
    const left = closureAfterUnits((await tx.query<{ state: string }>("SELECT state FROM opportunity_unit WHERE opportunity_id = $1", [id])).map((r) => r.state));
    if (left !== "open") {
      await closeCase(tx, { ...s, version: s.version + 1 }, null, "lost", left, "all_units_refused");
      state = "lost";
    }
    await recordAudit(tx, { action: `opportunity.unit.${v.decision}`, objectType: "opportunity", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { unitId: unit, state } });
    await notify(tx, s.ownerAccount, v.decision === "confirm" ? "notification.opportunity_unit_confirmed" : "notification.opportunity_unit_declined", {}, `/dashboard/pipeline/${id}`);
    return { dealerState: v.decision === "confirm" ? "confirmed" : "declined", state };
  });
}

/**
 * The set of units changed while terms were on the table: an offer priced the old set, so it ends
 * and a case that was already Selected or Reserved goes back to Negotiating, its hold released. Nothing is carried to the new set.
 */
async function unitSetChanged(tx: Tx, opportunityId: string, actor: SessionActor | null): Promise<void> {
  if (await hasBindingContract(tx, opportunityId)) throw new AppError("contract_state", { detail: "binding_contract" });
  if ((await voidOffers(tx, opportunityId, "unit_set_changed")) === 0) return;
  if ((await voidContracts(tx, opportunityId, "unit_set_changed", actor ? { accountId: actor.accountId, role: actor.role } : null)) > 0) await addEvent(tx, { opportunityId, kind: "contract_cancelled", actor, reasonCode: "unit_set_changed" });
  await addEvent(tx, { opportunityId, kind: "offer_void", actor, reasonCode: "unit_set_changed" });
  // A hold was made for the old set too: it ends with the agreement it stood on.
  const held = await endHold(tx, opportunityId, "released", "unit_set_changed", actor?.accountId ?? null);
  if (held) await addEvent(tx, { opportunityId, kind: "reservation_released", actor, reasonCode: "unit_set_changed", payload: { reservation: held } });
  const [before] = await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1 FOR UPDATE", [opportunityId]);
  const back = await tx.query("UPDATE opportunity SET status = 'negotiating', updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND status IN ('selected', 'reserved') RETURNING id", [opportunityId]);
  if (back.length > 0) await addEvent(tx, { opportunityId, kind: "transition", actor, from: before.status, to: "negotiating", reasonCode: "unit_set_changed" });
}

/**
 * Takes one unit out because the tenant refused that location. The other units and their history
 * stay (BR-073). Called by the proposal response; a case with no unit left is closed as lost.
 */
export async function rejectUnit(tx: Tx, opportunityId: string, unitId: string, actor: SessionActor, reason: string): Promise<OpportunityState> {
  const s = await opportunityScope(tx, opportunityId, true);
  if (!isOpen(s.status)) return s.status;
  const [u] = await tx.query<{ unit_id: string }>("UPDATE opportunity_unit SET state = 'rejected', closed_reason = $3, closed_by = $4, closed_at = now() WHERE opportunity_id = $1 AND unit_id = $2 AND state = 'active' RETURNING unit_id", [opportunityId, unitId, reason, actor.accountId]);
  if (!u) return s.status;
  await addEvent(tx, { opportunityId, kind: "unit_rejected", actor, unitId, reason });
  await tx.query("UPDATE opportunity_activity SET status = 'cancelled', outcome = coalesce(outcome, 'unit_rejected'), row_version = row_version + 1 WHERE opportunity_id = $1 AND unit_id = $2 AND status = 'open'", [opportunityId, unitId]);
  await unitSetChanged(tx, opportunityId, actor);
  const left = closureAfterUnits((await tx.query<{ state: string }>("SELECT state FROM opportunity_unit WHERE opportunity_id = $1", [opportunityId])).map((r) => r.state));
  if (left !== "open") { await closeCase(tx, s, actor, "lost", left, reason); return "lost"; }
  await tx.query("UPDATE opportunity SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [opportunityId]);
  return s.status;
}

// ------------------------------------------------------------------ owner, next action

const ownerSchema = z.object({ owner: uuid, reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(500, "validation.reason") });

/** Hands the case to another NFR account. The earlier owner stays in the timeline. */
export async function assignOwner(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ version: number }> {
  const id = parse(uuid, opportunityId);
  const v = parse(ownerSchema, input);
  const scope = await opportunityScope(db, id);
  await authorize(db, actor, "opportunity.manage", { organizationId: scope.organizationId }, ctx, { type: "opportunity", id });
  return transaction(async (tx) => {
    const s = await opportunityScope(tx, id, true);
    if (!isOpen(s.status)) throw new AppError("opportunity_state", { detail: "closed" });
    const [owner] = await tx.query<Raw>("SELECT id, role, state FROM account WHERE id = $1", [v.owner]);
    if (!owner || owner.state !== "active" || !(owner.role === "officer" || owner.role === "manager")) throw new AppError("invalid_input", { fieldErrors: { owner: "validation.owner" } });
    if (v.owner === s.ownerAccount) return { version: s.version };
    const version = await bump(tx, s, expectedVersion, "owner_account = $2", [v.owner]);
    await addEvent(tx, { opportunityId: id, kind: "owner_changed", actor, reason: v.reason, audience: "internal", payload: { from: s.ownerAccount, to: v.owner } });
    await recordAudit(tx, { action: "opportunity.owner", objectType: "opportunity", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { owner: v.owner } });
    if (v.owner !== actor.accountId) await notify(tx, v.owner, "notification.opportunity_assigned", {}, `/dashboard/pipeline/${id}`);
    return { version };
  });
}

const nextSchema = z.object({ action: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(300, "validation.too_long"), due: date.optional().or(z.literal("")) });

export async function setNextAction(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, opportunityId);
  const v = parse(nextSchema, input);
  const scope = await opportunityScope(db, id);
  await authorize(db, actor, "opportunity.manage", { organizationId: scope.organizationId }, ctx, { type: "opportunity", id });
  await transaction(async (tx) => {
    const s = await opportunityScope(tx, id, true);
    if (!isOpen(s.status)) throw new AppError("opportunity_state", { detail: "closed" });
    await bump(tx, s, undefined, "next_action = $2, next_action_due = $3::date", [v.action, v.due || null]);
    await addEvent(tx, { opportunityId: id, kind: "next_action", actor, reason: v.action, audience: "internal", payload: { due: v.due || null } });
  });
}

// ------------------------------------------------------------------ activities and site surveys

const activitySchema = z.object({
  kind: z.enum(ACTIVITY_KINDS, { error: "validation.invalid" }),
  title: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(200, "validation.too_long"),
  detail: z.string().trim().max(2000, "validation.too_long").optional().or(z.literal("")),
  dueOn: date.optional().or(z.literal("")),
  assignee: uuid.optional().or(z.literal("")),
  unit: uuid.optional().or(z.literal("")),
  /** Shown to the tenant and to the dealer of the unit. Default: NFR only. */
  shared: z.boolean().optional(),
});

/** Plans a follow-up: a call, a meeting, a document to collect, a site survey of one unit. */
export async function addActivity(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, opportunityId);
  const v = parse(activitySchema, input);
  const scope = await opportunityScope(db, id);
  await authorize(db, actor, "opportunity.manage", { organizationId: scope.organizationId }, ctx, { type: "opportunity", id });
  if (v.kind === "site_survey" && !v.unit) throw new AppError("invalid_input", { fieldErrors: { unit: "validation.required" } });
  if (v.kind !== "site_survey" && v.unit) throw new AppError("invalid_input", { fieldErrors: { unit: "validation.invalid" } });
  return transaction(async (tx) => {
    const s = await opportunityScope(tx, id, true);
    if (!isOpen(s.status)) throw new AppError("opportunity_state", { detail: "closed" });
    if (v.unit) {
      const [u] = await tx.query<{ state: string }>("SELECT state FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [id, v.unit]);
      if (!u) throw new AppError("invalid_input", { fieldErrors: { unit: "validation.unit_unknown" } });
      if (u.state !== "active") throw new AppError("opportunity_state", { detail: "unit_closed" });
    }
    if (v.assignee) {
      const [a] = await tx.query<Raw>("SELECT role, state FROM account WHERE id = $1", [v.assignee]);
      if (!a || a.state !== "active" || !(a.role === "officer" || a.role === "manager")) throw new AppError("invalid_input", { fieldErrors: { assignee: "validation.owner" } });
    }
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO opportunity_activity (opportunity_id, kind, title, detail, due_on, assigned_to, unit_id, audience, created_by) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9) RETURNING id`,
      [id, v.kind, v.title, v.detail || null, v.dueOn || null, v.assignee || actor.accountId, v.unit || null, v.shared ? "parties" : "internal", actor.accountId]);
    await tx.query("UPDATE opportunity SET updated_at = now() WHERE id = $1", [id]);
    await addEvent(tx, { opportunityId: id, kind: "activity_added", actor, unitId: v.unit || null, reason: v.title, audience: v.shared ? "parties" : "internal", payload: { activity: row.id, kind: v.kind } });
    if (v.assignee && v.assignee !== actor.accountId) await notify(tx, v.assignee, "notification.activity_assigned", {}, `/dashboard/pipeline/${id}`);
    return row;
  });
}

const rating = z.enum(SURVEY_RATINGS, { error: "validation.invalid" }).optional().or(z.literal(""));
const completeSchema = z.object({
  outcome: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(2000, "validation.too_long"),
  status: z.enum(["done", "cancelled"], { error: "validation.invalid" }).default("done"),
  surveyResult: z.enum(SURVEY_RESULTS, { error: "validation.invalid" }).optional().or(z.literal("")),
  access: rating, visibility: rating, utilities: rating, condition: rating,
  measuredSizeM2: z.number({ error: "validation.number" }).positive("validation.number").max(100000, "validation.number").optional(),
});

/**
 * Closes an activity with what happened. A site survey is closed with a result and the findings
 * that were actually observed: a finding left empty is stored as "not observed", never as a rating.
 * A survey that finds the unit unsuitable does not close the unit by itself: the owner decides.
 */
export async function completeActivity(actor: SessionActor, activityId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<void> {
  const id = parse(uuid, activityId);
  const v = parse(completeSchema, input);
  const [a] = await db.query<Raw>("SELECT x.*, o.organization_id FROM opportunity_activity x JOIN opportunity o ON o.id = x.opportunity_id WHERE x.id = $1", [id]);
  if (!a) throw new AppError("not_found");
  await authorize(db, actor, "opportunity.manage", { organizationId: a.organization_id as string }, ctx, { type: "opportunity", id: a.opportunity_id as string });
  const survey = a.kind === "site_survey";
  if (survey && v.status === "done" && !v.surveyResult) throw new AppError("invalid_input", { fieldErrors: { surveyResult: "validation.required" } });
  await transaction(async (tx) => {
    const [row] = await tx.query<Raw>("SELECT status, row_version FROM opportunity_activity WHERE id = $1 FOR UPDATE", [id]);
    if (row.status !== "open") throw new AppError("opportunity_state", { detail: "activity_closed" });
    if (expectedVersion !== undefined && expectedVersion !== row.row_version) throw new AppError("version_mismatch");
    const findings: Record<string, string | number> = {};
    if (survey && v.status === "done") {
      for (const k of SURVEY_FINDINGS) if (v[k]) findings[k] = v[k] as string;
      if (v.measuredSizeM2 !== undefined) findings.measuredSizeM2 = v.measuredSizeM2;
    }
    await tx.query(
      `UPDATE opportunity_activity SET status = $2, outcome = $3, done_by = $4, done_at = CASE WHEN $2 = 'done' THEN now() END, survey_result = $5, survey_findings = $6, row_version = row_version + 1 WHERE id = $1`,
      [id, v.status, v.outcome, v.status === "done" ? actor.accountId : null, survey && v.status === "done" ? v.surveyResult : null, survey && v.status === "done" ? JSON.stringify(findings) : null]);
    await tx.query("UPDATE opportunity SET updated_at = now() WHERE id = $1", [a.opportunity_id]);
    await addEvent(tx, { opportunityId: a.opportunity_id as string, kind: v.status === "cancelled" ? "activity_cancelled" : survey ? "survey_recorded" : "activity_done", actor, unitId: (a.unit_id as string) ?? null,
      reason: a.title as string, audience: a.audience as "parties" | "internal", payload: { activity: id, ...(survey && v.status === "done" ? { result: v.surveyResult as string } : {}) } });
    await recordAudit(tx, { action: "opportunity.activity", objectType: "opportunity", objectId: a.opportunity_id as string, actor: who(actor), organizationId: a.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { activity: id, kind: a.kind as string, status: v.status } });
  });
}

/** NFR accounts that may own a case or be given follow-up work. */
export async function listOwners(actor: SessionActor, ctx: RequestContext = {}): Promise<{ id: string; name: string; role: string }[]> {
  await authorize(db, actor, "opportunity.create", { organizationId: actor.organizationId }, ctx, { type: "opportunity" });
  return (await db.query<{ id: string; name: string; role: string }>("SELECT id, name, role FROM account WHERE role IN ('officer', 'manager') AND state = 'active' ORDER BY role DESC, name"));
}

/** Counts per state for the board header. Scope as in listOpportunities. */
export const REASONS = { lost: LOST_REASONS, cancelled: CANCEL_REASONS };
