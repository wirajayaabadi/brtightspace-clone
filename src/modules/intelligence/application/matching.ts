/**
 * Commercial matching (MAT-01 .. MAT-08): evaluates the confirmed brief of one business format
 * against the units on offer and keeps the result with everything needed to explain it later.
 *
 * Rules of the engine:
 *   - Requirements come from the confirmed brief and nothing else. Without one there is no ranking.
 *   - Screening comes first; a failed mandatory requirement is never scored.
 *   - Weights belong to the brand's category and are published by NFR. A brief never changes them.
 *   - A what-if run copies the rules, changes the copy and leaves the brief untouched.
 *   - Two evaluations with identical inputs are one evaluation: one run, one set of notices.
 *
 * Privacy (business rules 15 and 16): the tenant's rent ceiling is applied only in runs on the
 * tenant's side, and those runs are readable by the tenant's organisation only. A run requested by
 * NFR leaves the private requirement out and says so; NFR never reads a tenant-side run.
 */
import crypto from "node:crypto";
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, BUSINESS_TYPES, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { catalog, catalogVersion, type Lahan, type Spbu } from "../../inventory/index.ts";
import { type Criterion, isCriterion, isPrivateCriterion, type Operator, requirementProblem, type RequirementKind, type RequirementValue } from "../../partner/index.ts";
import { percentileSorted } from "../domain/market.ts";
import {
  applyOverrides, type Breakdown, commercialScore, competitionScore, DEMO_WEIGHTS, type Eligibility, ELIGIBILITIES, INDICATORS, type IndicatorValues, locationScore, matchingScore, preferenceScore,
  rank, type Reason, type Rule, runFingerprintInput, screen, spaceScore, type UnitFacts, type Weights, weightsFromArray, weightsProblem,
} from "../domain/matching.ts";
import { activeVersion } from "./enrichment.ts";
import { readStations } from "./location.ts";
import { publishedRatePerM2 } from "./map.ts";
import { activeParameters, publishReason } from "./parameters.ts";
import { nearestOutletDistances } from "./workspace.ts";

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
type Raw = Record<string, unknown>;
const isNfr = (a: SessionActor) => a.role === "officer" || a.role === "manager";

// ------------------------------------------------------------------ category weight sets

export type WeightSet = { id: string; category: string; versionNo: number; weights: Weights; status: "active" | "retired"; label: "demo" | "approved"; reason: string; effectiveFrom: string; publishedBy: string | null; publishedAt: Date };
const toWeightSet = (r: Raw): WeightSet => ({ id: r.id as string, category: r.category as string, versionNo: r.version_no as number, weights: r.weights as Weights, status: r.status as WeightSet["status"], label: r.label as WeightSet["label"],
  reason: r.reason as string, effectiveFrom: r.effective_day as string, publishedBy: (r.published_by_name as string) ?? null, publishedAt: r.published_at as Date });
const WEIGHT_SELECT = "SELECT w.*, to_char(w.effective_from, 'YYYY-MM-DD') AS effective_day, a.name AS published_by_name FROM weight_set w LEFT JOIN account a ON a.id = w.published_by";

/** Writes the demo weights (the worked example of Paket 2) for every business category that has no weight set yet. */
export async function ensureDemoWeightSets(q: Db = db): Promise<number> {
  let created = 0;
  for (const category of BUSINESS_TYPES) {
    const rows = await q.query(
      `INSERT INTO weight_set (category, version_no, weights, label, reason) SELECT $1, 1, $2, 'demo', $3 WHERE NOT EXISTS (SELECT 1 FROM weight_set WHERE category = $1) RETURNING id`,
      [category, JSON.stringify(DEMO_WEIGHTS), "Bobot contoh Paket 2 (25, 25, 30, 10, 10). Status usulan, bukan kebijakan resmi; berlaku sampai NFR menerbitkan bobot per kategori."]);
    created += rows.length;
  }
  return created;
}

export async function listWeightSets(actor: SessionActor, ctx: RequestContext = {}): Promise<{ active: WeightSet[]; history: WeightSet[]; canPublish: boolean }> {
  await authorize(db, actor, "parameter.read", {}, ctx, { type: "weight_set" });
  const rows = (await db.query<Raw>(`${WEIGHT_SELECT} ORDER BY w.category, w.version_no DESC`)).map(toWeightSet);
  return { active: rows.filter((r) => r.status === "active"), history: rows.filter((r) => r.status !== "active"), canPublish: actor.role === "manager" };
}

/**
 * Publishes a new version of a category's weights (MAT-03). Refused unless every weight is
 * non-negative and the total is exactly 100. Earlier results keep the version they were scored
 * with; official runs of the category are marked as scored with superseded weights.
 */
export async function publishWeightSet(actor: SessionActor, input: { category: unknown; weights: unknown; reason: unknown; label?: unknown }, ctx: RequestContext = {}): Promise<WeightSet> {
  await authorize(db, actor, "weight_set.publish", {}, ctx, { type: "weight_set" });
  const { category, reason } = parse(z.object({ category: z.enum(BUSINESS_TYPES as unknown as [string, ...string[]], { error: "validation.invalid" }), reason: publishReason }), { category: input.category, reason: input.reason });
  const raw = input.weights;
  const numbers = Array.isArray(raw) ? raw.map(Number) : raw && typeof raw === "object" ? INDICATORS.map((k) => Number((raw as Record<string, unknown>)[k])) : null;
  const weights = numbers ? weightsFromArray(numbers) : null;
  const problem = weightsProblem(weights);
  if (problem || !weights) throw new AppError("weights_invalid", { fieldErrors: { weights: problem ?? "validation.weights_count" } });
  return transaction(async (tx) => {
    const [last] = await tx.query<{ version_no: number }>("SELECT version_no FROM weight_set WHERE category = $1 ORDER BY version_no DESC LIMIT 1 FOR UPDATE", [category]);
    await tx.query("UPDATE weight_set SET status = 'retired' WHERE category = $1 AND status = 'active'", [category]);
    const [row] = await tx.query<{ id: string }>("INSERT INTO weight_set (category, version_no, weights, label, reason, published_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [category, (last?.version_no ?? 0) + 1, JSON.stringify(weights), input.label === "approved" ? "approved" : "demo", reason, actor.accountId]);
    await tx.query("UPDATE match_run SET stale_reason = 'weights_changed', stale_at = now() WHERE category = $1 AND mode = 'official' AND status = 'completed' AND stale_reason IS NULL", [category]);
    await recordAudit(tx, { action: "weight_set.publish", objectType: "weight_set", objectId: row.id, actor: who(actor), outcome: "success", reason, requestId: ctx.requestId, metadata: { category, version: (last?.version_no ?? 0) + 1 } });
    const [created] = await tx.query<Raw>(`${WEIGHT_SELECT} WHERE w.id = $1`, [row.id]);
    return toWeightSet(created);
  });
}

// ------------------------------------------------------------------ run

type BriefScope = {
  briefId: string; briefVersion: number; briefStatus: string; formatId: string; formatName: string; brandId: string; brandName: string; category: string;
  organizationId: string; organizationName: string; synthetic: boolean;
};
async function briefScope(q: Db, briefId: string): Promise<BriefScope> {
  const [r] = await q.query<Raw>(
    `SELECT r.id, r.version_no, r.status, f.id AS format_id, f.name AS format_name, b.id AS brand_id, b.name AS brand_name, b.category, b.is_synthetic, o.id AS organization_id, o.name AS organization_name
     FROM brief r JOIN business_format f ON f.id = r.format_id JOIN brand b ON b.id = f.brand_id JOIN organization o ON o.id = b.organization_id WHERE r.id = $1`, [briefId]);
  if (!r) throw new AppError("not_found");
  return { briefId: r.id as string, briefVersion: r.version_no as number, briefStatus: r.status as string, formatId: r.format_id as string, formatName: r.format_name as string, brandId: r.brand_id as string,
    brandName: r.brand_name as string, category: r.category as string, organizationId: r.organization_id as string, organizationName: r.organization_name as string, synthetic: r.is_synthetic as boolean };
}

/** Whose run it is. A tenant-side run applies the private requirement and is readable by the tenant only. */
export type Side = "tenant" | "nfr";
export type RunMode = "official" | "what_if";
export type RunTrigger = "manual" | "material_change" | "scheduled";

const overrideSchema = z.array(z.object({
  criterion: z.string(), operator: z.string(), mandatory: z.boolean().optional(), kind: z.string().optional(),
  value: z.union([z.string(), z.number(), z.object({ value: z.union([z.number(), z.string()]).optional(), min: z.number().optional(), max: z.number().optional(), values: z.array(z.string()).optional() })]),
})).max(8, "validation.invalid");

/** Reads a what-if rule of the contract ({criterion, operator, value as text, mandatory}) or of the form (a full value object). */
function toRule(o: z.infer<typeof overrideSchema>[number]): Rule {
  const kind = (o.kind ?? (o.mandatory ? "mandatory" : "preference")) as RequirementKind;
  let value: RequirementValue;
  if (typeof o.value === "object") value = o.value;
  else {
    const textValue = String(o.value).trim();
    if (o.operator === "between") { const [a, b] = textValue.split(/\.\.|;|\s+-\s+/).map((x) => Number(x.trim())); value = { min: a, max: b }; }
    else if (o.operator === "one_of") value = { values: textValue.split(",").map((x) => x.trim()).filter(Boolean) };
    else value = { value: textValue !== "" && Number.isFinite(Number(textValue)) ? Number(textValue) : textValue };
  }
  return { criterion: o.criterion as Criterion, operator: o.operator as Operator, value, kind };
}

const POSITION_OF: Record<string, string> = { "Didalam Bangunan": "inside", "Diluar Bangunan": "outside" };
const PERIOD_OF: Record<string, string> = { Tahun: "year", Bulan: "month" };
const CANDIDATE_LABELS = new Set(["available", "upcoming", "needs_confirmation"]);

type Evaluated = {
  unitId: string; stationId: string; eligibility: Eligibility; score: number | null; reasons: Reason[]; breakdown: Breakdown | null;
  facts: Record<string, string | number | boolean | null>;
};
type Prepared = {
  scope: BriefScope; side: Side; mode: RunMode; rules: Rule[]; overrides: Rule[] | null; privateExcluded: boolean; weightSet: WeightSet; inputs: Record<string, unknown>;
  unitFilter: string[] | null; fingerprint: string; results: (Evaluated & { rank: number | null })[]; summary: Record<string, unknown>;
};

/** Evaluates every candidate in memory. Nothing is written here. */
async function prepare(q: Db, scope: BriefScope, side: Side, mode: RunMode, overridesInput: unknown, unitsInput: unknown): Promise<Prepared> {
  const briefRules = (await q.query<Raw>("SELECT criterion, operator, kind, value, note FROM requirement WHERE brief_id = $1 ORDER BY position, criterion", [scope.briefId]))
    .filter((r) => isCriterion(r.criterion)).map((r) => ({ criterion: r.criterion as Criterion, operator: r.operator as Operator, kind: r.kind as RequirementKind, value: r.value as RequirementValue }));
  let overrides: Rule[] | null = null;
  if (mode === "what_if") {
    overrides = parse(overrideSchema, overridesInput ?? []).map(toRule);
    const fieldErrors: Record<string, string> = {};
    for (const o of overrides) {
      const problem = requirementProblem(o);
      if (problem) fieldErrors[String(o.criterion)] = problem;
      // Only the tenant knows and may vary its own financial ceiling.
      else if (isPrivateCriterion(o.criterion) && side !== "tenant") fieldErrors[o.criterion] = "validation.private_criterion";
    }
    if (Object.keys(fieldErrors).length > 0) throw new AppError("invalid_input", { fieldErrors });
  } else if (overridesInput !== undefined && overridesInput !== null && !(Array.isArray(overridesInput) && overridesInput.length === 0)) {
    throw new AppError("invalid_input", { fieldErrors: { overrides: "validation.overrides_official" } });
  }
  const visible = side === "tenant" ? briefRules : briefRules.filter((r) => !isPrivateCriterion(r.criterion));
  const privateExcluded = visible.length !== briefRules.length;
  const rules = overrides ? applyOverrides(visible, overrides) : visible;

  const unitFilter = unitsInput === undefined || unitsInput === null ? null : parse(z.array(uuid).min(1, "validation.required").max(500, "validation.invalid"), unitsInput);
  const params = await activeParameters(q);
  const [weightRow] = await q.query<Raw>(`${WEIGHT_SELECT} WHERE w.category = $1 AND w.status = 'active'`, [scope.category]);
  if (!weightRow) throw new AppError("not_configured", { detail: `weight set ${scope.category}` });
  const weightSet = toWeightSet(weightRow);

  const c = await catalog();
  const filter = unitFilter ? new Set(unitFilter) : null;
  // A synthetic unit is never a candidate for a real brand.
  const candidates = c.lahan.filter((u) => CANDIDATE_LABELS.has(u.label) && (scope.synthetic || !u.simulasi) && (!filter || filter.has(u.uuid)));
  const stationOf = new Map<string, Spbu>();
  for (const u of candidates) if (!stationOf.has(u.spbuId)) { const s = c.spbuById.get(u.spbuId); if (s) stationOf.set(u.spbuId, s); }
  const stations = [...stationOf.values()];
  const readings = await readStations(q, stations.map((s) => ({ id: s.uuid, synthetic: s.simulasi, hasCoordinates: s.lat !== null && s.lng !== null })), scope.category, params);
  const outlets = await nearestOutletDistances(q, scope.brandId, stations.map((s) => ({ id: s.uuid, lat: s.lat, lng: s.lng })));

  // Reference for the commercial indicator: published yearly tariff per m² of units on offer, real and synthetic kept apart.
  // A published amount that is not final still ranks a unit against its peers; the result says so in its reasons.
  const reference = { real: [] as number[], synthetic: [] as number[] };
  for (const u of c.lahan) {
    if ((u.label !== "available" && u.label !== "upcoming") || u.diperiksa) continue;
    const rate = publishedRatePerM2(u);
    if (rate !== null) (u.simulasi ? reference.synthetic : reference.real).push(rate);
  }
  reference.real.sort((a, b) => a - b); reference.synthetic.sort((a, b) => a - b);
  const minGroup = params.market.params.minGroup;

  const evaluated: Evaluated[] = [];
  for (const u of candidates) {
    const station = stationOf.get(u.spbuId);
    if (!station) continue;
    const distance = outlets.byStation.get(station.uuid) ?? null;
    const facts: UnitFacts = {
      sizeM2: u.luas, heightM: u.tinggi, electricityW: u.daya, position: POSITION_OF[u.posisi] ?? null, rentPeriod: u.tarif?.period ?? PERIOD_OF[u.periode] ?? null,
      cityKey: station.kotaId || null, cityName: station.kota || null, tariff: u.tarif ? { annualAmount: u.tarif.annualAmount, final: u.tarif.final } : null,
      ownOutletDistanceM: distance, underReview: u.diperiksa, availability: u.label as UnitFacts["availability"],
    };
    const s = screen(rules, facts);
    const reasons = [...s.reasons];
    let score: number | null = null, breakdown: Breakdown | null = null;
    const reading = readings.get(station.uuid);
    if (s.eligibility === "eligible") {
      const preference = preferenceScore(s.outcomes);
      const rate = publishedRatePerM2(u);
      const values: IndicatorValues = {
        space: spaceScore(rules, facts, params.matching_rubric.params),
        commercial: commercialScore(percentileSorted(rate, u.simulasi ? reference.synthetic : reference.real, minGroup)),
        location: locationScore(reading?.reading.demand ?? null),
        competition: competitionScore(reading?.reading.supply ?? null),
        preference: preference.score,
      };
      const result = matchingScore(values, weightSet.weights);
      score = result.score; breakdown = result.breakdown;
      for (const k of result.missing) reasons.push({ code: "indicator_missing", stage: k === "space" ? "physical" : k, action: k === "commercial" ? "ask_dealer_tariff" : k === "space" ? "state_size_in_brief" : undefined });
      if (values.commercial !== null && u.tarif && !u.tarif.final) reasons.push({ code: "commercial_from_listed_tariff", stage: "commercial", action: "confirm_final_tariff" });
      for (const criterion of preference.unmet) reasons.push({ code: "preference_unmet", stage: "preference", criterion });
      for (const criterion of preference.unknown) reasons.push({ code: "preference_unknown", stage: "preference", criterion });
      for (const r of reading?.reading.reasons ?? []) if (values.location === null || values.competition === null) reasons.push({ code: r, stage: "location" });
      if (reading?.reading.partial) reasons.push({ code: "partial_coverage", stage: "location" });
    }
    if (distance !== null && distance <= params.geo.params.analysisRadius) reasons.push({ code: "own_outlet_within_radius", stage: "competition" });
    evaluated.push({
      unitId: u.uuid, stationId: station.uuid, eligibility: s.eligibility, score, reasons, breakdown,
      // What was evaluated, so the result can be explained after the catalogue changes. The tariff is the published one.
      facts: { sizeM2: u.luas, heightM: u.tinggi, electricityW: u.daya, position: facts.position, cityKey: facts.cityKey, annualTariff: facts.tariff?.annualAmount ?? null, tariffFinal: facts.tariff?.final ?? null,
        tariffMode: u.tarif?.mode ?? null, availability: u.label, underReview: u.diperiksa, verified: u.terverifikasi, synthetic: u.simulasi, ownOutletDistanceM: distance === null ? null : Math.round(distance),
        coverage: reading?.reading.partial ? "partial" : reading?.state ?? null },
    });
  }
  const ranked = rank(evaluated);
  const versions = [await activeVersion(q, "network"), await activeVersion(q, "fixture")].filter((v) => v !== null);
  const parameterVersion = [params.market.ref, params.matching_rubric.ref, params.geo.ref, params.archetype.ref].join(",");
  const fingerprint = crypto.createHash("sha256").update(runFingerprintInput({
    briefId: scope.briefId, briefVersion: scope.briefVersion, mode: `${mode}:${side}`, rules, weightSetId: weightSet.id, parameterVersion, enrichment: versions.map((v) => v.id),
    // The catalogue version of the copy that was evaluated, so the fingerprint names the data behind the result.
    catalogVersion: c.version, units: unitFilter,
  // The brand's own outlets are an input too: declaring or removing one changes distances, so it is a new evaluation.
  }) + JSON.stringify(stations.map((s) => [s.uuid, outlets.byStation.get(s.uuid) ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))).digest("hex");
  const count = (e: Eligibility) => ranked.filter((r) => r.eligibility === e).length;
  return {
    scope, side, mode, rules, overrides, privateExcluded, weightSet, unitFilter, fingerprint, results: ranked,
    inputs: { weightSet: { id: weightSet.id, category: weightSet.category, version: weightSet.versionNo, label: weightSet.label, weights: weightSet.weights }, parameters: parameterVersion,
      enrichment: versions.map((v) => ({ id: v.id, label: v.label, scope: v.scope })), catalogVersion: c.version, analysisRadius: params.geo.params.analysisRadius,
      // Criteria and their kind, never the values: the rule values stay in the brief.
      criteria: rules.map((r) => `${r.criterion}:${r.kind}`) },
    summary: { candidates: ranked.length, eligible: count("eligible"), conditionallyEligible: count("conditionally_eligible"), ineligible: count("ineligible"), insufficientData: count("insufficient_data"),
      scored: ranked.filter((r) => r.score !== null).length, privateRulesExcluded: privateExcluded, side, outletsDeclared: outlets.declared },
  };
}

export type RunRef = { runId: string; jobId: string | null; deduplicated: boolean; newCandidates: number };

async function store(p: Prepared, trigger: RunTrigger, requester: { accountId: string | null; role: string }, ctx: RequestContext): Promise<RunRef> {
  try {
    return await transaction(async (tx) => {
      if (p.mode === "official") {
        const [same] = await tx.query<{ id: string; job_id: string | null }>("SELECT id, job_id FROM match_run WHERE fingerprint = $1 AND mode = 'official' AND status <> 'failed'", [p.fingerprint]);
        if (same) return { runId: same.id, jobId: same.job_id, deduplicated: true, newCandidates: 0 };
      }
      const [job] = await tx.query<{ id: string }>(
        "INSERT INTO job (kind, state, progress, requested_by, organization_id, started_at, finished_at) VALUES ('matching', 'succeeded', 1, $1, $2, now(), now()) RETURNING id", [requester.accountId, p.scope.organizationId]);
      const [run] = await tx.query<{ id: string }>(
        `INSERT INTO match_run (brief_id, brief_version, format_id, brand_id, organization_id, category, weight_set_id, inputs, mode, trigger, overrides, unit_filter, fingerprint, status, summary, job_id, requested_by, requested_role, completed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'completed', $14, $15, $16, $17, now()) RETURNING id`,
        [p.scope.briefId, p.scope.briefVersion, p.scope.formatId, p.scope.brandId, p.scope.organizationId, p.scope.category, p.weightSet.id, JSON.stringify(p.inputs), p.mode, trigger,
          // A what-if on the tenant's side may carry the tenant's own figures; they stay inside the tenant-only run.
          p.overrides ? JSON.stringify(p.overrides) : null, p.unitFilter ? JSON.stringify(p.unitFilter) : null, p.fingerprint, JSON.stringify(p.summary), job.id, requester.accountId, requester.role]);
      await tx.query("UPDATE job SET result_id = $2 WHERE id = $1", [job.id, run.id]);
      for (let i = 0; i < p.results.length; i += 2000) {
        const part = p.results.slice(i, i + 2000);
        await tx.query(
          `INSERT INTO match_result (run_id, unit_id, station_id, eligibility, score, rank, reasons, breakdown, facts)
           SELECT $1, u, s, e, sc, rk, r::jsonb, b::jsonb, f::jsonb FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::float8[], $6::int[], $7::text[], $8::text[], $9::text[]) AS x(u, s, e, sc, rk, r, b, f)`,
          [run.id, part.map((r) => r.unitId), part.map((r) => r.stationId), part.map((r) => r.eligibility), part.map((r) => r.score), part.map((r) => r.rank), part.map((r) => JSON.stringify(r.reasons)),
            part.map((r) => (r.breakdown ? JSON.stringify(r.breakdown) : null)), part.map((r) => JSON.stringify(r.facts))]);
      }
      // "New candidate" notices: once per brief version and unit, whoever asked for the evaluation (BR-044).
      let newCandidates = 0;
      if (p.mode === "official" && p.side === "tenant") {
        const eligible = p.results.filter((r) => r.eligibility === "eligible").map((r) => r.unitId);
        const inserted = eligible.length === 0 ? [] : await tx.query(
          "INSERT INTO match_notice (brief_id, brief_version, unit_id, run_id) SELECT $1, $2, u, $3 FROM unnest($4::uuid[]) AS x(u) ON CONFLICT DO NOTHING RETURNING unit_id", [p.scope.briefId, p.scope.briefVersion, run.id, eligible]);
        newCandidates = inserted.length;
        const [pic] = await tx.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [p.scope.organizationId]);
        // The person who just ran it is looking at the result already.
        if (newCandidates > 0 && pic && pic.account_id !== requester.accountId) {
          await notify(tx, pic.account_id, "notification.match_new_candidates", { count: newCandidates, format: p.scope.formatName, brand: p.scope.brandName }, `/dashboard/matching/runs/${run.id}`);
        }
      }
      await recordAudit(tx, { action: "matching.run", objectType: "match_run", objectId: run.id, actor: requester.accountId ? { accountId: requester.accountId, role: requester.role } : null, organizationId: p.scope.organizationId,
        outcome: "success", requestId: ctx.requestId, metadata: { briefId: p.scope.briefId, briefVersion: p.scope.briefVersion, mode: p.mode, trigger, side: p.side, candidates: p.results.length, newCandidates } });
      return { runId: run.id, jobId: job.id, deduplicated: false, newCandidates };
    });
  } catch (e) {
    // Two identical evaluations finished at the same moment: the second one adopts the first.
    if (p.mode === "official" && isUniqueViolation(e, "match_run_fingerprint_idx")) {
      const [same] = await db.query<{ id: string; job_id: string | null }>("SELECT id, job_id FROM match_run WHERE fingerprint = $1 AND mode = 'official' AND status <> 'failed'", [p.fingerprint]);
      if (same) return { runId: same.id, jobId: same.job_id, deduplicated: true, newCandidates: 0 };
    }
    throw e;
  }
}

const runInput = z.object({ brief: uuid, mode: z.enum(["official", "what_if"], { error: "validation.invalid" }) });

/**
 * On-demand matching. Runs inline and answers with the run and its job (the contract's 202 shape).
 * Refused when the brief is not the confirmed version in force: without a confirmed brief there is
 * no personal ranking (MAT-02, G03).
 */
export async function runMatching(actor: SessionActor, input: { brief: unknown; mode: unknown; units?: unknown; overrides?: unknown }, ctx: RequestContext = {}): Promise<RunRef> {
  const v = parse(runInput, { brief: input.brief, mode: input.mode });
  const scope = await briefScope(db, v.brief);
  try {
    await authorize(db, actor, "matching.run", { organizationId: scope.organizationId }, ctx, { type: "brief", id: scope.briefId });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.role === "tenant") throw new AppError("not_found");
    throw e;
  }
  if (scope.briefStatus !== "confirmed") throw new AppError("brief_not_confirmed", { detail: scope.briefStatus });
  const side: Side = isNfr(actor) ? "nfr" : "tenant";
  return store(await prepare(db, scope, side, v.mode, input.overrides, input.units), "manual", who(actor), ctx);
}

/**
 * Scheduled evaluation and refresh after a material change (MAT-01): every confirmed brief is
 * evaluated on the tenant's side. An evaluation whose inputs did not change is recognised by its
 * fingerprint and produces nothing new. `actor` null: the command-line task.
 */
export async function evaluateBriefs(actor: SessionActor | null, ctx: RequestContext = {}): Promise<{ briefs: number; evaluated: number; unchanged: number; newCandidates: number }> {
  if (actor) await authorize(db, actor, "matching.evaluate", {}, ctx, { type: "match_run" });
  const briefs = await db.query<{ id: string }>(
    "SELECT r.id FROM brief r JOIN business_format f ON f.id = r.format_id JOIN brand b ON b.id = f.brand_id WHERE r.status = 'confirmed' AND f.status = 'active' AND b.status = 'active' ORDER BY r.confirmed_at, r.id");
  const out = { briefs: briefs.length, evaluated: 0, unchanged: 0, newCandidates: 0 };
  for (const b of briefs) {
    const scope = await briefScope(db, b.id);
    const [previous] = await db.query("SELECT 1 FROM match_run WHERE brief_id = $1 AND brief_version = $2 AND mode = 'official' AND requested_role NOT IN ('officer', 'manager') AND status = 'completed' LIMIT 1", [scope.briefId, scope.briefVersion]);
    const ref = await store(await prepare(db, scope, "tenant", "official", null, null), previous ? "material_change" : "scheduled", { accountId: null, role: "system" }, ctx);
    if (ref.deduplicated) out.unchanged += 1; else { out.evaluated += 1; out.newCandidates += ref.newCandidates; }
  }
  if (actor) await recordAudit(db, { action: "matching.evaluate", objectType: "match_run", actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: out });
  return out;
}

// ------------------------------------------------------------------ reading runs

export type RunView = {
  id: string; mode: RunMode; trigger: RunTrigger; side: Side; status: string; createdAt: Date; requestedBy: string | null; requestedRole: string;
  brief: { id: string; version: number; status: string }; format: { id: string; name: string }; brand: { id: string; name: string; category: string }; organization: { id: string; name: string };
  weightSet: { id: string; version: number; label: "demo" | "approved"; weights: Weights };
  inputs: Record<string, unknown>; summary: Record<string, number | boolean | string>;
  overrides: Rule[] | null;
  /** Why this run no longer describes the present: brief revoked or replaced, weights republished, data, analysis parameters or enrichment changed. Null while current. */
  stale: string | null;
};

const RUN_SELECT = `SELECT m.*, r.status AS brief_status, f.name AS format_name, b.name AS brand_name, o.name AS organization_name, a.name AS requested_by_name,
       w.version_no AS weight_version, w.label AS weight_label, w.weights AS weight_values, w.status AS weight_status
  FROM match_run m JOIN brief r ON r.id = m.brief_id JOIN business_format f ON f.id = m.format_id JOIN brand b ON b.id = m.brand_id JOIN organization o ON o.id = m.organization_id
  JOIN weight_set w ON w.id = m.weight_set_id LEFT JOIN account a ON a.id = m.requested_by`;
const sideOf = (role: string | null): Side => (role === "officer" || role === "manager" ? "nfr" : "tenant");

/** What a run is compared against to tell whether it still describes the present. */
type Present = { catalog: number; parameters: string; enrichment: string };
async function present(): Promise<Present> {
  const params = await activeParameters(db);
  const versions = [await activeVersion(db, "network"), await activeVersion(db, "fixture")].filter((v) => v !== null);
  return { catalog: await catalogVersion(), parameters: [params.market.ref, params.matching_rubric.ref, params.geo.ref, params.archetype.ref].join(","), enrichment: versions.map((v) => v.id).join(",") };
}

function toRun(r: Raw, now: Present): RunView {
  const inputs = (r.inputs as Record<string, unknown>) ?? {};
  let stale = (r.stale_reason as string) ?? null;
  if (!stale && r.mode === "official") {
    if (r.brief_status === "revoked") stale = "brief_revoked";
    else if (r.brief_status === "superseded") stale = "brief_superseded";
    else if (r.weight_status !== "active") stale = "weights_changed";
    else if (typeof inputs.catalogVersion === "number" && inputs.catalogVersion !== now.catalog) stale = "data_changed";
    else if (typeof inputs.parameters === "string" && inputs.parameters !== now.parameters) stale = "parameters_changed";
    else if (Array.isArray(inputs.enrichment) && (inputs.enrichment as { id: string }[]).map((v) => v.id).join(",") !== now.enrichment) stale = "enrichment_changed";
  }
  return {
    id: r.id as string, mode: r.mode as RunMode, trigger: r.trigger as RunTrigger, side: sideOf(r.requested_role as string), status: r.status as string, createdAt: r.created_at as Date,
    requestedBy: (r.requested_by_name as string) ?? null, requestedRole: (r.requested_role as string) ?? "system",
    brief: { id: r.brief_id as string, version: r.brief_version as number, status: r.brief_status as string }, format: { id: r.format_id as string, name: r.format_name as string },
    brand: { id: r.brand_id as string, name: r.brand_name as string, category: r.category as string }, organization: { id: r.organization_id as string, name: r.organization_name as string },
    weightSet: { id: r.weight_set_id as string, version: r.weight_version as number, label: r.weight_label as "demo" | "approved", weights: r.weight_values as Weights },
    inputs, summary: (r.summary as RunView["summary"]) ?? {}, overrides: (r.overrides as Rule[]) ?? null, stale,
  };
}

/** A run is read by the side that asked for it: the tenant's organisation, or NFR for its own explorations. */
async function authorizeRun(actor: SessionActor, r: Raw, action: "matching.read" | "matching.feedback", ctx: RequestContext): Promise<void> {
  const side = sideOf(r.requested_role as string);
  const allowed = side === "nfr" ? isNfr(actor) : actor.role === "tenant" && actor.organizationId === r.organization_id;
  if (!allowed) {
    await recordAudit(db, { action, objectType: "match_run", objectId: r.id as string, actor: who(actor), organizationId: r.organization_id as string, outcome: "denied", reason: "other_side_of_run", requestId: ctx.requestId });
    throw new AppError("not_found");
  }
  await authorize(db, actor, action, { organizationId: r.organization_id as string }, ctx, { type: "match_run", id: r.id as string });
}

export async function getRun(actor: SessionActor, runId: unknown, ctx: RequestContext = {}): Promise<RunView> {
  const [r] = await db.query<Raw>(`${RUN_SELECT} WHERE m.id = $1`, [parse(uuid, runId)]);
  if (!r) throw new AppError("not_found");
  await authorizeRun(actor, r, "matching.read", ctx);
  return toRun(r, await present());
}

/** History of evaluations of one format that the reader's side asked for, newest first (MAT-08). */
export async function listRuns(actor: SessionActor, formatId: unknown, ctx: RequestContext = {}): Promise<RunView[]> {
  const id = parse(uuid, formatId);
  const [f] = await db.query<{ organization_id: string }>("SELECT b.organization_id FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE f.id = $1", [id]);
  if (!f) throw new AppError("not_found");
  try {
    await authorize(db, actor, "matching.read", { organizationId: f.organization_id }, ctx, { type: "business_format", id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.role === "tenant") throw new AppError("not_found");
    throw e;
  }
  const rows = await db.query<Raw>(`${RUN_SELECT} WHERE m.format_id = $1 AND (m.requested_role IN ('officer', 'manager')) = $2 ORDER BY m.created_at DESC LIMIT 40`, [id, isNfr(actor)]);
  const current = await present();
  return rows.map((r) => toRun(r, current));
}

export type ResultView = {
  id: string; eligibility: Eligibility; score: number | null; rank: number | null; reasons: Reason[]; breakdown: Breakdown | null;
  facts: Record<string, string | number | boolean | null>;
  unit: { uuid: string; key: string | null; code: string; name: string | null; current: boolean };
  station: { uuid: string; key: string | null; number: string; name: string; city: string; lat: number | null; lng: number | null };
  feedback: { useful: boolean; reason: string; at: Date } | null;
};
export type ResultPage = { run: RunView; items: ResultView[]; nextCursor: string | null; total: number };

const ORDER = `CASE x.eligibility WHEN 'eligible' THEN 1 WHEN 'conditionally_eligible' THEN 2 WHEN 'insufficient_data' THEN 3 ELSE 4 END, x.rank NULLS LAST, x.unit_id`;

export async function listRunResults(actor: SessionActor, runId: unknown, query: { eligibility?: unknown; cursor?: unknown; limit?: unknown; city?: unknown } = {}, ctx: RequestContext = {}): Promise<ResultPage> {
  const run = await getRun(actor, runId, ctx);
  const eligibility = query.eligibility === undefined || query.eligibility === "" || query.eligibility === null ? null : parse(z.enum(ELIGIBILITIES, { error: "validation.invalid" }), query.eligibility);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const offset = typeof query.cursor === "string" && /^\d{1,7}$/.test(query.cursor) ? Number(query.cursor) : 0;
  const city = typeof query.city === "string" && query.city ? query.city : null;
  const where = "x.run_id = $1 AND ($2::text IS NULL OR x.eligibility = $2) AND ($3::text IS NULL OR s.city_key = $3)";
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM match_result x JOIN station s ON s.id = x.station_id WHERE ${where}`, [run.id, eligibility, city]);
  const rows = await db.query<Raw>(
    `SELECT x.*, u.space_code, u.label AS unit_label, s.number, s.name AS station_name, s.city, s.latitude::float8 AS latitude, s.longitude::float8 AS longitude, s.coordinate_state,
            fb.useful, fb.reason AS feedback_reason, fb.created_at AS feedback_at
     FROM match_result x JOIN unit u ON u.id = x.unit_id JOIN station s ON s.id = x.station_id
     LEFT JOIN LATERAL (SELECT useful, reason, created_at FROM match_feedback WHERE result_id = x.id AND account_id = $6 ORDER BY created_at DESC LIMIT 1) fb ON true
     WHERE ${where} ORDER BY ${ORDER} LIMIT $4 OFFSET $5`, [run.id, eligibility, city, limit, offset, actor.accountId]);
  const c = await catalog();
  const unitKey = new Map(c.lahan.map((l) => [l.uuid, l.id]));
  const stationKey = new Map(c.spbu.map((s) => [s.uuid, s.id]));
  const items: ResultView[] = rows.map((r) => ({
    id: r.id as string, eligibility: r.eligibility as Eligibility, score: (r.score as number) ?? null, rank: (r.rank as number) ?? null, reasons: (r.reasons as Reason[]) ?? [], breakdown: (r.breakdown as Breakdown) ?? null,
    facts: (r.facts as ResultView["facts"]) ?? {},
    unit: { uuid: r.unit_id as string, key: unitKey.get(r.unit_id as string) ?? null, code: r.space_code as string, name: (r.unit_label as string) ?? null, current: unitKey.has(r.unit_id as string) },
    station: { uuid: r.station_id as string, key: stationKey.get(r.station_id as string) ?? null, number: r.number as string, name: r.station_name as string, city: (r.city as string) ?? "",
      lat: r.coordinate_state === "ok" ? (r.latitude as number) : null, lng: r.coordinate_state === "ok" ? (r.longitude as number) : null },
    feedback: r.useful === null || r.useful === undefined ? null : { useful: r.useful as boolean, reason: r.feedback_reason as string, at: r.feedback_at as Date },
  }));
  return { run, items, nextCursor: offset + items.length < n ? String(offset + items.length) : null, total: n };
}

/** Results of a run grouped by city, for the geographic grouping of candidates (MAT-08). */
export async function runCities(actor: SessionActor, runId: unknown, ctx: RequestContext = {}): Promise<{ cityKey: string | null; city: string; eligible: number; conditional: number; best: number | null }[]> {
  const run = await getRun(actor, runId, ctx);
  return (await db.query<{ city_key: string | null; city: string | null; eligible: number; conditional: number; best: number | null }>(
    `SELECT s.city_key, max(s.city) AS city, count(*) FILTER (WHERE x.eligibility = 'eligible')::int AS eligible, count(*) FILTER (WHERE x.eligibility = 'conditionally_eligible')::int AS conditional, max(x.score) AS best
     FROM match_result x JOIN station s ON s.id = x.station_id WHERE x.run_id = $1 AND x.eligibility IN ('eligible', 'conditionally_eligible') GROUP BY s.city_key ORDER BY 3 DESC, 2 LIMIT 60`, [run.id]))
    .map((r) => ({ cityKey: r.city_key, city: r.city ?? "", eligible: r.eligible, conditional: r.conditional, best: r.best }));
}

const feedbackSchema = z.object({ useful: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])], { error: "validation.required" }).transform((v) => v === true || v === "true" || v === "1"),
  reason: z.string({ error: "validation.required" }).trim().min(3, "validation.feedback_reason").max(1000, "validation.too_long") });

/**
 * Stores what a reader thinks of one result (MAT-08). It is kept as given and read by people:
 * it changes no weight, no preference and no later score (BR-051).
 */
export async function addFeedback(actor: SessionActor, resultId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, resultId);
  const v = parse(feedbackSchema, input);
  const [r] = await db.query<Raw>("SELECT m.id, m.organization_id, m.requested_role FROM match_result x JOIN match_run m ON m.id = x.run_id WHERE x.id = $1", [id]);
  if (!r) throw new AppError("not_found");
  await authorizeRun(actor, r, "matching.feedback", ctx);
  return transaction(async (tx) => {
    const [row] = await tx.query<{ id: string }>("INSERT INTO match_feedback (result_id, account_id, useful, reason) VALUES ($1, $2, $3, $4) RETURNING id", [id, actor.accountId, v.useful, v.reason]);
    await recordAudit(tx, { action: "matching.feedback", objectType: "match_result", objectId: id, actor: who(actor), organizationId: r.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { useful: v.useful } });
    return row;
  });
}

export type JobView = { id: string; kind: string; state: "queued" | "running" | "succeeded" | "failed"; progress: number; reason: string | null; result: string | null };

/** State of a job. Readable by the account that asked for it and, for a matching job, by whoever may read the run. */
export async function getJob(actor: SessionActor, jobId: unknown, ctx: RequestContext = {}): Promise<JobView> {
  const [j] = await db.query<Raw>("SELECT * FROM job WHERE id = $1", [parse(uuid, jobId)]);
  if (!j) throw new AppError("not_found");
  if (j.requested_by !== actor.accountId) {
    if (j.kind !== "matching" || !j.result_id) throw new AppError("not_found");
    await getRun(actor, j.result_id, ctx);
  }
  return { id: j.id as string, kind: j.kind as string, state: j.state as JobView["state"], progress: Number(j.progress), reason: (j.reason as string) ?? null, result: (j.result_id as string) ?? null };
}

// ------------------------------------------------------------------ the matching page of a format

export type FormatMatching = {
  format: { id: string; name: string }; brand: { id: string; name: string; category: string }; organization: { id: string; name: string };
  brief: { id: string; version: number; criteria: { criterion: Criterion; kind: RequirementKind; private: boolean }[] } | null;
  /** Set when there is no confirmed brief: what to do next instead of a ranking. */
  hold: "no_brief" | "brief_revoked" | "draft_only" | null;
  weightSet: WeightSet | null; runs: RunView[]; side: Side;
};

export async function getFormatMatching(actor: SessionActor, formatId: unknown, ctx: RequestContext = {}): Promise<FormatMatching> {
  const id = parse(uuid, formatId);
  const [f] = await db.query<Raw>(
    "SELECT f.id, f.name, b.id AS brand_id, b.name AS brand_name, b.category, o.id AS organization_id, o.name AS organization_name FROM business_format f JOIN brand b ON b.id = f.brand_id JOIN organization o ON o.id = b.organization_id WHERE f.id = $1", [id]);
  if (!f) throw new AppError("not_found");
  const runs = await listRuns(actor, id, ctx);
  const briefs = await db.query<{ id: string; version_no: number; status: string }>("SELECT id, version_no, status FROM brief WHERE format_id = $1 ORDER BY version_no DESC", [id]);
  const confirmed = briefs.find((b) => b.status === "confirmed");
  const criteria = confirmed ? (await db.query<{ criterion: string; kind: RequirementKind }>("SELECT criterion, kind FROM requirement WHERE brief_id = $1 ORDER BY position", [confirmed.id])).filter((r) => isCriterion(r.criterion))
    .map((r) => ({ criterion: r.criterion as Criterion, kind: r.kind, private: isPrivateCriterion(r.criterion as Criterion) })) : [];
  const [weightRow] = await db.query<Raw>(`${WEIGHT_SELECT} WHERE w.category = $1 AND w.status = 'active'`, [f.category]);
  return {
    format: { id: f.id as string, name: f.name as string }, brand: { id: f.brand_id as string, name: f.brand_name as string, category: f.category as string }, organization: { id: f.organization_id as string, name: f.organization_name as string },
    brief: confirmed ? { id: confirmed.id, version: confirmed.version_no, criteria } : null,
    hold: confirmed ? null : briefs.length === 0 ? "no_brief" : briefs[0].status === "revoked" ? "brief_revoked" : briefs.some((b) => b.status === "draft") ? "draft_only" : "no_brief",
    weightSet: weightRow ? toWeightSet(weightRow) : null, runs, side: isNfr(actor) ? "nfr" : "tenant",
  };
}
