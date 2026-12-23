/**
 * Versioned analysis parameters: thresholds and weights of the market reading, archetype rules,
 * rubric numbers of matching, format size bands, fee scenarios (ADM-03).
 *
 * Nothing here is policy. Every version carries a label ('demo' until NFR approves one), a reason
 * and its date; publishing never edits a version, it retires the old one and adds the next, so a
 * result computed earlier keeps pointing at the numbers it was computed with.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, z } from "../../../shared/validation.ts";

/** Why a version is published: stored with it and shown next to every result that used it. */
export const publishReason = z.string({ error: "validation.publish_reason" }).trim().min(10, "validation.publish_reason").max(1000, "validation.publish_reason");
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type ArchetypeParameters, DEMO_ARCHETYPE_PARAMETERS, DEMO_FORMAT_BANDS, DEMO_MARKET_PARAMETERS, type FormatBand, type MarketParameters, marketParametersProblem } from "../domain/market.ts";
import { DEMO_RUBRIC, type RubricParameters } from "../domain/matching.ts";

/** One simulated management-fee rule. Mirrors strategy/domain/portfolio.ts; kept structural so this module does not depend on strategy. */
export type FeeScenarioParameter = { key: string; label: string; basis: "fixed_per_unit_year" | "share_of_rent"; amount: number };
export type GeoParameters = {
  /** Places below this source confidence are left out. */
  minConfidence: number;
  /** Radius used for the market reading and for matching's location and competition indicators. */
  analysisRadius: 500 | 1000 | 3000 | 5000;
  /** Radius of the archetype reading. */
  archetypeRadius: 500 | 1000 | 3000 | 5000;
};

/** Numbers of the transaction rules (M5). Mirrors pipeline/domain/negotiation.ts; kept structural so this module does not depend on pipeline. */
export type TransactionParameter = { holdHours: number; offerValidityDays: number; offerValidityMaxDays: number; bidMinOpenHours: number; tieBreak: "additional_round" | "earliest_bid" };

/** Numbers of the monitoring rules (M6). Working values, not an approved policy. */
export type MonitoringParameter = { reminderDays: number[]; renewalWindowDays: number; observationStaleDays: number; conversionObservationDays: number };

export type ParameterValues = {
  market: MarketParameters;
  archetype: ArchetypeParameters;
  matching_rubric: RubricParameters;
  format_bands: { bands: FormatBand[] };
  fee_scenarios: { scenarios: FeeScenarioParameter[] };
  geo: GeoParameters;
  transaction: TransactionParameter;
  monitoring: MonitoringParameter;
};
export type ParameterKey = keyof ParameterValues;
export const PARAMETER_KEYS: ParameterKey[] = ["market", "archetype", "matching_rubric", "format_bands", "fee_scenarios", "geo", "transaction", "monitoring"];
export const isParameterKey = (v: unknown): v is ParameterKey => typeof v === "string" && (PARAMETER_KEYS as string[]).includes(v);

/**
 * Demo values. Sources: Paket 2 section 08 (demand weights 50/50, threshold 50), Paket 4 section 05
 * (fixed fee of Rp6 juta in the worked example). The remaining numbers are working proposals.
 */
export const DEMO_PARAMETERS: ParameterValues = {
  market: DEMO_MARKET_PARAMETERS,
  archetype: DEMO_ARCHETYPE_PARAMETERS,
  matching_rubric: DEMO_RUBRIC,
  format_bands: { bands: DEMO_FORMAT_BANDS },
  fee_scenarios: { scenarios: [{ key: "fixed-6m", label: "Simulasi A • fee tetap Rp6 juta per unit per tahun (angka contoh Paket 4)", basis: "fixed_per_unit_year", amount: 6_000_000 }] },
  geo: { minConfidence: 0.5, analysisRadius: 1000, archetypeRadius: 1000 },
  // Proposals DEC-309 and DEC-310: hold of 72 hours, sealed bids, an extra round on a tie. Not approved policy.
  transaction: { holdHours: 72, offerValidityDays: 14, offerValidityMaxDays: 90, bidMinOpenHours: 24, tieBreak: "additional_round" },
  // Working values of M6. No proposal in the packages names them; they stay demo until NFR decides.
  monitoring: { reminderDays: [180, 90, 30], renewalWindowDays: 180, observationStaleDays: 90, conversionObservationDays: 180 },
};
const DEMO_REASON = "Nilai contoh dari dokumentasi (status usulan). Bukan kebijakan resmi; berlaku sampai NFR menerbitkan versi yang disetujui.";

const number = z.number({ error: "validation.number" }).finite("validation.number");
const SCHEMAS: { [K in ParameterKey]: z.ZodType<ParameterValues[K]> } = {
  market: z.object({ demandWeights: z.object({ population: number.min(0).max(1), generators: number.min(0).max(1) }), demandHigh: number.min(0).max(100), supplyHigh: number.min(0).max(100), minGroup: number.int().min(1).max(10000) }),
  archetype: z.object({ minPlaces: number.int().min(1).max(1000), minShare: number.gt(0).max(1), residentialPercentile: number.min(0).max(100), transitMinPlaces: number.int().min(1).max(1000) }),
  matching_rubric: z.object({ spaceFullFitRatio: number.min(1).max(100), spaceFloorRatio: number.gt(1).max(1000), spaceFloorScore: number.min(0).max(100) }),
  format_bands: z.object({ bands: z.array(z.object({ key: z.string().min(1).max(40), minM2: number.min(0), maxM2: number.gt(0).nullable() })).min(1).max(12) }),
  fee_scenarios: z.object({ scenarios: z.array(z.object({ key: z.string().regex(/^[a-z0-9-]{2,40}$/, "validation.invalid"), label: z.string().trim().min(3).max(160), basis: z.enum(["fixed_per_unit_year", "share_of_rent"]), amount: number.min(0) })).min(1).max(12) }),
  transaction: z.object({ holdHours: number.int().min(1).max(720), offerValidityDays: number.int().min(1).max(365), offerValidityMaxDays: number.int().min(1).max(365), bidMinOpenHours: number.min(0).max(720), tieBreak: z.enum(["additional_round", "earliest_bid"]) }),
  monitoring: z.object({ reminderDays: z.array(number.int().min(1).max(730)).min(1).max(6), renewalWindowDays: number.int().min(1).max(730), observationStaleDays: number.int().min(1).max(730), conversionObservationDays: number.int().min(0).max(730) }),
  geo: z.object({ minConfidence: number.min(0).max(1), analysisRadius: z.union([z.literal(500), z.literal(1000), z.literal(3000), z.literal(5000)]), archetypeRadius: z.union([z.literal(500), z.literal(1000), z.literal(3000), z.literal(5000)]) }),
};

function problemOf<K extends ParameterKey>(key: K, v: ParameterValues[K]): string | null {
  if (key === "market") return marketParametersProblem(v as MarketParameters);
  if (key === "matching_rubric") { const r = v as RubricParameters; return r.spaceFloorRatio > r.spaceFullFitRatio ? null : "validation.rubric_order"; }
  if (key === "fee_scenarios") {
    const list = (v as ParameterValues["fee_scenarios"]).scenarios;
    if (new Set(list.map((s) => s.key)).size !== list.length) return "validation.duplicate";
    return list.some((s) => s.basis === "share_of_rent" && s.amount > 1) ? "validation.fee_share" : null;
  }
  if (key === "transaction") { const t = v as TransactionParameter; return t.offerValidityDays <= t.offerValidityMaxDays ? null : "validation.requirement_range"; }
  if (key === "monitoring") { const m = v as MonitoringParameter; return new Set(m.reminderDays).size === m.reminderDays.length ? null : "validation.duplicate"; }
  if (key === "format_bands") return (v as ParameterValues["format_bands"]).bands.some((b) => b.maxM2 !== null && b.maxM2 <= b.minM2) ? "validation.requirement_range" : null;
  return null;
}

export type ParameterVersion<K extends ParameterKey = ParameterKey> = {
  id: string; key: K; versionNo: number; params: ParameterValues[K]; status: "active" | "retired"; label: "demo" | "approved";
  reason: string; effectiveFrom: string; publishedBy: string | null; publishedAt: Date;
  /** Short reference stored with every result that used this version, e.g. "market@1". */
  ref: string;
};
type Raw = Record<string, unknown>;
const toVersion = (r: Raw): ParameterVersion => ({
  id: r.id as string, key: r.key as ParameterKey, versionNo: r.version_no as number, params: r.params as ParameterValues[ParameterKey], status: r.status as "active" | "retired",
  label: r.label as "demo" | "approved", reason: r.reason as string, effectiveFrom: r.effective_day as string, publishedBy: (r.published_by_name as string) ?? null, publishedAt: r.published_at as Date,
  ref: `${r.key}@${r.version_no}`,
});
const SELECT = `SELECT p.*, to_char(p.effective_from, 'YYYY-MM-DD') AS effective_day, a.name AS published_by_name FROM analysis_parameter p LEFT JOIN account a ON a.id = p.published_by`;

/** Writes the demo version of every parameter that has no version yet. Safe to run again. */
export async function ensureDemoParameters(q: Db = db): Promise<number> {
  let created = 0;
  for (const key of PARAMETER_KEYS) {
    const rows = await q.query(
      `INSERT INTO analysis_parameter (key, version_no, params, label, reason)
       SELECT $1, 1, $2, 'demo', $3 WHERE NOT EXISTS (SELECT 1 FROM analysis_parameter WHERE key = $1) RETURNING id`, [key, JSON.stringify(DEMO_PARAMETERS[key]), DEMO_REASON]);
    created += rows.length;
  }
  return created;
}

/** The active version of a parameter. Every analysis reads its numbers through this. */
export async function activeParameter<K extends ParameterKey>(key: K, q: Db = db): Promise<ParameterVersion<K>> {
  const [row] = await q.query<Raw>(`${SELECT} WHERE p.key = $1 AND p.status = 'active'`, [key]);
  if (!row) throw new AppError("not_configured", { detail: `analysis parameter ${key}` });
  return toVersion(row) as ParameterVersion<K>;
}

export async function activeParameters(q: Db = db): Promise<{ [K in ParameterKey]: ParameterVersion<K> }> {
  const rows = await q.query<Raw>(`${SELECT} WHERE p.status = 'active'`);
  const out = Object.fromEntries(rows.map((r) => [r.key, toVersion(r)])) as { [K in ParameterKey]: ParameterVersion<K> };
  for (const key of PARAMETER_KEYS) if (!out[key]) throw new AppError("not_configured", { detail: `analysis parameter ${key}` });
  return out;
}

export async function listParameters(actor: SessionActor, ctx: RequestContext = {}): Promise<{ active: ParameterVersion[]; history: ParameterVersion[]; canPublish: boolean }> {
  await authorize(db, actor, "parameter.read", {}, ctx, { type: "analysis_parameter" });
  const rows = (await db.query<Raw>(`${SELECT} ORDER BY p.key, p.version_no DESC`)).map(toVersion);
  return { active: rows.filter((r) => r.status === "active"), history: rows.filter((r) => r.status !== "active"), canPublish: actor.role === "manager" };
}

/**
 * Publishes a new version of one parameter. The previous version is retired, not changed.
 * Results already stored keep the reference of the version they used.
 */
export async function publishParameter(actor: SessionActor, input: { key: unknown; params: unknown; reason: unknown; label?: unknown }, ctx: RequestContext = {}): Promise<ParameterVersion> {
  await authorize(db, actor, "parameter.publish", {}, ctx, { type: "analysis_parameter" });
  if (!isParameterKey(input.key)) throw new AppError("invalid_input", { fieldErrors: { key: "validation.invalid" } });
  const key = input.key;
  const params = parse(SCHEMAS[key] as z.ZodType<ParameterValues[ParameterKey]>, input.params);
  const { reason } = parse(z.object({ reason: publishReason }), { reason: input.reason });
  const label = input.label === "approved" ? "approved" : "demo";
  const problem = problemOf(key, params as never);
  if (problem) throw new AppError("invalid_input", { fieldErrors: { params: problem } });
  return transaction(async (tx) => {
    const [last] = await tx.query<{ version_no: number }>("SELECT version_no FROM analysis_parameter WHERE key = $1 ORDER BY version_no DESC LIMIT 1 FOR UPDATE", [key]);
    await tx.query("UPDATE analysis_parameter SET status = 'retired' WHERE key = $1 AND status = 'active'", [key]);
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO analysis_parameter (key, version_no, params, label, reason, published_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [key, (last?.version_no ?? 0) + 1, JSON.stringify(params), label, reason, actor.accountId]);
    // Percentiles, expected counts and the archetype are stored per station with the numbers they were computed from.
    // New market, archetype or geo numbers recompute them in the same transaction, so no reading mixes two versions.
    // Loaded here, not at the top: enrichment.ts reads its parameters from this file.
    let profilesRefreshed = 0;
    if (key === "market" || key === "archetype" || key === "geo") profilesRefreshed = await (await import("./enrichment.ts")).refreshActiveProfiles(tx);
    await recordAudit(tx, { action: "parameter.publish", objectType: "analysis_parameter", objectId: row.id, actor: { accountId: actor.accountId, role: actor.role }, outcome: "success", reason, requestId: ctx.requestId, metadata: { key, version: (last?.version_no ?? 0) + 1, label, profilesRefreshed } });
    const [created] = await tx.query<Raw>(`${SELECT} WHERE p.id = $1`, [row.id]);
    return toVersion(created);
  });
}
