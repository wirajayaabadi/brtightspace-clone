/**
 * Expansion planning (EXP-01 .. EXP-03): a plan of one brand, its candidate locations, the
 * alternatives that exclude each other, and scenarios that can be compared.
 *
 * A plan belongs to one brand and its items never touch another plan. A candidate is a unit with
 * a business format; it comes from a matching result, from the tenant's shortlist or by hand.
 * Totals count only candidates that can run together: a combined unit and one of its parts, or two
 * formats on one unit, enter once (BR-060, BR-062). Adding a candidate creates no opportunity and
 * no commitment: that needs a separate, recorded action in the pipeline (business rule 23, M4).
 *
 * A plan has one keeper. A tenant's plan may hold its own budget assumption and is readable by its
 * organisation only. A plan an Officer prepares for a partner is NFR's working plan: NFR reads it,
 * the tenant does not, and it holds results of NFR-side runs only.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter, activeParameters, overlapShare } from "../../intelligence/index.ts";
import { catalog, type Lahan, type Spbu } from "../../inventory/index.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type Conflict, conflictsOf, executableSet, type FeeScenario, type PartialSum, partialSum, type ScenarioDiff, scenarioDiff, scenarioTotals, type ScenarioTotals, yearsOf } from "../domain/portfolio.ts";

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
type Raw = Record<string, unknown>;
export const PLAN_ITEM_LIMIT = 200;

type PlanScope = { id: string; organizationId: string; organizationName: string; keptByNfr: boolean; brandId: string; brandName: string; category: string; synthetic: boolean; name: string; region: string; from: string; to: string; status: string; selectedScenario: string | null; version: number };

async function planScope(q: Db, planId: string, lock = false): Promise<PlanScope> {
  const [r] = await q.query<Raw>(
    `SELECT p.*, to_char(p.period_from, 'YYYY-MM-DD') AS d_from, to_char(p.period_to, 'YYYY-MM-DD') AS d_to, b.name AS brand_name, b.category, b.is_synthetic, o.name AS organization_name, o.lifecycle
     FROM plan p JOIN brand b ON b.id = p.brand_id JOIN organization o ON o.id = p.organization_id WHERE p.id = $1 ${lock ? "FOR UPDATE OF p" : ""}`, [planId]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, organizationId: r.organization_id as string, organizationName: r.organization_name as string, keptByNfr: r.kept_by === "nfr", brandId: r.brand_id as string, brandName: r.brand_name as string,
    category: r.category as string, synthetic: r.is_synthetic as boolean, name: r.name as string, region: r.region as string, from: r.d_from as string, to: r.d_to as string, status: r.status as string,
    selectedScenario: (r.selected_scenario_id as string) ?? null, version: r.row_version as number };
}

/** NFR's working plan does not exist for a tenant, also when it is about the tenant's own brand. */
function hideFromTenant(actor: SessionActor, s: { keptByNfr: boolean }): void {
  if (actor.role === "tenant" && s.keptByNfr) throw new AppError("not_found");
}

/** A reader outside the plan's organisation is told "not found": the identifier reveals nothing. */
async function authorizePlan(q: Db, actor: SessionActor, action: "plan.read" | "plan.manage", s: { id?: string; organizationId: string; keptByNfr: boolean }, ctx: RequestContext): Promise<void> {
  try {
    await authorize(q, actor, action, { organizationId: s.organizationId, keptByNfr: s.keptByNfr }, ctx, { type: "plan", id: s.id ?? null });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && action === "plan.read") throw new AppError("not_found");
    throw e;
  }
}

const planSchema = z.object({
  brand: uuid.optional(),
  name: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  region: z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(120, "validation.too_long"),
  periodFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date").optional().or(z.literal("")),
  periodTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date").optional().or(z.literal("")),
});

/**
 * Creates an expansion plan for one brand. The contract carries only name and region: the brand is
 * taken from `brand`, or is the organisation's only active brand. The period defaults to the next
 * twelve months and is what "the same period" means when alternatives are compared.
 */
export async function createPlan(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const v = parse(planSchema, input);
  return transaction(async (tx) => {
    let brandId = v.brand ?? null;
    if (!brandId) {
      if (actor.role !== "tenant" || !actor.organizationId) throw new AppError("invalid_input", { fieldErrors: { brand: "validation.required" } });
      const own = await tx.query<{ id: string }>("SELECT id FROM brand WHERE organization_id = $1 AND status = 'active' ORDER BY created_at", [actor.organizationId]);
      if (own.length !== 1) throw new AppError("invalid_input", { fieldErrors: { brand: "validation.required" } });
      brandId = own[0].id;
    }
    const [b] = await tx.query<{ id: string; organization_id: string; lifecycle: string; status: string }>("SELECT b.id, b.organization_id, o.lifecycle, b.status FROM brand b JOIN organization o ON o.id = b.organization_id WHERE b.id = $1", [brandId]);
    if (!b) throw new AppError("not_found");
    // The keeper follows from who creates the plan and never changes afterwards.
    const keptByNfr = actor.role !== "tenant";
    await authorize(tx, actor, "plan.manage", { organizationId: b.organization_id, keptByNfr }, ctx, { type: "brand", id: b.id });
    if (b.status !== "active") throw new AppError("plan_state", { detail: "brand_archived" });
    const from = v.periodFrom || new Date().toISOString().slice(0, 10);
    const end = new Date(`${from}T00:00:00Z`); end.setUTCFullYear(end.getUTCFullYear() + 1);
    const to = v.periodTo || end.toISOString().slice(0, 10);
    if (to <= from) throw new AppError("invalid_input", { fieldErrors: { periodTo: "validation.requirement_range" } });
    const [row] = await tx.query<{ id: string }>("INSERT INTO plan (organization_id, brand_id, name, region, period_from, period_to, created_by, kept_by) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8) RETURNING id",
      [b.organization_id, b.id, v.name, v.region, from, to, actor.accountId, keptByNfr ? "nfr" : "tenant"]);
    await recordAudit(tx, { action: "plan.create", objectType: "plan", objectId: row.id, actor: who(actor), organizationId: b.organization_id, outcome: "success", requestId: ctx.requestId, metadata: { brandId: b.id, keptBy: keptByNfr ? "nfr" : "tenant" } });
    return row;
  });
}

export type PlanSummary = { id: string; name: string; region: string; brand: { id: string; name: string }; organization: { id: string; name: string }; from: string; to: string; status: string; items: number; scenarios: number; updatedAt: Date };

/** Plans the reader may open: the tenant's own, or, for NFR, the working plans NFR keeps. */
export async function listPlans(actor: SessionActor, ctx: RequestContext = {}): Promise<PlanSummary[]> {
  const nfr = actor.role === "officer" || actor.role === "manager";
  if (!nfr) await authorize(db, actor, "plan.read", { organizationId: actor.organizationId }, ctx, { type: "plan" });
  const rows = await db.query<Raw>(
    `SELECT p.id, p.name, p.region, p.status, p.updated_at, to_char(p.period_from, 'YYYY-MM-DD') AS d_from, to_char(p.period_to, 'YYYY-MM-DD') AS d_to, b.id AS brand_id, b.name AS brand_name, o.id AS organization_id, o.name AS organization_name,
            (SELECT count(*)::int FROM plan_item i WHERE i.plan_id = p.id AND i.status = 'candidate') AS items, (SELECT count(*)::int FROM plan_scenario s WHERE s.plan_id = p.id) AS scenarios
     FROM plan p JOIN brand b ON b.id = p.brand_id JOIN organization o ON o.id = p.organization_id
     WHERE ${nfr ? "p.kept_by = 'nfr'" : "p.organization_id = $1 AND p.kept_by = 'tenant'"} ORDER BY p.updated_at DESC LIMIT 100`, nfr ? [] : [actor.organizationId]);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, region: r.region as string, brand: { id: r.brand_id as string, name: r.brand_name as string }, organization: { id: r.organization_id as string, name: r.organization_name as string },
    from: r.d_from as string, to: r.d_to as string, status: r.status as string, items: r.items as number, scenarios: r.scenarios as number, updatedAt: r.updated_at as Date }));
}

// ------------------------------------------------------------------ items

export type PlanItem = {
  id: string; origin: "shortlist" | "matching" | "manual"; selected: boolean; selectionReason: string | null; addedAt: Date;
  format: { id: string; name: string };
  unit: { uuid: string; key: string | null; code: string; name: string | null; sizeM2: number | null; label: string | null; synthetic: boolean; underReview: boolean; current: boolean };
  station: { uuid: string; key: string | null; number: string; name: string; city: string; cityKey: string | null; lat: number | null; lng: number | null };
  /** Published tariff per year. Null when unknown or on request: never treated as zero. */
  annualRent: number | null; rentFinal: boolean | null;
  result: { id: string; eligibility: string; score: number | null; rank: number | null; runId: string; stale: boolean } | null;
  cells: string[];
};
export type PlanConflict = Conflict & { kind: "exclusive" };
export type MarketOverlap = { a: string; b: string; distanceM: number; share: number };
/** `annualRent` sums the counted candidates only: an alternative that shares floor with a counted one adds nothing here either. */
export type PlanGroup = { cityKey: string | null; city: string; items: string[]; counted: number; stations: number; annualRent: PartialSum };
export type PlanScenario = { id: string; name: string; assumptions: { maxAnnualRent: number | null; cities: string[] | null }; members: string[]; unknownRent: string[]; totals: PlanTotals; createdAt: Date; selected: boolean };
export type PlanTotals = {
  counted: string[]; excluded: { id: string; because: string }[];
  /** What the tenant would pay per year for the counted candidates, with the number of candidates whose tariff is unknown. */
  annualRent: PartialSum; periodRent: PartialSum; stations: number; cities: number;
};
export type PlanView = {
  plan: { id: string; name: string; region: string; from: string; to: string; status: string; version: number; brand: { id: string; name: string; category: string }; organization: { id: string; name: string } };
  items: PlanItem[]; conflicts: PlanConflict[]; overlaps: MarketOverlap[]; alternatives: { station: string; items: string[] }[]; groups: PlanGroup[];
  totals: PlanTotals;
  /** Simulated contribution per fee scenario. Shown to NFR only; the fee is unknown and every line is a labelled simulation. */
  feeSimulations: (ScenarioTotals & { label: string; parameters: string; parametersLabel: string })[] | null;
  scenarios: PlanScenario[]; diff: (ScenarioDiff & { base: string; revised: string }) | null;
  radius: number; can: { manage: boolean };
};

async function itemsOf(q: Db, planId: string): Promise<PlanItem[]> {
  const rows = await q.query<Raw>(
    `SELECT i.*, f.name AS format_name, u.space_code, u.label AS unit_label, u.size_m2::float8 AS size_m2, u.station_id, u.is_synthetic, u.reconciliation_hold,
            s.number, s.name AS station_name, s.city, s.city_key, s.latitude::float8 AS latitude, s.longitude::float8 AS longitude, s.coordinate_state,
            (SELECT array_agg(c.cell_id::text ORDER BY c.cell_id) FROM unit_cell c WHERE c.unit_id = u.id AND c.valid_to IS NULL) AS cells,
            x.eligibility, x.score, x.rank, x.run_id, m.stale_reason, r.status AS brief_status
     FROM plan_item i JOIN business_format f ON f.id = i.format_id JOIN unit u ON u.id = i.unit_id JOIN station s ON s.id = u.station_id
     LEFT JOIN match_result x ON x.id = i.result_id LEFT JOIN match_run m ON m.id = x.run_id LEFT JOIN brief r ON r.id = m.brief_id
     WHERE i.plan_id = $1 AND i.status = 'candidate' ORDER BY i.added_at, i.id`, [planId]);
  const c = await catalog();
  const byUuid = new Map<string, Lahan>(c.lahan.map((l) => [l.uuid, l]));
  const stationKey = new Map<string, Spbu>(c.spbu.map((s) => [s.uuid, s]));
  return rows.map((r) => {
    const unit = byUuid.get(r.unit_id as string);
    const ok = r.coordinate_state === "ok";
    return {
      id: r.id as string, origin: r.origin as PlanItem["origin"], selected: r.selected as boolean, selectionReason: (r.selection_reason as string) ?? null, addedAt: r.added_at as Date,
      format: { id: r.format_id as string, name: r.format_name as string },
      unit: { uuid: r.unit_id as string, key: unit?.id ?? null, code: r.space_code as string, name: (r.unit_label as string) ?? null, sizeM2: (r.size_m2 as number) ?? null, label: unit?.label ?? null, synthetic: r.is_synthetic as boolean,
        underReview: r.reconciliation_hold as boolean, current: !!unit },
      station: { uuid: r.station_id as string, key: stationKey.get(r.station_id as string)?.id ?? null, number: r.number as string, name: r.station_name as string, city: (r.city as string) ?? "", cityKey: (r.city_key as string) ?? null,
        lat: ok ? (r.latitude as number) : null, lng: ok ? (r.longitude as number) : null },
      annualRent: unit?.tarif?.annualAmount ?? null, rentFinal: unit?.tarif ? unit.tarif.final : null,
      result: r.result_id && r.eligibility ? { id: r.result_id as string, eligibility: r.eligibility as string, score: (r.score as number) ?? null, rank: (r.rank as number) ?? null, runId: r.run_id as string,
        stale: !!r.stale_reason || r.brief_status !== "confirmed" } : null,
      cells: (r.cells as string[]) ?? [],
    };
  });
}

const candidateOf = (i: PlanItem, period: { from: string; to: string }) => ({ id: i.id, unitId: i.unit.uuid, cells: i.cells, period, selected: i.selected, annualRent: i.annualRent });

function totalsOf(items: PlanItem[], period: { from: string; to: string }): PlanTotals {
  // Preference inside a set of alternatives: the planner's own choice first, then the better matching score.
  const { counted, excluded } = executableSet(items.map((i) => ({ ...candidateOf(i, period), value: i.result?.score ?? null })));
  const ids = new Set(counted.map((c) => c.id));
  const kept = items.filter((i) => ids.has(i.id));
  const years = yearsOf(period);
  return {
    counted: counted.map((c) => c.id).sort(), excluded: excluded.map((e) => ({ id: e.item.id, because: e.because })).sort((a, b) => a.id.localeCompare(b.id)),
    annualRent: partialSum(kept.map((i) => i.annualRent)), periodRent: partialSum(kept.map((i) => (i.annualRent === null ? null : i.annualRent * years))),
    stations: new Set(kept.map((i) => i.station.uuid)).size, cities: new Set(kept.map((i) => i.station.cityKey ?? i.station.city)).size,
  };
}

async function build(q: Db, actor: SessionActor, s: PlanScope): Promise<PlanView> {
  const items = await itemsOf(q, s.id);
  const period = { from: s.from, to: s.to };
  const params = await activeParameters(q);
  const radius = params.geo.params.analysisRadius;
  const conflicts = conflictsOf(items.map((i) => candidateOf(i, period))).map((c) => ({ ...c, kind: "exclusive" as const }));
  // Market overlap between two candidate stations: an indication for the planner, not an exclusion.
  const overlaps: MarketOverlap[] = [];
  const stations = [...new Map(items.filter((i) => i.station.lat !== null && i.station.lng !== null).map((i) => [i.station.uuid, i])).values()];
  for (let a = 0; a < stations.length; a++) for (let b = a + 1; b < stations.length; b++) {
    const x = stations[a].station, y = stations[b].station;
    if (Math.abs((x.lat as number) - (y.lat as number)) > 0.1 || Math.abs((x.lng as number) - (y.lng as number)) > 0.1) continue;
    const o = overlapShare({ lat: x.lat as number, lng: x.lng as number }, { lat: y.lat as number, lng: y.lng as number }, radius);
    if (o.share > 0) overlaps.push({ a: x.uuid, b: y.uuid, distanceM: o.distanceM, share: o.share });
  }
  const perStation = new Map<string, string[]>();
  for (const i of items) perStation.set(i.station.uuid, [...(perStation.get(i.station.uuid) ?? []), i.id]);
  const totals = totalsOf(items, period);
  const countedIds = new Set(totals.counted);
  const groups = new Map<string, PlanGroup & { rents: (number | null)[]; stationSet: Set<string> }>();
  for (const i of items) {
    const k = i.station.cityKey ?? i.station.city;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { cityKey: i.station.cityKey, city: i.station.city, items: [], counted: 0, stations: 0, annualRent: { known: 0, unknown: 0 }, rents: [], stationSet: new Set() }));
    g.items.push(i.id); g.stationSet.add(i.station.uuid);
    if (countedIds.has(i.id)) { g.counted += 1; g.rents.push(i.annualRent); }
  }
  const nfr = actor.role === "officer" || actor.role === "manager";
  let feeSimulations: PlanView["feeSimulations"] = null;
  if (nfr) {
    const fees = await activeParameter("fee_scenarios", q);
    feeSimulations = fees.params.scenarios.map((f) => ({ ...scenarioTotals(f as FeeScenario, items.map((i) => candidateOf(i, period))), label: f.label, parameters: fees.ref, parametersLabel: fees.label }));
  }
  const scenarioRows = await q.query<Raw>("SELECT * FROM plan_scenario WHERE plan_id = $1 ORDER BY created_at, id", [s.id]);
  const scenarios: PlanScenario[] = scenarioRows.map((r) => {
    const m = r.members as { members: string[]; unknownRent: string[] };
    return { id: r.id as string, name: r.name as string, assumptions: r.assumptions as PlanScenario["assumptions"], members: m.members ?? [], unknownRent: m.unknownRent ?? [], totals: r.totals as PlanTotals, createdAt: r.created_at as Date, selected: r.id === s.selectedScenario };
  });
  // The difference shown is between the two most recent scenarios: what entered and what left when the assumption changed.
  const diff = scenarios.length >= 2 ? { ...scenarioDiff(scenarios[scenarios.length - 2].members, scenarios[scenarios.length - 1].members), base: scenarios[scenarios.length - 2].id, revised: scenarios[scenarios.length - 1].id } : null;
  const manage = s.status === "draft" && ((actor.role === "tenant" && actor.organizationId === s.organizationId && actor.isPic && !s.keptByNfr) || (actor.role === "officer" && s.keptByNfr));
  return {
    plan: { id: s.id, name: s.name, region: s.region, from: s.from, to: s.to, status: s.status, version: s.version, brand: { id: s.brandId, name: s.brandName, category: s.category }, organization: { id: s.organizationId, name: s.organizationName } },
    items, conflicts, overlaps, alternatives: [...perStation].filter(([, ids]) => ids.length > 1).map(([station, ids]) => ({ station, items: ids })),
    groups: [...groups.values()].map((g) => ({ cityKey: g.cityKey, city: g.city, items: g.items, counted: g.counted, stations: g.stationSet.size, annualRent: partialSum(g.rents) })).sort((a, b) => b.items.length - a.items.length || a.city.localeCompare(b.city)),
    totals, feeSimulations, scenarios, diff, radius, can: { manage },
  };
}

export async function getPlan(actor: SessionActor, planId: unknown, ctx: RequestContext = {}): Promise<PlanView> {
  const s = await planScope(db, parse(uuid, planId));
  await authorizePlan(db, actor, "plan.read", s, ctx);
  return build(db, actor, s);
}

const itemsSchema = z.object({
  /** Matching results to bring in. */
  results: z.array(uuid).max(100, "validation.invalid").optional(),
  /** Units chosen from the shortlist or by hand, each with the business format it is planned for. */
  units: z.array(z.object({ unit: z.string().min(8).max(64), format: uuid })).max(100, "validation.invalid").optional(),
});

/**
 * Adds candidates to a plan (EXP-01) and answers with the plan and the pairs that exclude each
 * other (EXP-02). A matching result must belong to a tenant-side run of the plan's own brand:
 * a candidate cannot be carried into the plan of another brand.
 */
export async function addPlanItems(actor: SessionActor, planId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ added: number; plan: PlanView }> {
  const id = parse(uuid, planId);
  const v = parse(itemsSchema, input);
  if ((v.results?.length ?? 0) + (v.units?.length ?? 0) === 0) throw new AppError("invalid_input", { fieldErrors: { results: "validation.required" } });
  const added = await transaction(async (tx) => {
    const s = await planScope(tx, id, true);
    hideFromTenant(actor, s);
    await authorize(tx, actor, "plan.manage", { organizationId: s.organizationId, keptByNfr: s.keptByNfr }, ctx, { type: "plan", id });
    if (s.status !== "draft") throw new AppError("plan_state", { detail: s.status });
    const rows: { unit: string; format: string; result: string | null; origin: PlanItem["origin"] }[] = [];
    if (v.results?.length) {
      const found = await tx.query<{ id: string; unit_id: string; format_id: string; brand_id: string; requested_role: string | null }>(
        "SELECT x.id, x.unit_id, m.format_id, m.brand_id, m.requested_role FROM match_result x JOIN match_run m ON m.id = x.run_id WHERE x.id = ANY($1::uuid[])", [[...new Set(v.results)]]);
      const nfr = actor.role === "officer" || actor.role === "manager";
      for (const ref of new Set(v.results)) {
        const r = found.find((x) => x.id === ref);
        // Unknown result, result of another brand, or a run of the other side: all answered alike.
        if (!r || r.brand_id !== s.brandId || (r.requested_role === "officer" || r.requested_role === "manager") !== nfr) throw new AppError("invalid_input", { fieldErrors: { results: "validation.plan_result" } });
        rows.push({ unit: r.unit_id, format: r.format_id, result: r.id, origin: "matching" });
      }
    }
    if (v.units?.length) {
      const c = await catalog();
      const formats = new Set((await tx.query<{ id: string }>("SELECT id FROM business_format WHERE brand_id = $1 AND status = 'active'", [s.brandId])).map((f) => f.id));
      const shortlisted = new Set((await tx.query<{ unit_id: string }>("SELECT unit_id FROM shortlist_item WHERE account_id = $1", [actor.accountId])).map((r) => r.unit_id));
      const byUuid = new Map(c.lahan.map((l) => [l.uuid, l]));
      for (const u of v.units) {
        const unit = c.lahanById.get(u.unit) ?? byUuid.get(u.unit);
        if (!unit || (unit.simulasi && !s.synthetic)) throw new AppError("invalid_input", { fieldErrors: { units: "validation.plan_unit" } });
        if (!formats.has(u.format)) throw new AppError("invalid_input", { fieldErrors: { units: "validation.plan_format" } });
        rows.push({ unit: unit.uuid, format: u.format, result: null, origin: shortlisted.has(unit.uuid) ? "shortlist" : "manual" });
      }
    }
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM plan_item WHERE plan_id = $1 AND status = 'candidate'", [id]);
    if (n + rows.length > PLAN_ITEM_LIMIT) throw new AppError("invalid_input", { fieldErrors: { results: "validation.plan_limit" } });
    let count = 0;
    for (const r of rows) {
      const inserted = await tx.query("INSERT INTO plan_item (plan_id, unit_id, format_id, result_id, origin, added_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (plan_id, unit_id, format_id) WHERE status = 'candidate' DO NOTHING RETURNING id",
        [id, r.unit, r.format, r.result, r.origin, actor.accountId]);
      count += inserted.length;
    }
    await tx.query("UPDATE plan SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await recordAudit(tx, { action: "plan.add_items", objectType: "plan", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { added: count, requested: rows.length } });
    return count;
  });
  return { added, plan: await getPlan(actor, id, ctx) };
}

async function lockItem(tx: Db, actor: SessionActor, itemId: string, ctx: RequestContext): Promise<{ item: Raw; scope: PlanScope }> {
  const [item] = await tx.query<Raw>("SELECT * FROM plan_item WHERE id = $1 FOR UPDATE", [itemId]);
  if (!item) throw new AppError("not_found");
  const scope = await planScope(tx, item.plan_id as string, true);
  hideFromTenant(actor, scope);
  try {
    await authorize(tx, actor, "plan.manage", { organizationId: scope.organizationId, keptByNfr: scope.keptByNfr }, ctx, { type: "plan_item", id: itemId });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.organizationId !== scope.organizationId) throw new AppError("not_found");
    throw e;
  }
  if (scope.status !== "draft") throw new AppError("plan_state", { detail: scope.status });
  return { item, scope };
}

export async function removePlanItem(actor: SessionActor, itemId: unknown, ctx: RequestContext = {}): Promise<{ planId: string }> {
  const id = parse(uuid, itemId);
  return transaction(async (tx) => {
    const { item, scope } = await lockItem(tx, actor, id, ctx);
    if (item.status === "candidate") {
      await tx.query("UPDATE plan_item SET status = 'removed', removed_at = now(), selected = false WHERE id = $1", [id]);
      await tx.query("UPDATE plan SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [scope.id]);
      await recordAudit(tx, { action: "plan.remove_item", objectType: "plan_item", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { planId: scope.id } });
    }
    return { planId: scope.id };
  });
}

/**
 * The planner's own choice among alternatives that exclude each other. A selected candidate is
 * counted first; the alternatives it excludes are listed with it. The reason is recorded.
 */
export async function selectPlanItem(actor: SessionActor, itemId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ planId: string }> {
  const id = parse(uuid, itemId);
  const v = parse(z.object({ selected: z.union([z.boolean(), z.enum(["true", "false"])]).transform((x) => x === true || x === "true"), reason: z.string().trim().max(500, "validation.too_long").optional().transform((x) => (x ? x : null)) }), input);
  if (v.selected && !v.reason) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  return transaction(async (tx) => {
    const { item, scope } = await lockItem(tx, actor, id, ctx);
    if (item.status !== "candidate") throw new AppError("plan_state", { detail: "removed" });
    await tx.query("UPDATE plan_item SET selected = $2, selection_reason = $3 WHERE id = $1", [id, v.selected, v.selected ? v.reason : null]);
    await tx.query("UPDATE plan SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [scope.id]);
    await recordAudit(tx, { action: "plan.select_item", objectType: "plan_item", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { planId: scope.id, selected: v.selected } });
    return { planId: scope.id };
  });
}

// ------------------------------------------------------------------ scenarios

const scenarioSchema = z.object({
  name: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  /** Highest yearly rent per location the scenario accepts. Empty: no ceiling. */
  maxAnnualRent: z.union([z.literal(""), z.coerce.number().positive("validation.requirement_value").max(1e12, "validation.requirement_value")]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  cities: z.array(z.string().min(1).max(80)).max(60).optional().transform((v) => (v && v.length > 0 ? v : null)),
});

/**
 * Saves the plan as it stands under stated assumptions (EXP-03). A candidate whose tariff is
 * unknown cannot be tested against a rent ceiling: it is left out and listed as such, never
 * counted as if it cost nothing.
 */
export async function savePlanScenario(actor: SessionActor, planId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, planId);
  const v = parse(scenarioSchema, input);
  return transaction(async (tx) => {
    const s = await planScope(tx, id, true);
    hideFromTenant(actor, s);
    await authorize(tx, actor, "plan.manage", { organizationId: s.organizationId, keptByNfr: s.keptByNfr }, ctx, { type: "plan", id });
    if (s.status !== "draft") throw new AppError("plan_state", { detail: s.status });
    const items = await itemsOf(tx, id);
    const inCity = (i: PlanItem) => !v.cities || v.cities.includes(i.station.cityKey ?? "") || v.cities.includes(i.station.city);
    const unknownRent = v.maxAnnualRent === null ? [] : items.filter((i) => inCity(i) && i.annualRent === null).map((i) => i.id);
    const members = items.filter((i) => inCity(i) && (v.maxAnnualRent === null || (i.annualRent !== null && i.annualRent <= v.maxAnnualRent)));
    const totals = totalsOf(members, { from: s.from, to: s.to });
    const [row] = await tx.query<{ id: string }>("INSERT INTO plan_scenario (plan_id, name, assumptions, members, totals, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [id, v.name, JSON.stringify({ maxAnnualRent: v.maxAnnualRent, cities: v.cities }), JSON.stringify({ members: members.map((i) => i.id).sort(), unknownRent }), JSON.stringify(totals), actor.accountId]);
    await tx.query("UPDATE plan SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    // The ceiling is the organisation's own figure: the audit trail keeps that a scenario was saved, not the amount.
    await recordAudit(tx, { action: "plan.save_scenario", objectType: "plan", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { scenarioId: row.id, members: members.length } });
    return row;
  });
}

/** Marks one scenario as the version the plan goes forward with. */
export async function selectPlanScenario(actor: SessionActor, planId: unknown, scenarioId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, planId), scenario = parse(uuid, scenarioId);
  await transaction(async (tx) => {
    const s = await planScope(tx, id, true);
    hideFromTenant(actor, s);
    await authorize(tx, actor, "plan.manage", { organizationId: s.organizationId, keptByNfr: s.keptByNfr }, ctx, { type: "plan", id });
    const [row] = await tx.query("SELECT 1 FROM plan_scenario WHERE id = $1 AND plan_id = $2", [scenario, id]);
    if (!row) throw new AppError("not_found");
    await tx.query("UPDATE plan SET selected_scenario_id = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, scenario]);
    await recordAudit(tx, { action: "plan.select_scenario", objectType: "plan", objectId: id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { scenarioId: scenario } });
  });
}
