// M3 mathematical validation. The worked examples of Paket 2 (sections 07, 08, 10) and Paket 4
// (section 05) are the oracle: every expected number below is written in those documents, and every
// actual number is computed by the domain modules. Pure rules, no database. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { bandIndex, boundingBox, circleAreaKm2, circleOverlapArea, circleRectangleArea, circleShareInBoxes, countByRadius, distanceMeters, metresPerDegree, RADII } from "../../src/modules/intelligence/domain/geodesy.ts";
import { coverageOf, coverageShares, estimatePopulation, overlapShare, shown, summarizePlaces } from "../../src/modules/intelligence/domain/catchment.ts";
import { groupOfCategory, hasSupplyEvidence, relationsOf, SUPPLY_GROUPS, GENERATOR_GROUPS } from "../../src/modules/intelligence/domain/categories.ts";
import { categoryGap, classifyArchetype, classifyMarket, demandPotential, DEMO_ARCHETYPE_PARAMETERS, DEMO_FORMAT_BANDS, DEMO_MARKET_PARAMETERS, expectedCount, formatIndication, marketParametersProblem, percentile, percentileSorted, routeEvidence } from "../../src/modules/intelligence/domain/market.ts";
import { applyOverrides, commercialScore, competitionScore, DEMO_RUBRIC, DEMO_WEIGHTS, evaluateRule, locationScore, matchingScore, preferenceScore, rank, runFingerprintInput, screen, spaceScore, weightsFromArray, weightsProblem } from "../../src/modules/intelligence/domain/matching.ts";
import { achievement, ahp, axisScore, isConsistent, matrixProblem, perturbWeights, quadrantOf, sensitivity, validationBlockers } from "../../src/modules/strategy/domain/ahp.ts";
import { conflictsOf, executableSet, partialSum, periodsOverlap, scenarioDiff, scenarioTotals, simulatedFee, yearsOf } from "../../src/modules/strategy/domain/portfolio.ts";
import { CRITERIA, requirementProblem } from "../../src/modules/partner/domain/requirements.ts";

const near = (actual, expected, tolerance, label) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label ?? "value"}: ${actual} is not within ${tolerance} of ${expected}`);
/** Display tolerance of Paket 4: two decimals, at most 0.01 of the unit shown. */
const shownAs = (actual, text) => assert.equal(actual.toFixed(2).replace(".", ","), text);

// ------------------------------------------------------------------ geodesy

test("geodesic distance reproduces Vincenty's published example (Flinders Peak to Buninyong, 54 972.271 m)", () => {
  const dms = (d, m, s) => d + m / 60 + s / 3600;
  near(distanceMeters(-dms(37, 57, 3.7203), dms(144, 25, 29.5244), -dms(37, 39, 10.1561), dms(143, 55, 35.3839)), 54972.271, 0.001);
  assert.equal(distanceMeters(-6.2, 106.8, -6.2, 106.8), 0);
});

test("one degree of latitude and longitude at the equator and in Jakarta, in metres", () => {
  near(distanceMeters(0, 106, 0, 107), 111319.49, 0.01, "longitude at the equator");
  near(distanceMeters(-6.5, 106.8, -5.5, 106.8), metresPerDegree(-6).lat, 1, "latitude near Jakarta");
  near(distanceMeters(-6.2, 106.3, -6.2, 107.3), metresPerDegree(-6.2).lng, 1, "longitude near Jakarta");
});

test("distance band: an object at exactly 500 m is in the first circle and not in the 500 m to 1 km band (AC-035)", () => {
  assert.equal(bandIndex(0), 0);
  assert.equal(bandIndex(500), 0);
  assert.equal(bandIndex(500.0001), 1);
  assert.equal(bandIndex(1000), 1);
  assert.equal(bandIndex(1000.0001), 2);
  assert.equal(bandIndex(3000), 2);
  assert.equal(bandIndex(5000), 3);
  assert.equal(bandIndex(5000.0001), null);
  assert.equal(bandIndex(Number.NaN), null);
  const c = countByRadius([500, 500.0001]);
  assert.deepEqual(c.band, [1, 1, 0, 0]);
  assert.deepEqual(c.cumulative, [1, 2, 2, 2]);
});

test("oracle: 20 objects within 500 m and 65 within 1 km leave 45 in the second band", () => {
  const distances = [...Array.from({ length: 20 }, (_, i) => 10 + i * 24), ...Array.from({ length: 45 }, (_, i) => 501 + i * 11)];
  const c = countByRadius(distances);
  assert.equal(c.cumulative[0], 20);
  assert.equal(c.cumulative[1], 65);
  assert.equal(c.band[1], 45);
  // Bands never overlap, so summing them never counts an object twice.
  assert.equal(c.band.reduce((a, b) => a + b, 0), 65);
});

test("circle and rectangle: full circle, half, quarter, rectangle inside, no overlap", () => {
  const r = 1000, full = Math.PI * r * r;
  near(circleRectangleArea(r, -5000, -5000, 5000, 5000), full, 1e-6);
  near(circleRectangleArea(r, 0, -5000, 5000, 5000), full / 2, 1e-6);
  near(circleRectangleArea(r, 0, 0, 5000, 5000), full / 4, 1e-6);
  near(circleRectangleArea(r, -100, -200, 300, 400), 400 * 600, 1e-6);
  assert.equal(circleRectangleArea(r, 2000, 2000, 3000, 3000), 0);
  // A strip from x = 500 outward is a circular segment: r² acos(d/r) − d sqrt(r² − d²).
  near(circleRectangleArea(r, 500, -5000, 5000, 5000), r * r * Math.acos(0.5) - 500 * Math.sqrt(r * r - 500 * 500), 1e-6);
  // Pieces of a grid add up to the circle.
  let sum = 0;
  for (let x = -1500; x < 1500; x += 300) for (let y = -1500; y < 1500; y += 300) sum += circleRectangleArea(r, x, y, x + 300, y + 300);
  near(sum, full, 1e-6);
});

test("circle overlap: none, contained, and two equal circles one radius apart", () => {
  assert.equal(circleOverlapArea(1000, 1000, 2000), 0);
  near(circleOverlapArea(1000, 500, 100), Math.PI * 500 * 500, 1e-6);
  near(circleOverlapArea(1000, 1000, 1000), 1000 * 1000 * ((2 * Math.PI) / 3 - Math.sqrt(3) / 2), 1e-6);
  const o = overlapShare({ lat: -6.2, lng: 106.8 }, { lat: -6.2, lng: 106.8 }, 1000);
  assert.equal(o.share, 1);
  // The share is relative to the candidate's own circle, so the direction is explicit; with equal radii both directions agree.
  const a = { lat: -6.2441, lng: 106.7836 }, b = { lat: -6.2501, lng: 106.7901 };
  near(overlapShare(a, b, 1000).share, overlapShare(b, a, 1000).share, 1e-12);
  assert.ok(overlapShare(a, b, 500).share < overlapShare(a, b, 1000).share);
});

test("a bounding box always contains the circle it prefilters", () => {
  const box = boundingBox(-6.2, 106.8, 5000);
  for (let bearing = 0; bearing < 360; bearing += 15) {
    const m = metresPerDegree(-6.2);
    const lat = -6.2 + (5000 * Math.cos((bearing * Math.PI) / 180)) / m.lat, lng = 106.8 + (5000 * Math.sin((bearing * Math.PI) / 180)) / m.lng;
    assert.ok(lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east, `bearing ${bearing}`);
  }
});

// ------------------------------------------------------------------ catchment

test("places are counted once per band, with the nearest distance per group", () => {
  const places = [{ group: "fnb", distanceM: 120 }, { group: "fnb", distanceM: 500 }, { group: "fnb", distanceM: 800 }, { group: "office", distanceM: 2500 }, { group: "other", distanceM: 4999 }, { group: "fnb", distanceM: 6000 }];
  const [r500, r1000, r3000, r5000] = summarizePlaces(places, [1, 1, 1, 1]);
  assert.deepEqual([r500.total, r1000.total, r3000.total, r5000.total], [2, 3, 4, 5]);
  assert.deepEqual([r500.band, r1000.band, r3000.band, r5000.band], [2, 1, 1, 1]);
  assert.deepEqual(r1000.groups.fnb, { cumulative: 3, band: 1, nearestM: 120 });
  assert.equal(r1000.groups.office.nearestM, null);
  assert.deepEqual(r3000.groups.office, { cumulative: 1, band: 1, nearestM: 2500 });
});

test("zero is shown only where coverage is known; unknown coverage gives no number (AC-036)", () => {
  const covered = summarizePlaces([], [1, 1, 1, 1])[0];
  assert.equal(covered.coverage, "covered");
  assert.equal(covered.total, 0);
  assert.deepEqual(shown(covered.total, covered.coverage), { state: "value", value: 0, partial: false });
  const unknown = summarizePlaces([], [null, null, null, null])[0];
  assert.equal(unknown.coverage, "unknown");
  assert.equal(unknown.total, null);
  assert.equal(unknown.groups, null);
  assert.deepEqual(shown(unknown.total, unknown.coverage), { state: "insufficient" });
  // A place that happens to be on record does not turn unknown coverage into a count.
  assert.equal(summarizePlaces([{ group: "fnb", distanceM: 100 }], [0, 0, 0, 0])[0].total, null);
  assert.equal(coverageOf(0.9995), "covered");
  assert.equal(coverageOf(0.4), "partial");
  assert.equal(coverageOf(0), "unknown");
  assert.equal(coverageOf(null), "unknown");
  assert.deepEqual(shown(7, "partial"), { state: "value", value: 7, partial: true });
});

test("coverage share of a circle: inside, outside and half inside a declared extent", () => {
  const lat = -6.2, lng = 106.8;
  assert.deepEqual(coverageShares(lat, lng, null), [null, null, null, null]);
  near(circleShareInBoxes(lat, lng, 1000, [{ west: 106, south: -7, east: 107, north: -6 }]), 1, 1e-9);
  assert.equal(circleShareInBoxes(lat, lng, 1000, [{ west: 110, south: -7, east: 111, north: -6 }]), 0);
  near(circleShareInBoxes(lat, lng, 1000, [{ west: lng, south: -7, east: 107, north: -6 }]), 0.5, 1e-9);
});

test("population: cell population times the share of the cell inside the circle; band = difference of circles", () => {
  const lat = -6.2, lng = 106.8, m = metresPerDegree(lat);
  // One large cell of 20 km × 20 km centred on the station with 400 000 residents: 1 000 per km².
  const half = 10_000;
  const cell = { west: lng - half / m.lng, east: lng + half / m.lng, south: lat - half / m.lat, north: lat + half / m.lat, population: 400_000 };
  const p = estimatePopulation(lat, lng, [cell], [1, 1, 1, 1], 30 / 3600);
  RADII.forEach((r, i) => near(p[i].total, 1000 * circleAreaKm2(r), 1e-6, `radius ${r}`));
  near(p[1].band, 1000 * (circleAreaKm2(1000) - circleAreaKm2(500)), 1e-6);
  near(p[0].densityKm2, 1000, 1e-9);
  near(p[3].settledShare, 1, 1e-9);
  // 30 arc-second cells are about 920 m: the 500 m radius cannot be resolved by the grid and is flagged.
  assert.equal(p[0].gridLimited, true);
  assert.equal(p[1].gridLimited, false);
  // A cell without a value is unsettled in the source: it adds nothing and lowers the settled share. It is not an error.
  const empty = estimatePopulation(lat, lng, [{ ...cell, population: null }], [1, 1, 1, 1], 30 / 3600);
  assert.equal(empty[1].total, 0);
  assert.equal(empty[1].settledShare, 0);
  // Outside the extent of the population source nothing is estimated.
  const outside = estimatePopulation(lat, lng, [cell], [null, null, null, null], 30 / 3600);
  assert.equal(outside[1].total, null);
  assert.equal(outside[1].densityKm2, null);
});

test("place groups: one group per source category, unknown categories count as other", () => {
  assert.equal(groupOfCategory("coffee_shop"), "fnb");
  assert.equal(groupOfCategory("convenience_store"), "cstore");
  assert.equal(groupOfCategory("train_station"), "transit");
  assert.equal(groupOfCategory("lighthouse"), "other");
  assert.equal(groupOfCategory(null), "other");
  const all = [...Object.values(SUPPLY_GROUPS), ...Object.values(GENERATOR_GROUPS)].flat();
  assert.equal(new Set(all).size, all.length, "a source category is listed in two groups");
  assert.equal(hasSupplyEvidence("food_beverage"), true);
  assert.equal(hasSupplyEvidence("advertising"), false);
  assert.deepEqual(relationsOf("no_such_category").direct, []);
});

// ------------------------------------------------------------------ market

test("oracle: category gap 12 against 28 is −57,14%; with Expected zero the gap is undefined (AC-040)", () => {
  const g = categoryGap(12, 28);
  assert.equal(g.defined, true);
  shownAs(g.gapPct, "-57,14");
  near(g.gapPct, (100 * (12 - 28)) / 28, 1e-12);
  const undefinedGap = categoryGap(12, 0);
  assert.deepEqual(undefinedGap, { actual: 12, expected: 0, defined: false, gapPct: null });
  near(expectedCount(100, 28, 100), 28, 1e-12);
  assert.equal(expectedCount(100, 5, 0), 0);
});

test("percentile is the mid-rank among peers and is withheld for a group that is too small", () => {
  const reference = [10, 20, 20, 30, 40];
  assert.equal(percentile(20, reference, 3), 40);
  assert.equal(percentile(5, reference, 3), 0);
  assert.equal(percentile(40, reference, 3), 90);
  assert.equal(percentile(20, reference, 6), null);
  assert.equal(percentile(null, reference, 3), null);
  for (const v of [5, 10, 20, 25, 40, 99]) assert.equal(percentileSorted(v, reference, 3), percentile(v, reference, 3));
});

test("demand potential: 50% population and 50% relevant places; an unknown input is not replaced by zero", () => {
  assert.equal(demandPotential(80, 40, DEMO_MARKET_PARAMETERS), 60);
  assert.equal(demandPotential(null, 40, DEMO_MARKET_PARAMETERS), null);
  assert.equal(demandPotential(80, null, DEMO_MARKET_PARAMETERS), null);
  assert.equal(marketParametersProblem(DEMO_MARKET_PARAMETERS), null);
  assert.equal(marketParametersProblem({ ...DEMO_MARKET_PARAMETERS, demandWeights: { population: 0.5, generators: 0.45 } }), "validation.weights_total");
});

test("demand–supply matrix: four quadrants at the threshold of 50; no quadrant without evidence on both axes (AC-041)", () => {
  const p = DEMO_MARKET_PARAMETERS, base = { transit: false, mobilityEvidence: false };
  assert.equal(classifyMarket({ ...base, demand: 50, supply: 49.99 }, p).quadrant, "white_space");
  assert.equal(classifyMarket({ ...base, demand: 50, supply: 50 }, p).quadrant, "competitive");
  assert.equal(classifyMarket({ ...base, demand: 49.99, supply: 10 }, p).quadrant, "uncertain");
  assert.equal(classifyMarket({ ...base, demand: 10, supply: 90 }, p).quadrant, "saturation_risk");
  const noDemand = classifyMarket({ ...base, demand: null, supply: 80 }, p);
  assert.equal(noDemand.quadrant, "insufficient_data");
  assert.deepEqual(noDemand.reasons, ["demand_unknown"]);
  assert.equal(classifyMarket({ ...base, demand: 80, supply: null }, p).quadrant, "insufficient_data");
});

test("a transit location without mobility data is never classified as low demand (AC-043)", () => {
  const p = DEMO_MARKET_PARAMETERS;
  const held = classifyMarket({ demand: 12, supply: 5, transit: true, mobilityEvidence: false }, p);
  assert.equal(held.quadrant, "insufficient_data");
  assert.equal(held.demand, null);
  assert.ok(held.reasons.includes("transit_without_mobility_data"));
  // The same figures for a place that is not on a through route are classified.
  assert.equal(classifyMarket({ demand: 12, supply: 5, transit: false, mobilityEvidence: false }, p).quadrant, "uncertain");
  // With mobility evidence the reading stands.
  assert.equal(classifyMarket({ demand: 12, supply: 5, transit: true, mobilityEvidence: true }, p).quadrant, "uncertain");
  // High demand from residents and places stands, with the limitation recorded.
  const high = classifyMarket({ demand: 70, supply: 5, transit: true, mobilityEvidence: false }, p);
  assert.equal(high.quadrant, "white_space");
  assert.ok(high.reasons.includes("transit_without_mobility_data"));
});

test("archetype is an indication with its evidence: through route, dominant generator, residents, or unclassified", () => {
  const p = DEMO_ARCHETYPE_PARAMETERS;
  assert.equal(routeEvidence("SPBU Rest Area KM 57 Tol Jakarta-Cikampek"), true);
  assert.equal(routeEvidence("Jl. Fatmawati No. 1"), false);
  const transit = classifyArchetype({ generators: { office: 2 }, populationPct: 5, routeText: true, mobilityEvidence: false }, p);
  assert.equal(transit.archetype, "transit");
  assert.ok(transit.limitations.includes("no_mobility_data"));
  const office = classifyArchetype({ generators: { office: 30, shopping: 12, campus: 2 }, populationPct: 80, routeText: false, mobilityEvidence: false }, p);
  assert.equal(office.archetype, "office");
  assert.equal(office.secondary, null);
  assert.equal(classifyArchetype({ generators: { office: 3 }, populationPct: 70, routeText: false, mobilityEvidence: false }, p).archetype, "residential");
  assert.equal(classifyArchetype({ generators: { office: 3 }, populationPct: 20, routeText: false, mobilityEvidence: false }, p).archetype, "unclassified");
  // One mapped stop does not make a transit location; the configured number of stations, airports or piers does.
  assert.equal(classifyArchetype({ generators: { transit: 1 }, populationPct: 20, routeText: false, mobilityEvidence: false }, p).archetype, "unclassified");
  assert.deepEqual(classifyArchetype({ generators: { transit: 3 }, populationPct: 20, routeText: false, mobilityEvidence: false }, p).evidence, ["transit_places:3"]);
  const blind = classifyArchetype({ generators: null, populationPct: null, routeText: false, mobilityEvidence: false }, p);
  assert.equal(blind.archetype, "unclassified");
  assert.deepEqual(blind.limitations, ["poi_coverage_unknown", "population_unknown"]);
});

test("format indication counts only vacant units of known size", () => {
  assert.deepEqual(formatIndication([12, 40, 60, null, 250], DEMO_FORMAT_BANDS), [{ key: "booth", units: 1 }, { key: "kiosk", units: 1 }, { key: "small_store", units: 1 }, { key: "large_store", units: 1 }]);
  assert.deepEqual(formatIndication([null, null], DEMO_FORMAT_BANDS), []);
});

// ------------------------------------------------------------------ matching

const facts = (over = {}) => ({ sizeM2: 40, heightM: 3, electricityW: 2200, position: "outside", rentPeriod: "year", cityKey: "kota-simulasi", cityName: "Kota Simulasi", tariff: { annualAmount: 60_000_000, final: true },
  ownOutletDistanceM: null, underReview: false, availability: "available", ...over });
const BOOTH = [
  { criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" },
  { criterion: "annual_rent", operator: "max", value: { value: 60_000_000 }, kind: "mandatory" },
  { criterion: "electricity_w", operator: "min", value: { value: 2200 }, kind: "preference" },
];
const CAFE = [{ criterion: "size_m2", operator: "min", value: { value: 80 }, kind: "mandatory" }, { criterion: "position", operator: "equals", value: { value: "outside" }, kind: "preference" }];

test("oracle: indicators 80, 70, 90, 60, 100 with weights 25, 25, 30, 10, 10 give a Matching Score of 80,5", () => {
  const s = matchingScore({ space: 80, commercial: 70, location: 90, competition: 60, preference: 100 }, DEMO_WEIGHTS);
  near(s.score, 80.5, 1e-9);
  shownAs(s.score, "80,50");
  assert.deepEqual(s.breakdown.map((b) => b.contribution), [20, 17.5, 27, 6, 10]);
  assert.deepEqual(s.missing, []);
});

test("weights: non-negative and exactly 100 in total; 95% cannot be published (AC-046)", () => {
  assert.equal(weightsProblem(DEMO_WEIGHTS), null);
  assert.equal(weightsProblem(weightsFromArray([25, 25, 30, 10, 5])), "validation.weights_total");
  assert.equal(weightsProblem(weightsFromArray([25, 25, 30, 10, 10.5])), "validation.weights_total");
  assert.equal(weightsProblem(weightsFromArray([40, 40, 30, -10, 0])), "validation.weights_negative");
  assert.equal(weightsProblem(weightsFromArray([50, 50])), "validation.weights_count");
  assert.equal(weightsProblem(weightsFromArray([100, 0, 0, 0, 0])), null);
});

test("a missing indicator is not zero and its weight is not moved: the score is withheld and ranking stays pending", () => {
  const s = matchingScore({ space: 80, commercial: 70, location: null, competition: 60, preference: 100 }, DEMO_WEIGHTS);
  assert.equal(s.score, null);
  assert.deepEqual(s.missing, ["location"]);
  // An indicator with weight zero may be missing.
  const z = matchingScore({ space: 80, commercial: 70, location: 90, competition: null, preference: 100 }, { space: 25, commercial: 25, location: 40, competition: 0, preference: 10 });
  near(z.score, 20 + 17.5 + 36 + 10, 1e-9);
});

test("a failed mandatory requirement cannot be rescued by any score: unit A of 40 m² against Café of 80 m² (AC-047)", () => {
  const s = screen(CAFE, facts({ sizeM2: 40 }));
  assert.equal(s.eligibility, "ineligible");
  assert.deepEqual(s.reasons.filter((r) => r.code === "mandatory_failed").map((r) => r.criterion), ["size_m2"]);
  // The same unit passes the Booth's minimum of 6 m².
  assert.equal(screen(BOOTH, facts({ sizeM2: 40 })).eligibility, "eligible");
  // A proven failure is reported even while another mandatory fact is still missing.
  const both = screen([...CAFE, { criterion: "annual_rent", operator: "max", value: { value: 60_000_000 }, kind: "mandatory" }], facts({ sizeM2: 40, tariff: null }));
  assert.equal(both.eligibility, "ineligible");
});

test("a mandatory tariff that is not on record holds screening; missing electricity alone does not (AC-049)", () => {
  const noTariff = screen(BOOTH, facts({ sizeM2: 90, tariff: null, electricityW: null }));
  assert.equal(noTariff.eligibility, "insufficient_data");
  assert.deepEqual(noTariff.reasons.filter((r) => r.stage === "data_sufficiency").map((r) => [r.code, r.criterion, r.action]), [["mandatory_unknown", "annual_rent", "ask_dealer_tariff"]]);
  const withTariff = screen(BOOTH, facts({ sizeM2: 90, tariff: { annualAmount: 60_000_000, final: true }, electricityW: null }));
  assert.equal(withTariff.eligibility, "eligible");
  // Electricity can never be made mandatory in the first place (business rule 12).
  assert.equal(requirementProblem({ criterion: "electricity_w", operator: "min", value: { value: 2200 }, kind: "mandatory" }), "validation.electricity_not_mandatory");
  assert.equal(CRITERIA.electricity_w.neverMandatory, true);
});

test("four statuses, each with its deciding reason and a corrective action where one exists (AC-048)", () => {
  const rules = [{ criterion: "size_m2", operator: "min", value: { value: 30 }, kind: "mandatory" }, { criterion: "height_m", operator: "min", value: { value: 3 }, kind: "alternative", note: "plafon dapat dibongkar" }];
  assert.equal(screen(rules, facts()).eligibility, "eligible");
  const conditional = screen(rules, facts({ heightM: 2.5 }));
  assert.equal(conditional.eligibility, "conditionally_eligible");
  assert.deepEqual(conditional.reasons.find((r) => r.code === "alternative_open"), { code: "alternative_open", stage: "mandatory", criterion: "height_m", action: "agree_alternative" });
  assert.equal(screen(rules, facts({ sizeM2: 20 })).eligibility, "ineligible");
  const insufficient = screen(rules, facts({ sizeM2: null }));
  assert.equal(insufficient.eligibility, "insufficient_data");
  assert.equal(insufficient.reasons.find((r) => r.code === "mandatory_unknown").action, "ask_dealer_size");
  assert.equal(screen(rules, facts({ underReview: true })).eligibility, "insufficient_data");
  assert.equal(screen(rules, facts({ availability: "needs_confirmation" })).reasons.at(-1).action, "ask_dealer_availability");
});

test("own outlet distance follows the brief: 600 m against a stated 1 km fails, and is unknown to nobody else (AC-038)", () => {
  const rule = { criterion: "own_outlet_distance_m", operator: "min", value: { value: 1000 }, kind: "mandatory" };
  assert.equal(evaluateRule(rule, facts({ ownOutletDistanceM: 600 })), "fail");
  assert.equal(evaluateRule(rule, facts({ ownOutletDistanceM: 1000 })), "pass");
  assert.equal(evaluateRule({ ...rule, value: { value: 500 } }, facts({ ownOutletDistanceM: 600 })), "pass");
  assert.equal(evaluateRule(rule, facts({ ownOutletDistanceM: null })), "pass");
});

test("what-if replaces a rule in a copy and leaves the brief's rules untouched (AC-050)", () => {
  const official = BOOTH.map((r) => ({ ...r, value: { ...r.value } }));
  const whatIf = applyOverrides(official, [{ criterion: "annual_rent", operator: "max", value: { value: 70_000_000 }, kind: "mandatory" }]);
  assert.equal(whatIf.find((r) => r.criterion === "annual_rent").value.value, 70_000_000);
  assert.equal(official.find((r) => r.criterion === "annual_rent").value.value, 60_000_000);
  const unit = facts({ tariff: { annualAmount: 66_000_000, final: true } });
  assert.equal(screen(official, unit).eligibility, "ineligible");
  assert.equal(screen(whatIf, unit).eligibility, "eligible");
});

test("indicator rubrics: the gate earns no second bonus, a private ceiling is not an input, unknown stays unknown", () => {
  // Space measures fit beyond the gate: exactly the need and 1.5 times the need both score 100, four times scores the floor.
  assert.equal(spaceScore(BOOTH, facts({ sizeM2: 6 }), DEMO_RUBRIC), 100);
  assert.equal(spaceScore(BOOTH, facts({ sizeM2: 9 }), DEMO_RUBRIC), 100);
  assert.equal(spaceScore(BOOTH, facts({ sizeM2: 24 }), DEMO_RUBRIC), 40);
  near(spaceScore(BOOTH, facts({ sizeM2: 16.5 }), DEMO_RUBRIC), 70, 1e-9);
  assert.equal(spaceScore(BOOTH, facts({ sizeM2: null }), DEMO_RUBRIC), null);
  assert.equal(spaceScore([], facts(), DEMO_RUBRIC), null);
  assert.equal(commercialScore(30), 70);
  assert.equal(commercialScore(null), null);
  assert.equal(locationScore(90), 90);
  assert.equal(competitionScore(40), 60);
  assert.equal(competitionScore(null), null);
  const pref = preferenceScore(screen(BOOTH, facts({ electricityW: null })).outcomes);
  assert.equal(pref.score, null);
  assert.deepEqual(pref.unknown, ["electricity_w"]);
  assert.equal(preferenceScore(screen(BOOTH, facts()).outcomes).score, 100);
  assert.equal(preferenceScore(screen(BOOTH, facts({ electricityW: 1300 })).outcomes).score, 0);
  assert.equal(preferenceScore([]).score, 100);
});

test("ranking: equal scores share a rank and are ordered by unit id; unscored candidates follow unranked", () => {
  const r = rank([{ unitId: "c", score: 70 }, { unitId: "b", score: 80.5 }, { unitId: "a", score: 80.5 }, { unitId: "d", score: null }]);
  assert.deepEqual(r.map((x) => [x.unitId, x.rank]), [["a", 1], ["b", 1], ["c", 3], ["d", null]]);
});

test("two requests with identical inputs have one fingerprint; any changed input gives another (AC-044)", () => {
  const base = { briefId: "b", briefVersion: 1, mode: "official", rules: BOOTH, weightSetId: "w1", parameterVersion: "p1", enrichment: ["e1", "e2"], catalogVersion: 7, units: null };
  assert.equal(runFingerprintInput(base), runFingerprintInput({ ...base, rules: [...BOOTH].reverse(), enrichment: ["e2", "e1"] }));
  assert.notEqual(runFingerprintInput(base), runFingerprintInput({ ...base, catalogVersion: 8 }));
  assert.notEqual(runFingerprintInput(base), runFingerprintInput({ ...base, weightSetId: "w2" }));
  assert.notEqual(runFingerprintInput(base), runFingerprintInput({ ...base, mode: "what_if" }));
});

// ------------------------------------------------------------------ AHP

const EXAMPLE = [[1, 2, 4], [1 / 2, 1, 2], [1 / 4, 1 / 2, 1]];
const known = (values) => values.map((value) => ({ value, mandatory: false }));

test("oracle: ratios 4, 2, 1 normalise to 4/7, 2/7, 1/7 with λ = 3, CI = 0 and CR = 0", () => {
  assert.equal(matrixProblem(EXAMPLE), null);
  const r = ahp(EXAMPLE);
  [4 / 7, 2 / 7, 1 / 7].forEach((w, i) => near(r.weights[i], w, 1e-12, `weight ${i + 1}`));
  near(r.weights.reduce((a, b) => a + b, 0), 1, 1e-12);
  near(r.lambdaMax, 3, 1e-12);
  assert.equal(r.consistencyIndex, 0);
  assert.equal(r.consistencyRatio, 0);
  assert.equal(isConsistent(r.consistencyRatio, 0.1), true);
});

test("an inconsistent matrix has CR of 0.10 or more and is held for review; CR is not computed below three criteria (AC-058)", () => {
  const inconsistent = [[1, 9, 1 / 9], [1 / 9, 1, 9], [9, 1 / 9, 1]];
  assert.equal(matrixProblem(inconsistent), null);
  const r = ahp(inconsistent);
  assert.ok(r.consistencyRatio >= 0.1, `CR ${r.consistencyRatio}`);
  assert.equal(isConsistent(r.consistencyRatio, 0.1), false);
  // Saaty's textbook 3 × 3 example: weights about 0.648, 0.230, 0.122 and CR about 0.003 to 0.004.
  const saaty = ahp([[1, 3, 5], [1 / 3, 1, 2], [1 / 5, 1 / 2, 1]]);
  near(saaty.weights[0], 0.648, 0.001);
  near(saaty.weights[1], 0.23, 0.001);
  near(saaty.weights[2], 0.122, 0.001);
  assert.ok(saaty.consistencyRatio > 0 && saaty.consistencyRatio < 0.01);
  const two = ahp([[1, 3], [1 / 3, 1]]);
  assert.equal(two.consistencyRatio, null);
  near(two.weights[0], 0.75, 1e-12);
  assert.equal(isConsistent(null, 0.1), true);
});

test("a pairwise matrix must be square, positive, reciprocal, with ones on the diagonal and values on the 1 to 9 scale", () => {
  assert.equal(matrixProblem([[1, 2], [0.5, 1, 1]]), "validation.matrix_square");
  assert.equal(matrixProblem([[1, 2], [2, 1]]), "validation.matrix_reciprocal");
  assert.equal(matrixProblem([[2, 2], [0.5, 1]]), "validation.matrix_diagonal");
  assert.equal(matrixProblem([[1, 12], [1 / 12, 1]]), "validation.matrix_scale");
  assert.equal(matrixProblem([[1, -2], [-0.5, 1]]), "validation.matrix_positive");
  assert.equal(matrixProblem([[1]]), "validation.matrix_size");
});

test("oracle: Economic Contribution X = 77,14 and Partnership Viability Y = 71,43", () => {
  const w = ahp(EXAMPLE).weights;
  const x = axisScore(w, known([80, 65, 90])), y = axisScore(w, known([100, 50, 0]));
  near(x.score, (4 * 80 + 2 * 65 + 90) / 7, 1e-9);
  near(y.score, (4 * 100 + 2 * 50 + 0) / 7, 1e-9);
  shownAs(x.score, "77,14");
  shownAs(y.score, "71,43");
  // Both at or above the demo threshold of 70.
  assert.equal(quadrantOf(x, y, 70).quadrant, "prioritize");
});

test("oracle: lowering the first Y weight by 10% gives 3,6 : 2 : 1 and Y = 69,70, which changes the quadrant", () => {
  const w = ahp(EXAMPLE).weights;
  const moved = perturbWeights(w, 0, -0.1);
  [3.6 / 6.6, 2 / 6.6, 1 / 6.6].forEach((v, i) => near(moved[i], v, 1e-12, `weight ${i + 1}`));
  const y = axisScore(moved, known([100, 50, 0]));
  near(y.score, 460 / 6.6, 1e-9);
  shownAs(y.score, "69,70");
  const x = axisScore(w, known([80, 65, 90]));
  // Compared before rounding: 69.6969… is below 70 although it prints as 69,70.
  assert.equal(quadrantOf(x, y, 70).quadrant, "resolve_barriers");
  const s = sensitivity({ weightsX: w, weightsY: w, factorsX: known([80, 65, 90]), factorsY: known([100, 50, 0]), threshold: 70, relativeChange: 0.1 });
  assert.equal(s.baseline, "prioritize");
  const row = s.rows.find((r) => r.axis === "y" && r.criterion === 0 && r.relativeChange === -0.1);
  assert.equal(row.quadrant, "resolve_barriers");
  assert.equal(row.shifted, true);
  near(row.score, 460 / 6.6, 1e-9);
  // Raising the same weight keeps the quadrant, and no change to X moves it.
  assert.equal(s.rows.find((r) => r.axis === "y" && r.criterion === 0 && r.relativeChange === 0.1).shifted, false);
  assert.equal(s.rows.filter((r) => r.axis === "x").some((r) => r.shifted), false);
  assert.equal(s.rows.length, 12);
});

test("quadrants at the threshold, and no quadrant when a mandatory factor of Y is missing (AC-059)", () => {
  const w = [0.5, 0.5];
  const score = (a, b) => axisScore(w, known([a, b]));
  assert.equal(quadrantOf(score(70, 70), score(70, 70), 70).quadrant, "prioritize");
  assert.equal(quadrantOf(score(70, 70), score(60, 60), 70).quadrant, "resolve_barriers");
  assert.equal(quadrantOf(score(60, 60), score(90, 90), 70).quadrant, "review_strategic_value");
  assert.equal(quadrantOf(score(10, 10), score(10, 10), 70).quadrant, "defer");
  const y = axisScore(ahp(EXAMPLE).weights, [{ value: null, mandatory: true }, { value: 50, mandatory: false }, { value: 0, mandatory: false }]);
  assert.equal(y.score, null);
  assert.deepEqual(y.missingMandatory, [0]);
  const held = quadrantOf(score(80, 80), y, 70);
  assert.equal(held.quadrant, "withheld");
  assert.deepEqual(held.reasons, ["y_mandatory_evidence_missing", "y_unknown_evidence_decides"]);
});

test("an unknown optional factor is not zero: the quadrant stands only when it cannot change the side", () => {
  const w = [0.6, 0.3, 0.1];
  // Known part 0.6×100 + 0.3×80 = 84; the unknown 10% can only raise it. Still high either way.
  const safe = axisScore(w, [{ value: 100, mandatory: true }, { value: 80, mandatory: false }, { value: null, mandatory: false }]);
  assert.equal(safe.score, null);
  near(safe.low, 84, 1e-9);
  near(safe.high, 94, 1e-9);
  assert.equal(quadrantOf(safe, safe, 70).quadrant, "prioritize");
  // Known part 65; with the unknown at 100 it would reach 75. The evidence that is missing decides, so no quadrant.
  const open = axisScore(w, [{ value: 85, mandatory: true }, { value: 46.666666666666664, mandatory: false }, { value: null, mandatory: false }]);
  near(open.low, 65, 1e-9);
  assert.equal(quadrantOf(open, safe, 70).quadrant, "withheld");
});

test("achievement is capped to 0..100; a scenario value never validates an assessment (AC-057)", () => {
  assert.equal(achievement(40, 50), 80);
  assert.equal(achievement(120, 100), 100);
  assert.equal(achievement(-5, 100), 0);
  assert.equal(achievement(null, 100), null);
  assert.equal(achievement(10, 0), null);
  const scenario = [{ valueKind: "simulated", evidenceReviewed: true, value: 80 }, { valueKind: "reported", evidenceReviewed: true, value: 65 }];
  assert.deepEqual(validationBlockers(scenario), ["value_from_scenario"]);
  // Changing the scenario's figure changes nothing about its kind.
  assert.deepEqual(validationBlockers([{ ...scenario[0], value: 95 }, scenario[1]]), ["value_from_scenario"]);
  assert.deepEqual(validationBlockers([{ valueKind: "reported", evidenceReviewed: false, value: 80 }, { valueKind: "reported", evidenceReviewed: true, value: null }]), ["evidence_not_reviewed", "evidence_missing"]);
  assert.deepEqual(validationBlockers([{ valueKind: "reported", evidenceReviewed: true, value: 80 }, { valueKind: "derived", evidenceReviewed: true, value: 65 }]), []);
});

// ------------------------------------------------------------------ double counting

const YEAR = { from: "2027-01-01", to: "2028-01-01" };
const candidate = (id, unitId, cells, over = {}) => ({ id, unitId, cells, period: YEAR, ...over });

test("a combined unit and its parts exclude each other in the same period, and not in different periods (AC-062)", () => {
  const a = candidate("a", "unit-a", ["cell-a"]), b = candidate("b", "unit-b", ["cell-b"]), c = candidate("c", "unit-c", ["cell-a", "cell-b"]);
  assert.deepEqual(conflictsOf([a, b, c]), [{ a: "a", b: "c", reason: "shared_cell" }, { a: "b", b: "c", reason: "shared_cell" }]);
  assert.deepEqual(conflictsOf([a, b]), []);
  const later = candidate("c", "unit-c", ["cell-a", "cell-b"], { period: { from: "2028-01-01", to: "2029-01-01" } });
  assert.deepEqual(conflictsOf([a, later]), []);
  assert.equal(periodsOverlap(YEAR, { from: "2027-12-31", to: "2028-06-01" }), true);
  assert.equal(periodsOverlap(YEAR, { from: "2028-01-01", to: "2028-06-01" }), false);
  // Units whose layout is not confirmed have no cells: only the same unit is known to conflict.
  assert.deepEqual(conflictsOf([candidate("x", "unit-x", []), candidate("y", "unit-y", [])]), []);
  assert.deepEqual(conflictsOf([candidate("x", "unit-x", []), candidate("y", "unit-x", [])]), [{ a: "x", b: "y", reason: "same_unit" }]);
});

test("totals count only candidates that can run together: A and B, or C, never all three", () => {
  const items = [candidate("a", "unit-a", ["cell-a"], { value: 60 }), candidate("b", "unit-b", ["cell-b"], { value: 60 }), candidate("c", "unit-c", ["cell-a", "cell-b"], { value: 110 })];
  const auto = executableSet(items);
  assert.deepEqual(auto.counted.map((c) => c.id), ["c"]);
  assert.deepEqual(auto.excluded.map((e) => [e.item.id, e.because]), [["a", "c"], ["b", "c"]]);
  const chosen = executableSet(items.map((i) => ({ ...i, selected: i.id !== "c" })));
  assert.deepEqual(chosen.counted.map((c) => c.id).sort(), ["a", "b"]);
  assert.deepEqual(chosen.excluded.map((e) => e.item.id), ["c"]);
  assert.deepEqual(partialSum([60, null, 40]), { known: 100, unknown: 1 });
});

test("years of a period follow the calendar: 36 months are exactly 3 years, with or without a leap day", () => {
  assert.equal(yearsOf({ from: "2027-01-01", to: "2028-01-01" }), 1);
  // 2028-02-29 lies inside: still three years, so a fixed yearly fee of Rp6 juta is Rp18 juta, not Rp18.016.438.
  assert.equal(yearsOf({ from: "2026-12-22", to: "2029-12-22" }), 3);
  assert.equal(simulatedFee({ key: "f", label: "Fee tetap (simulasi)", basis: "fixed_per_unit_year", amount: 6_000_000 }, null, { from: "2026-12-22", to: "2029-12-22" }), 18_000_000);
  assert.equal(yearsOf({ from: "2027-01-01", to: "2027-07-01" }), 0.5);
  // The last day of a shorter month closes a whole month; left-over days count as 365ths.
  near(yearsOf({ from: "2027-01-31", to: "2027-02-28" }), 1 / 12, 1e-12);
  near(yearsOf({ from: "2027-01-15", to: "2027-02-01" }), 17 / 365, 1e-12);
  near(yearsOf({ from: "2027-01-15", to: "2028-03-01" }), 13 / 12 + 15 / 365, 1e-12);
  assert.equal(yearsOf({ from: "2027-06-01", to: "2027-06-01" }), 0);
  assert.equal(yearsOf({ from: "2027-06-01", to: "2027-01-01" }), 0);
});

test("two formats projected on one outlet and period enter a scenario's fee once; dealer rent stays a separate line (AC-060)", () => {
  const fixed = { key: "fixed-6m", label: "Fee tetap Rp6 juta (simulasi)", basis: "fixed_per_unit_year", amount: 6_000_000 };
  const booth = { ...candidate("booth@a", "unit-a", ["cell-a"]), annualRent: 60_000_000 }, cafe = { ...candidate("cafe@a", "unit-a", ["cell-a"]), annualRent: 60_000_000 };
  const other = { ...candidate("booth@b", "unit-b", ["cell-b"]), annualRent: 66_000_000 };
  const t = scenarioTotals(fixed, [booth, cafe, other]);
  assert.deepEqual(t.counted, ["booth@a", "booth@b"]);
  assert.deepEqual(t.excluded, [{ id: "cafe@a", because: "booth@a" }]);
  near(t.pertaminaContribution.known, 12_000_000, 1e-3);
  near(t.dealerRentalIncome.known, 126_000_000, 1e-3);
  // Paket 4: bids of Rp60 juta and Rp66 juta with a fixed fee of Rp6 juta differ by nothing in fee.
  near(simulatedFee(fixed, 60_000_000, YEAR) - simulatedFee(fixed, 66_000_000, YEAR), 0, 1e-6);
  // A fee that depends on a rent not on record is unknown, not zero.
  const share = { key: "share-10", label: "10% dari sewa (simulasi)", basis: "share_of_rent", amount: 0.1 };
  assert.equal(simulatedFee(share, null, YEAR), null);
  assert.deepEqual(scenarioTotals(share, [{ ...booth, annualRent: null }]).pertaminaContribution, { known: 0, unknown: 1 });
});

test("scenario comparison lists what enters, leaves and stays (AC-063)", () => {
  assert.deepEqual(scenarioDiff(["a", "b", "x"], ["b", "c", "x"]), { entered: ["c"], left: ["a"], kept: ["b", "x"] });
});
