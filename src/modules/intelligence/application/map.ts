/**
 * Geospatial workspace read model (GEO-01, MKT-09): what the map shows inside the current view.
 *
 * Nothing is sent wholesale. Every request carries the bounding box and zoom of the view; stations
 * are filtered to it and clustered on a grid at low zoom, and place and population layers are
 * aggregated in the database with the spatial index, with a cap on what one answer may carry.
 */
import { db, type Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, z } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { catalog, type Catalog, type Lahan } from "../../inventory/index.ts";
import { CATEGORY_RELATIONS, relationsOf } from "../domain/categories.ts";
import type { Box } from "../domain/geodesy.ts";
import { type Archetype, ARCHETYPES, classifyMarket, demandPotential, type MarketQuadrant, QUADRANTS } from "../domain/market.ts";
import { activeVersion } from "./enrichment.ts";
import { activeParameters } from "./parameters.ts";

export const MAP_LAYERS = ["stations", "vacancy", "rental", "tenants", "opportunity", "population", "places", "competitors"] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];

/** Public facts of a station that the map colours by, derived once per catalogue version. */
export type StationFacts = {
  vacant: number; upcoming: number; occupied: number; total: number;
  /** Median annual tariff per m² over vacant units with a final tariff and a known size. Null when none qualifies. */
  ratePerM2: number | null; rateUnits: number;
  tenants: string[];
};
const factsCache = new WeakMap<Catalog, Map<string, StationFacts>>();
const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
/**
 * Yearly tariff per m² as published for a unit: the amount on record whatever its mode (fixed, listed,
 * starting from), or null when no amount is on record or the size is unknown. Most imported tariffs
 * are "listed": the source states an amount without saying it is final. Readers are told so.
 */
export const publishedRatePerM2 = (u: Lahan): number | null => (u.tarif && u.tarif.annualAmount !== null && u.luas !== null && u.luas > 0 ? u.tarif.annualAmount / u.luas : null);

export function stationFacts(c: Catalog): Map<string, StationFacts> {
  let m = factsCache.get(c);
  if (m) return m;
  m = new Map();
  for (const s of c.spbu) {
    const units = c.lahanPerSpbu.get(s.id) ?? [];
    const rates: number[] = [];
    // A unit under review is left out of aggregates (BR-016).
    for (const u of units) if (u.label === "available" && !u.diperiksa) { const rate = publishedRatePerM2(u); if (rate !== null) rates.push(rate); }
    m.set(s.uuid, {
      vacant: units.filter((u) => u.label === "available" && !u.diperiksa).length, upcoming: units.filter((u) => u.label === "upcoming").length,
      occupied: units.filter((u) => u.label === "occupied").length, total: units.length, ratePerM2: median(rates), rateUnits: rates.length,
      tenants: [...new Set(units.filter((u) => u.label === "occupied" && u.outlet).map((u) => u.outlet))].slice(0, 8),
    });
  }
  factsCache.set(c, m);
  return m;
}

/** Published tariff per m² of every vacant unit: the reference the commercial indicator of matching ranks against. */
const ratesCache = new WeakMap<Catalog, number[]>();
export function networkRates(c: Catalog): number[] {
  let r = ratesCache.get(c);
  if (!r) {
    r = [];
    for (const u of c.lahan) if (u.label === "available" && !u.diperiksa && !u.simulasi) { const rate = publishedRatePerM2(u); if (rate !== null) r.push(rate); }
    r.sort((a, b) => a - b);
    ratesCache.set(c, r);
  }
  return r;
}

// ------------------------------------------------------------------ market reading of the whole network, cached

export type NetworkReading = { quadrant: MarketQuadrant; demand: number | null; supply: number | null; archetype: Archetype };
type ReadingCache = { key: string; at: number; data: Map<string, NetworkReading> };
const holder = ((globalThis as unknown as { __brightspaceReadings?: Map<string, ReadingCache> }).__brightspaceReadings ??= new Map());

/**
 * Quadrant of one business category for every station with a profile, at the analysis radius.
 * Kept in memory per data version and parameter version; one query rebuilds it.
 */
export async function networkReadings(q: Db, category: string): Promise<Map<string, NetworkReading>> {
  const params = await activeParameters(q);
  const versions = [await activeVersion(q, "network"), await activeVersion(q, "fixture")].filter((v) => v !== null);
  const radius = params.geo.params.analysisRadius;
  const key = [category, radius, params.market.ref, params.archetype.ref, ...versions.map((v) => v.id)].join("|");
  const hit = holder.get(category);
  if (hit && hit.key === key && Date.now() - hit.at < 60_000) return hit.data;
  const data = new Map<string, NetworkReading>();
  if (versions.length > 0 && relationsOf(category).direct.length > 0) {
    const rows = await q.query<{ station_id: string; archetype: Archetype; mobility_evidence: boolean; group_size: number; population_pct: number | null; generator_pct: number | null; supply_pct: number | null }>(
      `SELECT station_id, archetype, mobility_evidence, group_size, (indicators #>> ARRAY['radius', $2, 'populationPct'])::float8 AS population_pct,
              (indicators #>> ARRAY['radius', $2, 'categories', $3, 'generatorPct'])::float8 AS generator_pct, (indicators #>> ARRAY['radius', $2, 'categories', $3, 'supplyPct'])::float8 AS supply_pct
       FROM location_profile WHERE version_id = ANY($1::uuid[])`, [versions.map((v) => v.id), String(radius), category]);
    for (const r of rows) {
      const demand = demandPotential(r.population_pct, r.generator_pct, params.market.params);
      const m = classifyMarket({ demand, supply: r.supply_pct, transit: r.archetype === "transit", mobilityEvidence: r.mobility_evidence }, params.market.params);
      data.set(r.station_id, { quadrant: m.quadrant, demand: m.demand, supply: m.supply, archetype: r.archetype });
    }
  } else if (versions.length > 0) {
    for (const r of await q.query<{ station_id: string; archetype: Archetype }>("SELECT station_id, archetype FROM location_profile WHERE version_id = ANY($1::uuid[])", [versions.map((v) => v.id)]))
      data.set(r.station_id, { quadrant: "insufficient_data", demand: null, supply: null, archetype: r.archetype });
  }
  holder.set(category, { key, at: Date.now(), data });
  return data;
}

// ------------------------------------------------------------------ the view

const viewSchema = z.object({
  west: z.coerce.number().min(-180).max(180), south: z.coerce.number().min(-90).max(90), east: z.coerce.number().min(-180).max(180), north: z.coerce.number().min(-90).max(90),
  zoom: z.coerce.number().int().min(3).max(19),
  layer: z.enum(MAP_LAYERS).default("stations"),
  category: z.string().optional(),
  city: z.string().trim().max(80).optional(), archetype: z.enum(ARCHETYPES).optional(), quadrant: z.enum(QUADRANTS).optional(),
  vacantOnly: z.union([z.literal("1"), z.literal("true"), z.literal(""), z.boolean()]).optional().transform((v) => v === true || v === "1" || v === "true"),
  q: z.string().trim().max(60).optional(),
});
export type MapQuery = z.input<typeof viewSchema>;

export type MapStation = {
  key: string; uuid: string; number: string; name: string; city: string; lat: number; lng: number; synthetic: boolean;
  vacant: number; occupied: number; total: number; ratePerM2: number | null; tenants: string[];
  archetype: Archetype | null; quadrant: MarketQuadrant | null; demand: number | null; supply: number | null;
};
export type MapCluster = { lat: number; lng: number; stations: number; vacant: number; west: number; south: number; east: number; north: number };
export type MapCell = { west: number; south: number; east: number; north: number; value: number };
export type MapPlace = { lat: number; lng: number; name: string | null; group: string; brand: string | null };
export type MapView = {
  layer: MapLayer; category: string | null; zoom: number;
  mode: "clusters" | "stations";
  clusters: MapCluster[]; stations: MapStation[];
  /** Stations that match the filters inside the view, before any cap. */
  matched: number; truncated: boolean;
  cells: MapCell[] | null; places: MapPlace[] | null;
  /** Why a layer shows nothing, e.g. "zoom_in" or "no_version". */
  layerNote: string | null;
  /** Break points of the rental-rate colour classes (network quintiles of the station medians). */
  rateBreaks: number[] | null;
  sources: { places: string | null; population: string | null; synthetic: boolean };
};

const STATION_CAP = 400;
const PLACE_CAP = 1500;
const CLUSTER_BELOW_ZOOM = 11;
const quantiles = (sorted: number[], parts: number): number[] => Array.from({ length: parts - 1 }, (_, i) => sorted[Math.min(sorted.length - 1, Math.floor(((i + 1) * sorted.length) / parts))]);
const breaksCache = new WeakMap<Catalog, number[] | null>();
function rateBreaks(c: Catalog): number[] | null {
  if (!breaksCache.has(c)) {
    const medians = [...stationFacts(c).values()].map((f) => f.ratePerM2).filter((v): v is number => v !== null).sort((a, b) => a - b);
    breaksCache.set(c, medians.length >= 10 ? quantiles(medians, 5) : null);
  }
  return breaksCache.get(c) ?? null;
}

/** Stations, clusters and one thematic layer for the current map view. */
export async function mapView(actor: SessionActor, query: unknown, ctx: RequestContext = {}): Promise<MapView> {
  await authorize(db, actor, "geo.read", {}, ctx, { type: "map" });
  const v = parse(viewSchema, query);
  if (v.west >= v.east || v.south >= v.north) throw new AppError("invalid_input", { fieldErrors: { west: "validation.invalid" } });
  const category = v.category && v.category in CATEGORY_RELATIONS ? v.category : null;
  if ((v.layer === "opportunity" || v.layer === "competitors" || v.quadrant) && !category) throw new AppError("invalid_input", { fieldErrors: { category: "validation.required" } });
  const c = await catalog();
  const facts = stationFacts(c);
  const readings = await networkReadings(db, category ?? "food_beverage");
  const needle = v.q ? v.q.toLowerCase() : null;

  const inside: MapStation[] = [];
  for (const s of c.spbu) {
    if (s.lat === null || s.lng === null || s.lng < v.west || s.lng > v.east || s.lat < v.south || s.lat > v.north) continue;
    if (v.city && s.kotaId !== v.city) continue;
    const f = facts.get(s.uuid);
    if (!f) continue;
    if (v.vacantOnly && f.vacant === 0) continue;
    if (needle && !(`${s.nama} ${s.nomor} ${s.alamat} ${s.kota}`.toLowerCase().includes(needle))) continue;
    const r = readings.get(s.uuid);
    if (v.archetype && r?.archetype !== v.archetype) continue;
    const reading = category ? r : undefined;
    if (v.quadrant && (reading?.quadrant ?? "insufficient_data") !== v.quadrant) continue;
    inside.push({ key: s.id, uuid: s.uuid, number: s.nomor, name: s.nama, city: s.kota, lat: s.lat, lng: s.lng, synthetic: s.simulasi, vacant: f.vacant, occupied: f.occupied, total: f.total, ratePerM2: f.ratePerM2, tenants: f.tenants,
      archetype: r?.archetype ?? null, quadrant: category ? reading?.quadrant ?? "insufficient_data" : null, demand: reading?.demand ?? null, supply: reading?.supply ?? null });
  }

  const view: MapView = { layer: v.layer, category, zoom: v.zoom, mode: "stations", clusters: [], stations: [], matched: inside.length, truncated: false, cells: null, places: null, layerNote: null,
    rateBreaks: v.layer === "rental" ? rateBreaks(c) : null, sources: { places: null, population: null, synthetic: false } };
  if (v.zoom < CLUSTER_BELOW_ZOOM && inside.length > 60) {
    // Grid clustering: one cell is about 70 screen pixels at this zoom.
    const size = (360 / (256 * 2 ** v.zoom)) * 70;
    const cells = new Map<string, MapCluster & { sumLat: number; sumLng: number }>();
    for (const s of inside) {
      const k = `${Math.floor(s.lng / size)}:${Math.floor(s.lat / size)}`;
      let cell = cells.get(k);
      if (!cell) cells.set(k, (cell = { lat: 0, lng: 0, stations: 0, vacant: 0, west: s.lng, east: s.lng, south: s.lat, north: s.lat, sumLat: 0, sumLng: 0 }));
      cell.stations += 1; cell.vacant += s.vacant; cell.sumLat += s.lat; cell.sumLng += s.lng;
      cell.west = Math.min(cell.west, s.lng); cell.east = Math.max(cell.east, s.lng); cell.south = Math.min(cell.south, s.lat); cell.north = Math.max(cell.north, s.lat);
    }
    view.mode = "clusters";
    for (const cell of cells.values()) {
      if (cell.stations === 1) { const only = inside.find((s) => s.lng === cell.west && s.lat === cell.south); if (only) { view.stations.push(only); continue; } }
      view.clusters.push({ lat: cell.sumLat / cell.stations, lng: cell.sumLng / cell.stations, stations: cell.stations, vacant: cell.vacant, west: cell.west, south: cell.south, east: cell.east, north: cell.north });
    }
  } else {
    // Nearest to the centre of the view first, so a capped answer keeps what the reader is looking at.
    const cx = (v.west + v.east) / 2, cy = (v.south + v.north) / 2;
    inside.sort((a, b) => (a.lng - cx) ** 2 + (a.lat - cy) ** 2 - ((b.lng - cx) ** 2 + (b.lat - cy) ** 2));
    view.truncated = inside.length > STATION_CAP;
    view.stations = inside.slice(0, STATION_CAP);
  }

  if (v.layer === "population" || v.layer === "places" || v.layer === "competitors") {
    const box: Box = { west: v.west, south: v.south, east: v.east, north: v.north };
    const version = await activeVersion(db, "network");
    const fixture = await activeVersion(db, "fixture");
    const versions = [version, fixture].filter((x) => x !== null);
    view.sources = { places: versions.map((x) => (x.poiSource?.attribution as string) ?? null).filter(Boolean).join(" • ") || null, population: versions.map((x) => (x.populationSource?.attribution as string) ?? null).filter(Boolean).join(" • ") || null,
      synthetic: versions.some((x) => x.isSynthetic) };
    const ids = versions.map((x) => x.id);
    if (ids.length === 0) view.layerNote = "no_version";
    else if (v.layer === "population") {
      if (v.zoom < 8) view.layerNote = "zoom_in";
      else {
        const k = Math.max(1, 2 ** (12 - v.zoom));
        view.cells = (await db.query<MapCell>(
          `SELECT min(west) AS west, min(south) AS south, max(east) AS east, max(north) AS north, sum(population)::float8 / (count(*) FILTER (WHERE population IS NOT NULL)) AS value
           FROM population_cell WHERE version_id = ANY($1::uuid[]) AND population IS NOT NULL AND box(point(west, south), point(east, north)) && box(point($2, $3), point($4, $5))
           GROUP BY version_id, floor(col::float8 / $6), floor("row"::float8 / $6) LIMIT 6000`, [ids, box.west, box.south, box.east, box.north, k]));
      }
    } else if (v.layer === "places") {
      if (v.zoom < 10) view.layerNote = "zoom_in";
      else {
        const size = (360 / (256 * 2 ** v.zoom)) * 24;
        view.cells = (await db.query<{ gx: number; gy: number; value: number }>(
          `SELECT floor(longitude / $6)::float8 AS gx, floor(latitude / $6)::float8 AS gy, count(*)::int AS value FROM poi
           WHERE version_id = ANY($1::uuid[]) AND point(longitude, latitude) <@ box(point($2, $3), point($4, $5)) GROUP BY 1, 2 LIMIT 8000`, [ids, box.west, box.south, box.east, box.north, size]))
          .map((r) => ({ west: r.gx * size, south: r.gy * size, east: (r.gx + 1) * size, north: (r.gy + 1) * size, value: r.value }));
      }
    } else if (category) {
      if (v.zoom < 13) view.layerNote = "zoom_in";
      else {
        view.places = (await db.query<{ latitude: number; longitude: number; name: string | null; grp: string; brand: string | null }>(
          `SELECT latitude, longitude, name, grp, brand FROM poi WHERE version_id = ANY($1::uuid[]) AND grp = ANY($6::text[]) AND point(longitude, latitude) <@ box(point($2, $3), point($4, $5)) LIMIT ${PLACE_CAP}`,
          [ids, box.west, box.south, box.east, box.north, relationsOf(category).direct])).map((r) => ({ lat: r.latitude, lng: r.longitude, name: r.name, group: r.grp, brand: r.brand }));
        if (relationsOf(category).direct.length === 0) view.layerNote = "no_supply_evidence_for_category";
        // A capped answer is said to be capped: the reader is not shown a part as if it were the whole.
        else if (view.places.length >= PLACE_CAP) view.layerNote = "places_capped";
      }
    }
  }
  return view;
}
