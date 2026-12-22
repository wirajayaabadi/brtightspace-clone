// MAT-01..08, ADM-03: commercial matching. Screening before scoring, four statuses with reasons, category
// weights, what-if, deduplication, brief revocation (G03), feedback, and the privacy of the tenant's rent ceiling.
// The tests bring their own format, brief and units on synthetic station S1, so they do not depend on what
// earlier files left behind.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND, FORMAT, UNIT } from "../../scripts/db/seed.mjs";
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
const fieldError = async (promise, field, message, code = "invalid_input") => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};
const near = (actual, expected, tolerance, message) => assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= tolerance, `${message ?? "value"}: ${actual} is not within ${tolerance} of ${expected}`);
const req = (criterion, operator, value, kind = "preference") => ({ criterion, operator, value, kind });
const percentile = (value, reference) => (100 * (reference.filter((v) => v < value).length + reference.filter((v) => v === value).length / 2)) / reference.length;
const has = (result, code, criterion) => result.reasons.some((r) => r.code === code && (criterion === undefined || r.criterion === criterion));
const reasonOf = (result, code, criterion) => result.reasons.find((r) => r.code === code && r.criterion === criterion);
const value = (result, indicator) => result.breakdown.find((b) => b.indicator === indicator).value;
/** Results of a run by unit id, read as the given actor. */
const resultsOf = async (actor, runId) => new Map((await intelligence.listRunResults(actor, runId, { limit: 100 })).items.map((r) => [r.unit.uuid, r]));
/** The stored score must be the sum of weight × value / 100 of its own stored breakdown, unrounded. */
const assertReproducible = (result, weights) => {
  assert.deepEqual(result.breakdown.map((b) => b.indicator), [...intelligence.INDICATORS]);
  for (const b of result.breakdown) {
    assert.equal(b.weight, weights[b.indicator]);
    near(b.contribution, (b.weight * b.value) / 100, 1e-9, `${b.indicator} contribution`);
    assert.ok(b.value >= 0 && b.value <= 100);
  }
  near(result.score, result.breakdown.reduce((sum, b) => sum + (b.weight * b.value) / 100, 0), 1e-9, "score");
};
const briefState = async (briefId) => ({
  brief: await one("SELECT version_no, status, row_version, updated_at FROM brief WHERE id = $1", [briefId]),
  requirements: await db.query("SELECT criterion, operator, kind, value, position FROM requirement WHERE brief_id = $1 ORDER BY position", [briefId]),
});
const notices = (briefId) => n("SELECT count(*) AS n FROM match_notice WHERE brief_id = $1", [briefId]);
const notifications = (accountId, format) => db.query("SELECT params, link FROM notification WHERE account_id = $1 AND message_key = 'notification.match_new_candidates' AND params->>'format' = $2 ORDER BY created_at", [accountId, format]);
const RULES = [req("size_m2", "min", { value: 6 }, "mandatory"), req("annual_rent", "max", { value: 60_000_000 }, "mandatory"), req("position", "equals", { value: "inside" }, "alternative"), req("electricity_w", "min", { value: 2200 }, "preference")];

/** Shared objects, made once: units on S1, one format of Brand Uji with a confirmed brief, the runs as they are made. */
const S = { unit: {}, run: {} };
async function makeUnit(code, spec, annualTariff) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, S.s1.id, { spaceCode: code, label: `Unit uji ${code}`, ...spec });
  if (annualTariff) await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: annualTariff, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M3: tersedia" });
  inventory.touchCatalog();
  return unitId;
}
async function makeFormat(name, requirements) {
  const t1 = await tenant1();
  const format = await partner.createFormat(t1, BRAND.uji, { name });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: `Kebutuhan ${name} (uji M3)`, requirements });
  await partner.confirmBrief(t1, draft.id);
  return { formatId: format.id, briefId: draft.id, name };
}

before(async () => {
  S.s1 = await station("S1");
  // The fixture has three stations. Scores need a reference group, so the market parameters in force accept a group of three.
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
  S.unit.fit = await makeUnit("M3-PAS", { sizeM2: 12, electricityW: 2200, position: "inside" }, 30_000_000);
  S.unit.lowPower = await makeUnit("M3-DAYA", { sizeM2: 15, electricityW: 1300, position: "inside" }, 48_000_000);
  S.unit.outside = await makeUnit("M3-LUAR", { sizeM2: 12, electricityW: 2200, position: "outside" }, 36_000_000);
  S.unit.tiny = await makeUnit("M3-KECIL", { sizeM2: 4, electricityW: 2200, position: "inside" }, 12_000_000);
  S.unit.noTariff = await makeUnit("M3-TANPA-TARIF", { sizeM2: 10, position: "inside" }, null);
  S.unit.dear = await makeUnit("M3-MAHAL", { sizeM2: 12, electricityW: 2200, position: "inside" }, 66_000_000);
  S.unit.forty = await makeUnit("M3-EMPAT-PULUH", { sizeM2: 40, electricityW: 2200, position: "outside" }, 60_000_000);
  S.six = [S.unit.fit, S.unit.lowPower, S.unit.outside, S.unit.tiny, S.unit.noTariff, S.unit.dear];
  const labels = new Map((await inventory.loadCatalog(db)).lahan.map((l) => [l.uuid, l.label]));
  for (const id of Object.values(S.unit)) assert.equal(labels.get(id), "available");
  S.main = await makeFormat("Gerobak Uji", RULES);
});

test("AC-048: four candidates end in four different statuses, each with the requirement that decided and what would resolve it", async () => {
  const t1 = await tenant1();
  const page = await intelligence.getFormatMatching(t1, S.main.formatId);
  assert.deepEqual([page.hold, page.brief.id, page.brief.version, page.side, page.runs], [null, S.main.briefId, 1, "tenant", []]);
  assert.deepEqual(page.brief.criteria.map((c) => [c.criterion, c.kind, c.private]), [["size_m2", "mandatory", false], ["annual_rent", "mandatory", true], ["position", "alternative", false], ["electricity_w", "preference", false]]);

  const ref = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six });
  S.run.first = ref.runId;
  assert.deepEqual([ref.deduplicated, ref.newCandidates], [false, 2]);
  assert.deepEqual(await intelligence.getJob(t1, ref.jobId), { id: ref.jobId, kind: "matching", state: "succeeded", progress: 1, reason: null, result: ref.runId });
  const run = await intelligence.getRun(t1, ref.runId);
  assert.deepEqual([run.mode, run.trigger, run.side, run.status, run.stale, run.overrides], ["official", "manual", "tenant", "completed", null, null]);
  assert.deepEqual(run.brief, { id: S.main.briefId, version: 1, status: "confirmed" });
  assert.deepEqual(run.summary, { candidates: 6, eligible: 2, conditionallyEligible: 1, ineligible: 2, insufficientData: 1, scored: 2, privateRulesExcluded: false, side: "tenant", outletsDeclared: 0 });
  // The run names its inputs: criteria by name and kind (never their values), weights, parameters, data versions.
  assert.deepEqual(run.inputs.criteria.sort(), ["annual_rent:mandatory", "electricity_w:preference", "position:alternative", "size_m2:mandatory"]);
  const params = await intelligence.activeParameters();
  assert.equal(run.inputs.parameters, [params.market.ref, params.matching_rubric.ref, params.geo.ref, params.archetype.ref].join(","));
  assert.ok(run.inputs.enrichment.some((v) => v.scope === "fixture") && typeof run.inputs.catalogVersion === "number");
  assert.ok(!JSON.stringify(run).includes("60000000"), "the rent ceiling is not copied into the run");

  const r = await resultsOf(t1, ref.runId);
  assert.equal(r.size, 6);
  const [fit, lowPower, outside, tiny, noTariff, dear] = S.six.map((id) => r.get(id));
  assert.deepEqual(S.six.map((id) => r.get(id).eligibility), ["eligible", "eligible", "conditionally_eligible", "ineligible", "insufficient_data", "ineligible"]);
  // Eligible: every mandatory requirement is met and said so.
  assert.ok(has(fit, "mandatory_met", "size_m2") && has(fit, "mandatory_met", "annual_rent"));
  // Conditionally eligible: only through an alternative the tenant allowed, with the step that closes it.
  assert.deepEqual(reasonOf(outside, "alternative_open", "position"), { code: "alternative_open", stage: "mandatory", criterion: "position", action: "agree_alternative" });
  // Ineligible: the failed mandatory requirement is named.
  assert.deepEqual(reasonOf(tiny, "mandatory_failed", "size_m2"), { code: "mandatory_failed", stage: "mandatory", criterion: "size_m2" });
  assert.ok(has(dear, "mandatory_failed", "annual_rent") && has(dear, "mandatory_met", "size_m2"));
  // Insufficient data: the missing fact and who can supply it.
  assert.deepEqual(reasonOf(noTariff, "mandatory_unknown", "annual_rent"), { code: "mandatory_unknown", stage: "data_sufficiency", criterion: "annual_rent", action: "ask_dealer_tariff" });
  // Only eligible candidates are scored and ranked.
  for (const x of [outside, tiny, noTariff, dear]) assert.deepEqual([x.score, x.rank, x.breakdown], [null, null, null], x.unit.code);
  assert.deepEqual([fit.rank, lowPower.rank], [1, 2]);
  assert.ok(fit.score > lowPower.score);
  // What was evaluated is kept with the result.
  assert.deepEqual([fit.facts.sizeM2, fit.facts.annualTariff, fit.facts.tariffFinal, fit.facts.availability, fit.facts.synthetic, noTariff.facts.annualTariff, noTariff.facts.electricityW], [12, 30_000_000, true, "available", true, null, null]);
  assert.deepEqual([fit.unit.code, fit.unit.current, fit.station.uuid], ["M3-PAS", true, S.s1.id]);

  // Reading by status, in the order eligible, conditional, insufficient, ineligible.
  const listed = await intelligence.listRunResults(t1, ref.runId, { limit: 100 });
  assert.deepEqual(listed.items.map((x) => x.eligibility), ["eligible", "eligible", "conditionally_eligible", "insufficient_data", "ineligible", "ineligible"]);
  assert.deepEqual([listed.total, listed.nextCursor], [6, null]);
  const pageOne = await intelligence.listRunResults(t1, ref.runId, { limit: 4 });
  assert.deepEqual([pageOne.items.length, pageOne.nextCursor], [4, "4"]);
  assert.equal((await intelligence.listRunResults(t1, ref.runId, { limit: 4, cursor: pageOne.nextCursor })).items.length, 2);
  assert.deepEqual((await intelligence.listRunResults(t1, ref.runId, { eligibility: "ineligible" })).items.map((x) => x.unit.uuid).sort(), [S.unit.tiny, S.unit.dear].sort());
  await fieldError(intelligence.listRunResults(t1, ref.runId, { eligibility: "lolos" }), "_", "validation.invalid");
  const cities = await intelligence.runCities(t1, ref.runId);
  assert.deepEqual(cities.map((c) => [c.eligible, c.conditional]), [[2, 1]]);
  near(cities[0].best, fit.score, 1e-12, "best score of the city group");
  assert.deepEqual((await intelligence.listRuns(t1, S.main.formatId)).map((x) => x.id), [ref.runId]);
  // New candidates are noted once per brief version and unit. The PIC ran it and is looking at it: no notification.
  assert.equal(await notices(S.main.briefId), 2);
  assert.deepEqual(await notifications(t1.accountId, S.main.name), []);
  const audit = await one("SELECT actor_role, metadata FROM audit_event WHERE action = 'matching.run' AND object_id = $1", [ref.runId]);
  assert.deepEqual([audit.actor_role, audit.metadata.mode, audit.metadata.side, audit.metadata.candidates, audit.metadata.newCandidates], ["tenant", "official", "tenant", 6, 2]);
});

test("the stored score is reproducible: each indicator comes from a named source and the total is the weighted sum of the stored breakdown", async () => {
  const t1 = await tenant1();
  const run = await intelligence.getRun(t1, S.run.first);
  const active = (await intelligence.listWeightSets(await manager())).active.find((w) => w.category === "food_beverage");
  assert.deepEqual([run.weightSet.id, run.weightSet.version, run.weightSet.weights], [active.id, active.versionNo, active.weights]);
  assert.equal(Object.values(active.weights).reduce((a, b) => a + b, 0), 100);
  const r = await resultsOf(t1, S.run.first);
  const fit = r.get(S.unit.fit), lowPower = r.get(S.unit.lowPower);
  for (const x of [fit, lowPower]) assertReproducible(x, active.weights);

  // Space: 12 m² against a need of 6 m² is twice the need; the demo rubric gives 100 up to 1.5× and 40 from 4×.
  const rubric = (await intelligence.activeParameter("matching_rubric")).params;
  const space = (size) => { const ratio = size / 6; return ratio <= rubric.spaceFullFitRatio ? 100 : ratio >= rubric.spaceFloorRatio ? rubric.spaceFloorScore : 100 - ((ratio - rubric.spaceFullFitRatio) / (rubric.spaceFloorRatio - rubric.spaceFullFitRatio)) * (100 - rubric.spaceFloorScore); };
  near(value(fit, "space"), space(12), 1e-9, "space of 12 m²");
  near(value(lowPower, "space"), space(15), 1e-9, "space of 15 m²");
  near(value(fit, "space"), 88, 1e-9, "the demo rubric gives 88 at twice the need");
  // Commercial: 100 minus the percentile of the published yearly tariff per m² among synthetic units on offer (final or listed; "on request" has no amount).
  const rates = (await inventory.loadCatalog(db)).lahan.filter((l) => l.simulasi && (l.label === "available" || l.label === "upcoming") && !l.diperiksa && l.tarif && l.tarif.annualAmount !== null && l.luas > 0).map((l) => l.tarif.annualAmount / l.luas);
  near(value(fit, "commercial"), 100 - percentile(30_000_000 / 12, rates), 1e-9, "commercial of M3-PAS");
  near(value(lowPower, "commercial"), 100 - percentile(48_000_000 / 15, rates), 1e-9, "commercial of M3-DAYA");
  // Location and competition: the station's own reading for the brand's category, as the station page shows it.
  const reading = (await intelligence.getStationIntelligence(t1, S.s1.id)).categories.find((c) => c.category === "food_beverage");
  for (const x of [fit, lowPower]) {
    near(value(x, "location"), reading.demand, 1e-9, "location = demand potential");
    near(value(x, "competition"), 100 - reading.supply, 1e-9, "competition = 100 − supply intensity");
  }
  // Preference: the share of stated preferences met. The alternative on position is screening, not a preference.
  assert.deepEqual([value(fit, "preference"), value(lowPower, "preference")], [100, 0]);
  assert.ok(has(lowPower, "preference_unmet", "electricity_w") && !has(fit, "preference_unmet"));
});

test("AC-047: a failed mandatory size is never rescued by a strong location (Café from 80 m², a unit of 40 m²)", async () => {
  const t1 = await tenant1();
  const cafe = await partner.getConfirmedBrief(db, FORMAT.cafe);
  assert.deepEqual(cafe.requirements.find((x) => x.criterion === "size_m2"), { criterion: "size_m2", operator: "min", kind: "mandatory", value: { value: 80 } });
  // The market reading of S1 is high for this category: exactly the case in which a score could tempt.
  const market = (await intelligence.activeParameter("market")).params;
  const s1 = (await intelligence.getStationIntelligence(t1, S.s1.id)).categories.find((c) => c.category === "food_beverage");
  assert.ok(s1.demand >= market.demandHigh);
  for (const actor of [t1, await officer()]) {
    const ref = await intelligence.runMatching(actor, { brief: cafe.briefId, mode: "official", units: [UNIT.A, S.unit.forty] });
    const r = await resultsOf(actor, ref.runId);
    assert.ok(r.has(S.unit.forty));
    for (const x of r.values()) {
      assert.equal(x.facts.sizeM2, 40, x.unit.code);
      assert.deepEqual([x.eligibility, x.score, x.rank, x.breakdown], ["ineligible", null, null, null], x.unit.code);
      assert.deepEqual(reasonOf(x, "mandatory_failed", "size_m2"), { code: "mandatory_failed", stage: "mandatory", criterion: "size_m2" });
    }
    assert.deepEqual([(await intelligence.getRun(actor, ref.runId)).summary.eligible, (await intelligence.getRun(actor, ref.runId)).summary.scored], [0, 0]);
  }
  // The database itself refuses a score on anything but an eligible result.
  await assert.rejects(db.query("UPDATE match_result SET score = 99 WHERE unit_id = $1 AND eligibility = 'ineligible'", [S.unit.forty]), /check constraint/);
});

test("AC-050: a what-if with another rent ceiling changes the candidates and leaves the official brief as it was", async () => {
  const t1 = await tenant1();
  const before = await briefState(S.main.briefId);
  const noticed = await notices(S.main.briefId);
  // The contract's shape: the value as text, `mandatory` as a flag.
  const ref = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", units: S.six, overrides: [{ criterion: "annual_rent", operator: "max", value: "70000000", mandatory: true }] });
  S.run.whatIf = ref.runId;
  assert.deepEqual([ref.deduplicated, ref.newCandidates, ref.runId !== S.run.first], [false, 0, true]);
  const run = await intelligence.getRun(t1, ref.runId);
  assert.deepEqual([run.mode, run.brief, run.stale], ["what_if", { id: S.main.briefId, version: 1, status: "confirmed" }, null]);
  assert.deepEqual(run.overrides, [{ criterion: "annual_rent", operator: "max", value: { value: 70_000_000 }, kind: "mandatory" }]);
  assert.deepEqual([run.summary.eligible, run.summary.ineligible], [3, 1]);
  const official = await resultsOf(t1, S.run.first), simulated = await resultsOf(t1, ref.runId);
  // Rp66 juta is above the official ceiling and below the simulated one.
  assert.deepEqual([official.get(S.unit.dear).eligibility, simulated.get(S.unit.dear).eligibility], ["ineligible", "eligible"]);
  assert.ok(simulated.get(S.unit.dear).score !== null);
  for (const id of S.six.filter((x) => x !== S.unit.dear)) assert.equal(simulated.get(id).eligibility, official.get(id).eligibility);
  // The brief: same version, same rows, not even touched.
  assert.deepEqual(await briefState(S.main.briefId), before);
  assert.deepEqual((await partner.getConfirmedBrief(db, S.main.formatId)).requirements.find((x) => x.criterion === "annual_rent").value, { value: 60_000_000 });
  assert.equal(await n("SELECT count(*) AS n FROM brief WHERE format_id = $1", [S.main.formatId]), 1);
  // A simulation announces no new candidate and is never mistaken for the official evaluation.
  assert.equal(await notices(S.main.briefId), noticed);
  assert.equal((await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six })).runId, S.run.first);
  const twice = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", units: S.six, overrides: [{ criterion: "size_m2", operator: "between", value: { min: 3, max: 5 }, kind: "mandatory" }] });
  assert.deepEqual([...(await resultsOf(t1, twice.runId)).values()].filter((x) => x.eligibility !== "ineligible").map((x) => x.unit.uuid), [S.unit.tiny]);
  // Overrides belong to a what-if only, and are checked like any requirement.
  await fieldError(intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six, overrides: [{ criterion: "annual_rent", operator: "max", value: "70000000", mandatory: true }] }), "overrides", "validation.overrides_official");
  await fieldError(intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", overrides: [{ criterion: "size_m2", operator: "equals", value: "10", mandatory: true }] }), "size_m2", "validation.operator");
  await fieldError(intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", overrides: [{ criterion: "electricity_w", operator: "min", value: "2200", mandatory: true }] }), "electricity_w", "validation.electricity_not_mandatory");
  await fieldError(intelligence.runMatching(t1, { brief: S.main.briefId, mode: "resmi" }), "mode", "validation.invalid");
  assert.deepEqual(await briefState(S.main.briefId), before);
});

test("BR-15, BR-16: an NFR run leaves the private rent ceiling out and says so; neither side reads the other side's run", async () => {
  const t1 = await tenant1(), t2 = await tenant2(), o = await officer(), m = await manager();
  const noticed = await notices(S.main.briefId);
  const ref = await intelligence.runMatching(o, { brief: S.main.briefId, mode: "official", units: S.six });
  S.run.nfr = ref.runId;
  const run = await intelligence.getRun(o, ref.runId);
  assert.deepEqual([run.side, run.requestedRole, run.summary.side, run.summary.privateRulesExcluded], ["nfr", "officer", "nfr", true]);
  assert.deepEqual(run.inputs.criteria.sort(), ["electricity_w:preference", "position:alternative", "size_m2:mandatory"]);
  const r = await resultsOf(o, ref.runId);
  // Without the ceiling, price decides nothing: the dear unit and the one without a tariff pass screening.
  assert.deepEqual([r.get(S.unit.dear).eligibility, r.get(S.unit.noTariff).eligibility, r.get(S.unit.tiny).eligibility, r.get(S.unit.outside).eligibility], ["eligible", "eligible", "ineligible", "conditionally_eligible"]);
  assert.ok([...r.values()].every((x) => !x.reasons.some((y) => y.criterion === "annual_rent")));
  assert.ok(!JSON.stringify([run, [...r.values()].map((x) => x.reasons)]).includes("annual_rent"), "nothing in the NFR run names the private requirement");
  // A unit without a tariff has no commercial indicator: eligible, with its ranking pending. The gap is named, not filled.
  const pending = r.get(S.unit.noTariff);
  assert.deepEqual([pending.score, pending.rank, value(pending, "commercial")], [null, null, null]);
  assert.deepEqual(pending.reasons.find((y) => y.code === "indicator_missing" && y.stage === "commercial"), { code: "indicator_missing", stage: "commercial", action: "ask_dealer_tariff" });
  // NFR may not simulate a figure only the tenant knows.
  await fieldError(intelligence.runMatching(o, { brief: S.main.briefId, mode: "what_if", overrides: [{ criterion: "annual_rent", operator: "max", value: "70000000", mandatory: true }] }), "annual_rent", "validation.private_criterion");
  // An exploration by NFR tells the tenant nothing and is one evaluation for the whole of NFR.
  assert.equal(await notices(S.main.briefId), noticed);
  assert.deepEqual([(await intelligence.runMatching(m, { brief: S.main.briefId, mode: "official", units: S.six })).runId, (await intelligence.getRun(m, ref.runId)).id], [ref.runId, ref.runId]);

  // The tenant-side run, its results, its job and its what-if are closed to NFR.
  const tenantJob = (await one("SELECT job_id FROM match_run WHERE id = $1", [S.run.first])).job_id;
  const denied = await n("SELECT count(*) AS n FROM audit_event WHERE action = 'matching.read' AND outcome = 'denied'");
  for (const actor of [o, m]) {
    for (const call of [() => intelligence.getRun(actor, S.run.first), () => intelligence.listRunResults(actor, S.run.first), () => intelligence.runCities(actor, S.run.first), () => intelligence.getRun(actor, S.run.whatIf), () => intelligence.getJob(actor, tenantJob)]) await rejectsWith(call(), "not_found");
  }
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'matching.read' AND outcome = 'denied'"), denied + 10, "each refused read is on record");
  assert.deepEqual((await intelligence.listRuns(o, S.main.formatId)).map((x) => x.id), [ref.runId]);
  // And the NFR exploration is closed to the tenant.
  await rejectsWith(intelligence.getRun(t1, ref.runId), "not_found");
  await rejectsWith(intelligence.listRunResults(t1, ref.runId), "not_found");
  assert.ok(!(await intelligence.listRuns(t1, S.main.formatId)).some((x) => x.id === ref.runId));
  const tenantResult = (await resultsOf(t1, S.run.first)).get(S.unit.fit);
  await rejectsWith(intelligence.addFeedback(o, tenantResult.id, { useful: true, reason: "Uji: bukan hak NFR" }), "not_found");

  // A tenant of another organisation can neither run nor read anything of this brief.
  for (const call of [() => intelligence.runMatching(t2, { brief: S.main.briefId, mode: "official" }), () => intelligence.runMatching(t2, { brief: S.main.briefId, mode: "what_if" }), () => intelligence.getRun(t2, S.run.first),
    () => intelligence.listRunResults(t2, S.run.first), () => intelligence.getRun(t2, ref.runId), () => intelligence.listRuns(t2, S.main.formatId), () => intelligence.getFormatMatching(t2, S.main.formatId),
    () => intelligence.addFeedback(t2, tenantResult.id, { useful: false, reason: "Uji: bukan organisasi saya" }), () => intelligence.getJob(t2, tenantJob)]) await rejectsWith(call(), "not_found");
  // Dealers and the technical administrator have no part in matching.
  for (const actor of [await dealer1(), await admin()]) {
    await rejectsWith(intelligence.runMatching(actor, { brief: S.main.briefId, mode: "official" }), "forbidden");
    await rejectsWith(intelligence.getRun(actor, S.run.first), "not_found");
    await rejectsWith(intelligence.getRun(actor, ref.runId), "not_found");
    await rejectsWith(intelligence.listRuns(actor, S.main.formatId), "forbidden");
  }
  assert.equal(await n("SELECT count(*) AS n FROM match_run WHERE brief_id = $1 AND requested_by = $2", [S.main.briefId, t2.accountId]), 0);
});

test("AC-049: an unknown mandatory tariff holds the decision; missing electricity data alone does not", async () => {
  const t1 = await tenant1();
  const held = (await resultsOf(t1, S.run.first)).get(S.unit.noTariff);
  assert.deepEqual([held.eligibility, held.facts.annualTariff, held.facts.electricityW], ["insufficient_data", null, null]);
  // Two facts are missing; only the tariff is named as holding the decision.
  assert.deepEqual(held.reasons.filter((x) => x.stage === "data_sufficiency").map((x) => [x.code, x.criterion]), [["mandatory_unknown", "annual_rent"]]);
  // Electricity cannot be made a screening criterion at all.
  await fieldError(partner.saveBriefDraft(t1, S.main.formatId, { title: "Listrik wajib", requirements: [req("electricity_w", "min", { value: 2200 }, "mandatory")] }), "electricity_w", "validation.electricity_not_mandatory");

  // The dealer completes the tariff and nothing else.
  await inventory.publishTariff(await dealer1(), S.unit.noTariff, { mode: "fixed", amount: 24_000_000, period: "year" });
  inventory.touchCatalog();
  const ref = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six });
  S.run.second = ref.runId;
  assert.deepEqual([ref.deduplicated, ref.newCandidates], [false, 1], "changed data is a new evaluation, and only the unit that newly qualifies is announced");
  const now = (await resultsOf(t1, ref.runId)).get(S.unit.noTariff);
  assert.deepEqual([now.eligibility, now.facts.annualTariff, now.facts.electricityW], ["eligible", 24_000_000, null]);
  assert.ok(has(now, "mandatory_met", "annual_rent") && has(now, "preference_unknown", "electricity_w"));
  assert.ok(!now.reasons.some((x) => x.stage === "data_sufficiency"));
  // The one stated preference cannot be tested, so the ranking waits. The preference is not assumed met and not counted as zero.
  assert.deepEqual([now.score, now.rank, value(now, "preference")], [null, null, null]);
  assert.ok(now.reasons.some((x) => x.code === "indicator_missing" && x.stage === "preference"));
  assert.equal((await intelligence.getRun(t1, ref.runId)).summary.insufficientData, 0);
  // The earlier evaluation is marked as resting on older data and still explains itself.
  const old = await intelligence.getRun(t1, S.run.first);
  assert.deepEqual([old.stale, (await intelligence.getRun(t1, ref.runId)).stale], ["data_changed", null]);
  assert.equal((await resultsOf(t1, S.run.first)).get(S.unit.noTariff).eligibility, "insufficient_data");
});

test("AC-046, AC-093: weights that do not total 100 are refused and change nothing; a new version keeps the old one and the results scored with it", async () => {
  const t1 = await tenant1(), m = await manager();
  const reason = "Uji integrasi: bobot ruang dinaikkan untuk kategori ini.";
  const brief = await briefState(S.main.briefId);
  const before = await intelligence.listWeightSets(m);
  const old = before.active.find((w) => w.category === "food_beverage");
  assert.deepEqual([before.canPublish, (await intelligence.listWeightSets(await officer())).canPublish], [true, false]);
  for (const actor of [t1, await dealer1(), await admin()]) await rejectsWith(intelligence.listWeightSets(actor), "forbidden");
  for (const actor of [await officer(), t1, await admin()]) await rejectsWith(intelligence.publishWeightSet(actor, { category: "food_beverage", weights: [30, 20, 30, 10, 10], reason }), "forbidden");
  // 25 + 25 + 30 + 10 + 5 = 95.
  await fieldError(intelligence.publishWeightSet(m, { category: "food_beverage", weights: [25, 25, 30, 10, 5], reason }), "weights", "validation.weights_total", "weights_invalid");
  await fieldError(intelligence.publishWeightSet(m, { category: "food_beverage", weights: { space: 25, commercial: 25, location: 30, competition: 10, preference: 5 }, reason }), "weights", "validation.weights_total", "weights_invalid");
  await fieldError(intelligence.publishWeightSet(m, { category: "food_beverage", weights: [-5, 30, 45, 20, 10], reason }), "weights", "validation.weights_negative", "weights_invalid");
  await fieldError(intelligence.publishWeightSet(m, { category: "food_beverage", weights: [25, 25, 30, 20], reason }), "weights", "validation.weights_count", "weights_invalid");
  await fieldError(intelligence.publishWeightSet(m, { category: "food_beverage", weights: [30, 20, 30, 10, 10], reason: "pendek" }), "reason", "validation.publish_reason");
  await fieldError(intelligence.publishWeightSet(m, { category: "bukan-kategori", weights: [30, 20, 30, 10, 10], reason }), "category", "validation.invalid");
  // Nothing was published, and the tenant's brief is as the tenant left it.
  assert.deepEqual((await intelligence.listWeightSets(m)).active.find((w) => w.category === "food_beverage"), old);
  assert.equal(await n("SELECT count(*) AS n FROM weight_set WHERE category = 'food_beverage'"), 1 + before.history.filter((w) => w.category === "food_beverage").length);
  assert.deepEqual(await briefState(S.main.briefId), brief);
  assert.equal((await intelligence.getRun(t1, S.run.second)).stale, null);

  const scoredBefore = (await resultsOf(t1, S.run.second)).get(S.unit.fit);
  const published = await intelligence.publishWeightSet(m, { category: "food_beverage", weights: [30, 20, 30, 10, 10], reason });
  assert.deepEqual([published.versionNo, published.status, published.label, published.weights, published.reason], [old.versionNo + 1, "active", "demo", { space: 30, commercial: 20, location: 30, competition: 10, preference: 10 }, reason]);
  const listed = await intelligence.listWeightSets(m);
  assert.deepEqual([listed.active.find((w) => w.category === "food_beverage").id, listed.history.find((w) => w.id === old.id).status, listed.history.find((w) => w.id === old.id).weights], [published.id, "retired", old.weights]);
  // Other categories keep their own weights.
  assert.deepEqual(listed.active.find((w) => w.category === "convenience_store"), before.active.find((w) => w.category === "convenience_store"));
  // The tenant's requirements are the tenant's: publishing weights rewrites no brief.
  assert.deepEqual(await briefState(S.main.briefId), brief);

  // The run scored with the old weights says so, keeps its version reference and its numbers.
  const oldRun = await intelligence.getRun(t1, S.run.second);
  assert.deepEqual([oldRun.stale, oldRun.weightSet.id, oldRun.weightSet.version, oldRun.weightSet.weights], ["weights_changed", old.id, old.versionNo, old.weights]);
  const kept = (await resultsOf(t1, S.run.second)).get(S.unit.fit);
  assert.deepEqual([kept.score, kept.breakdown], [scoredBefore.score, scoredBefore.breakdown]);
  assertReproducible(kept, old.weights);
  assert.equal((await intelligence.getRun(await officer(), S.run.nfr)).stale, "weights_changed");

  // A new evaluation uses the new version: same indicator values, different weights, a score that follows from both.
  const ref = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six });
  S.run.third = ref.runId;
  assert.deepEqual([ref.deduplicated, ref.newCandidates], [false, 0]);
  const run = await intelligence.getRun(t1, ref.runId);
  assert.deepEqual([run.stale, run.weightSet.id, run.weightSet.version, run.inputs.weightSet.version], [null, published.id, published.versionNo, published.versionNo]);
  const fresh = (await resultsOf(t1, ref.runId)).get(S.unit.fit);
  assert.deepEqual(fresh.breakdown.map((b) => b.value), kept.breakdown.map((b) => b.value));
  assertReproducible(fresh, published.weights);
  near(fresh.score - kept.score, intelligence.INDICATORS.reduce((sum, k) => sum + ((published.weights[k] - old.weights[k]) * value(fresh, k)) / 100, 0), 1e-9, "the score moved by exactly the weight that moved");
  assert.notEqual(fresh.score, kept.score);
  // A what-if changes the tenant's rules for one evaluation; it never creates or picks another weight set.
  const whatIf = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", units: S.six, overrides: [{ criterion: "electricity_w", operator: "min", value: "1300", mandatory: false }] });
  assert.equal((await intelligence.getRun(t1, whatIf.runId)).weightSet.id, published.id);
  assert.equal(await n("SELECT count(*) AS n FROM weight_set WHERE category = 'food_beverage'"), 2 + before.history.filter((w) => w.category === "food_beverage").length);
});

test("ADM-03, AC-093: a new rubric version applies to new evaluations only; earlier results keep the version they name", async () => {
  const t1 = await tenant1(), m = await manager();
  const old = await intelligence.activeParameter("matching_rubric");
  const reason = "Uji integrasi: ruang sampai dua kali kebutuhan masih dianggap pas.";
  await rejectsWith(intelligence.publishParameter(await officer(), { key: "matching_rubric", params: { ...old.params, spaceFullFitRatio: 2 }, reason }), "forbidden");
  await fieldError(intelligence.publishParameter(m, { key: "matching_rubric", params: { ...old.params, spaceFullFitRatio: 5 }, reason }), "params", "validation.rubric_order");
  const published = await intelligence.publishParameter(m, { key: "matching_rubric", params: { ...old.params, spaceFullFitRatio: 2 }, reason });
  assert.deepEqual([published.versionNo, published.ref, published.status], [old.versionNo + 1, `matching_rubric@${old.versionNo + 1}`, "active"]);
  const history = (await intelligence.listParameters(m)).history.find((p) => p.id === old.id);
  assert.deepEqual([history.status, history.params], ["retired", old.params]);

  const ref = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six });
  S.run.fourth = ref.runId;
  assert.equal(ref.deduplicated, false, "other parameters, another evaluation");
  const [earlier, later] = [await intelligence.getRun(t1, S.run.third), await intelligence.getRun(t1, ref.runId)];
  assert.ok(earlier.inputs.parameters.split(",").includes(old.ref) && !earlier.inputs.parameters.split(",").includes(published.ref));
  assert.ok(later.inputs.parameters.split(",").includes(published.ref));
  // 12 m² is twice the need: 88 under the old rubric, a full fit under the new one. The old result still shows 88.
  near(value((await resultsOf(t1, S.run.third)).get(S.unit.fit), "space"), 88, 1e-9, "space under the old rubric");
  const fit = (await resultsOf(t1, ref.runId)).get(S.unit.fit);
  near(value(fit, "space"), 100, 1e-9, "space under the new rubric");
  near(value((await resultsOf(t1, ref.runId)).get(S.unit.lowPower), "space"), 85, 1e-9, "15 m² under the new rubric");
  assertReproducible(fit, later.weightSet.weights);
});

test("AC-051: negative feedback is kept with its result and changes neither weights nor preferences nor the next score", async () => {
  const t1 = await tenant1();
  const brief = await briefState(S.main.briefId);
  const weights = await db.query("SELECT id, version_no, status, weights FROM weight_set ORDER BY category, version_no");
  const before = await resultsOf(t1, S.run.fourth);
  const target = before.get(S.unit.fit);
  assert.equal(target.feedback, null);
  await fieldError(intelligence.addFeedback(t1, target.id, { useful: false, reason: "x" }), "reason", "validation.feedback_reason");
  await fieldError(intelligence.addFeedback(t1, target.id, { reason: "Uji: tanpa penilaian" }), "useful", "validation.required");
  const saved = await intelligence.addFeedback(t1, target.id, { useful: false, reason: "Uji: akses kendaraan barang terlalu sempit." });
  assert.deepEqual(await one("SELECT result_id, account_id, useful, reason FROM match_feedback WHERE id = $1", [saved.id]), { result_id: target.id, account_id: t1.accountId, useful: false, reason: "Uji: akses kendaraan barang terlalu sempit." });
  const after = await resultsOf(t1, S.run.fourth);
  assert.deepEqual([after.get(S.unit.fit).feedback.useful, after.get(S.unit.fit).feedback.reason, after.get(S.unit.lowPower).feedback], [false, "Uji: akses kendaraan barang terlalu sempit.", null]);
  assert.deepEqual([after.get(S.unit.fit).score, after.get(S.unit.fit).rank], [target.score, target.rank]);
  // Nothing learned from it silently: same weights, same brief.
  assert.deepEqual(await db.query("SELECT id, version_no, status, weights FROM weight_set ORDER BY category, version_no"), weights);
  assert.deepEqual(await briefState(S.main.briefId), brief);
  // Evaluating again: the official request is the same evaluation, and a fresh computation gives the same numbers.
  assert.deepEqual(await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "official", units: S.six }).then((x) => [x.deduplicated, x.runId]), [true, S.run.fourth]);
  const again = await intelligence.runMatching(t1, { brief: S.main.briefId, mode: "what_if", units: S.six, overrides: [] });
  assert.notEqual(again.runId, S.run.fourth);
  const recomputed = await resultsOf(t1, again.runId);
  for (const id of S.six) assert.deepEqual([recomputed.get(id).eligibility, recomputed.get(id).score, recomputed.get(id).rank, recomputed.get(id).breakdown], [before.get(id).eligibility, before.get(id).score, before.get(id).rank, before.get(id).breakdown]);
  assert.equal((await intelligence.getRun(t1, again.runId)).weightSet.id, (await intelligence.getRun(t1, S.run.fourth)).weightSet.id);
  assert.equal(recomputed.get(S.unit.fit).feedback, null, "feedback belongs to the result it was given on");
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'matching.feedback' AND outcome = 'success' AND object_id = $1", [target.id]), 1);
});

test("AC-044: a manual request and the scheduled evaluation with identical inputs are one evaluation and one notification", async () => {
  const t1 = await tenant1(), o = await officer();
  for (const actor of [t1, await manager(), await dealer1(), await admin()]) await rejectsWith(intelligence.evaluateBriefs(actor), "forbidden");
  const rules = [req("size_m2", "min", { value: 6 }, "mandatory"), req("annual_rent", "max", { value: 60_000_000 }, "mandatory")];
  const officialRuns = (briefId) => db.query("SELECT id, trigger, requested_role, requested_by FROM match_run WHERE brief_id = $1 AND mode = 'official' ORDER BY created_at", [briefId]);

  // The schedule comes first: the PIC did not ask, so the PIC is told once about the new candidates.
  const first = await makeFormat("Gerobak Jadwal", rules);
  const scheduled = await intelligence.evaluateBriefs(o);
  assert.ok(scheduled.evaluated >= 1 && scheduled.evaluated + scheduled.unchanged === scheduled.briefs);
  const [run] = await officialRuns(first.briefId);
  assert.deepEqual([run.trigger, run.requested_role, run.requested_by], ["scheduled", "system", null]);
  const view = await intelligence.getRun(t1, run.id);
  assert.deepEqual([view.side, view.trigger, view.requestedRole], ["tenant", "scheduled", "system"]);
  assert.ok(view.summary.eligible > 0);
  assert.equal(await notices(first.briefId), view.summary.eligible);
  const told = await notifications(t1.accountId, first.name);
  assert.deepEqual(told.map((x) => [x.params.count, x.params.brand, x.link]), [[view.summary.eligible, "Brand Uji", `/dashboard/matching/runs/${run.id}`]]);
  // The same request by hand: the same run, nothing new, nobody told twice.
  const manual = await intelligence.runMatching(t1, { brief: first.briefId, mode: "official" });
  assert.deepEqual(manual, { runId: run.id, jobId: manual.jobId, deduplicated: true, newCandidates: 0 });
  const quiet = await intelligence.evaluateBriefs(o);
  assert.deepEqual([quiet.evaluated, quiet.unchanged, quiet.newCandidates], [0, quiet.briefs, 0]);
  assert.deepEqual([(await officialRuns(first.briefId)).length, (await notifications(t1.accountId, first.name)).length, await notices(first.briefId)], [1, 1, view.summary.eligible]);

  // Both at the same moment, on a brief nobody evaluated yet.
  const second = await makeFormat("Gerobak Serentak", rules);
  const [byHand, bySchedule] = await Promise.all([intelligence.runMatching(t1, { brief: second.briefId, mode: "official" }), intelligence.evaluateBriefs(o)]);
  const runs = await officialRuns(second.briefId);
  assert.equal(runs.length, 1, "identical inputs, one run");
  assert.equal(byHand.runId, runs[0].id);
  assert.equal(bySchedule.evaluated + bySchedule.unchanged, bySchedule.briefs);
  const eligible = (await intelligence.getRun(t1, runs[0].id)).summary.eligible;
  assert.equal(await notices(second.briefId), eligible, "every new candidate is noted exactly once");
  assert.ok((await notifications(t1.accountId, second.name)).length <= 1);
  assert.equal(await n("SELECT count(*) AS n FROM job WHERE kind = 'matching' AND result_id = $1", [runs[0].id]), 1);

  // A material change: one more unit on offer. The schedule re-evaluates and announces only what is new.
  const added = await makeUnit("M3-BARU", { sizeM2: 10, electricityW: 2200, position: "inside" }, 20_000_000);
  const refreshed = await intelligence.evaluateBriefs(o);
  assert.ok(refreshed.evaluated >= 2 && refreshed.newCandidates >= 2);
  const both = await officialRuns(first.briefId);
  assert.deepEqual(both.map((x) => x.trigger), ["scheduled", "material_change"]);
  assert.equal((await resultsOf(t1, both[1].id)).size > 0 && (await intelligence.listRunResults(t1, both[1].id, { eligibility: "eligible", limit: 100 })).items.some((x) => x.unit.uuid === added), true);
  assert.deepEqual((await notifications(t1.accountId, first.name)).map((x) => x.params.count), [view.summary.eligible, 1]);
  assert.equal(await notices(first.briefId), view.summary.eligible + 1);
  assert.deepEqual([(await intelligence.getRun(t1, both[0].id)).stale, (await intelligence.getRun(t1, both[1].id)).stale], ["data_changed", null]);
  assert.ok((await intelligence.listRuns(t1, first.formatId)).length === 2);
});

test("AC-045, G03: once the confirmation is revoked no new ranking is issued until a brief is confirmed again; the earlier run says why it is no longer current", async () => {
  const t1 = await tenant1(), o = await officer();
  const f = await makeFormat("Gerobak Cabut", [req("size_m2", "min", { value: 6 }, "mandatory")]);
  const ref = await intelligence.runMatching(t1, { brief: f.briefId, mode: "official", units: S.six });
  assert.deepEqual([(await intelligence.getRun(t1, ref.runId)).stale, (await intelligence.getFormatMatching(t1, f.formatId)).hold], [null, null]);
  const results = await resultsOf(t1, ref.runId);

  await rejectsWith(partner.revokeBrief(o, f.briefId, { reason: "Uji: NFR mencabut atas nama tenant." }), "forbidden");
  await partner.revokeBrief(t1, f.briefId, { reason: "Uji: rencana format ditinjau ulang oleh tenant." });
  for (const mode of ["official", "what_if"]) for (const actor of [t1, o]) await rejectsWith(intelligence.runMatching(actor, { brief: f.briefId, mode, units: S.six }), "brief_not_confirmed");
  // The page of the format says what to do next and offers no ranking.
  const held = await intelligence.getFormatMatching(t1, f.formatId);
  assert.deepEqual([held.brief, held.hold, held.runs.map((x) => [x.id, x.stale, x.brief.status])], [null, "brief_revoked", [[ref.runId, "brief_revoked", "revoked"]]]);
  // The old run stays readable as history, marked.
  assert.equal((await intelligence.getRun(t1, ref.runId)).stale, "brief_revoked");
  assert.deepEqual([...(await resultsOf(t1, ref.runId)).values()].map((x) => [x.id, x.eligibility, x.score]), [...results.values()].map((x) => [x.id, x.eligibility, x.score]));
  // The schedule leaves it alone as well.
  await intelligence.evaluateBriefs(o);
  assert.equal(await n("SELECT count(*) AS n FROM match_run WHERE format_id = $1", [f.formatId]), 1);

  // A new draft is not a confirmation.
  const t = await partner.saveBriefDraft(t1, f.formatId, { title: "Kebutuhan Gerobak Cabut v2", requirements: [req("size_m2", "min", { value: 8 }, "mandatory")] });
  assert.equal((await intelligence.getFormatMatching(t1, f.formatId)).hold, "draft_only");
  await rejectsWith(intelligence.runMatching(t1, { brief: t.id, mode: "official", units: S.six }), "brief_not_confirmed");
  // Confirmed again: ranking resumes on the new version. The revoked version still cannot be run.
  await partner.confirmBrief(t1, t.id);
  const next = await intelligence.runMatching(t1, { brief: t.id, mode: "official", units: S.six });
  const run = await intelligence.getRun(t1, next.runId);
  assert.deepEqual([next.deduplicated, run.brief, run.stale, (await intelligence.getFormatMatching(t1, f.formatId)).hold], [false, { id: t.id, version: 2, status: "confirmed" }, null, null]);
  await rejectsWith(intelligence.runMatching(t1, { brief: f.briefId, mode: "official", units: S.six }), "brief_not_confirmed");
  assert.equal((await intelligence.getRun(t1, ref.runId)).stale, "brief_revoked");

  // A version replaced by a newer confirmed one is marked in the same way.
  const v3 = await partner.saveBriefDraft(t1, f.formatId, { title: "Kebutuhan Gerobak Cabut v3", requirements: [req("size_m2", "min", { value: 10 }, "mandatory")] });
  await partner.confirmBrief(t1, v3.id);
  assert.equal((await intelligence.getRun(t1, next.runId)).stale, "brief_superseded");
  await rejectsWith(intelligence.runMatching(t1, { brief: t.id, mode: "official", units: S.six }), "brief_not_confirmed");
});
