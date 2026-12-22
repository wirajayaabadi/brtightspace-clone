/**
 * Geographic shortlist, a brand's own outlets, brand penetration, cannibalisation risk and the
 * geographic expansion gap (GEO-05, MKT-09).
 *
 * Outlets a brand declares are private to its organisation (BR-039): only its members read them,
 * and an Officer only for a prospect NFR keeps. Overlap with an own outlet is an indication of
 * risk with its direction stated; it estimates no loss of sales.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { catalog } from "../../inventory/index.ts";
import { overlapShare } from "../domain/catchment.ts";
import { distanceMeters, isRadius, MAX_RADIUS, metresPerDegree, type Radius } from "../domain/geodesy.ts";
import type { MarketQuadrant } from "../domain/market.ts";
import { resolveStation, type StationRef } from "./location.ts";
import { networkReadings, stationFacts } from "./map.ts";
import { activeParameters } from "./parameters.ts";

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
type Raw = Record<string, unknown>;

// ------------------------------------------------------------------ geographic shortlist

export const SAVED_STATION_LIMIT = 40;
export type SavedStation = { station: { key: string; uuid: string; number: string; name: string; city: string; lat: number | null; lng: number | null; synthetic: boolean }; note: string | null; savedAt: Date; vacant: number; ratePerM2: number | null };

export async function listSavedStations(actor: SessionActor, ctx: RequestContext = {}): Promise<SavedStation[]> {
  await authorize(db, actor, "geo.save_station", {}, ctx, { type: "saved_station" });
  const rows = await db.query<{ station_id: string; note: string | null; created_at: Date }>("SELECT station_id, note, created_at FROM saved_station WHERE account_id = $1 ORDER BY created_at, station_id", [actor.accountId]);
  const c = await catalog();
  const facts = stationFacts(c);
  const byUuid = new Map(c.spbu.map((s) => [s.uuid, s]));
  return rows.flatMap((r) => {
    const s = byUuid.get(r.station_id);
    if (!s) return [];
    const f = facts.get(s.uuid);
    return [{ station: { key: s.id, uuid: s.uuid, number: s.nomor, name: s.nama, city: s.kota, lat: s.lat, lng: s.lng, synthetic: s.simulasi }, note: r.note, savedAt: r.created_at, vacant: f?.vacant ?? 0, ratePerM2: f?.ratePerM2 ?? null }];
  });
}

export async function saveStation(actor: SessionActor, stationRef: unknown, input: { note?: unknown } = {}, ctx: RequestContext = {}): Promise<{ saved: boolean }> {
  await authorize(db, actor, "geo.save_station", {}, ctx, { type: "saved_station" });
  const station = await resolveStation(db, stationRef);
  const { note } = parse(z.object({ note: z.string().trim().max(300, "validation.too_long").optional().transform((v) => (v ? v : null)) }), { note: input.note ?? undefined });
  return transaction(async (tx) => {
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM saved_station WHERE account_id = $1", [actor.accountId]);
    const [existing] = await tx.query("SELECT 1 FROM saved_station WHERE account_id = $1 AND station_id = $2", [actor.accountId, station.id]);
    if (!existing && n >= SAVED_STATION_LIMIT) throw new AppError("invalid_input", { fieldErrors: { station: "validation.saved_station_limit" } });
    await tx.query("INSERT INTO saved_station (account_id, station_id, note) VALUES ($1, $2, $3) ON CONFLICT (account_id, station_id) DO UPDATE SET note = EXCLUDED.note", [actor.accountId, station.id, note]);
    return { saved: !existing };
  });
}

export async function unsaveStation(actor: SessionActor, stationRef: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "geo.save_station", {}, ctx, { type: "saved_station" });
  const station = await resolveStation(db, stationRef);
  await db.query("DELETE FROM saved_station WHERE account_id = $1 AND station_id = $2", [actor.accountId, station.id]);
}

export async function savedStationKeys(accountId: string): Promise<Set<string>> {
  const rows = await db.query<{ station_id: string }>("SELECT station_id FROM saved_station WHERE account_id = $1", [accountId]);
  return new Set(rows.map((r) => r.station_id));
}

// ------------------------------------------------------------------ a brand's own outlets

export type BrandScope = { brandId: string; brandName: string; nameKey: string; category: string; organizationId: string; organizationName: string; prospect: boolean; synthetic: boolean };

/** The brand with its owner. A reader outside the organisation is told "not found". */
export async function brandScope(q: Db, brandId: string, lock = false): Promise<BrandScope> {
  const [r] = await q.query<Raw>(
    `SELECT b.id, b.name, b.name_key, b.category, b.is_synthetic, o.id AS organization_id, o.name AS organization_name, o.lifecycle
     FROM brand b JOIN organization o ON o.id = b.organization_id WHERE b.id = $1 ${lock ? "FOR UPDATE OF b" : ""}`, [brandId]);
  if (!r) throw new AppError("not_found");
  return { brandId: r.id as string, brandName: r.name as string, nameKey: r.name_key as string, category: r.category as string, organizationId: r.organization_id as string, organizationName: r.organization_name as string,
    prospect: r.lifecycle === "prospect", synthetic: r.is_synthetic as boolean };
}

async function authorizeOutletRead(q: Db, actor: SessionActor, scope: BrandScope, ctx: RequestContext): Promise<void> {
  try {
    await authorize(q, actor, "outlet.read", { organizationId: scope.organizationId, prospect: scope.prospect }, ctx, { type: "brand", id: scope.brandId });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
}

export type Outlet = { id: string; name: string; address: string | null; lat: number; lng: number; origin: "declared" | "import" | "fixture"; createdAt: Date };
const outletsOf = async (q: Db, brandId: string): Promise<Outlet[]> =>
  (await q.query<Raw>("SELECT id, name, address, latitude, longitude, origin, created_at FROM brand_outlet WHERE brand_id = $1 AND status = 'active' ORDER BY created_at, id", [brandId]))
    .map((r) => ({ id: r.id as string, name: r.name as string, address: (r.address as string) ?? null, lat: r.latitude as number, lng: r.longitude as number, origin: r.origin as Outlet["origin"], createdAt: r.created_at as Date }));

export async function listOutlets(actor: SessionActor, brandId: unknown, ctx: RequestContext = {}): Promise<{ brand: BrandScope; outlets: Outlet[]; canManage: boolean }> {
  const scope = await brandScope(db, parse(uuid, brandId));
  await authorizeOutletRead(db, actor, scope, ctx);
  return { brand: scope, outlets: await outletsOf(db, scope.brandId), canManage: (actor.role === "tenant" && actor.organizationId === scope.organizationId && actor.isPic) || (actor.role === "officer" && scope.prospect) };
}

const outletSchema = z.object({
  name: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  address: z.string().trim().max(300, "validation.too_long").optional().transform((v) => (v ? v : null)),
  latitude: z.coerce.number({ error: "validation.latitude" }).min(-12, "validation.latitude").max(7, "validation.latitude"),
  longitude: z.coerce.number({ error: "validation.longitude" }).min(94, "validation.longitude").max(142, "validation.longitude"),
});
export const OUTLET_LIMIT = 2000;

/** Declares one outlet of the brand by its position. The file import of the contract waits for the file service (G08). */
export async function declareOutlet(actor: SessionActor, brandId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, brandId);
  const v = parse(outletSchema, input);
  return transaction(async (tx) => {
    const scope = await brandScope(tx, id, true);
    await authorize(tx, actor, "outlet.manage", { organizationId: scope.organizationId, prospect: scope.prospect }, ctx, { type: "brand", id });
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM brand_outlet WHERE brand_id = $1 AND status = 'active'", [id]);
    if (n >= OUTLET_LIMIT) throw new AppError("invalid_input", { fieldErrors: { name: "validation.outlet_limit" } });
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO brand_outlet (brand_id, name, address, longitude, latitude, is_synthetic, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id", [id, v.name, v.address, v.longitude, v.latitude, scope.synthetic, actor.accountId]);
    // The position is the organisation's own data: the audit trail keeps the fact, not the coordinates.
    await recordAudit(tx, { action: "outlet.declare", objectType: "brand_outlet", objectId: row.id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { brandId: id } });
    return row;
  });
}

export async function removeOutlet(actor: SessionActor, outletId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, outletId);
  await transaction(async (tx) => {
    const [o] = await tx.query<{ brand_id: string; status: string }>("SELECT brand_id, status FROM brand_outlet WHERE id = $1 FOR UPDATE", [id]);
    if (!o) throw new AppError("not_found");
    const scope = await brandScope(tx, o.brand_id);
    await authorize(tx, actor, "outlet.manage", { organizationId: scope.organizationId, prospect: scope.prospect }, ctx, { type: "brand_outlet", id });
    if (o.status !== "active") return;
    await tx.query("UPDATE brand_outlet SET status = 'removed', removed_at = now() WHERE id = $1", [id]);
    await recordAudit(tx, { action: "outlet.remove", objectType: "brand_outlet", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { brandId: o.brand_id } });
  });
}

/** Distance from each station to the nearest own outlet of a brand, in metres. Internal: used by matching for an explicit distance rule. */
export async function nearestOutletDistances(q: Db, brandId: string, stations: { id: string; lat: number | null; lng: number | null }[]): Promise<{ declared: number; byStation: Map<string, number | null> }> {
  const outlets = await outletsOf(q, brandId);
  const byStation = new Map<string, number | null>();
  for (const s of stations) {
    if (outlets.length === 0 || s.lat === null || s.lng === null) { byStation.set(s.id, null); continue; }
    // The nearest outlet is picked on a flat approximation, then measured on the ellipsoid.
    const m = metresPerDegree(s.lat);
    let best = outlets[0], bestD2 = Infinity;
    for (const o of outlets) {
      const d2 = ((o.lng - s.lng) * m.lng) ** 2 + ((o.lat - s.lat) * m.lat) ** 2;
      if (d2 < bestD2) { bestD2 = d2; best = o; }
    }
    byStation.set(s.id, distanceMeters(s.lat, s.lng, best.lat, best.lng));
  }
  return { declared: outlets.length, byStation };
}

// ------------------------------------------------------------------ cannibalisation risk

export type Overlap = { outlet: { id: string; name: string }; distanceM: number; /** Share of the candidate's catchment that the outlet's catchment of the same radius also covers. */ share: number };
export type Cannibalization = {
  station: StationRef; brand: { id: string; name: string }; radius: Radius; outletsDeclared: number;
  /** "unknown" when the brand declared no outlet or the station has no valid position: no outlet on record is not "no risk". */
  state: "computed" | "no_outlets_declared" | "no_coordinates";
  overlaps: Overlap[]; highestShare: number | null;
};

/** How far the catchment of a candidate station is shared with the brand's own outlets (GEO-05). */
export async function getCannibalization(actor: SessionActor, brandId: unknown, stationRef: unknown, radius: unknown, ctx: RequestContext = {}): Promise<Cannibalization> {
  const scope = await brandScope(db, parse(uuid, brandId));
  await authorizeOutletRead(db, actor, scope, ctx);
  const r = Number(radius);
  if (!isRadius(r)) throw new AppError("invalid_input", { fieldErrors: { radius: "validation.radius" } });
  const station = await resolveStation(db, stationRef);
  const outlets = await outletsOf(db, scope.brandId);
  const base = { station, brand: { id: scope.brandId, name: scope.brandName }, radius: r, outletsDeclared: outlets.length };
  if (station.lat === null || station.lng === null) return { ...base, state: "no_coordinates", overlaps: [], highestShare: null };
  if (outlets.length === 0) return { ...base, state: "no_outlets_declared", overlaps: [], highestShare: null };
  const overlaps: Overlap[] = [];
  for (const o of outlets) {
    if (Math.abs(o.lat - station.lat) > 0.2 || Math.abs(o.lng - station.lng) > 0.2) continue;
    const x = overlapShare({ lat: station.lat, lng: station.lng }, { lat: o.lat, lng: o.lng }, r);
    if (x.share > 0) overlaps.push({ outlet: { id: o.id, name: o.name }, distanceM: x.distanceM, share: x.share });
  }
  overlaps.sort((a, b) => b.share - a.share || a.outlet.id.localeCompare(b.outlet.id));
  return { ...base, state: "computed", overlaps, highestShare: overlaps[0]?.share ?? 0 };
}

// ------------------------------------------------------------------ brand penetration and expansion gap

export type CityGap = {
  cityKey: string; city: string; stations: number; stationsWithVacancy: number; vacantUnits: number;
  /** Stations the brand already reaches: an own outlet within the analysis radius, or a tenancy under the brand's name. */
  reached: number; ownOutlets: number; namedTenancies: number;
  /** Stations whose market reading for the brand's category is high demand with low supply. */
  whiteSpace: number; unread: number;
  penetration: number;
};
export type ExpansionGap = {
  brand: BrandScope; radius: Radius; outletsDeclared: number; categoryHasReading: boolean;
  cities: CityGap[];
  /** Cities with vacancy and white-space stations where the brand reaches nothing yet, strongest first. */
  gaps: CityGap[];
  /** `unlocated`: stations without coordinates. Their distance to an outlet is unknown, so "not reached" is not established for them. */
  totals: { stations: number; reached: number; penetration: number; unlocated: number };
  limitations: string[];
};

/**
 * Where a brand is present in the station network and where it is not (GEO-05, EXP-01).
 * Presence comes from two facts kept apart: outlets the brand declared, and tenancies recorded
 * under exactly the brand's name. Neither says what the brand prefers (business rule 22).
 */
export async function getExpansionGap(actor: SessionActor, brandId: unknown, ctx: RequestContext = {}): Promise<ExpansionGap> {
  const scope = await brandScope(db, parse(uuid, brandId));
  await authorizeOutletRead(db, actor, scope, ctx);
  const params = await activeParameters(db);
  const radius = params.geo.params.analysisRadius;
  const outlets = await outletsOf(db, scope.brandId);
  const c = await catalog();
  const facts = stationFacts(c);
  const readings = await networkReadings(db, scope.category);
  const categoryHasReading = [...readings.values()].some((r) => r.quadrant !== "insufficient_data");
  const nameKey = scope.brandName.trim().toLowerCase();
  const cities = new Map<string, CityGap>();
  let total = 0, reachedTotal = 0, unlocated = 0;
  for (const s of c.spbu) {
    // The same candidate rule as matching: a real brand never sees fixture stations; a fixture brand sees the whole network.
    if (!s.kotaId || (s.simulasi && !scope.synthetic)) continue;
    let city = cities.get(s.kotaId);
    if (!city) cities.set(s.kotaId, (city = { cityKey: s.kotaId, city: s.kota, stations: 0, stationsWithVacancy: 0, vacantUnits: 0, reached: 0, ownOutlets: 0, namedTenancies: 0, whiteSpace: 0, unread: 0, penetration: 0 }));
    const f = facts.get(s.uuid);
    city.stations += 1; total += 1;
    if (f && f.vacant > 0) { city.stationsWithVacancy += 1; city.vacantUnits += f.vacant; }
    const named = (c.lahanPerSpbu.get(s.id) ?? []).some((u) => u.label === "occupied" && u.outlet.trim().toLowerCase() === nameKey);
    let near = false;
    if (s.lat !== null && s.lng !== null) for (const o of outlets) {
      if (Math.abs(o.lat - s.lat) > 0.1 || Math.abs(o.lng - s.lng) > 0.1) continue;
      if (distanceMeters(s.lat, s.lng, o.lat, o.lng) <= Math.min(radius, MAX_RADIUS)) { near = true; break; }
    }
    if ((s.lat === null || s.lng === null) && !named) unlocated += 1;
    if (named) city.namedTenancies += 1;
    if (near) city.ownOutlets += 1;
    if (named || near) { city.reached += 1; reachedTotal += 1; }
    const q: MarketQuadrant = readings.get(s.uuid)?.quadrant ?? "insufficient_data";
    if (q === "white_space") city.whiteSpace += 1; else if (q === "insufficient_data") city.unread += 1;
  }
  const list = [...cities.values()].map((x) => ({ ...x, penetration: x.stations > 0 ? x.reached / x.stations : 0 })).sort((a, b) => b.stations - a.stations || a.city.localeCompare(b.city));
  const limitations = ["presence_by_declared_outlets_and_exact_name", "no_preference_inferred"];
  if (outlets.length === 0) limitations.push("no_outlets_declared");
  if (!categoryHasReading) limitations.push("no_market_reading_for_category");
  if (unlocated > 0) limitations.push(`stations_without_coordinates:${unlocated}`);
  return {
    brand: scope, radius, outletsDeclared: outlets.length, categoryHasReading, cities: list,
    gaps: list.filter((x) => x.reached === 0 && x.vacantUnits > 0 && (x.whiteSpace > 0 || !categoryHasReading)).sort((a, b) => b.whiteSpace - a.whiteSpace || b.vacantUnits - a.vacantUnits || a.city.localeCompare(b.city)).slice(0, 25),
    totals: { stations: total, reached: reachedTotal, penetration: total > 0 ? reachedTotal / total : 0, unlocated },
    limitations,
  };
}
