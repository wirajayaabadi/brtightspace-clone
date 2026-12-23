/**
 * Role dashboards (M6-3). One function per role; each returns sections of counted facts read at
 * this moment from the reader's own scope. A dashboard is a way in: every section names the page
 * where the rows behind the figure are listed.
 *
 * Nothing here is a trend, a forecast or a score. A figure the records cannot give is null and
 * is shown as "not available", never as zero.
 */
import { db } from "../../../shared/db.ts";
import type { SessionActor } from "../../platform/index.ts";
import { occupancyOf } from "../domain/reports.ts";
import { economicSummary, partyEconomics } from "./economics.ts";
import { businessMeasures, whenAvailable } from "./measures.ts";
import { listContractWatch, listOutlets } from "./outlets.ts";
import { pipelineReport, portfolioReport, unitFacts } from "./reports.ts";
import { dbToday, scopeSql } from "./scope.ts";

type Raw = Record<string, unknown>;
export type Tile = {
  key: string; value: number | null; kind: "count" | "money" | "percent";
  /** The denominator a count or a ratio is read against. */
  of?: number | null;
  /** A ready translation key when the label is not `bi.tile.<key>` (a business category, a quadrant). */
  label?: string;
};
export type Section = { key: string; href: string | null; tiles: Tile[]; notes: string[] };
export type RoleDashboard = { role: "manager" | "officer" | "dealer" | "tenant"; asOf: string; sections: Section[] };

const count = (key: string, value: number | null | undefined, of?: number | null): Tile => ({ key, value: value ?? null, kind: "count", ...(of === undefined ? {} : { of }) });
const money = (key: string, value: number | null | undefined): Tile => ({ key, value: value ?? null, kind: "money" });
const percent = (key: string, value: number | null | undefined, of?: number | null): Tile => ({ key, value: value ?? null, kind: "percent", ...(of === undefined ? {} : { of }) });
const one = async (sql: string, params: unknown[] = []): Promise<Record<string, number>> => {
  const [r] = await db.query<Raw>(sql, params);
  return Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, Number(v ?? 0)]));
};
const OPEN = "('qualified', 'proposed', 'negotiating', 'selected', 'reserved')";

/** Contracts running out, from the same rows as the contract watch. */
function exposure(items: Awaited<ReturnType<typeof listContractWatch>>["items"], windowDays: number): { tiles: Tile[]; inForce: number; inWindow: number; pending: number; issues: number } {
  const running = items.filter((c) => c.status === "signed" || c.status === "active");
  const within = (d: number) => running.filter((c) => c.daysLeft > 0 && c.daysLeft <= d);
  return {
    tiles: [count("expiring_30", within(30).length), count("expiring_90", within(90).length), count("expiring_180", within(180).length), money("rent_at_stake_180", within(180).reduce((a, c) => a + c.annualRent, 0)),
      count("renewal_pending", items.filter((c) => c.renewal === "pending").length), count("renewal_in_progress", items.filter((c) => c.renewal === "in_progress").length), count("renewal_lapsed", items.filter((c) => c.renewal === "lapsed").length)],
    inForce: running.length, inWindow: within(windowDays).length, pending: items.filter((c) => c.renewal === "pending").length, issues: items.reduce((a, c) => a + c.openIssues, 0),
  };
}

/** NFR Manager: the portfolio and what it is worth, read nationally. */
export async function managerDashboard(actor: SessionActor): Promise<RoleDashboard> {
  if (actor.role !== "manager") throw new Error("managerDashboard is the Manager's");
  const today = await dbToday(db);
  const portfolio = await whenAvailable(portfolioReport(actor));
  const pipeline = await whenAvailable(pipelineReport(actor));
  const measures = await businessMeasures(actor, {}, { portfolio, pipeline });
  const eco = portfolio?.economics ?? (await economicSummary(actor));
  const watch = await listContractWatch(actor);
  const quadrants = await db.query<{ quadrant: string; n: number }>("SELECT quadrant, count(*)::int AS n FROM (SELECT DISTINCT ON (brand_id) brand_id, quadrant FROM assessment WHERE level = 'partner' ORDER BY brand_id, created_at DESC) x GROUP BY quadrant");
  const mix = await db.query<{ category: string; n: number }>(
    `SELECT b.category, count(*)::int AS n FROM contract c JOIN opportunity o ON o.id = c.opportunity_id JOIN brand b ON b.id = o.brand_id
     WHERE c.status IN ('signed', 'active') AND c.period_from <= current_date AND c.period_to > current_date GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`);
  const q = await one(
    `SELECT (SELECT count(*) FROM data_issue WHERE status = 'open') AS issues_open, (SELECT count(*) FROM data_issue WHERE status = 'open' AND risk = 'high') AS issues_high,
            (SELECT count(*) FROM unit WHERE lifecycle = 'active' AND reconciliation_hold) AS on_hold, (SELECT count(*) FROM unit WHERE lifecycle = 'active' AND verification = 'unverified') AS unverified,
            (SELECT count(*) FROM unit WHERE lifecycle = 'active' AND occupancy_state = 'unknown') AS occupancy_unknown, (SELECT count(*) FROM station WHERE coordinate_state <> 'ok') AS coordinates,
            (SELECT count(*) FROM unit WHERE lifecycle = 'active') AS units`);
  const o = portfolio?.occupancy ?? null;
  const ex = exposure(watch.items, watch.windowDays);
  const inMix = mix.reduce((a, m) => a + m.n, 0);
  return { role: "manager", asOf: today, sections: [
    { key: "portfolio", href: "/dashboard/reports", notes: portfolio ? [] : ["no_history"], tiles: [count("stations", portfolio?.stations), count("units", portfolio?.units), count("eligible_units", o?.eligible), count("contracts_in_force", portfolio?.contracts.inForce), money("contracted_rent", portfolio?.contracts.annualRent), count("outlets_operating", portfolio?.outlets.operating)] },
    { key: "strategic", href: "/dashboard/partners", notes: [], tiles: [count("strategic_partners", measures.strategic.partners), count("strategic_with_opportunity", measures.strategic.withOpportunity, measures.strategic.partners), count("strategic_with_contract", measures.strategic.withSignedContract, measures.strategic.partners), count("strategic_with_outlet", measures.strategic.withOperatingOutlet, measures.strategic.partners)] },
    { key: "economic", href: "/dashboard/reports#economics", notes: ["four_values", ...(eco.simulated.label === "demo" ? ["simulated_demo"] : []), ...(eco.realized.held.events ? ["held_receipts"] : [])],
      tiles: [money("estimated_rent", eco.estimated.rentPerYear), money("simulated_fee", eco.simulated.feePerYear), money("contracted_rent", eco.contracted.rentPerYear), money("contracted_pertamina", eco.contracted.pertaminaPerYear), money("realized_pertamina", eco.realized.pertamina), money("realized_holder", eco.realized.mandateHolder), count("held_receipts", eco.realized.held.events)] },
    { key: "matrix", href: "/dashboard/portfolio", notes: quadrants.length ? [] : ["no_assessment"], tiles: ["prioritize", "resolve_barriers", "review_strategic_value", "defer", "withheld"].map((k) => ({ ...count(`quadrant_${k}`, quadrants.find((x) => x.quadrant === k)?.n ?? 0), label: `portfolio.quadrant.${k}` })) },
    { key: "occupancy", href: "/dashboard/reports", notes: portfolio ? ["occupancy_basis"] : ["no_history"], tiles: [percent("physical_occupancy", o?.rate, o?.eligible), count("occupied_units", o?.occupied, o?.eligible), percent("commercial_occupancy", o?.coverageRate, o?.eligible), count("covered_units", o?.covered, o?.eligible), count("excluded_conflict", o?.excluded.conflict), count("excluded_other", o ? o.excluded.unverified + o.excluded.parent : null), count("occupancy_unknown", o?.unknown)] },
    { key: "tenant_mix", href: "/dashboard/contracts", notes: mix.length ? [] : ["no_contract"], tiles: mix.map((m) => ({ ...count(`mix_${m.category}`, m.n, inMix), label: `business_type.${m.category}` })) },
    { key: "expansion", href: "/dashboard/outlets", notes: ["since_first_record"], tiles: [count("contracts_signed", measures.expansion.contractsSigned), count("outlets_opened", measures.expansion.outletsOpened), count("signed_not_opened", portfolio?.contracts.signedNotOpened), count("brands_signed", measures.expansion.brandsSigned), count("brands_expanded", measures.expansion.brandsExpanded, measures.expansion.brandsSigned), percent("retention", measures.retention.rate, measures.retention.eligible)] },
    { key: "exposure", href: "/dashboard/contracts", notes: watch.parameter.label === "demo" ? ["demo_parameter"] : [], tiles: ex.tiles },
    { key: "conversion", href: "/dashboard/reports#pipeline", notes: pipeline ? ["cohort_all", ...(pipeline.conversion.parameter.label === "demo" ? ["demo_parameter"] : [])] : ["no_history"],
      tiles: [count("opportunities_created", pipeline?.created), count("opportunities_proposed", pipeline?.proposed, pipeline?.created), count("opportunities_won", pipeline?.won, pipeline?.created), count("opportunities_opened", pipeline?.opened, pipeline?.created), percent("conversion_rate", pipeline?.conversion.rate, pipeline?.conversion.matureSelected), count("attribution_unknown", pipeline?.unknown, pipeline?.opened)] },
    { key: "data_quality", href: "/dashboard/data", notes: [], tiles: [count("data_issues_high", q.issues_high), count("data_issues_open", q.issues_open), count("units_on_hold", q.on_hold, q.units), count("units_unverified", q.unverified, q.units), count("occupancy_unknown", q.occupancy_unknown, q.units), count("coordinates_problem", q.coordinates)] },
  ] };
}

/** NFR Officer: the work that waits. */
export async function officerDashboard(actor: SessionActor): Promise<RoleDashboard> {
  if (actor.role !== "officer") throw new Error("officerDashboard is the Officer's");
  const today = await dbToday(db);
  const p = await one(
    `SELECT count(*) FILTER (WHERE status = 'qualified') AS qualified, count(*) FILTER (WHERE status = 'proposed') AS proposed, count(*) FILTER (WHERE status = 'negotiating') AS negotiating,
            count(*) FILTER (WHERE status = 'selected') AS selected, count(*) FILTER (WHERE status = 'reserved') AS reserved, count(*) FILTER (WHERE status IN ${OPEN} AND owner_account = $1) AS mine,
            count(*) FILTER (WHERE status IN ${OPEN}) AS open,
            count(*) FILTER (WHERE status IN ${OPEN} AND next_action_due < current_date) AS overdue, count(*) FILTER (WHERE status IN ${OPEN} AND next_action_due < current_date AND owner_account = $1) AS mine_overdue,
            count(*) FILTER (WHERE status IN ${OPEN} AND next_action_due BETWEEN current_date AND current_date + 7) AS due_week, count(*) FILTER (WHERE status IN ${OPEN} AND next_action_due IS NULL) AS no_due
     FROM opportunity`, [actor.accountId]);
  const v = await one(
    `SELECT (SELECT count(*) FROM claim WHERE status = 'submitted') AS claims, (SELECT count(*) FROM unit WHERE lifecycle = 'active' AND verification = 'unverified') AS units_unverified,
            (SELECT count(*) FROM data_issue WHERE status = 'open') AS data_issues, (SELECT count(*) FROM commercial_issue WHERE status <> 'resolved') AS commercial_issues,
            (SELECT count(*) FROM economic_event WHERE state = 'held') AS held,
            (SELECT count(*) FROM brand WHERE status = 'active') AS brands, (SELECT count(*) FROM brand WHERE status = 'active' AND strategic = 'strategic') AS strategic, (SELECT count(*) FROM partner_review WHERE status = 'proposed') AS reviews,
            (SELECT count(*) FROM organization WHERE kind = 'corporate_tenant' AND verification = 'unverified') AS tenants_unverified,
            (SELECT count(*) FROM opening op WHERE NOT EXISTS (SELECT 1 FROM attribution a WHERE a.opening_id = op.id AND a.status = 'current')) AS unclassified`);
  const m = await one(
    `SELECT count(*) AS runs, count(*) FILTER (WHERE stale_at IS NOT NULL) AS stale,
            coalesce(sum((SELECT count(*) FROM match_result x WHERE x.run_id = r.id AND x.eligibility = 'eligible')), 0) AS eligible,
            (SELECT count(DISTINCT ou.opportunity_id) FROM opportunity_unit ou JOIN opportunity o ON o.id = ou.opportunity_id WHERE ou.result_id IS NOT NULL AND o.created_at > now() - interval '30 days') AS promoted
     FROM match_run r WHERE r.mode = 'official' AND r.status = 'completed' AND r.created_at > now() - interval '30 days'`);
  const watch = await listContractWatch(actor);
  const ex = exposure(watch.items, watch.windowDays);
  return { role: "officer", asOf: today, sections: [
    { key: "pipeline", href: "/dashboard/pipeline", notes: [], tiles: [count("stage_qualified", p.qualified), count("stage_proposed", p.proposed), count("stage_negotiating", p.negotiating), count("stage_selected", p.selected), count("stage_reserved", p.reserved), count("opportunities_mine", p.mine, p.open)] },
    { key: "follow_up", href: "/dashboard/pipeline", notes: [], tiles: [count("follow_overdue", p.overdue, p.open), count("follow_mine_overdue", p.mine_overdue), count("follow_due_week", p.due_week), count("follow_no_date", p.no_due)] },
    { key: "partners", href: "/dashboard/partners", notes: [], tiles: [count("brands_active", v.brands), count("strategic_partners", v.strategic, v.brands), count("strategic_reviews", v.reviews), count("tenants_unverified", v.tenants_unverified)] },
    { key: "verification", href: "/dashboard/reviews", notes: [], tiles: [count("claims_submitted", v.claims), count("units_unverified", v.units_unverified), count("data_issues_open", v.data_issues), count("commercial_issues_open", v.commercial_issues), count("held_receipts", v.held), count("openings_unclassified", v.unclassified)] },
    { key: "recommendations", href: "/dashboard/matching", notes: ["last_30_days"], tiles: [count("runs_official", m.runs), count("results_eligible", m.eligible), count("runs_stale", m.stale, m.runs), count("promoted_from_recommendation", m.promoted)] },
    { key: "expiring", href: "/dashboard/contracts", notes: watch.parameter.label === "demo" ? ["demo_parameter"] : [], tiles: ex.tiles },
  ] };
}

/** Dealer Owner: the stations it holds the mandate for at this moment. */
export async function dealerDashboard(actor: SessionActor): Promise<RoleDashboard> {
  if (actor.role !== "dealer") throw new Error("dealerDashboard is the dealer's");
  const today = await dbToday(db);
  const st = scopeSql(actor, "NULL", "u.station_id", 2);
  const facts = await unitFacts(today, st.where, st.params);
  const o = occupancyOf(facts);
  const s1 = scopeSql(actor, "NULL", "u.station_id", 1);
  const inv = await one(
    `SELECT count(*) AS units, count(DISTINCT u.station_id) AS stations_with_units, count(*) FILTER (WHERE u.availability = 'available') AS available, count(*) FILTER (WHERE u.availability = 'upcoming') AS upcoming,
            count(*) FILTER (WHERE u.availability = 'needs_confirmation') AS needs_confirmation, count(*) FILTER (WHERE u.availability = 'not_offered') AS not_offered,
            count(*) FILTER (WHERE u.verification = 'verified') AS verified, count(*) FILTER (WHERE u.reconciliation_hold) AS on_hold,
            -- A tariff in force, read through the partial index on the current tariff. Without the predicate every unit scanned the whole table (M6.5: 365 ms for 503 units).
            count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM tariff t WHERE t.unit_id = u.id AND t.effective_to IS NULL)) AS without_tariff
     FROM unit u WHERE u.lifecycle = 'active' AND ${s1.where}`, s1.params);
  const ms = scopeSql(actor, "NULL", "s.id", 1);
  const stations = await one(`SELECT count(*) AS stations FROM station s WHERE ${ms.where}`, ms.params);
  const os = scopeSql(actor, "NULL", "ou.station_id", 1);
  const interest = await one(
    `SELECT count(DISTINCT o.id) AS open, count(*) FILTER (WHERE ou.dealer_state = 'pending') AS pending, count(DISTINCT o.organization_id) AS tenants
     FROM opportunity_unit ou JOIN opportunity o ON o.id = ou.opportunity_id WHERE o.status IN ${OPEN} AND ou.state = 'active' AND ${os.where}`, os.params);
  const mine = `EXISTS (SELECT 1 FROM opportunity_unit ou WHERE ou.opportunity_id = x.opportunity_id AND ${os.where})`;
  const rs = scopeSql(actor, "NULL", "r.station_id", 1);
  const neg = await one(
    `SELECT (SELECT count(*) FROM offer x WHERE x.status = 'open' AND x.kind = 'direct' AND ${mine}) AS offers_open, (SELECT count(*) FROM offer x WHERE x.status = 'agreed' AND ${mine}) AS offers_agreed,
            (SELECT count(*) FROM reservation x WHERE x.status = 'held' AND ${mine}) AS holds,
            (SELECT count(*) FROM bid_round r WHERE r.status IN ('open', 'closed', 'evaluated') AND ${rs.where}) AS rounds`, os.params);
  const cs = scopeSql(actor, "c.organization_id", "c.station_id", 1);
  const con = await one(`SELECT count(*) FILTER (WHERE c.status IN ('draft', 'in_review', 'approved')) AS preparing, count(*) FILTER (WHERE c.status = 'signed') AS signed, count(*) FILTER (WHERE c.status = 'active') AS active FROM contract c WHERE ${cs.where}`, cs.params);
  const watch = await listContractWatch(actor);
  const ex = exposure(watch.items, watch.windowDays);
  const eco = await partyEconomics(actor);
  const outlets = await listOutlets(actor);
  return { role: "dealer", asOf: today, sections: [
    { key: "stations", href: "/dashboard/stations", notes: actor.isPic ? [] : ["pic_only"], tiles: [count("stations_managed", stations.stations), count("units", inv.units), count("outlets_operating", outlets.filter((x) => x.status === "operating").length, outlets.length)] },
    { key: "inventory", href: "/dashboard/stations", notes: [], tiles: [count("units", inv.units), count("units_verified", inv.verified, inv.units), count("units_on_hold", inv.on_hold, inv.units), count("units_without_tariff", inv.without_tariff, inv.units)] },
    { key: "availability", href: "/dashboard/stations", notes: ["occupancy_basis"], tiles: [count("available", inv.available, inv.units), count("upcoming", inv.upcoming, inv.units), count("needs_confirmation", inv.needs_confirmation, inv.units), count("not_offered", inv.not_offered, inv.units), percent("physical_occupancy", o.rate, o.eligible), count("covered_units", o.covered, o.eligible)] },
    { key: "interest", href: "/dashboard/pipeline", notes: [], tiles: [count("interest_open", interest.open), count("interest_tenants", interest.tenants), count("awaiting_my_confirmation", interest.pending)] },
    { key: "negotiation", href: "/dashboard/pipeline", notes: [], tiles: [count("offers_open", neg.offers_open), count("offers_agreed", neg.offers_agreed), count("holds_active", neg.holds), count("rounds_running", neg.rounds)] },
    { key: "rental", href: "/dashboard/contracts", notes: ["rent_is_yours", "no_turnover"], tiles: [money("contracted_rent", eco.contractedRentPerYear), money("realized_rent", eco.realizedRent), count("realized_receipts", eco.realizedEvents)] },
    { key: "contracts", href: "/dashboard/contracts", notes: watch.parameter.label === "demo" ? ["demo_parameter"] : [], tiles: [count("contracts_preparing", con.preparing), count("contracts_signed", con.signed), count("contracts_active", con.active), count("expiring_window", ex.inWindow, ex.inForce), count("renewal_pending", ex.pending), count("commercial_issues_open", ex.issues)] },
  ] };
}

/** Corporate Tenant: its brands, where it could go, and what is running. */
export async function tenantDashboard(actor: SessionActor): Promise<RoleDashboard> {
  if (actor.role !== "tenant") throw new Error("tenantDashboard is the tenant's");
  const today = await dbToday(db);
  // An account without a verified membership has no organisation yet: every figure is then zero rows of nobody.
  const org = actor.organizationId ?? "00000000-0000-0000-0000-000000000000";
  const b = await one(
    `SELECT (SELECT count(*) FROM brand WHERE organization_id = $1 AND status = 'active') AS brands,
            (SELECT count(*) FROM business_format f JOIN brand br ON br.id = f.brand_id WHERE br.organization_id = $1 AND f.status = 'active') AS formats,
            (SELECT count(*) FROM brief bf JOIN business_format f ON f.id = bf.format_id JOIN brand br ON br.id = f.brand_id WHERE br.organization_id = $1 AND bf.status = 'confirmed') AS briefs_confirmed,
            (SELECT count(*) FROM brief bf JOIN business_format f ON f.id = bf.format_id JOIN brand br ON br.id = f.brand_id WHERE br.organization_id = $1 AND bf.status = 'draft') AS briefs_draft,
            (SELECT count(*) FROM plan WHERE organization_id = $1 AND status = 'draft') AS plans,
            (SELECT count(*) FROM plan_item pi JOIN plan p ON p.id = pi.plan_id WHERE p.organization_id = $1 AND p.status = 'draft' AND pi.status = 'candidate') AS plan_candidates,
            (SELECT count(*) FROM plan_item pi JOIN plan p ON p.id = pi.plan_id WHERE p.organization_id = $1 AND p.status = 'draft' AND pi.status = 'candidate' AND pi.selected) AS plan_selected,
            (SELECT count(*) FROM simulation WHERE organization_id = $1 AND status = 'active') AS simulations,
            (SELECT count(DISTINCT scenario_kind) FROM simulation WHERE organization_id = $1 AND status = 'active') AS scenario_kinds,
            (SELECT count(*) FROM consent WHERE organization_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())) AS shared,
            (SELECT count(*) FROM proposal WHERE recipient_org = $1 AND status = 'sent') AS proposals,
            (SELECT count(*) FROM proposal_item pi JOIN proposal pr ON pr.id = pi.proposal_id WHERE pr.recipient_org = $1 AND pr.status = 'sent' AND pi.response = 'pending') AS proposal_items_pending,
            (SELECT count(*) FROM invitation i JOIN bid_round r ON r.id = i.round_id WHERE i.organization_id = $1 AND i.state = 'invited' AND r.status = 'open') AS invitations,
            (SELECT count(*) FROM offer WHERE organization_id = $1 AND kind = 'bid' AND status = 'open') AS bids,
            (SELECT count(*) FROM award WHERE organization_id = $1 AND status = 'selected') AS awards_to_accept`, [org]);
  const rec = await one(
    `WITH latest AS (SELECT DISTINCT ON (brief_id) id, stale_at FROM match_run WHERE organization_id = $1 AND mode = 'official' AND status = 'completed' AND requested_role = 'tenant' ORDER BY brief_id, created_at DESC)
     SELECT count(*) AS runs, count(*) FILTER (WHERE stale_at IS NOT NULL) AS stale,
            (SELECT count(*) FROM match_result m WHERE m.run_id IN (SELECT id FROM latest) AND m.eligibility = 'eligible') AS eligible,
            (SELECT count(*) FROM match_result m WHERE m.run_id IN (SELECT id FROM latest) AND m.eligibility = 'conditionally_eligible') AS conditional FROM latest`, [org]);
  const p = await one(
    `SELECT count(*) FILTER (WHERE status = 'qualified') AS qualified, count(*) FILTER (WHERE status = 'proposed') AS proposed, count(*) FILTER (WHERE status = 'negotiating') AS negotiating,
            count(*) FILTER (WHERE status = 'selected') AS selected, count(*) FILTER (WHERE status = 'reserved') AS reserved, count(*) FILTER (WHERE status IN ${OPEN}) AS open FROM opportunity WHERE organization_id = $1`, [org]);
  const outlets = await listOutlets(actor);
  const watch = await listContractWatch(actor);
  const ex = exposure(watch.items, watch.windowDays);
  const eco = await partyEconomics(actor);
  const n = (s: string) => outlets.filter((x) => x.status === s).length;
  return { role: "tenant", asOf: today, sections: [
    { key: "brands", href: "/dashboard/brands", notes: [], tiles: [count("brands_active", b.brands), count("formats_active", b.formats), count("briefs_confirmed", b.briefs_confirmed), count("briefs_draft", b.briefs_draft)] },
    { key: "recommended", href: "/dashboard/matching", notes: rec.runs ? ["latest_run_per_brief"] : ["no_run"], tiles: [count("runs_official", rec.runs), count("results_eligible", rec.eligible), count("results_conditional", rec.conditional), count("runs_stale", rec.stale, rec.runs)] },
    { key: "plans", href: "/dashboard/plans", notes: [], tiles: [count("plans_draft", b.plans), count("plan_candidates", b.plan_candidates), count("plan_selected", b.plan_selected, b.plan_candidates)] },
    { key: "finance", href: "/dashboard/finance", notes: ["finance_private"], tiles: [count("simulations_active", b.simulations), count("scenario_kinds", b.scenario_kinds), count("results_shared", b.shared)] },
    { key: "opportunities", href: "/dashboard/pipeline", notes: [], tiles: [count("stage_qualified", p.qualified), count("stage_proposed", p.proposed), count("stage_negotiating", p.negotiating), count("stage_selected", p.selected), count("stage_reserved", p.reserved)] },
    { key: "proposals", href: "/dashboard/proposals", notes: [], tiles: [count("proposals_received", b.proposals), count("proposal_items_pending", b.proposal_items_pending)] },
    { key: "bidding", href: "/dashboard/bidding", notes: [], tiles: [count("invitations_open", b.invitations), count("bids_submitted", b.bids), count("awards_to_accept", b.awards_to_accept)] },
    { key: "outlets", href: "/dashboard/outlets", notes: ["no_turnover"], tiles: [count("outlets_onboarding", n("onboarding")), count("outlets_operating", n("operating")), count("outlets_paused", n("paused")), count("outlets_closed", n("closed"))] },
    { key: "contracts", href: "/dashboard/contracts", notes: watch.parameter.label === "demo" ? ["demo_parameter"] : [], tiles: [count("contracts_in_force", ex.inForce), money("contracted_rent", eco.contractedRentPerYear), count("expiring_window", ex.inWindow, ex.inForce), count("renewal_pending", ex.pending), count("commercial_issues_open", ex.issues)] },
  ] };
}

/** The dashboard of the reader's role, or null for a role that has none (a technical administrator has no business figures). */
export async function roleDashboard(actor: SessionActor): Promise<RoleDashboard | null> {
  if (actor.role === "manager") return managerDashboard(actor);
  if (actor.role === "officer") return officerDashboard(actor);
  if (actor.role === "dealer") return dealerDashboard(actor);
  if (actor.role === "tenant") return tenantDashboard(actor);
  return null;
}
