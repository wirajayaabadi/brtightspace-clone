/**
 * Versioned enrichment (GEO-01, GEO-02, GEO-03, GEO-07): places and population around every
 * station, computed once per data version and stored as catchment indicators.
 *
 * A version is built from two sources the caller hands in: a stream of places and a population
 * grid. This module does not know where they come from; scripts/geo reads the real files, the
 * fixture module supplies labelled synthetic data. Scope 'network' serves real stations, scope
 * 'fixture' serves synthetic stations, and the two are never mixed.
 *
 * Lifecycle: building -> ready -> active -> retired, or failed. One active version per scope.
 * Activating a version does not change indicators already stored under an older version.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { CATEGORY_RELATIONS, type GeneratorGroup, GENERATOR_KEYS, groupOfCategory, type PoiGroup, TAXONOMY_VERSION } from "../domain/categories.ts";
import { coverageShares, createPlaceCounter, estimatePopulation, type GroupCount, type PoiMetrics, type PopulationCell, type PopulationMetrics } from "../domain/catchment.ts";
import { boundingBox, type Box, distanceMeters, MAX_RADIUS, metresPerDegree, RADII } from "../domain/geodesy.ts";
import { classifyArchetype, expectedCount, percentileSorted, routeEvidence } from "../domain/market.ts";
import { activeParameters } from "./parameters.ts";

export type Scope = "network" | "fixture";
export type PlaceInput = { key: string; name: string | null; category: string | null; brand: string | null; confidence: number | null; lng: number; lat: number };
export type GridCell = PopulationCell & { col: number; row: number };
export type PopulationGrid = { cellDegrees: number; extent: Box[]; cellsIn: (box: Box) => GridCell[] };
export type EnrichmentInput = {
  label: string; scope: Scope;
  /** Null when no place source is available: place counts are then unknown everywhere, never zero. */
  places: AsyncIterable<PlaceInput> | Iterable<PlaceInput> | null;
  poiSource: Record<string, unknown> | null;
  poiExtent: Box[] | null;
  population: PopulationGrid | null;
  populationSource: Record<string, unknown> | null;
  note?: string | null; createdBy?: string | null;
};
export type EnrichmentStats = {
  stations: number; placesRead: number; placesBelowConfidence: number; placesInvalid: number; placesKept: number; stationPlacePairs: number;
  populationCells: number; catchments: number; seconds: { places: number; population: number; store: number; profiles: number; total: number };
};

const GRID = 0.05;
const cellKey = (lng: number, lat: number): string => `${Math.floor(lng / GRID)}:${Math.floor(lat / GRID)}`;
const BATCH = 4000;

type StationPoint = { id: string; lat: number; lng: number; mLat: number; mLng: number };

async function stationsOf(q: Db, scope: Scope): Promise<StationPoint[]> {
  const rows = await q.query<{ id: string; latitude: number; longitude: number }>(
    "SELECT id, latitude::float8 AS latitude, longitude::float8 AS longitude FROM station WHERE coordinate_state = 'ok' AND is_synthetic = $1 ORDER BY id", [scope === "fixture"]);
  return rows.map((r) => { const m = metresPerDegree(r.latitude); return { id: r.id, lat: r.latitude, lng: r.longitude, mLat: m.lat, mLng: m.lng }; });
}

/**
 * Builds one enrichment version and leaves it 'ready'. Long-running for the network scope:
 * meant for a command-line task, not for a request.
 */
export async function buildEnrichment(input: EnrichmentInput, options: { log?: (line: string) => void; q?: Db } = {}): Promise<{ versionId: string; stats: EnrichmentStats }> {
  const q = options.q ?? db;
  const log = options.log ?? (() => {});
  const started = Date.now();
  const params = await activeParameters(q);
  const minConfidence = params.geo.params.minConfidence;
  const [version] = await q.query<{ id: string }>(
    `INSERT INTO enrichment_version (label, scope, poi_source, population_source, poi_extent, population_extent, method, note, is_synthetic, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [input.label, input.scope, input.poiSource ? JSON.stringify(input.poiSource) : null, input.populationSource ? JSON.stringify(input.populationSource) : null,
      input.poiExtent ? JSON.stringify(input.poiExtent.map((b) => [b.west, b.south, b.east, b.north])) : null,
      input.population ? JSON.stringify(input.population.extent.map((b) => [b.west, b.south, b.east, b.north])) : null,
      JSON.stringify({ distance: "WGS84 ellipsoid (Vincenty inverse)", radii: RADII, bands: "band 1 = [0, 500 m]; band n = (previous radius, radius]", taxonomy: TAXONOMY_VERSION,
        population: "cell population × share of the cell's area inside the circle", coverage: "share of the circle inside the declared extent of the source", minConfidence, parameters: params.geo.ref,
        engine: "PostgreSQL core GiST on point/box; distances in the application (PostGIS not installed)" }),
      input.note ?? null, input.scope === "fixture", input.createdBy ?? null]);
  const versionId = version.id;
  try {
    const stations = await stationsOf(q, input.scope);
    const index = new Map<string, number[]>();
    stations.forEach((s, i) => { const k = cellKey(s.lng, s.lat); const list = index.get(k); if (list) list.push(i); else index.set(k, [i]); });
    const counters = stations.map(() => createPlaceCounter());
    const stats: EnrichmentStats = { stations: stations.length, placesRead: 0, placesBelowConfidence: 0, placesInvalid: 0, placesKept: 0, stationPlacePairs: 0, populationCells: 0, catchments: 0,
      seconds: { places: 0, population: 0, store: 0, profiles: 0, total: 0 } };

    // ---- places: every place is tested against the stations of its own grid cell and the eight around it.
    let t = Date.now();
    let batch: { key: string[]; name: (string | null)[]; category: (string | null)[]; grp: string[]; brand: (string | null)[]; confidence: (number | null)[]; lng: number[]; lat: number[] } =
      { key: [], name: [], category: [], grp: [], brand: [], confidence: [], lng: [], lat: [] };
    const flush = async () => {
      if (batch.key.length === 0) return;
      await q.query(
        `INSERT INTO poi (version_id, source_key, name, source_category, grp, brand, confidence, longitude, latitude)
         SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::real[], $8::float8[], $9::float8[])`,
        [versionId, batch.key, batch.name, batch.category, batch.grp, batch.brand, batch.confidence, batch.lng, batch.lat]);
      batch = { key: [], name: [], category: [], grp: [], brand: [], confidence: [], lng: [], lat: [] };
    };
    const limit2 = (MAX_RADIUS * 1.02) ** 2;
    if (input.places) {
      for await (const p of input.places) {
        stats.placesRead += 1;
        if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat) || !p.key) { stats.placesInvalid += 1; continue; }
        if (p.confidence !== null && p.confidence < minConfidence) { stats.placesBelowConfidence += 1; continue; }
        const cx = Math.floor(p.lng / GRID), cy = Math.floor(p.lat / GRID);
        const group: PoiGroup = groupOfCategory(p.category);
        let kept = false;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          const list = index.get(`${cx + dx}:${cy + dy}`);
          if (!list) continue;
          for (const i of list) {
            const s = stations[i];
            const x = (p.lng - s.lng) * s.mLng, y = (p.lat - s.lat) * s.mLat;
            if (x * x + y * y > limit2) continue;
            const d = distanceMeters(s.lat, s.lng, p.lat, p.lng);
            if (d > MAX_RADIUS) continue;
            counters[i].add(group, d);
            stats.stationPlacePairs += 1;
            kept = true;
          }
        }
        if (!kept) continue;
        stats.placesKept += 1;
        batch.key.push(p.key); batch.name.push(p.name ? p.name.slice(0, 200) : null); batch.category.push(p.category || null); batch.grp.push(group);
        batch.brand.push(p.brand ? p.brand.slice(0, 120) : null); batch.confidence.push(p.confidence); batch.lng.push(p.lng); batch.lat.push(p.lat);
        if (batch.key.length >= BATCH) await flush();
        if (stats.placesRead % 250_000 === 0) log(`tempat dibaca ${stats.placesRead}, disimpan ${stats.placesKept}`);
      }
      await flush();
    }
    stats.seconds.places = (Date.now() - t) / 1000;

    // ---- population: the grid cells that touch the largest circle of any station.
    t = Date.now();
    const cells = new Map<string, GridCell>();
    const population: PopulationMetrics[][] = [];
    for (const s of stations) {
      const shares = coverageShares(s.lat, s.lng, input.population ? input.population.extent : null);
      if (!input.population) { population.push(estimatePopulation(s.lat, s.lng, [], shares, 1 / 120)); continue; }
      const near = input.population.cellsIn(boundingBox(s.lat, s.lng, MAX_RADIUS));
      for (const c of near) cells.set(`${c.col}:${c.row}`, c);
      population.push(estimatePopulation(s.lat, s.lng, near, shares, input.population.cellDegrees));
    }
    stats.populationCells = cells.size;
    stats.seconds.population = (Date.now() - t) / 1000;

    // ---- store cells and catchments.
    t = Date.now();
    const all = [...cells.values()];
    for (let i = 0; i < all.length; i += BATCH) {
      const part = all.slice(i, i + BATCH);
      await q.query(
        `INSERT INTO population_cell (version_id, col, "row", west, south, east, north, population)
         SELECT $1, * FROM unnest($2::int[], $3::int[], $4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::real[])`,
        [versionId, part.map((c) => c.col), part.map((c) => c.row), part.map((c) => c.west), part.map((c) => c.south), part.map((c) => c.east), part.map((c) => c.north), part.map((c) => c.population)]);
    }
    type Row = { station: string; radius: number; poi: PoiMetrics; pop: PopulationMetrics };
    const rows: Row[] = [];
    stations.forEach((s, i) => {
      const poi = counters[i].metrics(coverageShares(s.lat, s.lng, input.places ? input.poiExtent : null));
      RADII.forEach((radius, r) => rows.push({ station: s.id, radius, poi: poi[r], pop: population[i][r] }));
    });
    for (let i = 0; i < rows.length; i += BATCH) {
      const part = rows.slice(i, i + BATCH);
      await q.query(
        `INSERT INTO catchment (station_id, version_id, radius_m, poi_coverage, poi_share, poi_total, poi_band, groups, population_coverage, population_share, population_total, population_band, settled_share, grid_limited)
         SELECT s, $1, r, pc, ps, pt, pb, g::jsonb, oc, os, ot, ob, ss, gl
         FROM unnest($2::uuid[], $3::int[], $4::text[], $5::real[], $6::int[], $7::int[], $8::text[], $9::text[], $10::real[], $11::float8[], $12::float8[], $13::real[], $14::boolean[])
              AS x(s, r, pc, ps, pt, pb, g, oc, os, ot, ob, ss, gl)`,
        [versionId, part.map((x) => x.station), part.map((x) => x.radius), part.map((x) => x.poi.coverage), part.map((x) => x.poi.share), part.map((x) => x.poi.total), part.map((x) => x.poi.band),
          part.map((x) => (x.poi.groups ? JSON.stringify(compact(x.poi.groups)) : null)), part.map((x) => x.pop.coverage), part.map((x) => x.pop.share), part.map((x) => x.pop.total), part.map((x) => x.pop.band),
          part.map((x) => x.pop.settledShare), part.map((x) => x.pop.gridLimited)]);
    }
    stats.catchments = rows.length;
    stats.seconds.store = (Date.now() - t) / 1000;

    t = Date.now();
    await refreshProfiles(q, versionId);
    stats.seconds.profiles = (Date.now() - t) / 1000;
    stats.seconds.total = (Date.now() - started) / 1000;
    await q.query("UPDATE enrichment_version SET status = 'ready', stats = $2 WHERE id = $1", [versionId, JSON.stringify(stats)]);
    return { versionId, stats };
  } catch (e) {
    await q.query("UPDATE enrichment_version SET status = 'failed', note = left(coalesce(note || ' • ', '') || $2, 900) WHERE id = $1", [versionId, `gagal: ${(e as Error).message}`]).catch(() => {});
    throw e;
  }
}

/** Stored form of the group counts: [cumulative, band, nearest metres or null]. Groups with nothing inside the radius are left out. */
type StoredGroups = Record<string, [number, number, number | null]>;
function compact(groups: Partial<Record<PoiGroup, GroupCount>>): StoredGroups {
  const out: StoredGroups = {};
  for (const [k, v] of Object.entries(groups)) if (v && v.cumulative > 0) out[k] = [v.cumulative, v.band, v.nearestM === null ? null : Math.round(v.nearestM)];
  return out;
}
export const groupCount = (groups: StoredGroups | null, key: string): GroupCount | null => {
  if (groups === null) return null;
  const v = groups[key];
  return v ? { cumulative: v[0], band: v[1], nearestM: v[2] } : { cumulative: 0, band: 0, nearestM: null };
};
const sumGroups = (groups: StoredGroups | null, keys: readonly string[]): number | null => (groups === null ? null : keys.reduce((n, k) => n + (groups[k]?.[0] ?? 0), 0));

// ------------------------------------------------------------------ location profiles

export type CategoryIndicators = {
  generators: number | null; generatorPct: number | null;
  /** Direct competitors inside the radius and their percentile in the comparison group (Supply Intensity). */
  direct: number | null; supplyPct: number | null;
  substitute: number | null; complementary: number | null;
  /** Count the comparison group's mix would predict for this location's number of places. */
  expected: number | null;
};
export type RadiusIndicators = { populationPct: number | null; poiPct: number | null; categories: Record<string, CategoryIndicators> };
export type ProfileIndicators = { params: Record<string, string>; radius: Record<string, RadiusIndicators> };

const ANALYSED = Object.entries(CATEGORY_RELATIONS).filter(([, r]) => r.direct.length > 0);
const ascending = (a: number, b: number) => a - b;

/**
 * Recomputes the reading of every station of a version against its comparison group: percentiles,
 * expected counts and the archetype indication. Uses the active analysis parameters and records
 * which versions it used. Run after a build and after market, archetype or geo parameters change.
 */
export async function refreshProfiles(q: Db, versionId: string): Promise<number> {
  const params = await activeParameters(q);
  const minGroup = params.market.params.minGroup;
  const stations = await q.query<{ id: string; city_key: string | null; name: string; address: string | null }>(
    "SELECT s.id, s.city_key, s.name, s.address FROM station s WHERE EXISTS (SELECT 1 FROM catchment c WHERE c.station_id = s.id AND c.version_id = $1) ORDER BY s.id", [versionId]);
  const rows = await q.query<{ station_id: string; radius_m: number; poi_total: number | null; groups: StoredGroups | null; population_total: number | null }>(
    "SELECT station_id, radius_m, poi_total, groups, population_total FROM catchment WHERE version_id = $1", [versionId]);
  const byStation = new Map<string, Map<number, (typeof rows)[number]>>();
  for (const r of rows) { let m = byStation.get(r.station_id); if (!m) byStation.set(r.station_id, (m = new Map())); m.set(r.radius_m, r); }

  const perCity = new Map<string, number>();
  for (const s of stations) if (s.city_key) perCity.set(s.city_key, (perCity.get(s.city_key) ?? 0) + 1);
  const groupOf = (s: { city_key: string | null }): string => (s.city_key && (perCity.get(s.city_key) ?? 0) >= minGroup ? `city:${s.city_key}` : "all");

  // Reference distributions per comparison group and radius.
  type Ref = { size: number; population: number[]; poi: number[]; generators: Record<string, number[]>; direct: Record<string, number[]>; sumTotal: number; sumDirect: Record<string, number> };
  const refs = new Map<string, Ref>();
  const refOf = (group: string, radius: number): Ref => {
    const k = `${group}|${radius}`;
    let r = refs.get(k);
    if (!r) refs.set(k, (r = { size: 0, population: [], poi: [], generators: {}, direct: {}, sumTotal: 0, sumDirect: {} }));
    return r;
  };
  for (const s of stations) for (const group of new Set([groupOf(s), "all"])) for (const radius of RADII) {
    const c = byStation.get(s.id)?.get(radius);
    const ref = refOf(group, radius);
    ref.size += 1;
    if (!c) continue;
    if (c.population_total !== null) ref.population.push(c.population_total);
    if (c.poi_total !== null) {
      ref.poi.push(c.poi_total);
      ref.sumTotal += c.poi_total;
      for (const [category, rel] of ANALYSED) {
        const direct = sumGroups(c.groups, rel.direct) ?? 0;
        (ref.generators[category] ??= []).push(sumGroups(c.groups, rel.generators) ?? 0);
        (ref.direct[category] ??= []).push(direct);
        ref.sumDirect[category] = (ref.sumDirect[category] ?? 0) + direct;
      }
    }
  }
  for (const r of refs.values()) {
    r.population.sort(ascending); r.poi.sort(ascending);
    for (const v of Object.values(r.generators)) v.sort(ascending);
    for (const v of Object.values(r.direct)) v.sort(ascending);
  }

  const archetypeRadius = params.geo.params.archetypeRadius;
  const out = stations.map((s) => {
    const own = groupOf(s);
    // A city group can be large enough by count and still lack data; then the whole version is the reference.
    const group = refOf(own, RADII[0]).size >= minGroup ? own : "all";
    const indicators: ProfileIndicators = { params: { market: params.market.ref, archetype: params.archetype.ref, geo: params.geo.ref }, radius: {} };
    for (const radius of RADII) {
      const c = byStation.get(s.id)?.get(radius);
      const ref = refOf(group, radius);
      const categories: Record<string, CategoryIndicators> = {};
      for (const [category, rel] of ANALYSED) {
        const known = c && c.poi_total !== null;
        const generators = known ? sumGroups(c.groups, rel.generators) : null;
        const direct = known ? sumGroups(c.groups, rel.direct) : null;
        categories[category] = {
          generators, generatorPct: percentileSorted(generators, ref.generators[category] ?? [], minGroup),
          direct, supplyPct: percentileSorted(direct, ref.direct[category] ?? [], minGroup),
          substitute: known ? sumGroups(c.groups, rel.substitute) : null, complementary: known ? sumGroups(c.groups, rel.complementary) : null,
          expected: known && ref.poi.length >= minGroup ? expectedCount(c.poi_total as number, ref.sumDirect[category] ?? 0, ref.sumTotal) : null,
        };
      }
      indicators.radius[String(radius)] = {
        populationPct: percentileSorted(c?.population_total ?? null, ref.population, minGroup), poiPct: percentileSorted(c?.poi_total ?? null, ref.poi, minGroup), categories };
    }
    const at = byStation.get(s.id)?.get(archetypeRadius);
    const generators = at && at.poi_total !== null ? Object.fromEntries(GENERATOR_KEYS.map((k) => [k, at.groups?.[k]?.[0] ?? 0])) as Partial<Record<GeneratorGroup, number>> : null;
    const route = routeEvidence(`${s.name} ${s.address ?? ""}`);
    const reading = classifyArchetype({ generators, populationPct: indicators.radius[String(archetypeRadius)].populationPct, routeText: route, mobilityEvidence: false }, params.archetype.params);
    return { id: s.id, group, size: refOf(group, RADII[0]).size, reading, route, indicators };
  });

  await q.query("DELETE FROM location_profile WHERE version_id = $1", [versionId]);
  for (let i = 0; i < out.length; i += 1000) {
    const part = out.slice(i, i + 1000);
    await q.query(
      `INSERT INTO location_profile (station_id, version_id, comparison_group, group_size, archetype, secondary_archetype, evidence, limitations, route_evidence, mobility_evidence, indicators)
       SELECT s, $1, g, n, a, b, e::jsonb, l::jsonb, r, false, i::jsonb
       FROM unnest($2::uuid[], $3::text[], $4::int[], $5::text[], $6::text[], $7::text[], $8::text[], $9::boolean[], $10::text[]) AS x(s, g, n, a, b, e, l, r, i)`,
      [versionId, part.map((x) => x.id), part.map((x) => x.group), part.map((x) => x.size), part.map((x) => x.reading.archetype), part.map((x) => x.reading.secondary),
        part.map((x) => JSON.stringify(x.reading.evidence)), part.map((x) => JSON.stringify(x.reading.limitations)), part.map((x) => x.route), part.map((x) => JSON.stringify(x.indicators))]);
  }
  return out.length;
}

/** Recomputes profiles of the active versions. Called after market, archetype or geo parameters are republished. */
export async function refreshActiveProfiles(q: Db = db): Promise<number> {
  let n = 0;
  for (const v of await q.query<{ id: string }>("SELECT id FROM enrichment_version WHERE status IN ('active', 'ready')")) n += await refreshProfiles(q, v.id);
  return n;
}

// ------------------------------------------------------------------ versions

export type EnrichmentVersion = {
  id: string; label: string; scope: Scope; status: "building" | "ready" | "active" | "retired" | "failed"; isSynthetic: boolean;
  poiSource: Record<string, unknown> | null; populationSource: Record<string, unknown> | null; method: Record<string, unknown>; stats: Partial<EnrichmentStats>;
  note: string | null; createdAt: Date; activatedAt: Date | null;
};
type Raw = Record<string, unknown>;
const toVersion = (r: Raw): EnrichmentVersion => ({
  id: r.id as string, label: r.label as string, scope: r.scope as Scope, status: r.status as EnrichmentVersion["status"], isSynthetic: r.is_synthetic as boolean,
  poiSource: (r.poi_source as Record<string, unknown>) ?? null, populationSource: (r.population_source as Record<string, unknown>) ?? null, method: (r.method as Record<string, unknown>) ?? {},
  stats: (r.stats as Partial<EnrichmentStats>) ?? {}, note: (r.note as string) ?? null, createdAt: r.created_at as Date, activatedAt: (r.activated_at as Date) ?? null,
});

/** The version that serves a station: the active one of its scope, or null when none has been activated. */
export async function activeVersion(q: Db, scope: Scope): Promise<EnrichmentVersion | null> {
  const [r] = await q.query<Raw>("SELECT * FROM enrichment_version WHERE scope = $1 AND status = 'active'", [scope]);
  return r ? toVersion(r) : null;
}

export async function listEnrichmentVersions(actor: SessionActor, ctx: RequestContext = {}): Promise<EnrichmentVersion[]> {
  await authorize(db, actor, "parameter.read", {}, ctx, { type: "enrichment_version" });
  return (await db.query<Raw>("SELECT * FROM enrichment_version ORDER BY created_at DESC LIMIT 50")).map(toVersion);
}

/** Makes a ready version the active one of its scope and retires the previous one. `actor` null: a command-line task. */
export async function activateEnrichment(actor: SessionActor | null, versionId: unknown, ctx: RequestContext = {}): Promise<EnrichmentVersion> {
  const id = parse(uuid, versionId);
  return transaction(async (tx) => {
    if (actor) await authorize(tx, actor, "enrichment.manage", {}, ctx, { type: "enrichment_version", id });
    const [v] = await tx.query<Raw>("SELECT * FROM enrichment_version WHERE id = $1 FOR UPDATE", [id]);
    if (!v) throw new AppError("not_found");
    if (v.status !== "ready" && v.status !== "retired") throw new AppError("enrichment_state", { detail: v.status as string });
    await tx.query("UPDATE enrichment_version SET status = 'retired', retired_at = now() WHERE scope = $1 AND status = 'active'", [v.scope]);
    const [row] = await tx.query<Raw>("UPDATE enrichment_version SET status = 'active', activated_at = now(), retired_at = NULL WHERE id = $1 RETURNING *", [id]);
    // Parameters may have been republished while this version was retired: its readings are recomputed with the numbers in force.
    if (v.status === "retired") await refreshProfiles(tx, id);
    await recordAudit(tx, { action: "enrichment.activate", objectType: "enrichment_version", objectId: id, actor: actor ? { accountId: actor.accountId, role: actor.role } : null,
      outcome: "success", requestId: ctx.requestId, metadata: { label: v.label as string, scope: v.scope as string } });
    return toVersion(row);
  });
}
