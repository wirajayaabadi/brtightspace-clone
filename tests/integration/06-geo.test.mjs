// GEO-01..08, GEO-10, ADM-03: geospatial foundation, the map workspace, location intelligence, the enhanced
// Best Use reading, a brand's own outlets and versioned analysis parameters.
// Everything here reads the labelled fixture enrichment built for the three synthetic stations.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import { actorOf, closePool, db, rejectsWith, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const admin = () => actorOf("admin.uji@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const tenant2 = () => actorOf("tenant02@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const fieldError = async (promise, field, message) => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, "invalid_input", `expected invalid_input, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};
const near = (actual, expected, tolerance, message) => assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= tolerance, `${message ?? "value"}: ${actual} is not within ${tolerance} of ${expected}`);
const point = async (key) => one("SELECT id, city_key, latitude::float8 AS lat, longitude::float8 AS lng FROM station WHERE source_key = $1 AND is_synthetic", [key]);
const fixtureVersions = async () => (await intelligence.listEnrichmentVersions(await officer())).filter((v) => v.scope === "fixture");
const activeFixture = async () => (await fixtureVersions()).find((v) => v.status === "active");
const reading = (view, category) => view.categories.find((c) => c.category === category);
/** Mid-rank percentile, written out again here so the stored reading is checked against an independent computation. */
const percentile = (value, reference) => (100 * (reference.filter((v) => v < value).length + reference.filter((v) => v === value).length / 2)) / reference.length;
const sumGroups = (groups, keys) => keys.reduce((sum, k) => sum + (groups[k]?.cumulative ?? 0), 0);
const REASON = "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi.";

test("GEO-03: after a rebuild the labelled fixture enrichment is active and serves synthetic stations only", async () => {
  const versions = await fixtureVersions();
  assert.deepEqual(versions.map((v) => [v.label, v.status, v.isSynthetic]), [[intelligence.FIXTURE_ENRICHMENT_LABEL, "active", true]]);
  assert.deepEqual([versions[0].poiSource.attribution, versions[0].populationSource.attribution], ["Data simulasi", "Data simulasi"]);
  assert.deepEqual(await db.query("SELECT count(DISTINCT station_id)::int AS stations, count(*)::int AS rows FROM catchment WHERE version_id = $1", [versions[0].id]), [{ stations: 3, rows: 12 }]);
  // The list of data versions is governance information.
  for (const actor of [await tenant1(), await dealer1(), await admin()]) await rejectsWith(intelligence.listEnrichmentVersions(actor), "forbidden");

  // A real station is never read from the fixture. With no network version in this database the answer says so and carries no number.
  if (!(await intelligence.listEnrichmentVersions(await officer())).some((v) => v.scope === "network" && v.status === "active")) {
    const real = await one("SELECT id FROM station WHERE NOT is_synthetic AND coordinate_state = 'ok' ORDER BY id LIMIT 1");
    assert.ok(real, "the snapshot import provides real stations");
    const view = await intelligence.getStationIntelligence(await tenant1(), real.id);
    assert.deepEqual([view.state, view.source, view.radii, view.limitations], ["no_version", null, [], ["no_enrichment_version"]]);
    const competition = await intelligence.getCompetition(await tenant1(), real.id, "food_beverage", 1000);
    assert.deepEqual([competition.available, competition.direct.total], [false, 0]);
    const best = await intelligence.getBestUse(await tenant1(), real.id);
    assert.ok(best.categories.every((c) => c.quadrant === "insufficient_data" && c.demand === null && c.supply === null), "no reading is made up for a station without data");
    assert.deepEqual(best.recommended, []);
  }
  const blind = await one("SELECT id FROM station WHERE coordinate_state <> 'ok' ORDER BY id LIMIT 1");
  if (blind) assert.equal((await intelligence.getStationIntelligence(await tenant1(), blind.id)).state, "no_coordinates");
  await rejectsWith(intelligence.getStationIntelligence(await tenant1(), "00000000-0000-4000-8000-00000000ffff"), "not_found");
});

test("AC-035, AC-036: cumulative and band counts never double count; a covered circle with nothing in it is zero, an uncovered one is unknown", async () => {
  const t1 = await tenant1();
  const [s1, s2, s3] = [await station("S1"), await station("S2"), await station("S3")];
  const view = await intelligence.getStationIntelligence(t1, s1.id);
  assert.deepEqual([view.state, view.source.label, view.source.synthetic, view.analysisRadius], ["ready", intelligence.FIXTURE_ENRICHMENT_LABEL, true, 1000]);
  assert.deepEqual(view.radii.map((r) => r.radius), [500, 1000, 3000, 5000]);
  const [r500, r1000] = view.radii;
  // The worked example of Paket 2: 20 places within 500 m, 65 within 1 km, so the second band holds 45.
  assert.deepEqual([r500.poi.coverage, r500.poi.total, r500.poi.band], ["covered", 20, 20]);
  assert.deepEqual([r1000.poi.coverage, r1000.poi.total, r1000.poi.band], ["covered", 65, 45]);
  assert.equal(r500.poi.band + r1000.poi.band, r1000.poi.total, "bands add up to the cumulative count");
  // Every place sits in exactly one group, at every radius.
  for (const r of [r500, r1000]) {
    assert.equal(Object.values(r.groups).reduce((sum, g) => sum + g.cumulative, 0), r.poi.total);
    assert.equal(Object.values(r.groups).reduce((sum, g) => sum + g.band, 0), r.poi.band);
  }
  assert.deepEqual([r1000.groups.fnb.cumulative, r1000.groups.fnb.band, r500.groups.fnb.cumulative], [22, 16, 6]);
  assert.ok(r500.groups.fnb.nearestM > 0 && r500.groups.fnb.nearestM <= 500);
  // Population is an estimate of residents: cumulative and band, with density derived from the same total.
  assert.equal(r500.population.coverage, "covered");
  near(r500.population.band + r1000.population.band, r1000.population.total, 1e-6, "population bands");
  near(r500.population.densityKm2, r500.population.total / intelligence.circleAreaKm2(500), 1e-9, "density");
  assert.equal(r500.population.gridLimited, true, "a 1 km grid is coarser than a 500 m circle and the reading says so");
  assert.ok(view.limitations.includes("population_is_residents_not_footfall") && view.limitations.includes("population_grid_coarser_than_radius"));

  // S3: places are covered within 500 m and none is recorded there. That is a real zero.
  const c3 = await intelligence.getCatchment(t1, s3.id, 500);
  assert.deepEqual([c3.radius.poi.coverage, c3.radius.poi.total, c3.radius.poi.band], ["covered", 0, 0]);
  assert.deepEqual([c3.radius.groups.fnb.cumulative, c3.radius.groups.fnb.nearestM], [0, null]);
  // Its population within 500 m is not covered: unknown, never zero.
  assert.deepEqual([c3.radius.population.coverage, c3.radius.population.total, c3.radius.population.band, c3.radius.population.densityKm2], ["unknown", null, null, null]);
  assert.ok(c3.intelligence.limitations.includes("coverage_unknown_for_some_radius"));
  assert.deepEqual(intelligence.shown(c3.radius.poi.total, c3.radius.poi.coverage), { state: "value", value: 0, partial: false });
  assert.deepEqual(intelligence.shown(c3.radius.population.total, c3.radius.population.coverage), { state: "insufficient" });
  // S2 lies between the declared extents: its counts are marked partial, not presented as complete.
  const c2 = await intelligence.getCatchment(t1, s2.id, 1000);
  assert.equal(c2.radius.poi.coverage, "partial");
  assert.ok(c2.radius.poi.share > 0 && c2.radius.poi.share < 1);
  assert.equal(intelligence.shown(c2.radius.poi.total, c2.radius.poi.coverage).partial, true);
  assert.ok(c2.intelligence.limitations.includes("partial_coverage"));

  await fieldError(intelligence.getCatchment(t1, s1.id, 700), "radius", "validation.radius");
  const pair = await intelligence.compareStations(t1, [s1.id, s3.id]);
  assert.deepEqual(pair.map((p) => [p.station.id, p.radii[0].poi.total]), [[s1.id, 20], [s3.id, 0]]);
  await fieldError(intelligence.compareStations(t1, [s1.id]), "stations", "validation.compare_count");
  await fieldError(intelligence.compareStations(t1, [s1.id, s1.id]), "stations", "validation.compare_count");
});

test("location analysis is read by every business role and by no technical administrator", async () => {
  const s1 = await station("S1");
  const box = { west: 106.77, south: -6.27, east: 106.81, north: -6.23, zoom: 14 };
  for (const actor of [await tenant1(), await dealer1(), await officer(), await manager()]) {
    assert.equal((await intelligence.getStationIntelligence(actor, s1.id)).state, "ready");
    assert.ok((await intelligence.mapView(actor, box)).matched >= 3);
  }
  const a = await admin();
  for (const call of [() => intelligence.getStationIntelligence(a, s1.id), () => intelligence.getCatchment(a, s1.id, 500), () => intelligence.getBestUse(a, s1.id), () => intelligence.getCompetition(a, s1.id, "food_beverage", 1000),
    async () => intelligence.compareStations(a, [s1.id, (await station("S2")).id]), () => intelligence.mapView(a, box), () => intelligence.saveStation(a, s1.id), () => intelligence.listSavedStations(a)]) {
    await rejectsWith(call(), "forbidden");
  }
});

test("GEO-05, GEO-07: competitors are direct, indirect or complementary; categories without supply evidence are withheld, never read as zero supply", async () => {
  const t1 = await tenant1();
  const [s1, s3] = [await station("S1"), await station("S3")];
  const c = await intelligence.getCompetition(t1, s1.id, "food_beverage", 1000);
  assert.deepEqual([c.available, c.direct.total, c.indirect.total, c.complementary.total], [true, 22, 7, 8]);
  assert.equal(c.direct.items.length, 15, "the list is capped, the total is not");
  assert.ok(c.direct.items.every((p, i, all) => p.group === "fnb" && p.distanceM <= 1000 && (i === 0 || all[i - 1].distanceM <= p.distanceM)), "direct competitors, nearest first");
  assert.equal((await intelligence.getCompetition(t1, s1.id, "food_beverage", 500)).direct.total, 6);
  assert.deepEqual([(await intelligence.getCompetition(t1, s3.id, "food_beverage", 500)).available, (await intelligence.getCompetition(t1, s3.id, "food_beverage", 500)).direct.total], [true, 0]);
  await fieldError(intelligence.getCompetition(t1, s1.id, "bukan-kategori", 1000), "category", "validation.invalid");
  await fieldError(intelligence.getCompetition(t1, s1.id, "food_beverage", 750), "radius", "validation.radius");

  const best = await intelligence.getBestUse(t1, s1.id);
  assert.deepEqual([best.intelligence.state, best.radius, best.categories.length], ["ready", 1000, intelligence.ANALYSED_CATEGORIES.length]);
  const without = best.categories.filter((x) => !x.hasSupplyEvidence);
  assert.deepEqual(without.map((x) => x.category).sort(), ["activation", "advertising", "office", "pertamina_product", "umkm"]);
  for (const x of without) assert.deepEqual([x.quadrant, x.supply, x.demand, x.direct, x.gap, x.recommended, x.reasons], ["insufficient_data", null, null, null, null, false, ["no_supply_evidence_for_category"]]);
  assert.ok(without.every((x) => !best.recommended.includes(x.category)));
  // The generic format indication counts vacant units of known size only.
  const vacant = (await inventory.loadCatalog(db)).lahan.filter((l) => l.spbuId === best.intelligence.station.key && l.label === "available");
  assert.deepEqual(best.vacant, { total: vacant.length, sizeKnown: vacant.filter((l) => l.luas !== null).length });
  assert.equal(best.parameters.format_bands, (await intelligence.activeParameter("format_bands")).ref);
});

test("AC-037: a prospect without an explicit brief gets the location analysis and no personal ranking", async () => {
  const o = await officer();
  const prospect = await partner.createProspect(o, { name: "PT Prospek Geo Sintetis", kind: "corporate_tenant", note: "Uji M3: prospek tanpa akun" });
  assert.equal(prospect.created, true);
  const brand = await partner.createBrand(o, prospect.id, { name: "Kedai Prospek Geo", category: "food_beverage" });
  const format = await partner.createFormat(o, brand.id, { name: "Kedai" });
  // The category reading of a location needs no brief.
  const best = await intelligence.getBestUse(o, (await station("S1")).id);
  assert.ok(reading(best, "food_beverage").direct === 22);
  // The personal ranking does: with no brief the page says what to do next and lists no run.
  let page = await intelligence.getFormatMatching(o, format.id);
  assert.deepEqual([page.brief, page.hold, page.runs], [null, "no_brief", []]);
  // What an Officer wrote down is a draft. Nobody confirmed it, so it ranks nothing.
  const draft = await partner.saveBriefDraft(o, format.id, { title: "Catatan kebutuhan prospek", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 10 }, kind: "mandatory" }] });
  page = await intelligence.getFormatMatching(o, format.id);
  assert.deepEqual([page.brief, page.hold], [null, "draft_only"]);
  for (const mode of ["official", "what_if"]) await rejectsWith(intelligence.runMatching(o, { brief: draft.id, mode }), "brief_not_confirmed");
  assert.equal(await n("SELECT count(*) AS n FROM match_run WHERE format_id = $1", [format.id]), 0);
});

test("AC-040, AC-041, AC-093: the quadrant is withheld while the comparison group is too small and computed once a Manager publishes new market parameters", async () => {
  const t1 = await tenant1();
  const stations = [await station("S1"), await station("S2"), await station("S3")];
  const [s1, , s3] = stations;
  const before = await intelligence.getBestUse(t1, s1.id);
  const fbBefore = reading(before, "food_beverage");
  // Three stations are no reference group under the demo minimum: nothing is ranked, the counts themselves are still shown.
  assert.deepEqual([before.intelligence.profile.groupSize, fbBefore.quadrant, fbBefore.demand, fbBefore.supply, fbBefore.gap, fbBefore.direct, fbBefore.generators], [3, "insufficient_data", null, null, null, 22, 22]);
  for (const r of ["comparison_group_too_small", "demand_unknown", "supply_unknown"]) assert.ok(fbBefore.reasons.includes(r), r);
  assert.ok(before.intelligence.limitations.includes("comparison_group_too_small"));
  assert.deepEqual(before.recommended, []);

  // ADM-03: only a Manager publishes; a refused publication changes nothing.
  const m = await manager();
  const listed = await intelligence.listParameters(m);
  const old = listed.active.find((p) => p.key === "market");
  assert.deepEqual([listed.canPublish, (await intelligence.listParameters(await officer())).canPublish], [true, false]);
  assert.equal(before.parameters.market, old.ref);
  assert.ok(old.params.minGroup > 3);
  const next = { ...old.params, minGroup: 3 };
  for (const actor of [await officer(), t1, await dealer1(), await admin()]) await rejectsWith(intelligence.publishParameter(actor, { key: "market", params: next, reason: REASON }), "forbidden");
  for (const actor of [t1, await dealer1(), await admin()]) await rejectsWith(intelligence.listParameters(actor), "forbidden");
  await fieldError(intelligence.publishParameter(m, { key: "market", params: next, reason: "pendek" }), "reason", "validation.publish_reason");
  await fieldError(intelligence.publishParameter(m, { key: "market", params: { ...next, demandWeights: { population: 0.5, generators: 0.4 } }, reason: REASON }), "params", "validation.weights_total");
  await fieldError(intelligence.publishParameter(m, { key: "bukan-kunci", params: next, reason: REASON }), "key", "validation.invalid");
  assert.equal((await intelligence.activeParameter("market")).id, old.id);

  const published = await intelligence.publishParameter(m, { key: "market", params: next, reason: REASON });
  assert.deepEqual([published.versionNo, published.status, published.label, published.reason, published.ref], [old.versionNo + 1, "active", "demo", REASON, `market@${old.versionNo + 1}`]);
  // The old version is retired with its numbers intact, so a result that names it can still be explained.
  const kept = (await intelligence.listParameters(m)).history.find((p) => p.id === old.id);
  assert.deepEqual([kept.status, kept.params, kept.ref], ["retired", old.params, old.ref]);
  const audit = await one("SELECT actor_role, reason, metadata FROM audit_event WHERE action = 'parameter.publish' AND object_id = $1", [published.id]);
  assert.deepEqual([audit.actor_role, audit.reason, audit.metadata.key, audit.metadata.version], ["manager", REASON, "market", published.versionNo]);
  // Stored readings were recomputed with the new numbers in the same step.
  const version = await activeFixture();
  assert.deepEqual(await db.query("SELECT DISTINCT indicators->'params'->>'market' AS ref FROM location_profile WHERE version_id = $1", [version.id]), [{ ref: published.ref }]);

  // The reading of S1 for food and beverage, recomputed here from the catchments of the three stations.
  const rel = intelligence.CATEGORY_RELATIONS.food_beverage;
  const rings = [];
  for (const s of stations) rings.push((await intelligence.getCatchment(t1, s.id, 1000)).radius);
  const population = rings.map((r) => r.population.total), generators = rings.map((r) => sumGroups(r.groups, rel.generators)), direct = rings.map((r) => sumGroups(r.groups, rel.direct)), totals = rings.map((r) => r.poi.total);
  assert.ok(population.every((v) => typeof v === "number"));
  const demand = 0.5 * percentile(population[0], population) + 0.5 * percentile(generators[0], generators);
  const supply = percentile(direct[0], direct);
  const after = await intelligence.getBestUse(t1, s1.id);
  const fb = reading(after, "food_beverage");
  near(fb.demand, demand, 1e-9, "demand potential");
  near(fb.supply, supply, 1e-9, "supply intensity");
  assert.deepEqual([fb.quadrant, after.parameters.market, after.intelligence.parameterLabels.market], [demand >= 50 ? (supply >= 50 ? "competitive" : "white_space") : supply >= 50 ? "saturation_risk" : "uncertain", published.ref, "demo"]);
  assert.equal(fb.quadrant, "competitive", "S1 has the most residents, generators and competitors of the three");
  assert.ok(!fb.reasons.includes("comparison_group_too_small"));
  assert.deepEqual([fb.recommended, after.recommended.includes("food_beverage")], [false, false]);
  // Actual against Expected: the count the group's own mix predicts for a location with this many places.
  const expected = (totals[0] * direct.reduce((a, b) => a + b, 0)) / totals.reduce((a, b) => a + b, 0);
  assert.deepEqual([fb.gap.defined, fb.gap.actual], [true, 22]);
  near(fb.gap.expected, expected, 1e-9, "expected count");
  near(fb.gap.gapPct, (100 * (22 - expected)) / expected, 1e-9, "category gap");

  // AC-040: with Expected 0 the gap is undefined. Actual is still reported; no percentage, no zero, no infinity.
  const ev = reading(after, "ebt_facility");
  assert.deepEqual(ev.gap, { actual: 0, expected: 0, defined: false, gapPct: null });
  const fb3 = reading(await intelligence.getBestUse(t1, s3.id), "food_beverage");
  assert.deepEqual(fb3.gap, { actual: 0, expected: 0, defined: false, gapPct: null });
  assert.ok(!(await intelligence.getBestUse(t1, s3.id)).categories.find((x) => x.category === "food_beverage").supporting.includes("under_represented"));

  // AC-041: supply is known and demand is not. The category is not placed in a quadrant and not recommended.
  const half = await intelligence.getBestUse(t1, s3.id, { radius: 500 });
  const held = reading(half, "food_beverage");
  assert.equal(half.radius, 500);
  assert.ok(typeof held.supply === "number" && held.direct === 0, "supply evidence is there");
  assert.deepEqual([held.demand, held.quadrant, held.recommended, held.populationPct], [null, "insufficient_data", false, null]);
  for (const r of ["population_not_covered", "demand_unknown"]) assert.ok(held.reasons.includes(r) && held.limiting.includes(r), r);
  assert.ok(!held.reasons.includes("supply_unknown"));
  assert.deepEqual(half.recommended, []);
});

test("GEO-03, GEO-10, AC-043: a new data version leaves the old one intact; a transit location without mobility data is never read as low demand", async () => {
  const o = await officer();
  const t1 = await tenant1();
  const [p1, p3] = [await point("S1"), await point("S3")];
  const v1 = await activeFixture();
  const count = async (table, id) => n(`SELECT count(*) AS n FROM ${table} WHERE version_id = $1`, [id]);
  const before = { catchment: await count("catchment", v1.id), poi: await count("poi", v1.id), profile: await count("location_profile", v1.id) };
  assert.deepEqual(before, { catchment: 12, poi: 65, profile: 3 });

  // Version two: the same synthetic places plus three railway stations next to S3.
  const square = (c, half) => { const m = intelligence.metresPerDegree(c.lat); return { west: c.lng - half / m.lng, east: c.lng + half / m.lng, south: c.lat - half / m.lat, north: c.lat + half / m.lat }; };
  const m3 = intelligence.metresPerDegree(p3.lat);
  const stops = [150, 250, 350].map((d, i) => ({ key: `uji-transit-${i + 1}`, name: `Stasiun simulasi ${i + 1}`, category: "train_station", brand: null, confidence: 1, lng: p3.lng + (i === 1 ? d / m3.lng : 0), lat: p3.lat + (i === 1 ? 0 : d / m3.lat) }));
  const rich = square(p1, 1000);
  const built = await intelligence.buildEnrichment({
    label: "Fixture uji • versi kedua dengan tiga stasiun", scope: "fixture", places: [...intelligence.fixturePlaces(p1), ...stops],
    poiSource: { name: "Fixture uji", attribution: "Data simulasi" }, poiExtent: [rich, square(p3, 500)], population: intelligence.fixtureGrid(rich), populationSource: { name: "Fixture uji", attribution: "Data simulasi" },
    note: "Uji integrasi M3", createdBy: o.accountId,
  });
  // A fixture build covers every synthetic station with usable coordinates. Earlier files of a full run add a few in another city.
  const located = await n("SELECT count(*) AS n FROM station WHERE is_synthetic AND coordinate_state = 'ok'");
  assert.ok(located >= 3);
  assert.deepEqual([built.stats.stations, built.stats.placesKept, built.stats.catchments], [located, 68, located * (before.catchment / before.profile)]);
  // Built is not served: the active version still answers until someone with the right activates the new one.
  assert.equal((await fixtureVersions()).find((v) => v.id === built.versionId).status, "ready");
  assert.equal((await intelligence.getCatchment(t1, p3.id, 500)).radius.poi.total, 0);
  for (const actor of [await manager(), t1, await admin()]) await rejectsWith(intelligence.activateEnrichment(actor, built.versionId), "forbidden");
  const [failed] = await db.query("INSERT INTO enrichment_version (label, scope, status, is_synthetic) VALUES ('Fixture uji • gagal dibangun', 'fixture', 'failed', true) RETURNING id");
  await rejectsWith(intelligence.activateEnrichment(o, failed.id), "enrichment_state");
  assert.equal((await intelligence.activateEnrichment(o, built.versionId)).status, "active");
  assert.deepEqual((await fixtureVersions()).filter((v) => v.status === "active" || v.id === v1.id).map((v) => [v.id, v.status]).sort(), [[built.versionId, "active"], [v1.id, "retired"]].sort());
  assert.deepEqual({ catchment: await count("catchment", v1.id), poi: await count("poi", v1.id), profile: await count("location_profile", v1.id) }, before, "the earlier version keeps every row");

  // AC-043: S3 now reads as a transit location with few residents around it.
  const view = await intelligence.getStationIntelligence(t1, p3.id);
  assert.deepEqual([view.source.versionId, view.radii[0].poi.total, view.profile.archetype, view.profile.mobilityEvidence], [built.versionId, 3, "transit", false]);
  assert.ok(view.profile.evidence.includes("transit_places:3"));
  assert.ok(view.profile.limitations.includes("no_mobility_data") && view.limitations.includes("no_mobility_data"));
  const fb = reading(view, "food_beverage");
  assert.ok(fb.populationPct !== null && fb.populationPct < 50 && typeof fb.supply === "number", "residents and places alone would say low demand");
  assert.deepEqual([fb.quadrant, fb.demand], ["insufficient_data", null]);
  assert.ok(fb.reasons.includes("transit_without_mobility_data"));
  assert.ok(!(await intelligence.getBestUse(t1, p3.id)).recommended.includes("food_beverage"));
  // S1 is read from the new version with the same places as before.
  assert.equal(reading(await intelligence.getStationIntelligence(t1, p1.id), "food_beverage").quadrant, "competitive");

  // The transit rule is a published parameter, not a constant: with four places required, three name nothing.
  const archetype = await intelligence.activeParameter("archetype");
  const stricter = await intelligence.publishParameter(await manager(), { key: "archetype", params: { ...archetype.params, transitMinPlaces: 4 }, reason: "Uji integrasi: tiga tempat transit belum cukup menamai lokasi." });
  const relaxed = await intelligence.getStationIntelligence(t1, p3.id);
  assert.deepEqual([relaxed.profile.archetype, relaxed.parameters.archetype], ["unclassified", stricter.ref]);
  assert.ok(!reading(relaxed, "food_beverage").reasons.includes("transit_without_mobility_data"));
  assert.notEqual(reading(relaxed, "food_beverage").quadrant, "insufficient_data");

  // Going back to version one: it is served again, with readings recomputed under the parameters now in force.
  assert.equal((await intelligence.activateEnrichment(o, v1.id)).status, "active");
  assert.deepEqual((await fixtureVersions()).filter((v) => v.id === v1.id || v.id === built.versionId).map((v) => [v.id, v.status]).sort(), [[built.versionId, "retired"], [v1.id, "active"]].sort());
  assert.deepEqual(await db.query("SELECT DISTINCT indicators->'params'->>'archetype' AS ref FROM location_profile WHERE version_id = $1", [v1.id]), [{ ref: stricter.ref }]);
  const back = await intelligence.getCatchment(t1, p3.id, 500);
  assert.deepEqual([back.intelligence.source.versionId, back.radius.poi.total], [v1.id, 0]);
  assert.equal(reading(await intelligence.getStationIntelligence(t1, p1.id), "food_beverage").quadrant, "competitive");
  // Every activation is on record: the first one by the configuration task, the two here by the Officer.
  assert.deepEqual(await db.query("SELECT actor_role, count(*)::int AS n FROM audit_event WHERE action = 'enrichment.activate' AND outcome = 'success' AND object_id = ANY($1::text[]) GROUP BY actor_role ORDER BY actor_role NULLS FIRST", [[v1.id, built.versionId]]),
    [{ actor_role: null, n: 1 }, { actor_role: "officer", n: 2 }]);
});

test("AC-034: the map answers for the current view only, follows the city filter and clusters at low zoom", async () => {
  const t1 = await tenant1();
  const [p1, p2, p3] = [await point("S1"), await point("S2"), await point("S3")];
  const box = { west: 106.77, south: -6.27, east: 106.81, north: -6.23, zoom: 14 };
  const all = await intelligence.mapView(t1, box);
  assert.equal(all.mode, "stations");
  assert.ok(all.stations.every((s) => s.lng >= box.west && s.lng <= box.east && s.lat >= box.south && s.lat <= box.north), "nothing outside the view is sent");
  assert.deepEqual([all.matched, all.truncated], [all.stations.length, false]);
  for (const p of [p1, p2, p3]) assert.ok(all.stations.some((s) => s.uuid === p.id));

  // Changing the city filter changes the list and the markers together.
  const city = await intelligence.mapView(t1, { ...box, city: p1.city_key });
  assert.deepEqual(city.stations.map((s) => s.uuid).sort(), [p1.id, p2.id, p3.id].sort());
  assert.ok(city.stations.every((s) => s.synthetic && s.quadrant === null), "no category asked for, no quadrant shown");
  assert.equal((await intelligence.mapView(t1, { ...box, city: "kota-yang-tidak-ada" })).matched, 0);
  // A view around S1 alone answers with S1 alone.
  const tight = await intelligence.mapView(t1, { west: p1.lng - 0.002, east: p1.lng + 0.002, south: p1.lat - 0.002, north: p1.lat + 0.002, zoom: 16, city: p1.city_key });
  assert.deepEqual(tight.stations.map((s) => s.uuid), [p1.id]);
  const facts = (await inventory.loadCatalog(db)).lahan.filter((l) => l.spbuId === tight.stations[0].key);
  assert.deepEqual([tight.stations[0].total, tight.stations[0].vacant], [facts.length, facts.filter((l) => l.label === "available" && !l.diperiksa).length]);
  assert.ok((await intelligence.mapView(t1, { ...box, vacantOnly: "1" })).stations.every((s) => s.vacant > 0));

  // The opportunity layer needs a category and then carries the same reading as the station page.
  await fieldError(intelligence.mapView(t1, { ...box, layer: "opportunity" }), "category", "validation.required");
  const opportunity = await intelligence.mapView(t1, { ...box, city: p1.city_key, layer: "opportunity", category: "food_beverage" });
  const own = reading(await intelligence.getStationIntelligence(t1, p1.id), "food_beverage");
  const marker = opportunity.stations.find((s) => s.uuid === p1.id);
  assert.deepEqual([marker.quadrant, marker.archetype], [own.quadrant, "office"]);
  near(marker.demand, own.demand, 1e-9, "demand on the map");
  // Filters by quadrant and by archetype keep exactly the stations whose own page says so.
  const competitive = [], offices = [];
  for (const p of [p1, p2, p3]) {
    const page = await intelligence.getStationIntelligence(t1, p.id);
    if (reading(page, "food_beverage").quadrant === "competitive") competitive.push(p.id);
    if (page.profile.archetype === "office") offices.push(p.id);
  }
  assert.ok(competitive.includes(p1.id) && !competitive.includes(p3.id) && offices.includes(p1.id) && !offices.includes(p3.id));
  assert.deepEqual((await intelligence.mapView(t1, { ...box, city: p1.city_key, category: "food_beverage", quadrant: "competitive" })).stations.map((s) => s.uuid).sort(), competitive.sort());
  assert.deepEqual((await intelligence.mapView(t1, { ...box, city: p1.city_key, archetype: "office" })).stations.map((s) => s.uuid).sort(), offices.sort());

  // Thematic layers are aggregated on the server and held back until the zoom makes them readable.
  const around = { west: p1.lng - 0.012, east: p1.lng + 0.012, south: p1.lat - 0.012, north: p1.lat + 0.012 };
  const places = await intelligence.mapView(t1, { ...around, zoom: 14, layer: "places" });
  assert.deepEqual([places.cells.reduce((sum, c) => sum + c.value, 0), places.sources.synthetic, places.sources.places], [65, true, "Data simulasi"]);
  const competitors = await intelligence.mapView(t1, { ...around, zoom: 14, layer: "competitors", category: "food_beverage" });
  assert.deepEqual([competitors.places.length, competitors.places.every((p) => p.group === "fnb")], [22, true]);
  assert.deepEqual([(await intelligence.mapView(t1, { ...around, zoom: 12, layer: "competitors", category: "food_beverage" })).layerNote, (await intelligence.mapView(t1, { ...around, zoom: 9, layer: "places" })).layerNote], ["zoom_in", "zoom_in"]);
  const population = await intelligence.mapView(t1, { ...around, zoom: 13, layer: "population" });
  assert.ok(population.cells.length > 0 && population.cells.every((c) => c.value > 0));
  const far = await intelligence.mapView(t1, { ...around, zoom: 7, layer: "population" });
  assert.deepEqual([far.cells, far.layerNote], [null, "zoom_in"]);
  await fieldError(intelligence.mapView(t1, { ...box, west: 107, east: 106 }), "west", "validation.invalid");

  // The whole network at low zoom: clusters, not thousands of markers.
  const country = await intelligence.mapView(t1, { west: 94, south: -11, east: 141, north: 6, zoom: 5 });
  assert.ok(country.matched > 60, `the snapshot provides the network (${country.matched} stations in view)`);
  assert.equal(country.mode, "clusters");
  assert.equal(country.clusters.reduce((sum, c) => sum + c.stations, 0) + country.stations.length, country.matched);
  assert.ok(country.clusters.every((c) => c.stations >= 2) && country.clusters.length + country.stations.length < country.matched);
});

test("GEO-01: a geographic shortlist belongs to one account", async () => {
  const t1 = await tenant1(), t2 = await tenant2();
  const [s1, s2] = [await station("S1"), await station("S2")];
  assert.deepEqual(await intelligence.saveStation(t1, s1.id, { note: "Uji: dekat perkantoran" }), { saved: true });
  assert.deepEqual(await intelligence.saveStation(t1, s1.id, { note: "Uji: catatan diperbarui" }), { saved: false });
  assert.deepEqual(await intelligence.saveStation(t1, s2.id), { saved: true });
  const saved = await intelligence.listSavedStations(t1);
  assert.deepEqual(saved.map((s) => [s.station.uuid, s.note]), [[s1.id, "Uji: catatan diperbarui"], [s2.id, null]]);
  assert.deepEqual([...(await intelligence.savedStationKeys(t1.accountId))].sort(), [s1.id, s2.id].sort());
  assert.deepEqual(await intelligence.listSavedStations(t2), [], "another account sees nothing of it");
  await intelligence.unsaveStation(t2, s1.id);
  assert.equal((await intelligence.listSavedStations(t1)).length, 2, "and removes nothing from it");
  await intelligence.unsaveStation(t1, s2.id);
  assert.deepEqual((await intelligence.listSavedStations(t1)).map((s) => s.station.uuid), [s1.id]);
  await rejectsWith(intelligence.saveStation(t1, "00000000-0000-4000-8000-00000000ffff"), "not_found");
  await fieldError(intelligence.saveStation(t1, s2.id, { note: "x".repeat(301) }), "note", "validation.too_long");
});

test("AC-038, AC-039: declared outlets are private to the brand's organisation; overlap is stated from the candidate's side and applied to a stated distance rule", async () => {
  const t1 = await tenant1(), t2 = await tenant2(), o = await officer();
  const [p1, p3] = [await point("S1"), await point("S3")];
  const m = intelligence.metresPerDegree(p1.lat);
  const position = { latitude: p1.lat + 600 / m.lat, longitude: p1.lng };

  // Only the PIC of the brand's organisation declares an outlet.
  for (const actor of [t2, o, await manager(), await dealer1(), await admin()]) await rejectsWith(intelligence.declareOutlet(actor, BRAND.express, { name: "Gerai Selundupan", ...position }), "forbidden");
  await fieldError(intelligence.declareOutlet(t1, BRAND.express, { name: "Gerai Uji Utara", latitude: 48.1, longitude: 11.5 }), "latitude", "validation.latitude");
  const outlet = await intelligence.declareOutlet(t1, BRAND.express, { name: "Gerai Uji Utara", address: "Jl. Simulasi Utara 1", ...position });
  const mine = await intelligence.listOutlets(t1, BRAND.express);
  assert.deepEqual([mine.outlets.map((x) => [x.id, x.name, x.origin]), mine.canManage], [[[outlet.id, "Gerai Uji Utara", "declared"]], true]);
  // The audit trail records that an outlet was declared, not where it is.
  assert.deepEqual((await one("SELECT metadata FROM audit_event WHERE action = 'outlet.declare' AND object_id = $1", [outlet.id])).metadata, { brandId: BRAND.express });

  // AC-039: nobody outside the organisation reads the outlets, on a list or through an overlap. NFR included.
  for (const actor of [t2, o, await manager(), await dealer1()]) {
    await rejectsWith(intelligence.listOutlets(actor, BRAND.express), "not_found");
    await rejectsWith(intelligence.getCannibalization(actor, BRAND.express, p1.id, 1000), "not_found");
    await rejectsWith(intelligence.getExpansionGap(actor, BRAND.express), "not_found");
  }
  await rejectsWith(intelligence.removeOutlet(t2, outlet.id), "forbidden");
  // Tenant B's own picture of the same station knows nothing of tenant A's outlet. No outlet on record is "unknown", not "no risk".
  const other = await intelligence.getCannibalization(t2, BRAND.dua, p1.id, 1000);
  assert.deepEqual([other.state, other.outletsDeclared, other.overlaps, other.highestShare], ["no_outlets_declared", 0, [], null]);

  // The overlap is the share of the candidate station's catchment that the outlet's catchment also reaches.
  const share = (d, r) => (2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d)) / (Math.PI * r * r);
  const risk = await intelligence.getCannibalization(t1, BRAND.express, p1.id, 1000);
  assert.deepEqual([risk.state, risk.outletsDeclared, risk.overlaps.length, risk.overlaps[0].outlet.id, risk.station.id], ["computed", 1, 1, outlet.id, p1.id]);
  near(risk.overlaps[0].distanceM, 600, 1, "distance to the outlet");
  near(risk.overlaps[0].share, share(risk.overlaps[0].distanceM, 1000), 1e-9, "overlap share at 1 km");
  near(risk.highestShare, 0.6238, 0.002, "about 62% of the 1 km catchment");
  assert.deepEqual(intelligence.overlapShare({ lat: p1.lat, lng: p1.lng }, { lat: position.latitude, lng: position.longitude }, 1000), { distanceM: risk.overlaps[0].distanceM, share: risk.overlaps[0].share });
  const tighter = await intelligence.getCannibalization(t1, BRAND.express, p1.id, 500);
  near(tighter.highestShare, share(tighter.overlaps[0].distanceM, 500), 1e-9, "overlap share at 500 m");
  assert.ok(tighter.highestShare > 0 && tighter.highestShare < risk.highestShare);
  // S3 is beyond reach of that outlet: computed, and nothing is shared.
  const clear = await intelligence.getCannibalization(t1, BRAND.express, p3.id, 1000);
  assert.deepEqual([clear.state, clear.overlaps, clear.highestShare], ["computed", [], 0]);
  await fieldError(intelligence.getCannibalization(t1, BRAND.express, p1.id, 250), "radius", "validation.radius");

  // Brand penetration: presence comes from declared outlets and exact tenancy names, and says nothing about preference.
  const gap = await intelligence.getExpansionGap(t1, BRAND.express);
  // The network of a fixture brand is every station with a city, the same candidates matching reads (a real brand never sees fixture stations).
  // The fixture stands at real coordinates, so real stations within the radius of the outlet are reached as well: counted here independently.
  const network = (await inventory.loadCatalog(db)).spbu.filter((s) => s.kotaId);
  const reached = network.filter((s) => s.lat !== null && s.lng !== null && intelligence.distanceMeters(s.lat, s.lng, position.latitude, position.longitude) <= 1000);
  assert.ok(reached.some((s) => s.uuid === p1.id) && !reached.some((s) => s.uuid === p3.id));
  assert.equal(network.filter((s) => s.kotaId === p1.city_key).length, 3);
  assert.deepEqual([gap.outletsDeclared, gap.radius, gap.totals.stations, gap.totals.reached], [1, 1000, network.length, reached.length]);
  near(gap.totals.penetration, reached.length / network.length, 1e-12, "penetration");
  assert.equal(gap.totals.unlocated, network.filter((s) => s.lat === null || s.lng === null).length, "stations without coordinates are counted apart, not as out of reach");
  assert.deepEqual(gap.cities.filter((c) => c.cityKey === p1.city_key).map((c) => [c.cityKey, c.stations, c.reached, c.ownOutlets, c.namedTenancies]), [[p1.city_key, 3, 1, 1, 0]]);
  near(gap.cities.find((c) => c.cityKey === p1.city_key).penetration, 1 / 3, 1e-12, "penetration in the city of the outlet");
  const elsewhere = gap.cities.filter((c) => c.cityKey !== p1.city_key);
  assert.equal(elsewhere.reduce((sum, c) => sum + c.stations, 0), network.length - 3);
  assert.equal(elsewhere.reduce((sum, c) => sum + c.reached, 0), reached.length - 1);
  assert.ok(elsewhere.every((c) => c.reached === c.ownOutlets && c.namedTenancies === 0));
  assert.ok(!gap.gaps.some((c) => c.cityKey === p1.city_key), "a city the brand already reaches is not listed as a gap");
  assert.ok(gap.limitations.includes("presence_by_declared_outlets_and_exact_name") && gap.limitations.includes("no_preference_inferred"));
  const empty = await intelligence.getExpansionGap(t2, BRAND.dua);
  assert.deepEqual([empty.outletsDeclared, empty.totals.reached, empty.totals.penetration], [0, 0, 0]);
  assert.ok(empty.limitations.includes("no_outlets_declared") && empty.gaps.every((c) => c.reached === 0 && c.vacantUnits > 0));

  // AC-038: the brief states at least 1 km from an own outlet; the outlet is 600 m from S1.
  const format = await partner.createFormat(t1, BRAND.express, { name: "Kios Jarak Uji" });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Jarak (uji)", requirements: [
    { criterion: "size_m2", operator: "min", value: { value: 5 }, kind: "mandatory" }, { criterion: "own_outlet_distance_m", operator: "min", value: { value: 1000 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, draft.id);
  // The evaluation is asked for the units on offer at S1 and S3.
  const catalogue = await inventory.loadCatalog(db);
  const units = catalogue.lahan.filter((l) => l.simulasi && [p1.id, p3.id].includes(catalogue.spbuById.get(l.spbuId).uuid) && ["available", "upcoming", "needs_confirmation"].includes(l.label)).map((l) => l.uuid);
  const first = await intelligence.runMatching(t1, { brief: draft.id, mode: "official", units });
  const results = (await intelligence.listRunResults(t1, first.runId, { limit: 100 })).items;
  assert.equal(results.length, units.length);
  const atS1 = results.filter((r) => r.station.uuid === p1.id), atS3 = results.filter((r) => r.station.uuid === p3.id);
  assert.ok(atS1.length > 0, "S1 has units on offer");
  for (const r of atS1) {
    assert.deepEqual([r.eligibility, r.score, r.rank, r.breakdown], ["ineligible", null, null, null], r.unit.code);
    assert.ok(r.reasons.some((x) => x.code === "mandatory_failed" && x.criterion === "own_outlet_distance_m"), r.unit.code);
    assert.ok(r.reasons.some((x) => x.code === "own_outlet_within_radius"));
    near(r.facts.ownOutletDistanceM, 600, 1, "distance kept with the result");
  }
  for (const r of atS3) assert.ok(!r.reasons.some((x) => x.criterion === "own_outlet_distance_m" && x.code === "mandatory_failed") && r.facts.ownOutletDistanceM > 1000);
  assert.equal((await intelligence.getRun(t1, first.runId)).summary.outletsDeclared, 1);
  // The same request again is the same evaluation.
  const again = await intelligence.runMatching(t1, { brief: draft.id, mode: "official", units: [...units].reverse() });
  assert.deepEqual([again.deduplicated, again.runId], [true, first.runId]);

  // Removing the outlet is a change of input: a new evaluation, and the distance rule no longer fails anywhere.
  await intelligence.removeOutlet(t1, outlet.id);
  assert.deepEqual((await intelligence.listOutlets(t1, BRAND.express)).outlets, []);
  const second = await intelligence.runMatching(t1, { brief: draft.id, mode: "official", units });
  assert.deepEqual([second.deduplicated, second.runId !== first.runId], [false, true]);
  const later = (await intelligence.listRunResults(t1, second.runId, { limit: 100 })).items;
  assert.ok(later.length === results.length && later.every((r) => !r.reasons.some((x) => x.code === "mandatory_failed" && x.criterion === "own_outlet_distance_m") && r.facts.ownOutletDistanceM === null));
  assert.equal((await intelligence.getCannibalization(t1, BRAND.express, p1.id, 1000)).state, "no_outlets_declared");

  // For a prospect nobody has signed in for, the Officer keeps the outlets; the tenant of another company still reads nothing.
  const prospect = await partner.createProspect(o, { name: "PT Prospek Gerai Sintetis", kind: "corporate_tenant" });
  const brand = await partner.createBrand(o, prospect.id, { name: "Gerai Prospek", category: "convenience_store" });
  const kept = await intelligence.declareOutlet(o, brand.id, { name: "Gerai prospek pertama", ...position });
  assert.deepEqual([(await intelligence.listOutlets(o, brand.id)).outlets.map((x) => x.id), (await intelligence.listOutlets(o, brand.id)).canManage], [[kept.id], true]);
  await rejectsWith(intelligence.listOutlets(t1, brand.id), "not_found");
  await rejectsWith(intelligence.listOutlets(await manager(), brand.id), "not_found");
});
