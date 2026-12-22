/**
 * Geodesy and plane geometry used by every spatial indicator. Pure module: no I/O, unit tested.
 *
 * Coordinates are WGS84 degrees, written latitude first in function arguments and longitude first
 * in stored points (x = longitude, y = latitude). Every distance is in metres on the WGS84
 * ellipsoid, the same model PostGIS `geography` uses, so results do not change when the spatial
 * engine does. See docs/brightmatch/GEOSPATIAL_METHODOLOGY.md.
 */

/** The four catchment radii, in metres. Fixed by the product documents, not a tunable parameter. */
export const RADII = [500, 1000, 3000, 5000] as const;
export type Radius = (typeof RADII)[number];
export const isRadius = (v: unknown): v is Radius => typeof v === "number" && (RADII as readonly number[]).includes(v);
export const MAX_RADIUS: Radius = 5000;

const A = 6378137;
const F = 1 / 298.257223563;
const B = A * (1 - F);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Geodesic distance in metres (Vincenty inverse on WGS84). Falls back to the mean-radius sphere when the iteration does not converge (near-antipodal points only). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (lat1 === lat2 && lng1 === lng2) return 0;
  const U1 = Math.atan((1 - F) * Math.tan(rad(lat1)));
  const U2 = Math.atan((1 - F) * Math.tan(rad(lat2)));
  const L = rad(lng2 - lng1);
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
  let lambda = L, previous = 0, iterations = 0;
  let sinSigma = 0, cosSigma = 0, sigma = 0, cos2Alpha = 0, cos2SigmaM = 0;
  do {
    const sinL = Math.sin(lambda), cosL = Math.cos(lambda);
    sinSigma = Math.hypot(cosU2 * sinL, cosU1 * sinU2 - sinU1 * cosU2 * cosL);
    if (sinSigma === 0) return 0;
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosL;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinL) / sinSigma;
    cos2Alpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cos2Alpha === 0 ? 0 : cosSigma - (2 * sinU1 * sinU2) / cos2Alpha;
    const C = (F / 16) * cos2Alpha * (4 + F * (4 - 3 * cos2Alpha));
    previous = lambda;
    lambda = L + (1 - C) * F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  } while (Math.abs(lambda - previous) > 1e-12 && ++iterations < 200);
  if (iterations >= 200) return sphereDistance(lat1, lng1, lat2, lng2);
  const u2 = (cos2Alpha * (A * A - B * B)) / (B * B);
  const kA = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const kB = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const deltaSigma = kB * sinSigma * (cos2SigmaM + (kB / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)
    - (kB / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
  return B * kA * (sigma - deltaSigma);
}

function sphereDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const p1 = rad(lat1), p2 = rad(lat2);
  const a = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371008.8 * 2 * Math.asin(Math.sqrt(a));
}

/** Metres per degree of latitude and of longitude at a latitude (WGS84 series). Used for local planes of a few kilometres. */
export function metresPerDegree(lat: number): { lat: number; lng: number } {
  const p = rad(lat);
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p),
    lng: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p),
  };
}

/** A latitude/longitude box that certainly contains the circle. For index prefilters only: the exact test is `distanceMeters`. */
export function boundingBox(lat: number, lng: number, radiusM: number): { west: number; south: number; east: number; north: number } {
  const m = metresPerDegree(lat);
  const dLat = (radiusM * 1.01) / m.lat;
  const dLng = (radiusM * 1.01) / Math.max(m.lng, 1);
  return { west: lng - dLng, south: lat - dLat, east: lng + dLng, north: lat + dLat };
}

/**
 * Index of the distance band a distance falls in, or null beyond the largest radius.
 * An object exactly on a radius belongs to that circle: band 0 is [0, 500], every later band
 * excludes its lower bound, e.g. (500, 1000]. Distances are compared unrounded.
 */
export function bandIndex(distanceM: number): number | null {
  if (!(distanceM >= 0)) return null;
  for (let i = 0; i < RADII.length; i++) if (distanceM <= RADII[i]) return i;
  return null;
}

/** Counts per band and per cumulative radius. Each object is counted once per band, so cumulative[i] = sum of band[0..i]. */
export function countByRadius(distances: Iterable<number>): { band: number[]; cumulative: number[] } {
  const band = RADII.map(() => 0);
  for (const d of distances) {
    const i = bandIndex(d);
    if (i !== null) band[i] += 1;
  }
  let running = 0;
  return { band, cumulative: band.map((n) => (running += n)) };
}

/** Area of a circle in square kilometres and of the ring between two radii. */
export const circleAreaKm2 = (radiusM: number): number => (Math.PI * radiusM * radiusM) / 1e6;
export const bandAreaKm2 = (index: number): number => circleAreaKm2(RADII[index]) - (index === 0 ? 0 : circleAreaKm2(RADII[index - 1]));

/** Antiderivative of sqrt(r² − x²). */
const segment = (x: number, r: number): number => 0.5 * (x * Math.sqrt(Math.max(0, r * r - x * x)) + r * r * Math.asin(Math.max(-1, Math.min(1, x / r))));

/**
 * Exact area of the intersection of a circle centred on the origin and an axis-aligned rectangle,
 * in the units of the inputs squared. Integrates the clipped chord piecewise between the points
 * where the circle crosses the rectangle's horizontal edges.
 */
export function circleRectangleArea(r: number, x1: number, y1: number, x2: number, y2: number): number {
  const left = Math.max(Math.min(x1, x2), -r), right = Math.min(Math.max(x1, x2), r);
  const low = Math.min(y1, y2), high = Math.max(y1, y2);
  if (!(r > 0) || left >= right || low >= r || high <= -r) return 0;
  const cuts = new Set<number>([left, right]);
  for (const y of [low, high]) {
    if (Math.abs(y) < r) {
      const x = Math.sqrt(r * r - y * y);
      for (const c of [-x, x]) if (c > left && c < right) cuts.add(c);
    }
  }
  const xs = [...cuts].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1], mid = (a + b) / 2;
    const s = Math.sqrt(Math.max(0, r * r - mid * mid));
    const topIsArc = s < high, bottomIsArc = -s > low;
    if ((topIsArc ? s : high) <= (bottomIsArc ? -s : low)) continue;
    const arc = segment(b, r) - segment(a, r);
    area += (topIsArc ? arc : high * (b - a)) - (bottomIsArc ? -arc : low * (b - a));
  }
  return area;
}

/** Area shared by two circles whose centres are `d` apart. */
export function circleOverlapArea(r1: number, r2: number, d: number): number {
  if (!(r1 > 0) || !(r2 > 0)) return 0;
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) ** 2;
  const a1 = Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1));
  const a2 = Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2));
  return r1 * r1 * a1 + r2 * r2 * a2 - 0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
}

export type Box = { west: number; south: number; east: number; north: number };

/** Share (0..1) of a circle around a point that lies inside a union of non-overlapping latitude/longitude boxes. */
export function circleShareInBoxes(lat: number, lng: number, radiusM: number, boxes: readonly Box[]): number {
  const m = metresPerDegree(lat);
  const total = Math.PI * radiusM * radiusM;
  let inside = 0;
  for (const b of boxes) inside += circleRectangleArea(radiusM, (b.west - lng) * m.lng, (b.south - lat) * m.lat, (b.east - lng) * m.lng, (b.north - lat) * m.lat);
  return Math.max(0, Math.min(1, inside / total));
}
