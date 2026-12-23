/**
 * Reports of the commercial lifecycle (M6-3 • BI-01, BI-02, BI-06; closes G07 with working definitions).
 *
 * A report reads what the workspace recorded and changes nothing. Each figure comes with its
 * denominator, what was left out of it and the day it is read on. A day before the first record
 * answers "data not available yet": it is never answered with zeros (BR-090).
 *
 * A signed contract, an active contract and an opened outlet are three different facts and are
 * counted apart (BR-085): a signature without an opening is a contract, not an operating outlet.
 */
import { db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type Channel, classifyUnits, historyProblem, median, type Occupancy, OCCUPANCY_BASIS, occupancyOf, ratio, type UnitFact } from "../domain/reports.ts";
import { economicSummary, type EconomicSummary } from "./economics.ts";
import { dbToday } from "./scope.ts";

type Raw = Record<string, unknown>;
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");

/** Refuses a day the records do not reach. The detail carries the first day that can be asked for. */
function checkHistory(field: string, value: string, start: string | null, today: string): void {
  const problem = historyProblem(value, start, today);
  if (problem === "future") throw new AppError("invalid_input", { fieldErrors: { [field]: "validation.date_not_future" } });
  if (problem) throw new AppError("history_unavailable", { detail: start ?? "none", fieldErrors: { [field]: "validation.before_history" } });
}

/** The first day the inventory has a record for: the first unit registered or the first occupancy observed. */
export async function inventoryHistoryStart(): Promise<string | null> {
  const [r] = await db.query<{ d: string | null }>("SELECT to_char(least((SELECT min(created_at)::date FROM unit), (SELECT min(observed_on) FROM occupancy)), 'YYYY-MM-DD') AS d");
  return r?.d ?? null;
}

/** The first day the pipeline has a record for: the first opportunity promoted. */
export async function pipelineHistoryStart(): Promise<string | null> {
  const [r] = await db.query<{ d: string | null }>("SELECT to_char(min(created_at)::date, 'YYYY-MM-DD') AS d FROM opportunity");
  return r?.d ?? null;
}

type FactRow = UnitFact & { cityKey: string | null };
/** Rows of one level of the drill-down. Every city of the country fits; a city with more stations than this is cut and says so. */
const DRILL_LIMIT = 1000;

/**
 * The units that existed on a day, each with what the report needs to know about it. `where` is a
 * condition on unit `u` and station `s`; its parameters start at $2.
 */
export async function unitFacts(asOf: string, where = "TRUE", params: unknown[] = []): Promise<FactRow[]> {
  const rows = await db.query<Raw>(
    `SELECT u.id, u.station_id, s.city_key, u.reconciliation_hold AS on_hold,
            (u.verification = 'verified' AND (u.verified_at IS NULL OR u.verified_at::date <= $1::date)) AS verified,
            coalesce((SELECT array_agg(uc.cell_id::text) FROM unit_cell uc WHERE uc.unit_id = u.id AND (uc.valid_to IS NULL OR uc.valid_to > $1::date)), '{}') AS cells,
            coalesce((SELECT o.state FROM occupancy o WHERE o.unit_id = u.id AND o.observed_on <= $1::date ORDER BY o.observed_on DESC, o.recorded_at DESC LIMIT 1), 'unknown') AS occupancy,
            EXISTS (SELECT 1 FROM allocation a WHERE a.unit_id = u.id AND a.kind = 'contract' AND a.span @> $1::date AND (a.active OR a.released_at::date > $1::date)) AS covered
     FROM unit u JOIN station s ON s.id = u.station_id
     WHERE u.lifecycle = 'active' AND (u.created_at::date <= $1::date OR EXISTS (SELECT 1 FROM occupancy o WHERE o.unit_id = u.id AND o.observed_on <= $1::date)) AND ${where}`, [asOf, ...params]);
  return rows.map((r) => ({
    id: r.id as string, stationId: r.station_id as string, cityKey: (r.city_key as string) ?? null, onHold: r.on_hold as boolean, verified: r.verified as boolean,
    cells: (r.cells as string[]) ?? [], occupancy: r.occupancy as UnitFact["occupancy"], covered: r.covered as boolean,
  }));
}

export type ScopeRow = { key: string; name: string; stations: number; units: number } & Pick<Occupancy, "eligible" | "occupied" | "unknown" | "covered" | "rate" | "coverageRate"> & { excluded: number };
export type PortfolioReport = {
  /** The reference day every figure below is read on. */
  asOf: string; historyStart: string;
  region: { key: string; name: string } | null;
  stations: number; units: number;
  occupancy: Occupancy;
  /** The sentence the occupancy figure is read with. */
  basis: string;
  /** What a report for a past day could not reconstruct: these facts are read as they stand today. */
  readAsOfToday: ("hold" | "lifecycle")[];
  /** Three different facts (BR-085). `signedNotOpened`: in force, no opening recorded on or before the day. */
  contracts: { inForce: number; active: number; signedNotOpened: number; annualRent: number };
  outlets: { operating: number; paused: number; closed: number; onboarding: number };
  /** The four kinds of value on the day, side by side (business rule 21). */
  economics: EconomicSummary;
  /** One level down: cities for the whole portfolio, stations inside a city. */
  drill: { by: "city" | "station"; rows: ScopeRow[]; truncated: boolean };
};

const filterSchema = z.object({ asOf: day.optional(), region: z.string().trim().min(1).max(80).optional() });

/**
 * The portfolio on a reference day (GET /reports/portfolio). Occupancy is occupied units over
 * verified eligible units; units on hold, unverified units and combined units whose parts are
 * counted are shown outside the denominator.
 */
export async function portfolioReport(actor: SessionActor, input: { asOf?: string; region?: string } = {}, ctx: RequestContext = {}): Promise<PortfolioReport> {
  await authorize(db, actor, "report.read", {}, ctx, { type: "report" });
  const v = parse(filterSchema, { asOf: input.asOf || undefined, region: input.region || undefined });
  const today = await dbToday(db);
  const asOf = v.asOf ?? today;
  const start = await inventoryHistoryStart();
  checkHistory("asOf", asOf, start, today);
  let region: PortfolioReport["region"] = null;
  if (v.region) {
    const [c] = await db.query<{ key: string; name: string }>("SELECT key, name FROM city WHERE key = $1", [v.region]);
    if (!c) throw new AppError("invalid_input", { fieldErrors: { region: "validation.invalid" } });
    region = c;
  }
  const facts = await unitFacts(asOf, region ? "s.city_key = $2" : "TRUE", region ? [region.key] : []);
  const classes = classifyUnits(facts);
  const occupancy = occupancyOf(facts, classes);
  const by: "city" | "station" = region ? "station" : "city";
  const groups = new Map<string, FactRow[]>();
  for (const f of facts) {
    const key = by === "city" ? f.cityKey ?? "" : f.stationId;
    // Appends in place: copying the list for every unit was quadratic in the size of a city (M6.5).
    const list = groups.get(key);
    if (list) list.push(f); else groups.set(key, [f]);
  }
  const names = by === "city"
    ? new Map((await db.query<{ key: string; name: string }>("SELECT key, name FROM city")).map((c) => [c.key, c.name]))
    : new Map((await db.query<{ id: string; name: string }>("SELECT id, 'SPBU ' || number || ' • ' || name AS name FROM station WHERE city_key = $1", [region!.key])).map((s) => [s.id, s.name]));
  const all = [...groups.entries()].map(([key, list]): ScopeRow => {
    const o = occupancyOf(list, classes);
    return { key, name: names.get(key) ?? "", stations: new Set(list.map((f) => f.stationId)).size, units: list.length, eligible: o.eligible, occupied: o.occupied, unknown: o.unknown, covered: o.covered, rate: o.rate, coverageRate: o.coverageRate, excluded: o.excluded.total };
  }).sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
  const cityParams = region ? [asOf, region.key] : [asOf];
  const city = region ? "AND s.city_key = $2" : "";
  // In force on the day: signed on or before it, the period covers it, not ended before it.
  const [c] = await db.query<Raw>(
    `SELECT count(*)::int AS in_force, count(*) FILTER (WHERE c.activated_at IS NOT NULL AND c.activated_at::date <= $1::date)::int AS active, coalesce(sum(c.annual_rent), 0) AS rent,
            count(*) FILTER (WHERE NOT EXISTS (
              WITH RECURSIVE up AS (SELECT c.id, c.predecessor_id UNION ALL SELECT p.id, p.predecessor_id FROM contract p JOIN up ON p.id = up.predecessor_id)
              SELECT 1 FROM up JOIN opening op ON op.contract_id = up.id WHERE op.opened_on <= $1::date))::int AS not_opened
     FROM contract c JOIN station s ON s.id = c.station_id
     WHERE c.signed_on IS NOT NULL AND c.signed_on <= $1::date AND c.period_from <= $1::date AND c.period_to > $1::date AND c.status IN ('signed', 'active', 'expired', 'terminated') AND (c.ended_on IS NULL OR c.ended_on > $1::date) ${city}`, cityParams);
  // The state of an outlet on the day, from its opening and its observations up to then.
  const outlets = await db.query<{ state: string; n: number }>(
    `SELECT state, count(*)::int AS n FROM (
       SELECT CASE WHEN op.opened_on IS NULL OR op.opened_on > $1::date THEN 'onboarding'
                   ELSE coalesce((SELECT CASE ob.status WHEN 'not_open' THEN 'onboarding' ELSE ob.status END FROM outlet_observation ob WHERE ob.outlet_id = o.id AND ob.observed_on <= $1::date ORDER BY ob.observed_on DESC, ob.recorded_at DESC LIMIT 1), 'operating') END AS state
       FROM outlet o JOIN station s ON s.id = o.station_id LEFT JOIN opening op ON op.outlet_id = o.id WHERE o.created_at::date <= $1::date ${city}) x GROUP BY state`, cityParams);
  const count = (k: string) => outlets.find((x) => x.state === k)?.n ?? 0;
  return {
    asOf, historyStart: start!, region, stations: new Set(facts.map((f) => f.stationId)).size, units: facts.length, occupancy, basis: OCCUPANCY_BASIS,
    readAsOfToday: asOf < today ? ["hold", "lifecycle"] : [],
    contracts: { inForce: c.in_force as number, active: c.active as number, signedNotOpened: c.not_opened as number, annualRent: Number(c.rent) },
    outlets: { operating: count("operating"), paused: count("paused"), closed: count("closed"), onboarding: count("onboarding") },
    economics: await economicSummary(actor, { asOf, city: region?.key }, ctx),
    drill: { by, rows: all.slice(0, DRILL_LIMIT), truncated: all.length > DRILL_LIMIT },
  };
}

export type PipelineReport = {
  /** The cohort: opportunities promoted from `start` to `end`, both days included. What became of them is read as of today. */
  start: string; end: string; asOf: string; historyStart: string;
  /** True when `start` lies before the first record: the cohort begins at `historyStart`. */
  partial: boolean;
  created: number; open: number; lost: number; cancelled: number;
  /** Reached a proposal sent through the platform. */
  proposed: number;
  /** Selected: terms agreed or a round awarded (selected, reserved or won). */
  selected: number;
  /** Won: the contract is signed. */
  won: number;
  /** The contract was made active. */
  activated: number;
  /** An opening is on record: the outlet operates. Never inferred from a signature. */
  opened: number;
  signedNotOpened: number;
  /** Opened outlets of the cohort by classification. `unclassified`: nobody has decided yet; it is reported with `unknown`. */
  attribution: Record<Channel, number> & { unclassified: number };
  /** Opened outlets without a supported classification: unknown or not decided. */
  unknown: number;
  /**
   * Conversion: opened outlets per selected opportunity that is old enough to have opened.
   * `matureSelected` is the denominator; opportunities selected less than `observationDays` ago wait outside it.
   */
  conversion: { matureSelected: number; opened: number; rate: number | null; waiting: number; observationDays: number; parameter: { ref: string; label: "demo" | "approved" } };
  /** Time to offer: days from a brief confirmed in the window to the first proposal sent for it. Briefs never offered are counted, not dropped. */
  timeToOffer: { briefs: number; offered: number; notOffered: number; medianDays: number | null };
  /** Qualified tenant interest: opportunities promoted, the tenants behind them and how often interest was recorded. */
  interest: { opportunities: number; tenants: number; brands: number; recorded: number };
};

const windowSchema = z.object({ start: day.optional(), end: day.optional() });

/** The pipeline of a cohort (GET /reports/pipeline). Without a window: everything since the first record. */
export async function pipelineReport(actor: SessionActor, input: { start?: string; end?: string } = {}, ctx: RequestContext = {}): Promise<PipelineReport> {
  await authorize(db, actor, "report.read", {}, ctx, { type: "report" });
  const v = parse(windowSchema, { start: input.start || undefined, end: input.end || undefined });
  const today = await dbToday(db);
  const history = await pipelineHistoryStart();
  const end = v.end ?? today;
  if (v.start && v.start > end) throw new AppError("invalid_input", { fieldErrors: { end: "validation.requirement_range" } });
  checkHistory("end", end, history, today);
  const partial = !!v.start && v.start < history!;
  const start = !v.start || partial ? history! : v.start;
  const p = await activeParameter("monitoring");
  const [r] = await db.query<Raw>(
    `WITH cohort AS (
       SELECT o.id, o.status, o.organization_id, o.brand_id, o.interest_count,
              EXISTS (SELECT 1 FROM proposal_item pi JOIN proposal pr ON pr.id = pi.proposal_id WHERE pi.opportunity_id = o.id AND pr.sent_at IS NOT NULL) AS proposed,
              (SELECT min(e.at) FROM opportunity_event e WHERE e.opportunity_id = o.id AND e.to_state = 'selected') AS selected_at,
              c.id AS contract_id, c.signed_on, c.activated_at, op.id AS opening_id,
              (SELECT a.channel FROM attribution a WHERE a.opening_id = op.id AND a.status = 'current') AS channel
       FROM opportunity o
       LEFT JOIN contract c ON c.opportunity_id = o.id AND c.predecessor_id IS NULL AND c.signed_on IS NOT NULL
       LEFT JOIN opening op ON op.contract_id = c.id
       WHERE o.created_at::date BETWEEN $1::date AND $2::date)
     SELECT count(*)::int AS created, count(*) FILTER (WHERE status IN ('qualified', 'proposed', 'negotiating', 'selected', 'reserved'))::int AS open,
            count(*) FILTER (WHERE status = 'lost')::int AS lost, count(*) FILTER (WHERE status = 'cancelled')::int AS cancelled,
            count(*) FILTER (WHERE proposed)::int AS proposed, count(*) FILTER (WHERE status IN ('selected', 'reserved', 'won') OR selected_at IS NOT NULL)::int AS selected,
            count(*) FILTER (WHERE contract_id IS NOT NULL)::int AS won, count(*) FILTER (WHERE activated_at IS NOT NULL)::int AS activated,
            count(*) FILTER (WHERE opening_id IS NOT NULL)::int AS opened, count(*) FILTER (WHERE contract_id IS NOT NULL AND opening_id IS NULL)::int AS not_opened,
            count(*) FILTER (WHERE opening_id IS NOT NULL AND channel = 'generated')::int AS generated, count(*) FILTER (WHERE opening_id IS NOT NULL AND channel = 'assisted')::int AS assisted,
            count(*) FILTER (WHERE opening_id IS NOT NULL AND channel = 'organic')::int AS organic, count(*) FILTER (WHERE opening_id IS NOT NULL AND channel = 'unknown')::int AS unknown,
            count(*) FILTER (WHERE opening_id IS NOT NULL AND channel IS NULL)::int AS unclassified,
            count(*) FILTER (WHERE selected_at IS NOT NULL AND selected_at::date <= current_date - $3::int)::int AS mature,
            count(*) FILTER (WHERE selected_at IS NOT NULL AND selected_at::date <= current_date - $3::int AND opening_id IS NOT NULL)::int AS mature_opened,
            count(*) FILTER (WHERE selected_at IS NOT NULL AND selected_at::date > current_date - $3::int)::int AS waiting,
            count(DISTINCT organization_id)::int AS tenants, count(DISTINCT brand_id)::int AS brands, coalesce(sum(interest_count), 0)::int AS recorded
     FROM cohort`, [start, end, p.params.conversionObservationDays]);
  // Time to offer, in whole and tenth days, per brief confirmed in the window.
  const briefs = await db.query<{ days: number | null }>(
    `SELECT (SELECT round((extract(epoch FROM min(pr.sent_at) - b.confirmed_at) / 86400)::numeric, 1)::float8
               FROM opportunity o JOIN proposal_item pi ON pi.opportunity_id = o.id JOIN proposal pr ON pr.id = pi.proposal_id
              WHERE o.brief_id = b.id AND pr.sent_at IS NOT NULL AND pr.sent_at >= b.confirmed_at) AS days
     FROM brief b WHERE b.confirmed_at IS NOT NULL AND b.confirmed_at::date BETWEEN $1::date AND $2::date`, [start, end]);
  const offered = briefs.filter((b) => b.days !== null).map((b) => Number(b.days));
  const n = (k: string) => r[k] as number;
  return {
    start, end, asOf: today, historyStart: history!, partial,
    created: n("created"), open: n("open"), lost: n("lost"), cancelled: n("cancelled"), proposed: n("proposed"), selected: n("selected"), won: n("won"), activated: n("activated"), opened: n("opened"), signedNotOpened: n("not_opened"),
    attribution: { generated: n("generated"), assisted: n("assisted"), organic: n("organic"), unknown: n("unknown"), unclassified: n("unclassified") }, unknown: n("unknown") + n("unclassified"),
    conversion: { matureSelected: n("mature"), opened: n("mature_opened"), rate: ratio(n("mature_opened"), n("mature")), waiting: n("waiting"), observationDays: p.params.conversionObservationDays, parameter: { ref: p.ref, label: p.label } },
    timeToOffer: { briefs: briefs.length, offered: offered.length, notOffered: briefs.length - offered.length, medianDays: median(offered) },
    interest: { opportunities: n("created"), tenants: n("tenants"), brands: n("brands"), recorded: n("recorded") },
  };
}
