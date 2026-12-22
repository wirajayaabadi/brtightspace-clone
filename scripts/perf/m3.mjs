// Performance assessment of the M3 read models and the matching engine on the development database
// (real catalogue, real enrichment). Read models are timed warm, median of five calls; the first call
// is reported separately because it loads the catalogue. One what-if matching run is created.
// Usage: node --env-file=.env.local scripts/perf/m3.mjs
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { FORMAT } from "../db/seed.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const intelligence = await import("../../src/modules/intelligence/index.ts");
const strategy = await import("../../src/modules/strategy/index.ts");
const platform = await import("../../src/modules/platform/index.ts");
const { db, closePool } = await import("../../src/shared/db.ts");

// Synthetic accounts only; the password is read from the local file and never printed.
const actorOf = async (email) => {
  const line = fs.readFileSync(path.join(ROOT, "var/akun-sintetis.txt"), "utf-8").split("\n").find((l) => l.startsWith(email + " "));
  if (!line) throw new Error(`no seeded account ${email}`);
  const { token } = await platform.login({ email, password: line.slice(email.length + 1).trim() });
  return platform.resolveSession(token);
};
const time = async (fn) => { const t = performance.now(); const value = await fn(); return { ms: performance.now() - t, value }; };
const rows = [];
const measure = async (name, fn, note = (v) => "") => {
  const first = await time(fn);
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push((await time(fn)).ms);
  runs.sort((a, b) => a - b);
  rows.push({ name, firstMs: Math.round(first.ms), medianMs: Math.round(runs[2] * 10) / 10, maxMs: Math.round(runs[4] * 10) / 10, note: note(first.value) });
};

const tenant = await actorOf("tenant01@brightspace.test"), officer = await actorOf("officer.uji@brightspace.test");
const [counts] = await db.query("SELECT (SELECT count(*)::int FROM station) AS stations, (SELECT count(*)::int FROM unit) AS units, (SELECT count(*)::int FROM poi) AS places, (SELECT count(*)::int FROM population_cell) AS cells, (SELECT count(*)::int FROM catchment) AS catchments");
// A real station in South Jakarta with coordinates and an active profile.
const [station] = await db.query("SELECT s.id FROM station s JOIN location_profile p ON p.station_id = s.id WHERE NOT s.is_synthetic AND s.city ILIKE '%jakarta selatan%' AND s.latitude IS NOT NULL ORDER BY s.number LIMIT 1");
const view = (west, south, east, north, zoom, extra = {}) => ({ west, south, east, north, zoom, ...extra });
const jakarta = [106.70, -6.35, 106.95, -6.10], java = [105.0, -8.8, 115.0, -5.8], indonesia = [94, -11, 142, 6.5];

await measure("map: stations, Jakarta, zoom 12", () => intelligence.mapView(tenant, view(...jakarta, 12)), (v) => `${v.matched} stations, mode ${v.mode}`);
await measure("map: stations, Java, zoom 8 (clusters)", () => intelligence.mapView(tenant, view(...java, 8)), (v) => `${v.matched} stations in ${v.clusters.length} clusters`);
await measure("map: stations, Indonesia, zoom 5 (clusters)", () => intelligence.mapView(tenant, view(...indonesia, 5)), (v) => `${v.matched} stations in ${v.clusters.length} clusters`);
await measure("map: opportunity layer, Jakarta, zoom 12", () => intelligence.mapView(tenant, view(...jakarta, 12, { layer: "opportunity", category: "food_beverage" })), (v) => `${v.matched} stations`);
await measure("map: population heat, Jakarta, zoom 12", () => intelligence.mapView(tenant, view(...jakarta, 12, { layer: "population" })), (v) => `${v.cells?.length ?? 0} cells`);
await measure("map: place density, Jakarta, zoom 12", () => intelligence.mapView(tenant, view(...jakarta, 12, { layer: "places" })), (v) => `${v.cells?.length ?? 0} cells`);
await measure("map: competitors, 3 km window, zoom 14", () => intelligence.mapView(tenant, view(106.78, -6.26, 106.81, -6.23, 14, { layer: "competitors", category: "food_beverage" })), (v) => `${v.places?.length ?? 0} places`);
await measure("station intelligence (four radii, profile)", () => intelligence.getStationIntelligence(tenant, station.id), (v) => `state ${v.state}`);
await measure("Best Use (eleven categories)", () => intelligence.getBestUse(tenant, station.id), (v) => `${v.categories.filter((c) => c.quadrant !== "insufficient_data").length} categories read`);
await measure("competition (places within 1 km)", () => intelligence.getCompetition(tenant, station.id, "food_beverage", 1000), (v) => `${v.direct.total} direct, ${v.indirect.total} indirect`);
const [brand] = await db.query("SELECT b.id FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE f.id = $1", [FORMAT.booth]);
await measure("expansion gap of one brand (whole network)", () => intelligence.getExpansionGap(tenant, brand.id), (v) => `${v.totals.stations} stations, ${v.cities.length} cities`);

const basis = await intelligence.getFormatMatching(tenant, FORMAT.booth);
let runId = null;
if (basis.brief) {
  const run = await time(() => intelligence.runMatching(tenant, { brief: basis.brief.id, mode: "what_if", overrides: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] }));
  runId = run.value.runId;
  const summary = (await intelligence.getRun(tenant, runId)).summary;
  rows.push({ name: "matching run, one brief against every candidate unit (what-if, stored)", firstMs: Math.round(run.ms), medianMs: null, maxMs: null, note: `${summary.candidates} candidates, ${summary.scored} scored` });
  await measure("matching results, first page of 20", () => intelligence.listRunResults(tenant, runId, { limit: 20 }), (v) => `${v.total} results`);
  await measure("matching results by city", () => intelligence.runCities(tenant, runId), (v) => `${v.length} cities`);
}
await measure("portfolio: list of assessments", () => strategy.listAssessments(officer, { latestPerBrand: true }), (v) => `${v.length} assessments`);

console.log(JSON.stringify({ at: new Date().toISOString(), node: process.version, counts, rows }, null, 2));
await closePool();
