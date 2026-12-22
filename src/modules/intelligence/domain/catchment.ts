/**
 * Catchment indicators of one station: places and population within 500 m, 1 km, 3 km and 5 km.
 * Pure module: no I/O, unit tested.
 *
 * Two readings are kept apart for every radius:
 *   cumulative  everything inside the circle
 *   band        only what lies between the previous radius and this one
 * so nothing is counted twice when radii are compared (BR-035, BR-036).
 *
 * Coverage is tracked separately from the count. "No place found" is reported as zero only where
 * the source is known to cover the circle; where coverage is unknown the count is null and the
 * reader is told that data is missing (business rule 13, BR-036).
 */
import { bandIndex, type Box, circleAreaKm2, circleOverlapArea, circleRectangleArea, circleShareInBoxes, distanceMeters, metresPerDegree, RADII, type Radius } from "./geodesy.ts";
import { type PoiGroup, POI_GROUP_KEYS } from "./categories.ts";

export const COVERAGE_STATES = ["covered", "partial", "unknown"] as const;
export type Coverage = (typeof COVERAGE_STATES)[number];

/** A circle counts as covered when (almost) all of it lies inside the declared extent of the source. */
export const FULL_SHARE = 0.999;
export const coverageOf = (share: number | null): Coverage => (share === null || !(share > 0) ? "unknown" : share >= FULL_SHARE ? "covered" : "partial");

export type GroupCount = { cumulative: number; band: number; nearestM: number | null };
export type PoiMetrics = { coverage: Coverage; share: number; total: number | null; band: number | null; groups: Partial<Record<PoiGroup, GroupCount>> | null };
export type PopulationMetrics = {
  coverage: Coverage; share: number;
  /** Estimated residents inside the circle. Not footfall and not a count of customers. */
  total: number | null; band: number | null; densityKm2: number | null;
  /** Share of the circle that lies in grid cells with a population value. The rest is unsettled land or water in the source. */
  settledShare: number | null;
  /** True when the radius is not larger than one grid cell, so the estimate rests on one to four cells. */
  gridLimited: boolean;
};
export type RadiusMetrics = { radius: Radius; poi: PoiMetrics; population: PopulationMetrics };

export type PlaceNear = { group: PoiGroup; distanceM: number };

/**
 * Running count of places around one station. Fixed memory whatever the number of places, so a
 * whole country of places can be streamed past every station.
 */
export type PlaceCounter = { add: (group: PoiGroup, distanceM: number) => void; metrics: (shares: readonly (number | null)[]) => PoiMetrics[] };
const GROUP_INDEX = new Map<PoiGroup, number>(POI_GROUP_KEYS.map((k, i) => [k, i]));

export function createPlaceCounter(): PlaceCounter {
  const n = POI_GROUP_KEYS.length;
  const band = new Uint32Array(RADII.length);
  const groupBand = new Uint32Array(RADII.length * n);
  const nearest = new Float64Array(n).fill(Infinity);
  return {
    add(group, distanceM) {
      const i = bandIndex(distanceM);
      if (i === null) return;
      const g = GROUP_INDEX.get(group) ?? n - 1;
      band[i] += 1;
      groupBand[i * n + g] += 1;
      if (distanceM < nearest[g]) nearest[g] = distanceM;
    },
    metrics(shares) {
      let running = 0;
      const cumulative = new Uint32Array(n);
      return RADII.map((radius, i) => {
        running += band[i];
        const coverage = coverageOf(shares[i]);
        const perGroup: Partial<Record<PoiGroup, GroupCount>> = {};
        POI_GROUP_KEYS.forEach((key, g) => {
          cumulative[g] += groupBand[i * n + g];
          perGroup[key] = { cumulative: cumulative[g], band: groupBand[i * n + g], nearestM: nearest[g] <= radius ? nearest[g] : null };
        });
        if (coverage === "unknown") return { coverage, share: shares[i] ?? 0, total: null, band: null, groups: null };
        return { coverage, share: shares[i] ?? 0, total: running, band: band[i], groups: perGroup };
      });
    },
  };
}

/** Counts places per radius and per group. `shares[i]` is the covered share of circle i, or null when the source says nothing there. */
export function summarizePlaces(places: readonly PlaceNear[], shares: readonly (number | null)[]): PoiMetrics[] {
  const counter = createPlaceCounter();
  for (const p of places) counter.add(p.group, p.distanceM);
  return counter.metrics(shares);
}

/** One cell of the population grid. `population` null means the source has no value there (unsettled or water). */
export type PopulationCell = Box & { population: number | null };

/** Largest side of a grid cell in metres at a latitude: used to flag radii the grid cannot resolve. */
export const cellSizeM = (lat: number, cellDegrees: number): number => {
  const m = metresPerDegree(lat);
  return Math.max(m.lat, m.lng) * cellDegrees;
};

/**
 * Residents inside each radius: for every cell, population times the share of the cell's area
 * inside the circle. Assumes people are spread evenly inside a cell. `shares[i]` is the share of
 * circle i inside the extent of the population source.
 */
export function estimatePopulation(lat: number, lng: number, cells: readonly PopulationCell[], shares: readonly (number | null)[], cellDegrees: number): PopulationMetrics[] {
  const m = metresPerDegree(lat);
  const totals = RADII.map(() => 0);
  const settled = RADII.map(() => 0);
  for (const c of cells) {
    if (c.population === null) continue;
    const x1 = (c.west - lng) * m.lng, x2 = (c.east - lng) * m.lng, y1 = (c.south - lat) * m.lat, y2 = (c.north - lat) * m.lat;
    const cellArea = Math.abs((x2 - x1) * (y2 - y1));
    if (!(cellArea > 0)) continue;
    for (let i = RADII.length - 1; i >= 0; i--) {
      const inside = circleRectangleArea(RADII[i], x1, y1, x2, y2);
      if (inside <= 0) break;
      totals[i] += c.population * (inside / cellArea);
      settled[i] += inside;
    }
  }
  const limit = cellSizeM(lat, cellDegrees);
  return RADII.map((radius, i) => {
    const coverage = coverageOf(shares[i]);
    const gridLimited = radius <= limit;
    if (coverage === "unknown") return { coverage, share: shares[i] ?? 0, total: null, band: null, densityKm2: null, settledShare: null, gridLimited };
    return {
      coverage, share: shares[i] ?? 0, total: totals[i], band: totals[i] - (i === 0 ? 0 : totals[i - 1]), densityKm2: totals[i] / circleAreaKm2(radius),
      settledShare: Math.min(1, settled[i] / (Math.PI * radius * radius)), gridLimited,
    };
  });
}

/** Covered share of each of the four circles around a point, or null where the list of extents is absent. */
export const coverageShares = (lat: number, lng: number, extents: readonly Box[] | null): (number | null)[] =>
  RADII.map((r) => (extents === null ? null : circleShareInBoxes(lat, lng, r, extents)));

/** What a reader is shown for a count: the number when coverage is known, otherwise "data is missing". Never a silent zero. */
export type Shown<T> = { state: "value"; value: T; partial: boolean } | { state: "insufficient" };
export const shown = <T>(value: T | null, coverage: Coverage): Shown<T> =>
  value === null || coverage === "unknown" ? { state: "insufficient" } : { state: "value", value, partial: coverage === "partial" };

export type Point = { lat: number; lng: number };

/**
 * How much of a candidate's catchment is shared with another point's catchment of the same radius.
 * The share is relative to the candidate's circle, so the direction of the comparison is explicit:
 * overlap(A, B) reads "share of A's catchment that B also reaches". It indicates a risk of
 * cannibalisation and estimates no loss of sales (BR-039).
 */
export function overlapShare(candidate: Point, other: Point, radiusM: number): { distanceM: number; share: number } {
  const d = distanceMeters(candidate.lat, candidate.lng, other.lat, other.lng);
  return { distanceM: d, share: circleOverlapArea(radiusM, radiusM, d) / (Math.PI * radiusM * radiusM) };
}
