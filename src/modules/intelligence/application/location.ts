/**
 * Location intelligence read models (GEO-02 .. GEO-08, GEO-10): catchment, demand generators,
 * archetype, category potential, competitors, the enhanced Best Use reading.
 *
 * Every answer names the data version it came from and says what is missing. A count is shown as
 * zero only where the source is known to cover the circle; population is an estimate of residents,
 * never of visitors or traffic.
 */
import { db, type Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { catalog, type Catalog, type Lahan } from "../../inventory/index.ts";
import { CATEGORY_RELATIONS, GENERATOR_KEYS, hasSupplyEvidence, relationsOf, type PoiGroup, SUPPLY_KEYS } from "../domain/categories.ts";
import type { Coverage, GroupCount } from "../domain/catchment.ts";
import { boundingBox, circleAreaKm2, distanceMeters, isRadius, RADII, type Radius } from "../domain/geodesy.ts";
import { type Archetype, type CategoryGap, categoryGap, classifyMarket, demandPotential, formatIndication, type MarketQuadrant } from "../domain/market.ts";
import { activeVersion, type EnrichmentVersion, groupCount, type ProfileIndicators, type Scope } from "./enrichment.ts";
import { activeParameters, type ParameterValues, type ParameterVersion } from "./parameters.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StationRef = {
  id: string; key: string; number: string; name: string; address: string; city: string; cityKey: string | null;
  lat: number | null; lng: number | null; synthetic: boolean; hasCoordinates: boolean;
};
type Raw = Record<string, unknown>;

const keyByUuid = new WeakMap<Catalog, Map<string, string>>();
export function publicKeys(c: Catalog): Map<string, string> {
  let m = keyByUuid.get(c);
  if (!m) keyByUuid.set(c, (m = new Map(c.spbu.map((s) => [s.uuid, s.id]))));
  return m;
}

/** Finds a station by its canonical id or by the identifier used in marketplace addresses. */
export async function resolveStation(q: Db, ref: unknown): Promise<StationRef> {
  if (typeof ref !== "string" || ref.length < 4 || ref.length > 64) throw new AppError("not_found");
  const c = await catalog();
  const id = UUID.test(ref) ? ref : c.spbuById.get(ref)?.uuid;
  if (!id) throw new AppError("not_found");
  const [r] = await q.query<Raw>(
    "SELECT id, number, name, address, city, city_key, latitude::float8 AS latitude, longitude::float8 AS longitude, is_synthetic, coordinate_state FROM station WHERE id = $1", [id]);
  if (!r) throw new AppError("not_found");
  const ok = r.coordinate_state === "ok";
  return { id: r.id as string, key: publicKeys(c).get(r.id as string) ?? (r.id as string), number: r.number as string, name: r.name as string, address: (r.address as string) ?? "", city: (r.city as string) ?? "",
    cityKey: (r.city_key as string) ?? null, lat: ok ? (r.latitude as number) : null, lng: ok ? (r.longitude as number) : null, synthetic: r.is_synthetic as boolean, hasCoordinates: ok };
}

export type SourceNote = {
  versionId: string; label: string; scope: Scope; synthetic: boolean; activatedAt: Date | null;
  places: { name: string; release: string | null; attribution: string | null; licence: string | null } | null;
  population: { name: string; product: string | null; attribution: string | null; licence: string | null } | null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
export const sourceNote = (v: EnrichmentVersion): SourceNote => ({
  versionId: v.id, label: v.label, scope: v.scope, synthetic: v.isSynthetic, activatedAt: v.activatedAt,
  places: v.poiSource ? { name: text(v.poiSource.name) ?? "?", release: text(v.poiSource.release), attribution: text(v.poiSource.attribution), licence: text(v.poiSource.licence) } : null,
  population: v.populationSource ? { name: text(v.populationSource.name) ?? "?", product: text(v.populationSource.product), attribution: text(v.populationSource.attribution), licence: text(v.populationSource.licence) } : null,
});

export type RadiusView = {
  radius: Radius;
  poi: { coverage: Coverage; share: number; total: number | null; band: number | null };
  population: { coverage: Coverage; share: number; total: number | null; band: number | null; densityKm2: number | null; settledShare: number | null; gridLimited: boolean };
  /** Per place group; null when place coverage is unknown. */
  groups: Partial<Record<PoiGroup, GroupCount>> | null;
};
export type CategoryReading = {
  category: string; hasSupplyEvidence: boolean;
  demand: number | null; supply: number | null; quadrant: MarketQuadrant; reasons: string[];
  populationPct: number | null; generators: number | null; generatorPct: number | null;
  direct: number | null; substitute: number | null; complementary: number | null;
  /** Actual direct competitors against the count the comparison group's mix predicts. */
  gap: CategoryGap | null;
  /** True when a count behind this reading comes from a circle the source covers only in part. */
  partial: boolean;
};
export type LocationState = "ready" | "no_coordinates" | "no_version" | "not_computed";
export type StationIntelligence = {
  station: StationRef; state: LocationState; source: SourceNote | null;
  radii: RadiusView[]; analysisRadius: Radius;
  profile: { comparisonGroup: string; groupSize: number; archetype: Archetype; secondary: Archetype | null; evidence: string[]; limitations: string[]; mobilityEvidence: boolean } | null;
  generators: { group: string; count: number; band: number; nearestM: number | null }[] | null;
  categories: CategoryReading[];
  /** Versions of the parameters the reading used, e.g. { market: "market@1" }. */
  parameters: Record<string, string>; parameterLabels: Record<string, "demo" | "approved">;
  limitations: string[];
};

type CatchmentRow = {
  station_id: string; radius_m: number; poi_coverage: Coverage; poi_share: number; poi_total: number | null; poi_band: number | null; groups: Record<string, [number, number, number | null]> | null;
  population_coverage: Coverage; population_share: number; population_total: number | null; population_band: number | null; settled_share: number | null; grid_limited: boolean;
};
type ProfileRow = { station_id: string; comparison_group: string; group_size: number; archetype: Archetype; secondary_archetype: Archetype | null; evidence: string[]; limitations: string[]; mobility_evidence: boolean; indicators: ProfileIndicators };

function radiusView(r: CatchmentRow): RadiusView {
  const groups = r.groups === null ? null : Object.fromEntries([...SUPPLY_KEYS, ...GENERATOR_KEYS, "other" as const].map((k) => [k, groupCount(r.groups, k) as GroupCount])) as Partial<Record<PoiGroup, GroupCount>>;
  return {
    radius: r.radius_m as Radius,
    poi: { coverage: r.poi_coverage, share: r.poi_share, total: r.poi_total, band: r.poi_band },
    population: { coverage: r.population_coverage, share: r.population_share, total: r.population_total, band: r.population_band,
      densityKm2: r.population_total === null ? null : r.population_total / circleAreaKm2(r.radius_m), settledShare: r.settled_share, gridLimited: r.grid_limited },
    groups,
  };
}

type Params = { [K in keyof ParameterValues]: ParameterVersion<K> };

/** Market reading of one business category at one radius, from stored indicators and the active thresholds. */
export function readCategory(category: string, radius: Radius, catchment: CatchmentRow | undefined, profile: ProfileRow | undefined, params: Params): CategoryReading {
  const empty: CategoryReading = { category, hasSupplyEvidence: hasSupplyEvidence(category), demand: null, supply: null, quadrant: "insufficient_data", reasons: [], populationPct: null, generators: null, generatorPct: null,
    direct: null, substitute: null, complementary: null, gap: null, partial: false };
  if (!empty.hasSupplyEvidence) return { ...empty, reasons: ["no_supply_evidence_for_category"] };
  const ind = profile?.indicators.radius[String(radius)];
  const c = ind?.categories[category];
  if (!catchment || !profile || !ind || !c) return { ...empty, reasons: ["not_computed"] };
  const missing: string[] = [];
  if (profile.group_size < params.market.params.minGroup) missing.push("comparison_group_too_small");
  if (catchment.population_total === null) missing.push("population_not_covered");
  if (catchment.poi_total === null) missing.push("places_not_covered");
  const demand = demandPotential(ind.populationPct, c.generatorPct, params.market.params);
  const reading = classifyMarket({ demand, supply: c.supplyPct, transit: profile.archetype === "transit", mobilityEvidence: profile.mobility_evidence, missing }, params.market.params);
  return {
    category, hasSupplyEvidence: true, demand: reading.demand, supply: reading.supply, quadrant: reading.quadrant, reasons: reading.reasons,
    populationPct: ind.populationPct, generators: c.generators, generatorPct: c.generatorPct, direct: c.direct, substitute: c.substitute, complementary: c.complementary,
    gap: c.direct !== null && c.expected !== null ? categoryGap(c.direct, c.expected) : null,
    partial: catchment.poi_coverage === "partial" || catchment.population_coverage === "partial",
  };
}

export const ANALYSED_CATEGORIES = Object.keys(CATEGORY_RELATIONS);

async function loadRows(q: Db, versionId: string, stationIds: string[]): Promise<{ catchments: Map<string, Map<number, CatchmentRow>>; profiles: Map<string, ProfileRow> }> {
  const c = await q.query<CatchmentRow>(
    `SELECT station_id, radius_m, poi_coverage, poi_share::float8 AS poi_share, poi_total, poi_band, groups, population_coverage, population_share::float8 AS population_share,
            population_total, population_band, settled_share::float8 AS settled_share, grid_limited FROM catchment WHERE version_id = $1 AND station_id = ANY($2::uuid[])`, [versionId, stationIds]);
  const p = await q.query<ProfileRow>("SELECT station_id, comparison_group, group_size, archetype, secondary_archetype, evidence, limitations, mobility_evidence, indicators FROM location_profile WHERE version_id = $1 AND station_id = ANY($2::uuid[])", [versionId, stationIds]);
  const catchments = new Map<string, Map<number, CatchmentRow>>();
  for (const r of c) { let m = catchments.get(r.station_id); if (!m) catchments.set(r.station_id, (m = new Map())); m.set(r.radius_m, r); }
  return { catchments, profiles: new Map(p.map((r) => [r.station_id, r])) };
}

async function intelligenceOf(q: Db, station: StationRef, params: Params): Promise<StationIntelligence> {
  const analysisRadius = params.geo.params.analysisRadius;
  const base: StationIntelligence = { station, state: "ready", source: null, radii: [], analysisRadius, profile: null, generators: null, categories: [],
    parameters: { market: params.market.ref, archetype: params.archetype.ref, geo: params.geo.ref }, parameterLabels: { market: params.market.label, archetype: params.archetype.label, geo: params.geo.label }, limitations: [] };
  if (!station.hasCoordinates) return { ...base, state: "no_coordinates", limitations: ["station_without_valid_coordinates"] };
  const version = await activeVersion(q, station.synthetic ? "fixture" : "network");
  if (!version) return { ...base, state: "no_version", limitations: ["no_enrichment_version"] };
  const { catchments, profiles } = await loadRows(q, version.id, [station.id]);
  const own = catchments.get(station.id);
  const profile = profiles.get(station.id);
  if (!own) return { ...base, state: "not_computed", source: sourceNote(version), limitations: ["station_added_after_enrichment"] };
  const radii = RADII.map((r) => own.get(r)).filter((r): r is CatchmentRow => !!r).map(radiusView);
  const at = radii.find((r) => r.radius === analysisRadius);
  const limitations: string[] = ["population_is_residents_not_footfall", "source_completeness_not_measured"];
  if (!version.poiSource) limitations.push("no_place_source");
  if (!version.populationSource) limitations.push("no_population_source");
  if (radii.some((r) => r.population.gridLimited && r.population.total !== null)) limitations.push("population_grid_coarser_than_radius");
  if (radii.some((r) => r.poi.coverage === "partial" || r.population.coverage === "partial")) limitations.push("partial_coverage");
  if (radii.some((r) => r.poi.coverage === "unknown" || r.population.coverage === "unknown")) limitations.push("coverage_unknown_for_some_radius");
  if (profile && !profile.mobility_evidence) limitations.push("no_mobility_data");
  if (profile && profile.group_size < params.market.params.minGroup) limitations.push("comparison_group_too_small");
  return {
    ...base, source: sourceNote(version), radii,
    profile: profile ? { comparisonGroup: profile.comparison_group, groupSize: profile.group_size, archetype: profile.archetype, secondary: profile.secondary_archetype, evidence: profile.evidence, limitations: profile.limitations, mobilityEvidence: profile.mobility_evidence } : null,
    generators: at?.groups ? GENERATOR_KEYS.map((g) => ({ group: g as string, count: at.groups![g]?.cumulative ?? 0, band: at.groups![g]?.band ?? 0, nearestM: at.groups![g]?.nearestM ?? null })).sort((a, b) => b.count - a.count || a.group.localeCompare(b.group)) : null,
    categories: ANALYSED_CATEGORIES.map((category) => readCategory(category, analysisRadius, own.get(analysisRadius), profile, params)),
    limitations,
  };
}

/** Catchment and location reading of one station. Readers: any signed-in business role. */
export async function getStationIntelligence(actor: SessionActor, stationRef: unknown, ctx: RequestContext = {}): Promise<StationIntelligence> {
  await authorize(db, actor, "geo.read", {}, ctx, { type: "station" });
  return intelligenceOf(db, await resolveStation(db, stationRef), await activeParameters(db));
}

/** Side-by-side reading of two to four stations (location comparison). */
export async function compareStations(actor: SessionActor, stationRefs: unknown[], ctx: RequestContext = {}): Promise<StationIntelligence[]> {
  await authorize(db, actor, "geo.read", {}, ctx, { type: "station" });
  if (!Array.isArray(stationRefs) || stationRefs.length < 2 || stationRefs.length > 4 || new Set(stationRefs).size !== stationRefs.length) throw new AppError("invalid_input", { fieldErrors: { stations: "validation.compare_count" } });
  const params = await activeParameters(db);
  const out: StationIntelligence[] = [];
  for (const ref of stationRefs) out.push(await intelligenceOf(db, await resolveStation(db, ref), params));
  return out;
}

/** The catchment of one radius in the shape of the API contract. */
export async function getCatchment(actor: SessionActor, stationRef: unknown, radius: unknown, ctx: RequestContext = {}): Promise<{ intelligence: StationIntelligence; radius: RadiusView | null }> {
  const r = Number(radius);
  if (!isRadius(r)) throw new AppError("invalid_input", { fieldErrors: { radius: "validation.radius" } });
  const intelligence = await getStationIntelligence(actor, stationRef, ctx);
  return { intelligence, radius: intelligence.radii.find((x) => x.radius === r) ?? null };
}

// ------------------------------------------------------------------ places near a station

export type PlaceNearby = { name: string | null; group: string; category: string | null; brand: string | null; distanceM: number; lat: number; lng: number };

/** Places of the given groups within a radius, nearest first. The index narrows by bounding box; the distance is exact. */
export async function placesNear(q: Db, versionId: string, lat: number, lng: number, radiusM: number, groups: readonly string[], limit = 30): Promise<{ items: PlaceNearby[]; total: number }> {
  if (groups.length === 0) return { items: [], total: 0 };
  const b = boundingBox(lat, lng, radiusM);
  const rows = await q.query<{ name: string | null; grp: string; source_category: string | null; brand: string | null; longitude: number; latitude: number }>(
    `SELECT name, grp, source_category, brand, longitude, latitude FROM poi
     WHERE version_id = $1 AND grp = ANY($2::text[]) AND point(longitude, latitude) <@ box(point($3, $4), point($5, $6))`, [versionId, groups, b.west, b.south, b.east, b.north]);
  const items = rows.map((r) => ({ name: r.name, group: r.grp, category: r.source_category, brand: r.brand, distanceM: distanceMeters(lat, lng, r.latitude, r.longitude), lat: r.latitude, lng: r.longitude }))
    .filter((p) => p.distanceM <= radiusM).sort((a, b2) => a.distanceM - b2.distanceM);
  return { items: items.slice(0, limit), total: items.length };
}

export type Competition = {
  category: string; radius: Radius; available: boolean;
  direct: { items: PlaceNearby[]; total: number }; indirect: { items: PlaceNearby[]; total: number }; complementary: { items: PlaceNearby[]; total: number };
  /** Brands named by the source among direct competitors, with how many places carry each name. */
  brands: { brand: string; places: number }[];
};

/** Direct, indirect and complementary businesses around a station for one business category (GEO-05). */
export async function getCompetition(actor: SessionActor, stationRef: unknown, category: unknown, radius: unknown, ctx: RequestContext = {}): Promise<Competition> {
  await authorize(db, actor, "geo.read", {}, ctx, { type: "station" });
  const station = await resolveStation(db, stationRef);
  const r = Number(radius);
  if (!isRadius(r)) throw new AppError("invalid_input", { fieldErrors: { radius: "validation.radius" } });
  if (typeof category !== "string" || !(category in CATEGORY_RELATIONS)) throw new AppError("invalid_input", { fieldErrors: { category: "validation.invalid" } });
  const none = { items: [], total: 0 };
  const version = station.hasCoordinates ? await activeVersion(db, station.synthetic ? "fixture" : "network") : null;
  const [covered] = version ? await db.query<{ poi_coverage: Coverage }>("SELECT poi_coverage FROM catchment WHERE version_id = $1 AND station_id = $2 AND radius_m = $3", [version.id, station.id, r]) : [];
  if (!version || !covered || covered.poi_coverage === "unknown" || station.lat === null || station.lng === null) return { category, radius: r, available: false, direct: none, indirect: none, complementary: none, brands: [] };
  const rel = relationsOf(category);
  const direct = await placesNear(db, version.id, station.lat, station.lng, r, rel.direct, 500);
  const brands = new Map<string, number>();
  for (const p of direct.items) if (p.brand) brands.set(p.brand, (brands.get(p.brand) ?? 0) + 1);
  return {
    category, radius: r, available: true, direct: { items: direct.items.slice(0, 15), total: direct.total },
    indirect: await placesNear(db, version.id, station.lat, station.lng, r, rel.substitute, 10),
    complementary: await placesNear(db, version.id, station.lat, station.lng, r, rel.complementary, 10),
    brands: [...brands].map(([brand, places]) => ({ brand, places })).sort((a, b) => b.places - a.places || a.brand.localeCompare(b.brand)).slice(0, 10),
  };
}

// ------------------------------------------------------------------ enhanced Best Use

export type BestUseCategory = CategoryReading & { supporting: string[]; limiting: string[]; recommended: boolean };
export type BestUse = {
  intelligence: StationIntelligence; radius: Radius;
  categories: BestUseCategory[];
  /** Categories whose reading is high demand with low supply, strongest demand first. Empty when nothing qualifies or data is missing. */
  recommended: string[];
  formats: { key: string; units: number }[];
  vacant: { total: number; sizeKnown: number };
  parameters: Record<string, string>;
};

function factors(c: CategoryReading, params: Params): { supporting: string[]; limiting: string[] } {
  const supporting: string[] = [], limiting: string[] = [];
  const m = params.market.params;
  if (c.demand !== null && c.demand >= m.demandHigh) supporting.push("demand_high"); else if (c.demand !== null) limiting.push("demand_low");
  if (c.supply !== null && c.supply < m.supplyHigh) supporting.push("supply_low"); else if (c.supply !== null) limiting.push("supply_high");
  if (c.gap?.defined && c.gap.gapPct < 0) supporting.push("under_represented"); else if (c.gap?.defined && c.gap.gapPct > 0) limiting.push("over_represented");
  if (c.complementary !== null && c.complementary > 0) supporting.push("complementary_present");
  if (c.partial) limiting.push("partial_coverage");
  for (const r of c.reasons) limiting.push(r);
  return { supporting, limiting };
}

/**
 * Enhanced Best Use (GEO-06 .. GEO-08): for every business category the demand and supply
 * reading, the representation gap and the matrix quadrant, with the evidence behind each.
 * The legacy Blue/Red Ocean benchmark is a different method and is shown separately by the page.
 */
export async function getBestUse(actor: SessionActor, stationRef: unknown, options: { radius?: unknown } = {}, ctx: RequestContext = {}): Promise<BestUse> {
  await authorize(db, actor, "geo.read", {}, ctx, { type: "station" });
  const params = await activeParameters(db);
  const station = await resolveStation(db, stationRef);
  const intelligence = await intelligenceOf(db, station, params);
  const radius = options.radius === undefined || options.radius === null || options.radius === "" ? params.geo.params.analysisRadius : Number(options.radius);
  if (!isRadius(radius)) throw new AppError("invalid_input", { fieldErrors: { radius: "validation.radius" } });
  let readings = intelligence.categories;
  if (radius !== intelligence.analysisRadius && intelligence.source) {
    const { catchments, profiles } = await loadRows(db, intelligence.source.versionId, [station.id]);
    readings = ANALYSED_CATEGORIES.map((category) => readCategory(category, radius, catchments.get(station.id)?.get(radius), profiles.get(station.id), params));
  }
  if (intelligence.state !== "ready") readings = ANALYSED_CATEGORIES.map((category) => ({ ...readCategory(category, radius, undefined, undefined, params), reasons: intelligence.limitations }));
  const categories: BestUseCategory[] = readings.map((c) => ({ ...c, ...factors(c, params), recommended: c.quadrant === "white_space" }));
  const c = await catalog();
  const vacantUnits: Lahan[] = (c.lahanPerSpbu.get(station.key) ?? []).filter((l) => l.label === "available");
  return {
    intelligence, radius, categories,
    recommended: categories.filter((x) => x.recommended).sort((a, b) => (b.demand ?? 0) - (a.demand ?? 0) || a.category.localeCompare(b.category)).map((x) => x.category),
    formats: formatIndication(vacantUnits.map((u) => u.luas), params.format_bands.params.bands),
    vacant: { total: vacantUnits.length, sizeKnown: vacantUnits.filter((u) => u.luas !== null).length },
    parameters: { ...intelligence.parameters, format_bands: params.format_bands.ref },
  };
}

// ------------------------------------------------------------------ batch reading for matching and the map

export type StationReading = { stationId: string; versionId: string | null; state: LocationState; archetype: Archetype | null; reading: CategoryReading };

/** Reading of one category for many stations at the analysis radius. Internal: the caller authorizes its own action. */
export async function readStations(q: Db, stations: { id: string; synthetic: boolean; hasCoordinates: boolean }[], category: string, params: Params): Promise<Map<string, StationReading>> {
  const radius = params.geo.params.analysisRadius;
  const out = new Map<string, StationReading>();
  for (const scope of ["network", "fixture"] as const) {
    const own = stations.filter((s) => s.synthetic === (scope === "fixture"));
    if (own.length === 0) continue;
    const version = await activeVersion(q, scope);
    const rows = version ? await loadRows(q, version.id, own.filter((s) => s.hasCoordinates).map((s) => s.id)) : null;
    for (const s of own) {
      const state: LocationState = !s.hasCoordinates ? "no_coordinates" : !version ? "no_version" : rows?.catchments.has(s.id) ? "ready" : "not_computed";
      const reading = readCategory(category, radius, rows?.catchments.get(s.id)?.get(radius), rows?.profiles.get(s.id), params);
      out.set(s.id, { stationId: s.id, versionId: version?.id ?? null, state, archetype: rows?.profiles.get(s.id)?.archetype ?? null, reading: state === "ready" ? reading : { ...reading, reasons: [state] } });
    }
  }
  return out;
}
