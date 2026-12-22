/**
 * Market reading of a location: category gap, demand potential, supply intensity, the
 * demand–supply matrix and the location archetype. Pure module: no I/O, unit tested.
 *
 * Every threshold and weight here is passed in as a parameter. The defaults are demo values from
 * Paket 2 (status: Proposed) and are stored as versioned configuration, never as policy.
 * A missing input is never replaced by zero and its weight is never moved to another input.
 */
import type { GeneratorGroup } from "./categories.ts";

// ------------------------------------------------------------------ category representation gap

export type CategoryGap = { actual: number; expected: number; defined: true; gapPct: number } | { actual: number; expected: number; defined: false; gapPct: null };

/**
 * Category Representation Gap = 100 × (Actual − Expected) / Expected.
 * When Expected is zero the gap is undefined: Actual is still reported, the gap is not (BR-040).
 */
export function categoryGap(actual: number, expected: number): CategoryGap {
  if (!(expected > 0)) return { actual, expected: Math.max(0, expected), defined: false, gapPct: null };
  return { actual, expected, defined: true, gapPct: (100 * (actual - expected)) / expected };
}

/** Expected count of a category in an area: the area's total times the category's share in the reference mix. */
export const expectedCount = (areaTotal: number, referenceCount: number, referenceTotal: number): number => (referenceTotal > 0 ? (areaTotal * referenceCount) / referenceTotal : 0);

// ------------------------------------------------------------------ percentile within a reference group

/**
 * Mid-rank percentile (0..100) of a value among reference values of comparable stations: the share
 * below it plus half the share equal to it. Null when the value is unknown or the group is smaller
 * than `minGroup`: a ranking against too few peers is not evidence.
 */
export function percentile(value: number | null, reference: readonly number[], minGroup: number): number | null {
  if (value === null || !Number.isFinite(value) || reference.length < Math.max(1, minGroup)) return null;
  let below = 0, equal = 0;
  for (const v of reference) {
    if (v < value) below += 1;
    else if (v === value) equal += 1;
  }
  return (100 * (below + equal / 2)) / reference.length;
}

/** Percentile of a value in an ascending-sorted reference, by binary search. Same result as `percentile`. */
export function percentileSorted(value: number | null, sorted: readonly number[], minGroup: number): number | null {
  if (value === null || !Number.isFinite(value) || sorted.length < Math.max(1, minGroup)) return null;
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < value) lo = mid + 1; else hi = mid; }
  const below = lo;
  hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] <= value) lo = mid + 1; else hi = mid; }
  return (100 * (below + (lo - below) / 2)) / sorted.length;
}

// ------------------------------------------------------------------ demand, supply and the matrix

export type MarketParameters = {
  /** Weights of the two demand inputs. Must add up to 1. Demo: 0.5 and 0.5. */
  demandWeights: { population: number; generators: number };
  /** A score at or above this counts as high. Demo: 50 for both axes. */
  demandHigh: number;
  supplyHigh: number;
  /** Smallest reference group a percentile may be computed against. */
  minGroup: number;
};
export const DEMO_MARKET_PARAMETERS: MarketParameters = { demandWeights: { population: 0.5, generators: 0.5 }, demandHigh: 50, supplyHigh: 50, minGroup: 20 };

export function marketParametersProblem(p: MarketParameters): string | null {
  const w = p.demandWeights;
  if (!(w.population >= 0) || !(w.generators >= 0) || Math.abs(w.population + w.generators - 1) > 1e-9) return "validation.weights_total";
  if (!(p.demandHigh >= 0 && p.demandHigh <= 100) || !(p.supplyHigh >= 0 && p.supplyHigh <= 100)) return "validation.threshold";
  if (!Number.isInteger(p.minGroup) || p.minGroup < 1) return "validation.min_group";
  return null;
}

/** Demand Potential (0..100): weighted mean of the population percentile and the percentile of relevant demand generators. Null when either is unknown. */
export function demandPotential(populationPct: number | null, generatorPct: number | null, p: MarketParameters): number | null {
  if (populationPct === null || generatorPct === null) return null;
  return p.demandWeights.population * populationPct + p.demandWeights.generators * generatorPct;
}

export const QUADRANTS = ["white_space", "competitive", "uncertain", "saturation_risk", "insufficient_data"] as const;
export type MarketQuadrant = (typeof QUADRANTS)[number];

export type MarketReading = {
  quadrant: MarketQuadrant;
  demand: number | null;
  supply: number | null;
  /** Machine-readable reasons, in the order they were found. */
  reasons: string[];
};

/**
 * Demand–Supply Opportunity Matrix.
 *
 *              supply low        supply high
 * demand high  white_space       competitive
 * demand low   uncertain         saturation_risk
 *
 * The market is not classified when either axis lacks evidence (BR-041). A transit location with
 * no mobility evidence is never classified as low demand from residents and places alone (BR-043).
 */
export function classifyMarket(input: { demand: number | null; supply: number | null; transit: boolean; mobilityEvidence: boolean; missing?: string[] }, p: MarketParameters): MarketReading {
  const reasons = [...(input.missing ?? [])];
  if (input.demand === null) reasons.push("demand_unknown");
  if (input.supply === null) reasons.push("supply_unknown");
  if (input.demand === null || input.supply === null) return { quadrant: "insufficient_data", demand: input.demand, supply: input.supply, reasons };
  const demandHigh = input.demand >= p.demandHigh;
  const supplyHigh = input.supply >= p.supplyHigh;
  if (input.transit && !input.mobilityEvidence) {
    reasons.push("transit_without_mobility_data");
    if (!demandHigh) return { quadrant: "insufficient_data", demand: null, supply: input.supply, reasons };
  }
  const quadrant: MarketQuadrant = demandHigh ? (supplyHigh ? "competitive" : "white_space") : supplyHigh ? "saturation_risk" : "uncertain";
  return { quadrant, demand: input.demand, supply: input.supply, reasons };
}

// ------------------------------------------------------------------ location archetype

export const ARCHETYPES = ["transit", "office", "education", "commercial", "tourism", "industrial", "health", "residential", "unclassified"] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export type ArchetypeParameters = {
  /** A generator group must have at least this many places within the radius to name the location. */
  minPlaces: number;
  /** ... and at least this share of all generator places counted. */
  minShare: number;
  /** Population percentile at or above which a location without a dominant generator reads as residential. */
  residentialPercentile: number;
  /**
   * Stations, airports and piers within the radius needed before places alone name a location "transit".
   * One mapped stop is weak evidence: the source tags many small or mislabelled places this way.
   */
  transitMinPlaces: number;
};
export const DEMO_ARCHETYPE_PARAMETERS: ArchetypeParameters = { minPlaces: 5, minShare: 0.35, residentialPercentile: 50, transitMinPlaces: 3 };

const GENERATOR_ARCHETYPE: Partial<Record<GeneratorGroup, Archetype>> = {
  office: "office", campus: "education", school: "education", shopping: "commercial", tourism: "tourism", industry: "industrial", health: "health",
};

/** Words in a station's own name or address that say it stands on a through route. */
const ROUTE_WORDS = /\b(rest\s*area|tol|toll|km\s*\d+|jalan\s+lintas|jalur\s+lintas|pantura|bypass|by\s*pass|ring\s*road|lingkar\s+luar)\b/i;
export const routeEvidence = (text: string | null | undefined): boolean => ROUTE_WORDS.test(text ?? "");

export type ArchetypeReading = { archetype: Archetype; secondary: Archetype | null; evidence: string[]; limitations: string[] };

/**
 * Indication of what kind of place a station stands in, from the generator places within 1 km,
 * the population percentile and the station's own address. It is an indication with its evidence
 * listed, not a verified classification.
 */
export function classifyArchetype(input: { generators: Partial<Record<GeneratorGroup, number>> | null; populationPct: number | null; routeText: boolean; mobilityEvidence: boolean }, p: ArchetypeParameters): ArchetypeReading {
  const evidence: string[] = [];
  const limitations: string[] = [];
  const g = input.generators;
  const transitPlaces = g?.transit ?? 0;
  const ranked: { archetype: Archetype; count: number }[] = [];
  if (g) {
    const byArchetype = new Map<Archetype, number>();
    let total = 0;
    for (const [group, archetype] of Object.entries(GENERATOR_ARCHETYPE) as [GeneratorGroup, Archetype][]) {
      const n = g[group] ?? 0;
      total += n;
      byArchetype.set(archetype, (byArchetype.get(archetype) ?? 0) + n);
    }
    for (const [archetype, count] of byArchetype) if (count >= p.minPlaces && total > 0 && count / total >= p.minShare) ranked.push({ archetype, count });
    ranked.sort((a, b) => b.count - a.count || a.archetype.localeCompare(b.archetype));
  } else limitations.push("poi_coverage_unknown");
  if (input.populationPct === null) limitations.push("population_unknown");

  let archetype: Archetype = "unclassified";
  let secondary: Archetype | null = null;
  const transitByPlaces = transitPlaces >= Math.max(1, p.transitMinPlaces);
  if (input.routeText || transitByPlaces) {
    archetype = "transit";
    if (input.routeText) evidence.push("address_names_through_route");
    if (transitByPlaces) evidence.push(`transit_places:${transitPlaces}`);
    // Residents and places say little about people passing through. Without traffic data the reading is limited.
    if (!input.mobilityEvidence) limitations.push("no_mobility_data");
    secondary = ranked[0]?.archetype ?? null;
  } else if (ranked.length > 0) {
    archetype = ranked[0].archetype;
    secondary = ranked[1]?.archetype ?? null;
    evidence.push(`dominant_generator:${ranked[0].archetype}:${ranked[0].count}`);
  } else if (input.populationPct !== null && input.populationPct >= p.residentialPercentile) {
    archetype = "residential";
    evidence.push(`population_percentile:${input.populationPct.toFixed(1)}`);
  }
  return { archetype, secondary, evidence, limitations };
}

// ------------------------------------------------------------------ generic format indication

export type FormatBand = { key: string; minM2: number; maxM2: number | null };
/** Size classes used to say which kind of format a vacant space could take. Demo parameters, not a product catalogue. */
export const DEMO_FORMAT_BANDS: FormatBand[] = [
  { key: "booth", minM2: 0, maxM2: 15 },
  { key: "kiosk", minM2: 15, maxM2: 40 },
  { key: "small_store", minM2: 40, maxM2: 100 },
  { key: "large_store", minM2: 100, maxM2: null },
];
/** Format bands that at least one vacant unit of known size could take. Units of unknown size contribute nothing: unknown is not zero. */
export function formatIndication(vacantSizesM2: readonly (number | null)[], bands: readonly FormatBand[]): { key: string; units: number }[] {
  return bands.map((b) => ({ key: b.key, units: vacantSizesM2.filter((s) => s !== null && s > b.minM2 && (b.maxM2 === null || s <= b.maxM2)).length })).filter((b) => b.units > 0);
}
