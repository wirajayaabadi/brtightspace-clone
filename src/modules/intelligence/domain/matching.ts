/**
 * Commercial matching of one business format against one unit. Pure module: no I/O, unit tested.
 *
 * Two separate steps, in this order:
 *   1. Screening   explicit brief -> mandatory requirements -> data sufficiency. Decides eligibility.
 *   2. Scoring     five indicators (space, commercial, location, competition, preference), each
 *                  0..100, weighted by the category's weight set. Only for eligible candidates.
 * A high score can never rescue a failed mandatory requirement, because a candidate that fails
 * screening is never scored (business rule 8, BR-047).
 *
 * Requirements come from the confirmed brief only. Nothing here reads where a brand operates today
 * (business rule 22). A missing fact stays missing: it is not zero and its weight is not moved to
 * another indicator (business rule 13). Rubric numbers are demo parameters (status: Proposed).
 */
import type { Criterion, Operator, RequirementKind, RequirementValue } from "../../partner/domain/requirements.ts";

// ------------------------------------------------------------------ weights

export const INDICATORS = ["space", "commercial", "location", "competition", "preference"] as const;
export type Indicator = (typeof INDICATORS)[number];
export type Weights = Record<Indicator, number>;

/** The worked example of Paket 2: weights in percent. Demo values until NFR publishes its own per category. */
export const DEMO_WEIGHTS: Weights = { space: 25, commercial: 25, location: 30, competition: 10, preference: 10 };
export const WEIGHT_TOLERANCE = 1e-6;

export const weightsFromArray = (values: readonly number[]): Weights | null =>
  values.length === INDICATORS.length ? (Object.fromEntries(INDICATORS.map((k, i) => [k, values[i]])) as Weights) : null;
export const weightsToArray = (w: Weights): number[] => INDICATORS.map((k) => w[k]);

/** A weight set may be published only when every weight is a non-negative number and they add up to exactly 100 (BR-046). */
export function weightsProblem(w: Weights | null): string | null {
  if (!w) return "validation.weights_count";
  for (const k of INDICATORS) if (typeof w[k] !== "number" || !Number.isFinite(w[k]) || w[k] < 0) return "validation.weights_negative";
  const total = INDICATORS.reduce((sum, k) => sum + w[k], 0);
  return Math.abs(total - 100) > WEIGHT_TOLERANCE ? "validation.weights_total" : null;
}

// ------------------------------------------------------------------ facts and requirements

export type TariffFact = { annualAmount: number | null; final: boolean };
export type UnitFacts = {
  sizeM2: number | null; heightM: number | null; electricityW: number | null; position: string | null; rentPeriod: string | null;
  cityKey: string | null; cityName: string | null;
  /** Null when no tariff is on record or the tariff is "on request". */
  tariff: TariffFact | null;
  /** Distance to the nearest declared outlet of the same brand. Null when the brand has declared no outlet. */
  ownOutletDistanceM: number | null;
  /** The record is held for reconciliation: its facts are not relied on. */
  underReview: boolean;
  /** Availability as the marketplace shows it. */
  availability: "available" | "upcoming" | "needs_confirmation" | "occupied";
};
export type Rule = { criterion: Criterion; operator: Operator; value: RequirementValue; kind: RequirementKind; note?: string | null };

export type Outcome = "pass" | "fail" | "unknown";
const normal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

function compareNumber(fact: number | null, operator: Operator, v: RequirementValue): Outcome {
  if (fact === null || !Number.isFinite(fact)) return "unknown";
  if (operator === "min") return typeof v.value === "number" ? (fact >= v.value ? "pass" : "fail") : "unknown";
  if (operator === "max") return typeof v.value === "number" ? (fact <= v.value ? "pass" : "fail") : "unknown";
  if (operator === "between") return typeof v.min === "number" && typeof v.max === "number" ? (fact >= v.min && fact <= v.max ? "pass" : "fail") : "unknown";
  return "unknown";
}
function compareChoice(fact: string | null, operator: Operator, v: RequirementValue): Outcome {
  if (fact === null || fact === "") return "unknown";
  if (operator === "equals") return typeof v.value === "string" ? (normal(fact) === normal(v.value) ? "pass" : "fail") : "unknown";
  if (operator === "one_of") return Array.isArray(v.values) ? (v.values.some((x) => normal(x) === normal(fact)) ? "pass" : "fail") : "unknown";
  return "unknown";
}

/** Tests one stated requirement against the facts of a unit. Compared unrounded. */
export function evaluateRule(rule: Rule, f: UnitFacts): Outcome {
  switch (rule.criterion) {
    case "size_m2": return compareNumber(f.sizeM2, rule.operator, rule.value);
    case "height_m": return compareNumber(f.heightM, rule.operator, rule.value);
    case "electricity_w": return compareNumber(f.electricityW, rule.operator, rule.value);
    case "position": return compareChoice(f.position, rule.operator, rule.value);
    case "rent_period": return compareChoice(f.rentPeriod, rule.operator, rule.value);
    case "city": {
      const byName = compareChoice(f.cityName, rule.operator, rule.value);
      return byName === "pass" ? byName : f.cityKey !== null && compareChoice(f.cityKey, rule.operator, rule.value) === "pass" ? "pass" : byName;
    }
    case "annual_rent": return compareNumber(f.tariff?.annualAmount ?? null, rule.operator, rule.value);
    // The brand knows only the outlets it has declared. With none declared there is nothing nearer than the stated distance.
    case "own_outlet_distance_m": return f.ownOutletDistanceM === null ? "pass" : compareNumber(f.ownOutletDistanceM, rule.operator, rule.value);
  }
}

// ------------------------------------------------------------------ screening

export const ELIGIBILITIES = ["eligible", "conditionally_eligible", "ineligible", "insufficient_data"] as const;
export type Eligibility = (typeof ELIGIBILITIES)[number];

export const STAGES = ["brief", "mandatory", "data_sufficiency", "physical", "commercial", "location", "competition", "preference"] as const;
export type Stage = (typeof STAGES)[number];

/** A reason: a stable code, the stage that produced it and, where one exists, what would resolve it. */
export type Reason = { code: string; stage: Stage; criterion?: Criterion; action?: string };

export type Screening = { eligibility: Eligibility; reasons: Reason[]; outcomes: { criterion: Criterion; kind: RequirementKind; outcome: Outcome }[] };

const ACTION_FOR_UNKNOWN: Partial<Record<Criterion, string>> = {
  size_m2: "ask_dealer_size", height_m: "ask_dealer_height", position: "ask_dealer_position", rent_period: "ask_dealer_tariff", annual_rent: "ask_dealer_tariff", city: "complete_station_city",
};

/**
 * Screening, in the order of Paket 2 section 07 (first condition met wins):
 *   a mandatory requirement proven to fail            -> ineligible, even when other facts are missing
 *   a deciding fact is missing                         -> insufficient_data
 *   a requirement with a permitted alternative is open -> conditionally_eligible
 *   otherwise                                          -> eligible
 * Electricity can never be mandatory, so missing electricity data alone never holds a candidate back (business rule 12).
 */
export function screen(rules: readonly Rule[], f: UnitFacts): Screening {
  const reasons: Reason[] = [];
  const outcomes = rules.map((r) => ({ criterion: r.criterion, kind: r.kind, outcome: evaluateRule(r, f) }));
  const failed = outcomes.filter((o) => o.kind === "mandatory" && o.outcome === "fail");
  for (const o of failed) reasons.push({ code: "mandatory_failed", stage: "mandatory", criterion: o.criterion });
  for (const o of outcomes.filter((x) => x.kind === "mandatory" && x.outcome === "pass")) reasons.push({ code: "mandatory_met", stage: "mandatory", criterion: o.criterion });
  if (rules.some((r) => r.criterion === "annual_rent" && r.kind === "mandatory") && f.tariff && f.tariff.annualAmount !== null && !f.tariff.final) reasons.push({ code: "tariff_not_final", stage: "mandatory", criterion: "annual_rent", action: "confirm_final_tariff" });

  const unknown = outcomes.filter((o) => (o.kind === "mandatory" || o.kind === "alternative") && o.outcome === "unknown");
  for (const o of unknown) reasons.push({ code: o.kind === "mandatory" ? "mandatory_unknown" : "alternative_unknown", stage: "data_sufficiency", criterion: o.criterion, action: ACTION_FOR_UNKNOWN[o.criterion] });
  if (f.underReview) reasons.push({ code: "unit_under_review", stage: "data_sufficiency", action: "resolve_data_issue" });
  if (f.availability === "needs_confirmation") reasons.push({ code: "availability_unconfirmed", stage: "data_sufficiency", action: "ask_dealer_availability" });

  const open = outcomes.filter((o) => o.kind === "alternative" && o.outcome === "fail");
  for (const o of open) reasons.push({ code: "alternative_open", stage: "mandatory", criterion: o.criterion, action: "agree_alternative" });

  let eligibility: Eligibility = "eligible";
  if (failed.length > 0) eligibility = "ineligible";
  else if (unknown.length > 0 || f.underReview || f.availability === "needs_confirmation") eligibility = "insufficient_data";
  else if (open.length > 0) eligibility = "conditionally_eligible";
  return { eligibility, reasons, outcomes };
}

// ------------------------------------------------------------------ indicators

export type RubricParameters = {
  /** Space: a unit up to this multiple of the stated minimum still counts as a full fit. */
  spaceFullFitRatio: number;
  /** Space: at this multiple or more the score reaches its floor. */
  spaceFloorRatio: number;
  spaceFloorScore: number;
};
export const DEMO_RUBRIC: RubricParameters = { spaceFullFitRatio: 1.5, spaceFloorRatio: 4, spaceFloorScore: 40 };

const clamp = (v: number) => Math.max(0, Math.min(100, v));

/**
 * Space: how closely the unit's size fits the stated need. The mandatory minimum is a gate and
 * earns nothing here; this measures floor area paid for beyond the need. Null when the brief
 * states no size or the unit's size is unknown.
 */
export function spaceScore(rules: readonly Rule[], f: UnitFacts, p: RubricParameters): number | null {
  const size = rules.find((r) => r.criterion === "size_m2");
  if (!size || f.sizeM2 === null) return null;
  const need = size.operator === "min" ? size.value.value : size.operator === "between" ? size.value.min : null;
  const cap = size.operator === "max" ? size.value.value : size.operator === "between" ? size.value.max : null;
  if (typeof cap === "number" && f.sizeM2 > cap) return clamp((100 * cap) / f.sizeM2);
  if (typeof need !== "number") return 100;
  if (f.sizeM2 < need) return clamp((100 * f.sizeM2) / need);
  const ratio = f.sizeM2 / need;
  if (ratio <= p.spaceFullFitRatio) return 100;
  if (ratio >= p.spaceFloorRatio) return p.spaceFloorScore;
  return 100 - ((ratio - p.spaceFullFitRatio) / (p.spaceFloorRatio - p.spaceFullFitRatio)) * (100 - p.spaceFloorScore);
}

/**
 * Commercial: 100 minus the percentile of the unit's yearly tariff per square metre among
 * comparable units. Uses published tariffs only, never the tenant's private ceiling, so a reader
 * of the breakdown learns nothing about that ceiling.
 */
export const commercialScore = (pricePercentile: number | null): number | null => (pricePercentile === null ? null : clamp(100 - pricePercentile));
/** Location: the Demand Potential of the station for the brand's category. */
export const locationScore = (demandPotential: number | null): number | null => (demandPotential === null ? null : clamp(demandPotential));
/** Competition: 100 minus the Supply Intensity of direct competitors. */
export const competitionScore = (supplyIntensity: number | null): number | null => (supplyIntensity === null ? null : clamp(100 - supplyIntensity));

/**
 * Preference: share of the stated preferences the unit meets, among those that can be tested.
 * With no preference stated nothing is violated and the score is 100 for every unit alike.
 * Null when preferences are stated but none can be tested.
 */
export function preferenceScore(outcomes: Screening["outcomes"]): { score: number | null; met: Criterion[]; unmet: Criterion[]; unknown: Criterion[] } {
  const prefs = outcomes.filter((o) => o.kind === "preference");
  const met = prefs.filter((o) => o.outcome === "pass").map((o) => o.criterion);
  const unmet = prefs.filter((o) => o.outcome === "fail").map((o) => o.criterion);
  const unknown = prefs.filter((o) => o.outcome === "unknown").map((o) => o.criterion);
  if (prefs.length === 0) return { score: 100, met, unmet, unknown };
  const testable = met.length + unmet.length;
  return { score: testable === 0 ? null : (100 * met.length) / testable, met, unmet, unknown };
}

// ------------------------------------------------------------------ score

export type IndicatorValues = Record<Indicator, number | null>;
export type Breakdown = { indicator: Indicator; value: number | null; weight: number; contribution: number | null }[];
export type Score = { score: number | null; breakdown: Breakdown; missing: Indicator[] };

/**
 * Matching Score = sum of weight × indicator / 100, compared unrounded.
 * Computed only when every indicator with a positive weight is available. Otherwise the score is
 * null and the candidate stays eligible with its ranking pending.
 */
export function matchingScore(values: IndicatorValues, weights: Weights): Score {
  const breakdown: Breakdown = INDICATORS.map((k) => ({ indicator: k, value: values[k], weight: weights[k], contribution: values[k] === null ? null : (weights[k] * values[k]!) / 100 }));
  const missing = INDICATORS.filter((k) => weights[k] > 0 && values[k] === null);
  if (missing.length > 0) return { score: null, breakdown, missing };
  return { score: breakdown.reduce((sum, b) => sum + (b.weight > 0 ? b.contribution! : 0), 0), breakdown, missing };
}

export type Ranked<T> = T & { rank: number | null };
/**
 * Ranks scored candidates. Equal scores share a rank; inside a tie the order is the unit id, so
 * the display is stable. Candidates without a score follow, unranked.
 */
export function rank<T extends { unitId: string; score: number | null }>(items: readonly T[]): Ranked<T>[] {
  const scored = items.filter((i) => i.score !== null).sort((a, b) => b.score! - a.score! || a.unitId.localeCompare(b.unitId));
  const rest = items.filter((i) => i.score === null).sort((a, b) => a.unitId.localeCompare(b.unitId));
  let current = 0;
  const ranked = scored.map((item, i) => {
    if (i === 0 || item.score !== scored[i - 1].score) current = i + 1;
    return { ...item, rank: current };
  });
  return [...ranked, ...rest.map((item) => ({ ...item, rank: null }))];
}

// ------------------------------------------------------------------ what-if

/**
 * Applies what-if overrides to a copy of the brief's rules: an override replaces the rule for the
 * same criterion or adds one. The brief itself is never changed (BR-050).
 */
export function applyOverrides(rules: readonly Rule[], overrides: readonly Rule[]): Rule[] {
  const byCriterion = new Map(rules.map((r) => [r.criterion, { ...r }]));
  for (const o of overrides) byCriterion.set(o.criterion, { ...o });
  return [...byCriterion.values()];
}

/**
 * Fingerprint input of a run: two runs with the same brief version, rules, weights, parameters,
 * data versions and candidate set are the same evaluation and produce one set of notifications (BR-044).
 */
export const runFingerprintInput = (x: { briefId: string; briefVersion: number; mode: string; rules: readonly Rule[]; weightSetId: string; parameterVersion: string; enrichment: string[]; catalogVersion: number; units: readonly string[] | null }): string =>
  JSON.stringify([x.briefId, x.briefVersion, x.mode, [...x.rules].sort((a, b) => a.criterion.localeCompare(b.criterion)).map((r) => [r.criterion, r.operator, r.value, r.kind]), x.weightSetId, x.parameterVersion,
    [...x.enrichment].sort(), x.catalogVersion, x.units ? [...x.units].sort() : null]);
