/**
 * Labelled synthetic enrichment for the three synthetic stations, so the analysis pages and the
 * tests have something to read without touching real data. Scope 'fixture': it never serves a real
 * station and is never mixed with a real source. Every figure here is invented and marked so.
 *
 * Layout, chosen so that each state of the analysis can be shown:
 *   S1  places are covered up to 1 km: 20 places within 500 m and 45 more between 500 m and 1 km
 *       (the worked example of Paket 2 section 07). Population covered up to 1 km.
 *   S3  places are covered within 500 m and none is recorded there: an honest zero.
 *       Population is not covered within 500 m: "data belum cukup", not zero.
 *   S2  lies between the two declared extents: partial coverage.
 */
import { db, type Db } from "../../../shared/db.ts";
import type { Box } from "../domain/geodesy.ts";
import { metresPerDegree } from "../domain/geodesy.ts";
import { activateEnrichment, buildEnrichment, type GridCell, type PlaceInput, type PopulationGrid } from "./enrichment.ts";
import { ensureDemoParameters } from "./parameters.ts";

export const FIXTURE_ENRICHMENT_LABEL = "Fixture simulasi • tempat dan penduduk rekaan";
const S1 = "00000000-0000-4000-8000-000000000101";
const S3 = "00000000-0000-4000-8000-000000000103";

const squareAround = (lat: number, lng: number, halfSideM: number): Box => {
  const m = metresPerDegree(lat);
  return { west: lng - halfSideM / m.lng, east: lng + halfSideM / m.lng, south: lat - halfSideM / m.lat, north: lat + halfSideM / m.lat };
};

/** Categories of the 20 places within 500 m and of the 45 in the band beyond, in a fixed order. */
const NEAR = ["restaurant", "restaurant", "cafe", "cafe", "coffee_shop", "fast_food_restaurant", "convenience_store", "convenience_store", "bank_or_credit_union", "atm",
  "corporate_or_business_office", "corporate_or_business_office", "corporate_or_business_office", "government_office", "pharmacy_and_drug_store", "laundry_service",
  "high_school", "muslim_place_of_worship", "automotive_service", "landmark_and_historical_building"];
const FAR = [...Array(12).fill("restaurant"), ...Array(4).fill("cafe"), ...Array(5).fill("convenience_store"), ...Array(8).fill("corporate_or_business_office"),
  ...Array(3).fill("college_university"), ...Array(3).fill("bank_or_credit_union"), ...Array(2).fill("shopping_mall"), ...Array(2).fill("hotel"), ...Array(2).fill("hospital"),
  ...Array(2).fill("automotive_service"), "gas_station", "landmark_and_historical_building"] as string[];

export function fixturePlaces(s1: { lat: number; lng: number }): PlaceInput[] {
  const m = metresPerDegree(s1.lat);
  const at = (i: number, n: number, from: number, to: number, category: string, tag: string): PlaceInput => {
    const angle = (2 * Math.PI * i) / n + 0.3;
    const d = from + ((to - from) * ((i * 7) % n)) / n;
    return { key: `fixture-${tag}-${String(i + 1).padStart(2, "0")}`, name: `Tempat simulasi ${tag.toUpperCase()}${i + 1}`, category, brand: null, confidence: 1,
      lng: s1.lng + (d * Math.cos(angle)) / m.lng, lat: s1.lat + (d * Math.sin(angle)) / m.lat };
  };
  return [...NEAR.map((c, i) => at(i, NEAR.length, 80, 450, c, "a")), ...FAR.map((c, i) => at(i, FAR.length, 560, 940, c, "b"))];
}

/** A small synthetic grid at the resolution of the real population source, with invented values. */
export function fixtureGrid(extent: Box): PopulationGrid {
  const size = 1 / 120;
  return {
    cellDegrees: size, extent: [extent],
    cellsIn(box) {
      const cells: GridCell[] = [];
      for (let row = Math.floor(-box.north / size); row <= Math.floor(-box.south / size); row++) for (let col = Math.floor(box.west / size); col <= Math.floor(box.east / size); col++) {
        const cell = { col, row, west: col * size, east: (col + 1) * size, north: -row * size, south: -(row + 1) * size };
        // Values exist only where the fixture declares coverage. Outside it there is no cell at all.
        if (cell.east <= extent.west || cell.west >= extent.east || cell.north <= extent.south || cell.south >= extent.north) continue;
        cells.push({ ...cell, population: 9000 + 600 * ((((col + row) % 4) + 4) % 4) });
      }
      return cells;
    },
  };
}

/**
 * Builds and activates the fixture version when synthetic stations exist and none is active yet.
 * Safe to run again. Returns the version id, or null when there is nothing to do.
 */
export async function ensureFixtureEnrichment(q: Db = db): Promise<string | null> {
  await ensureDemoParameters(q);
  const stations = await q.query<{ id: string; latitude: number; longitude: number }>(
    "SELECT id, latitude::float8 AS latitude, longitude::float8 AS longitude FROM station WHERE is_synthetic AND coordinate_state = 'ok' AND id = ANY($1::uuid[])", [[S1, S3]]);
  const s1 = stations.find((s) => s.id === S1), s3 = stations.find((s) => s.id === S3);
  if (!s1 || !s3) return null;
  const [active] = await q.query<{ id: string }>("SELECT id FROM enrichment_version WHERE scope = 'fixture' AND status = 'active'");
  if (active) return active.id;
  const [{ n }] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM enrichment_version WHERE scope = 'fixture'");
  const rich = squareAround(s1.latitude, s1.longitude, 1000);
  const { versionId } = await buildEnrichment({
    label: n === 0 ? FIXTURE_ENRICHMENT_LABEL : `${FIXTURE_ENRICHMENT_LABEL} (${n + 1})`, scope: "fixture",
    places: fixturePlaces({ lat: s1.latitude, lng: s1.longitude }),
    poiSource: { name: "Fixture simulasi", note: "Tempat rekaan untuk SPBU simulasi. Bukan data nyata.", attribution: "Data simulasi" },
    poiExtent: [rich, squareAround(s3.latitude, s3.longitude, 500)],
    population: fixtureGrid(rich),
    populationSource: { name: "Fixture simulasi", note: "Penduduk rekaan untuk SPBU simulasi. Bukan data nyata.", attribution: "Data simulasi" },
    note: "Versi sintetis untuk demo dan pengujian.",
  }, { q });
  await activateEnrichment(null, versionId);
  return versionId;
}
