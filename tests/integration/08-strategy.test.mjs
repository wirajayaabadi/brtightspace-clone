// OPT-01, OPT-04..07, EXP-01..03, ADM-03: Portfolio Optimization at the Strategic Partner level (rubric versions,
// assessments, scenarios, validation) and expansion planning (plans, exclusive candidates, scenarios).
// The tests bring their own prospect, formats and units on synthetic station S1.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND, FORMAT, UNIT } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as strategy from "../../src/modules/strategy/index.ts";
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
const REASON = "Uji integrasi: alasan penerbitan untuk jejak audit.";
/** Factor values of the worked example (Paket 2 section 10): X (80, 65, 90), Y (100, 50, 0), each resting on stated evidence. */
const factors = (x, y, kind = "reported", evidence = "Uji: dokumen kesiapan dan catatan kunjungan terlampir.") => [
  ...["net_contribution", "expansion_value", "separate_savings"].map((criterion, i) => ({ axis: "x", criterion, value: x[i], valueKind: kind, evidence })),
  ...["readiness", "operational_resilience", "strategic_fit"].map((criterion, i) => ({ axis: "y", criterion, value: y[i], valueKind: kind, evidence })),
];
const EXAMPLE = [[80, 65, 90], [100, 50, 0]];
/** AHP weights by the geometric mean of the rows, written out again so the stored weights are checked independently. */
const weightsOf = (matrix) => { const g = matrix.map((row) => Math.exp(row.reduce((s, v) => s + Math.log(v), 0) / row.length)); const total = g.reduce((a, b) => a + b, 0); return g.map((v) => v / total); };
const dot = (weights, values) => weights.reduce((sum, w, i) => sum + w * values[i], 0);
/** Years by the calendar, written out again so the stored figure is checked independently: whole months as twelfths, leftover days as 365ths. */
const yearsOf = (period) => {
  const a = new Date(`${String(period.from).slice(0, 10)}T00:00:00Z`), b = new Date(`${String(period.to).slice(0, 10)}T00:00:00Z`);
  const plus = (n) => { const d = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + n, 1)); d.setUTCDate(Math.min(a.getUTCDate(), new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return d; };
  let months = 0;
  while (plus(months + 1) <= b) months += 1;
  return months / 12 + (b - plus(months)) / 86_400_000 / 365;
};

const S = { unit: {} };
async function makeUnit(code, spec, annualTariff) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, S.s1.id, { spaceCode: code, label: `Unit uji ${code}`, ...spec });
  if (annualTariff) await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: annualTariff, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M3: tersedia" });
  inventory.touchCatalog();
  return unitId;
}
async function makeFormat(brandId, name, requirements) {
  const t1 = await tenant1();
  const format = await partner.createFormat(t1, brandId, { name });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: `Kebutuhan ${name} (uji M3)`, requirements });
  await partner.confirmBrief(t1, draft.id);
  return { formatId: format.id, briefId: draft.id };
}
const publicKey = async (unitId) => (await inventory.loadCatalog(db)).lahan.find((l) => l.uuid === unitId).id;
const annualTariff = async (unitId) => (await inventory.loadCatalog(db)).lahan.find((l) => l.uuid === unitId).tarif?.annualAmount ?? null;
const itemOf = (plan, unitId, formatId) => plan.items.find((i) => i.unit.uuid === unitId && (formatId === undefined || i.format.id === formatId));

before(async () => {
  const o = await officer();
  S.s1 = await station("S1");
  S.s2 = await station("S2");
  const prospect = await partner.createProspect(o, { name: "PT Prospek Portofolio Sintetis", kind: "corporate_tenant", note: "Uji M3: prospek tanpa akun" });
  assert.equal(prospect.created, true);
  S.prospect = prospect.id;
  S.prospectBrand = (await partner.createBrand(o, prospect.id, { name: "Kopi Prospek Portofolio", category: "food_beverage" })).id;
  S.prospectFormat = (await partner.createFormat(o, S.prospectBrand, { name: "Kedai Prospek" })).id;
  S.unit.cheap = await makeUnit("M3-RENC-1", { sizeM2: 10, electricityW: 2200, position: "inside" }, 30_000_000);
  S.unit.dear = await makeUnit("M3-RENC-2", { sizeM2: 14, electricityW: 2200, position: "inside" }, 80_000_000);
  S.unit.noTariff = await makeUnit("M3-RENC-3", { sizeM2: 9, position: "inside" }, null);
  S.own = await makeFormat(BRAND.uji, "Gerobak Rencana Uji", [req("size_m2", "min", { value: 6 }, "mandatory")]);
  S.other = await makeFormat(BRAND.express, "Kios Rencana Uji", [req("size_m2", "min", { value: 6 }, "mandatory")]);
});

// ------------------------------------------------------------------ Portfolio Optimization

test("AC-054, AC-058: a brand nobody has signed in for is assessed as Preliminary; the demo rubric reproduces X 77.14 and Y 71.43 and records the quadrant shift", async () => {
  const o = await officer(), m = await manager();
  assert.equal(await n("SELECT count(*) AS n FROM membership WHERE organization_id = $1", [S.prospect]), 0, "the prospect has no account");
  const listed = await strategy.listRubrics(m);
  const rubric = listed.rubrics.find((r) => r.level === "partner" && r.status === "active");
  S.demoRubric = rubric;
  assert.deepEqual([listed.canPublish, rubric.label, rubric.threshold, rubric.crLimit, rubric.sensitivityChange, rubric.matrixX], [true, "demo", 70, 0.1, 0.1, strategy.DEMO_MATRIX]);
  // Weights and consistency are computed from the matrix 4 : 2 : 1, never typed in.
  for (const [weights, cr] of [[rubric.weightsX, rubric.crX], [rubric.weightsY, rubric.crY]]) {
    weights.forEach((w, i) => near(w, [4 / 7, 2 / 7, 1 / 7][i], 1e-12, "weight"));
    near(cr, 0, 1e-9, "consistency ratio of a perfectly consistent matrix");
  }
  assert.deepEqual([rubric.criteriaX.map((c) => [c.key, c.mandatory]), rubric.criteriaY.map((c) => [c.key, c.mandatory])],
    [[["net_contribution", true], ["expansion_value", false], ["separate_savings", false]], [["readiness", true], ["operational_resilience", false], ["strategic_fit", false]]]);

  const created = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 36, note: "Uji: penilaian awal prospek" });
  S.example = created.id;
  assert.deepEqual([created.stage, created.quadrant], ["preliminary", "prioritize"]);
  const view = await strategy.getAssessment(o, created.id);
  assert.deepEqual([view.stage, view.level, view.horizonMonths, view.target.brandId, view.target.prospect, view.validatedBy, view.createdBy.id], ["preliminary", "partner", 36, S.prospectBrand, true, null, o.accountId]);
  assert.deepEqual([view.rubric.id, view.rubric.versionNo, view.rubric.label, view.rubric.status, view.rubric.threshold], [rubric.id, rubric.versionNo, "demo", "active", 70]);
  // Two axes, never added together.
  near(view.x.score, 540 / 7, 1e-9, "X");
  near(view.y.score, 500 / 7, 1e-9, "Y");
  assert.deepEqual([view.x.score.toFixed(2), view.y.score.toFixed(2), view.quadrant, view.reasons], ["77.14", "71.43", "prioritize", []]);
  assert.deepEqual([view.x.low, view.x.high, view.y.low, view.y.high], [view.x.score, view.x.score, view.y.score, view.y.score]);
  // Every factor shows its weight, its value and what it contributes; the contributions add up to the axis score.
  for (const axis of ["x", "y"]) {
    const own = view.factors.filter((f) => f.axis === axis);
    assert.deepEqual(own.map((f) => f.value), EXAMPLE[axis === "x" ? 0 : 1]);
    own.forEach((f) => near(f.contribution, f.weight * f.value, 1e-12, "contribution"));
    near(own.reduce((sum, f) => sum + f.contribution, 0), view[axis].score, 1e-9, `sum of ${axis} contributions`);
    assert.ok(own.every((f) => f.valueKind === "reported" && f.evidence));
  }
  // Sensitivity: each weight moved by ±10%. Lowering the first Y weight takes Y to 69.70, below the threshold: the quadrant shifts and it is recorded.
  assert.equal(view.sensitivity.length, 12);
  const row = view.sensitivity.find((r) => r.axis === "y" && r.criterion === 0 && r.relativeChange < 0);
  near(row.relativeChange, -0.1, 1e-12, "relative change");
  near(row.score, 69.7, 0.005, "Y with the first weight lowered by 10%");
  near(row.score, 460 / 6.6, 1e-9, "the same, unrounded");
  assert.deepEqual([row.quadrant, row.shifted], ["resolve_barriers", true]);
  assert.equal(view.shifts, view.sensitivity.filter((r) => r.shifted).length);
  assert.ok(view.shifts >= 1 && view.sensitivity.filter((r) => r.axis === "x").every((r) => !r.shifted && r.quadrant === "prioritize"));
  // The quadrant view lists it as Preliminary.
  const point = (await strategy.listAssessments(o, { latestPerBrand: true })).find((a) => a.brandId === S.prospectBrand);
  assert.deepEqual([point.id, point.stage, point.quadrant, point.rubricVersion, point.shifts], [created.id, "preliminary", "prioritize", rubric.versionNo, view.shifts]);

  // Prioritisation is NFR's own work: not shown to tenants, dealers or the technical administrator.
  for (const actor of [await tenant1(), await dealer1(), await admin()]) {
    for (const call of [() => strategy.getAssessment(actor, created.id), () => strategy.listAssessments(actor), () => strategy.listRubrics(actor),
      () => strategy.createAssessment(actor, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 36 })]) await rejectsWith(call(), "forbidden");
  }
  // Commercial Offer needs the offers of a later milestone: refused, not improvised.
  for (const level of ["offer"]) {
    await assert.rejects(strategy.createAssessment(o, { target: S.prospectBrand, level, factors: [], horizonMonths: 12 }), (e) => e.code === "level_unavailable" && e.message === level);
    await rejectsWith(strategy.publishRubric(m, { level, matrixX: strategy.DEMO_MATRIX, matrixY: strategy.DEMO_MATRIX, reason: REASON }), "level_unavailable");
  }
  // Since M4 the Commercial Opportunity level exists (OPT-02, tests/integration/13-optimization.test.mjs). Its target is an
  // opportunity handed in by the pipeline: a brand is not a target of that level, and the level is not reachable by the bare call.
  await fieldError(strategy.createAssessment(o, { target: S.prospectBrand, level: "opportunity", factors: [], horizonMonths: 12 }), "target", "validation.target");
  await fieldError(strategy.createAssessment(o, { target: "00000000-0000-4000-8000-00000000ffff", level: "partner", factors: factors(...EXAMPLE), horizonMonths: 36 }), "target", "validation.target");
  await fieldError(strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 0 }), "horizonMonths", "validation.horizon");
});

test("AC-059: a missing mandatory Y factor withholds the quadrant and says which evidence is missing", async () => {
  const o = await officer();
  // Readiness, the mandatory Y component, has no evidence.
  const missing = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(EXAMPLE[0], [null, 50, 0]), horizonMonths: 24 });
  assert.equal(missing.quadrant, "withheld");
  let view = await strategy.getAssessment(o, missing.id);
  assert.deepEqual([view.quadrant, view.y.score, view.reasons.includes("y_mandatory_evidence_missing"), view.blockers.includes("evidence_missing")], ["withheld", null, true, true]);
  // X is complete and still shown. The unknown factor is a range, not a zero: Y lies between 14.29 and 71.43.
  near(view.x.score, 540 / 7, 1e-9, "X");
  near(view.y.low, 100 / 7, 1e-9, "Y with readiness at 0");
  near(view.y.high, 500 / 7, 1e-9, "Y with readiness at 100");
  assert.deepEqual(view.factors.find((f) => f.axis === "y" && f.criterion === "readiness").contribution, null);
  assert.ok(view.sensitivity.every((r) => r.quadrant === "withheld" && !r.shifted));

  // An unknown optional factor withholds the quadrant only when it could decide the side of the threshold.
  const decides = await strategy.getAssessment(o, (await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors([80, null, 90], EXAMPLE[1]), horizonMonths: 24 })).id);
  assert.deepEqual([decides.quadrant, decides.reasons, decides.x.score], ["withheld", ["x_unknown_evidence_decides"], null]);
  assert.ok(decides.x.low < 70 && decides.x.high >= 70);
  const harmless = await strategy.getAssessment(o, (await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors([100, null, 100], EXAMPLE[1]), horizonMonths: 24 })).id);
  assert.deepEqual([harmless.quadrant, harmless.reasons, harmless.x.score], ["prioritize", [], null]);
  assert.ok(harmless.x.low >= 70, "X is above the threshold whatever the missing factor turns out to be");

  // Evidence arrives: the same assessment is recomputed and placed.
  await fieldError(strategy.updateAssessmentFactors(o, missing.id, { factors: factors(EXAMPLE[0], [120, 50, 0]) }), "y.readiness", "validation.factor_value");
  await fieldError(strategy.updateAssessmentFactors(o, missing.id, { factors: [...factors(...EXAMPLE), { axis: "x", criterion: "karangan", value: 50 }] }), "x.karangan", "validation.criterion");
  assert.deepEqual(await strategy.updateAssessmentFactors(o, missing.id, { factors: factors(EXAMPLE[0], [40, 50, 0]) }, {}, view.version), { quadrant: "resolve_barriers", stage: "preliminary" });
  await rejectsWith(strategy.updateAssessmentFactors(o, missing.id, { factors: factors(...EXAMPLE) }, {}, view.version), "version_mismatch");
  view = await strategy.getAssessment(o, missing.id);
  assert.deepEqual([view.quadrant, view.reasons, view.stage], ["resolve_barriers", [], "preliminary"]);
  near(view.y.score, (4 * 40 + 2 * 50) / 7, 1e-9, "Y after the evidence arrived");
});

test("AC-057: a scenario is a labelled simulation and never turns Preliminary into Validated; validation needs reviewed evidence and a Manager who is not the author", async () => {
  const o = await officer(), m = await manager();
  // The economic input comes from a scenario; everything else rests on documents.
  const mixed = [...factors(...EXAMPLE).filter((f) => f.criterion !== "net_contribution"), { axis: "x", criterion: "net_contribution", value: 80, valueKind: "simulated", evidence: "Uji: hasil skenario A" }];
  const { id } = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: mixed, horizonMonths: 36 });
  let view = await strategy.getAssessment(m, id);
  assert.deepEqual([view.stage, view.quadrant, view.blockers, view.can.validate], ["preliminary", "prioritize", ["value_from_scenario"], false]);

  const first = await strategy.addAssessmentScenario(o, id, { name: "Skenario A • 10 gerai", feeScenario: "fixed-6m", outlets: 10 });
  view = await strategy.getAssessment(o, id);
  const a = view.scenarios.find((s) => s.id === first.id);
  const fees = await intelligence.activeParameter("fee_scenarios");
  // The fee is not known: it comes from a named, versioned simulation and is labelled as such.
  assert.deepEqual([a.output.valueKind, a.output.feeScenario.key, a.output.feeScenario.basis, a.output.feeScenario.amount, a.output.feeScenario.parameters, a.output.feeScenario.parametersLabel], ["simulated", "fixed-6m", "fixed_per_unit_year", 6_000_000, fees.ref, "demo"]);
  near(a.output.years, yearsOf(a.output.period), 1e-12, "years of the horizon");
  near(a.output.years, 3, 0.01, "36 months");
  assert.equal(a.output.counted, 10);
  near(a.output.pertaminaContribution.known, 10 * 6_000_000 * a.output.years, 1e-3, "simulated contribution");
  // Dealer rental income is its own line. With no rent stated it is unknown for all ten outlets, not zero, and never added to the contribution.
  assert.deepEqual([a.output.pertaminaContribution.unknown, a.output.dealerRentalIncome], [0, { known: 0, unknown: 10 }]);

  // The assumption changes; the stage does not, and neither do the scores.
  const second = await strategy.addAssessmentScenario(o, id, { name: "Skenario B • 25 gerai", feeScenario: "fixed-6m", outlets: 25, annualRentPerOutlet: 50_000_000 });
  const after = await strategy.getAssessment(o, id);
  const b = after.scenarios.find((s) => s.id === second.id);
  near(b.output.pertaminaContribution.known, 25 * 6_000_000 * b.output.years, 1e-3, "contribution of scenario B");
  near(b.output.dealerRentalIncome.known, 25 * 50_000_000 * b.output.years, 1e-3, "dealer rental income of scenario B");
  assert.deepEqual([after.stage, after.scenarios.length, after.x.score, after.y.score, after.quadrant, after.blockers, after.version], ["preliminary", 2, view.x.score, view.y.score, "prioritize", ["value_from_scenario"], view.version]);
  await assert.rejects(strategy.validateAssessment(m, id, { reason: REASON }), (e) => e.code === "assessment_state" && e.message === "value_from_scenario" && e.fieldErrors.value_from_scenario === "validation.blocker_value_from_scenario");
  assert.equal((await strategy.getAssessment(o, id)).stage, "preliminary");
  await fieldError(strategy.addAssessmentScenario(o, id, { name: "Skenario C", feeScenario: "tarif-karangan", outlets: 5 }), "feeScenario", "validation.invalid");
  await fieldError(strategy.addAssessmentScenario(o, id, { name: "Skenario C", feeScenario: "fixed-6m" }), "outlets", "validation.required");
  await rejectsWith(strategy.addAssessmentScenario(await tenant1(), id, { name: "Skenario tenant", feeScenario: "fixed-6m", outlets: 1 }), "forbidden");

  // An estimate blocks in the same way; so does a value with no evidence named, and a value that is missing.
  const estimated = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE).map(({ valueKind, ...f }) => f), horizonMonths: 12 });
  assert.deepEqual((await strategy.getAssessment(m, estimated.id)).blockers, ["value_from_scenario"]);
  const bare = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: [...factors(...EXAMPLE, "reported", null).slice(0, 5), { axis: "y", criterion: "strategic_fit", value: null }], horizonMonths: 12 });
  assert.deepEqual((await strategy.getAssessment(m, bare.id)).blockers.sort(), ["evidence_missing", "evidence_not_reviewed"]);
  await rejectsWith(strategy.validateAssessment(m, bare.id, { reason: REASON }), "assessment_state");

  // The simulated input is replaced by a reported one with its evidence: the gate opens, for a Manager who did not write it.
  await strategy.updateAssessmentFactors(o, id, { factors: factors(...EXAMPLE) });
  view = await strategy.getAssessment(m, id);
  assert.deepEqual([view.blockers, view.can.validate, (await strategy.getAssessment(o, id)).can.validate], [[], true, false]);
  await rejectsWith(strategy.validateAssessment(o, id, { reason: REASON }), "forbidden");
  await fieldError(strategy.validateAssessment(m, id, { reason: "ok" }), "reason", "validation.publish_reason");
  await strategy.validateAssessment(m, id, { reason: REASON });
  view = await strategy.getAssessment(o, id);
  assert.deepEqual([view.stage, view.validatedBy, view.factors.every((f) => f.evidenceReviewed), view.can.validate], ["validated", m.name, true, false]);
  assert.deepEqual(await one("SELECT actor_role, reason FROM audit_event WHERE action = 'assessment.validate' AND outcome = 'success' AND object_id = $1", [id]), { actor_role: "manager", reason: REASON });
  await assert.rejects(strategy.validateAssessment(m, id, { reason: REASON }), (e) => e.code === "assessment_state" && e.message === "validated");
  // A scenario added afterwards is still only a scenario; changed evidence sends the assessment back to Preliminary.
  await strategy.addAssessmentScenario(o, id, { name: "Skenario D • 40 gerai", feeScenario: "fixed-6m", outlets: 40 });
  assert.equal((await strategy.getAssessment(o, id)).stage, "validated");
  await strategy.updateAssessmentFactors(o, id, { factors: factors([70, 65, 90], EXAMPLE[1]) });
  view = await strategy.getAssessment(o, id);
  assert.deepEqual([view.stage, view.validatedBy, view.validatedAt], ["preliminary", null, null]);

  // Nobody validates their own assessment, complete evidence or not.
  const own = await strategy.createAssessment(m, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 12 });
  assert.deepEqual([(await strategy.getAssessment(m, own.id)).blockers, (await strategy.getAssessment(m, own.id)).can.validate], [[], false]);
  await rejectsWith(strategy.validateAssessment(m, own.id, { reason: REASON }), "forbidden");
  assert.equal((await strategy.getAssessment(m, own.id)).stage, "preliminary");
});

test("AC-060: two projections on the same floor and period enter a scenario total once", async () => {
  const o = await officer();
  const { id } = await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 12 });
  // Unit C is the combination of cells A and B. A and C cannot both run: the fee is projected once, not twice.
  const pair = await strategy.addAssessmentScenario(o, id, { name: "A atau gabungan C", feeScenario: "fixed-6m", units: [UNIT.A, UNIT.C] });
  const trio = await strategy.addAssessmentScenario(o, id, { name: "A, B dan gabungan C", feeScenario: "fixed-6m", units: [UNIT.A, UNIT.B, UNIT.C] });
  const view = await strategy.getAssessment(o, id);
  const two = view.scenarios.find((s) => s.id === pair.id).output, three = view.scenarios.find((s) => s.id === trio.id).output;
  assert.deepEqual([two.counted, two.excluded.length, two.pertaminaContribution.unknown], [1, 1, 0]);
  near(two.pertaminaContribution.known, 6_000_000 * two.years, 1e-3, "one fee for one floor");
  assert.ok([UNIT.A, UNIT.C].includes(two.excluded[0].id) && [UNIT.A, UNIT.C].includes(two.excluded[0].because) && two.excluded[0].id !== two.excluded[0].because);
  // A and B are separate floors and both count; C overlaps both and stays out.
  assert.deepEqual([three.counted, three.excluded], [2, [{ id: UNIT.C, because: UNIT.A }]]);
  near(three.pertaminaContribution.known, 2 * 6_000_000 * three.years, 1e-3, "two fees for two floors");
  // Dealer rental income of the counted units is reported next to it, from the published tariffs, and kept apart.
  const rents = [await annualTariff(UNIT.A), await annualTariff(UNIT.B)];
  near(three.dealerRentalIncome.known, rents.filter((r) => r !== null).reduce((a, b) => a + b, 0) * three.years, 1e-3, "dealer rental income");
  assert.equal(three.dealerRentalIncome.unknown, rents.filter((r) => r === null).length);
  assert.deepEqual([view.stage, view.scenarios.every((s) => s.output.valueKind === "simulated")], ["preliminary", true]);
  await fieldError(strategy.addAssessmentScenario(o, id, { name: "Unit tak dikenal", feeScenario: "fixed-6m", units: ["00000000-0000-4000-8000-00000000ffff"] }), "units", "validation.invalid");
});

test("AC-058, AC-093: an inconsistent matrix is held for review and scores nothing; a new rubric version leaves earlier assessments on the version they used", async () => {
  const o = await officer(), m = await manager();
  const v1 = S.demoRubric;
  const before = await strategy.getAssessment(o, S.example);
  for (const actor of [o, await tenant1(), await admin()]) await rejectsWith(strategy.publishRubric(actor, { level: "partner", matrixX: strategy.DEMO_MATRIX, matrixY: strategy.DEMO_MATRIX, reason: REASON }), "forbidden");
  // Not a pairwise comparison matrix at all: refused.
  await fieldError(strategy.publishRubric(m, { level: "partner", matrixX: [[1, 2, 4], [1 / 2, 1, 2], [1 / 3, 1 / 2, 1]], matrixY: strategy.DEMO_MATRIX, reason: REASON }), "matrixX", "validation.matrix_reciprocal", "matrix_invalid");
  await fieldError(strategy.publishRubric(m, { level: "partner", matrixX: strategy.DEMO_MATRIX, matrixY: [[1, 2], [1 / 2, 1]], reason: REASON }), "matrixY", "validation.matrix_criteria", "matrix_invalid");
  await fieldError(strategy.publishRubric(m, { level: "partner", matrixX: strategy.DEMO_MATRIX, matrixY: strategy.DEMO_MATRIX, reason: "pendek" }), "reason", "validation.publish_reason");

  // A reciprocal but circular matrix: A beats B, B beats C, C beats A. Its consistency ratio is far above the limit.
  const circular = [[1, 9, 1 / 9], [1 / 9, 1, 9], [9, 1 / 9, 1]];
  const held = await strategy.publishRubric(m, { level: "partner", matrixX: circular, matrixY: strategy.DEMO_MATRIX, reason: "Uji integrasi: matriks tidak konsisten untuk ditinjau." });
  assert.deepEqual([held.status, held.versionNo, held.crX >= held.crLimit, held.crY < held.crLimit], ["held", v1.versionNo + 1, true, true]);
  assert.deepEqual((await strategy.listRubrics(m)).rubrics.filter((r) => r.level === "partner").map((r) => [r.versionNo, r.status]), [[v1.versionNo + 1, "held"], [v1.versionNo, "active"]]);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'rubric.hold' AND object_id = $1", [held.id]), 1);
  // A held version scores nothing; the version in force keeps working.
  await assert.rejects(strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", rubric: held.id, factors: factors(...EXAMPLE), horizonMonths: 12 }), (e) => e.code === "rubric_held" && e.message === "held");
  const stillV1 = await strategy.getAssessment(o, (await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 12 })).id);
  assert.equal(stillV1.rubric.id, v1.id);

  // A consistent matrix with another threshold becomes the version in force; version one is retired, not rewritten.
  const matrix = [[1, 3, 5], [1 / 3, 1, 2], [1 / 5, 1 / 2, 1]];
  const v3 = await strategy.publishRubric(m, { level: "partner", matrixX: matrix, matrixY: matrix, threshold: 75, reason: REASON, label: "approved" });
  assert.deepEqual([v3.status, v3.versionNo, v3.label, v3.threshold, v3.reason, v3.criteriaX, v3.crX > 0 && v3.crX < 0.1], ["active", v1.versionNo + 2, "approved", 75, REASON, v1.criteriaX, true]);
  v3.weightsX.forEach((w, i) => near(w, weightsOf(matrix)[i], 1e-12, "weight from the matrix"));
  near(v3.weightsX.reduce((a, b) => a + b, 0), 1, 1e-12, "weights add up to one");
  const all = (await strategy.listRubrics(m)).rubrics.filter((r) => r.level === "partner");
  assert.deepEqual(all.map((r) => [r.versionNo, r.status]), [[v1.versionNo + 2, "active"], [v1.versionNo + 1, "held"], [v1.versionNo, "retired"]]);
  const retired = all.find((r) => r.id === v1.id);
  assert.deepEqual([retired.matrixX, retired.weightsX, retired.threshold, retired.reason], [v1.matrixX, v1.weightsX, v1.threshold, v1.reason]);

  // The earlier assessment opens exactly as it was scored, and says which version scored it.
  const opened = await strategy.getAssessment(o, S.example);
  assert.deepEqual([opened.rubric.id, opened.rubric.versionNo, opened.rubric.status, opened.rubric.threshold], [v1.id, v1.versionNo, "retired", 70]);
  assert.deepEqual([opened.x, opened.y, opened.quadrant, opened.sensitivity, opened.factors.map((f) => f.weight)], [before.x, before.y, before.quadrant, before.sensitivity, before.factors.map((f) => f.weight)]);
  // Recomputing it keeps its own version: the rubric is not swapped under an existing assessment.
  await strategy.updateAssessmentFactors(o, S.example, { factors: factors(...EXAMPLE) });
  const recomputed = await strategy.getAssessment(o, S.example);
  assert.deepEqual([recomputed.rubric.versionNo, recomputed.x.score, recomputed.y.score], [v1.versionNo, before.x.score, before.y.score]);
  // A new assessment is scored with the new version.
  const fresh = await strategy.getAssessment(o, (await strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", factors: factors(...EXAMPLE), horizonMonths: 12 })).id);
  assert.deepEqual([fresh.rubric.id, fresh.rubric.label, fresh.rubric.threshold], [v3.id, "approved", 75]);
  near(fresh.x.score, dot(weightsOf(matrix), EXAMPLE[0]), 1e-9, "X under the new weights");
  near(fresh.y.score, dot(weightsOf(matrix), EXAMPLE[1]), 1e-9, "Y under the new weights");
  assert.equal(fresh.quadrant, fresh.x.score >= 75 ? (fresh.y.score >= 75 ? "prioritize" : "resolve_barriers") : fresh.y.score >= 75 ? "review_strategic_value" : "defer");
  await assert.rejects(strategy.createAssessment(o, { target: S.prospectBrand, level: "partner", rubric: v1.id, factors: factors(...EXAMPLE), horizonMonths: 12 }), (e) => e.code === "rubric_held" && e.message === "retired");
});

// ------------------------------------------------------------------ Expansion planning

test("AC-061: the plans of two brands are separate; a location moves from the shortlist into one plan and changes nothing in the other", async () => {
  const t1 = await tenant1(), t2 = await tenant2(), o = await officer(), m = await manager();
  // The organisation has more than one brand: the plan must say whose it is.
  await fieldError(strategy.createPlan(t1, { name: "Ekspansi tanpa brand", region: "Kota Simulasi" }), "brand", "validation.required");
  await fieldError(strategy.createPlan(t1, { brand: BRAND.uji, name: "Periode terbalik", region: "Kota Simulasi", periodFrom: "2027-06-01", periodTo: "2027-01-01" }), "periodTo", "validation.requirement_range");
  // An Officer is no longer on this list: since M4 an Officer may prepare NFR's own working plan for a partner
  // with an account (migration 0017). That plan is separate from the tenant's and is checked at the end of this test.
  for (const actor of [t2, m, await dealer1(), await admin()]) await rejectsWith(strategy.createPlan(actor, { brand: BRAND.uji, name: "Rencana selundupan", region: "Kota Simulasi" }), "forbidden");
  const planA = (await strategy.createPlan(t1, { brand: BRAND.uji, name: "Ekspansi Brand Uji 2027", region: "Kota Simulasi" })).id;
  const planB = (await strategy.createPlan(t1, { brand: BRAND.express, name: "Ekspansi Brand Uji Express 2027", region: "Kota Simulasi" })).id;
  S.planA = planA;
  const emptyB = await strategy.getPlan(t1, planB);
  assert.deepEqual([emptyB.plan.brand.id, emptyB.items, emptyB.totals.counted, emptyB.feeSimulations, emptyB.can.manage], [BRAND.express, [], [], null, true]);

  // From the shortlist into the plan of Brand Uji, with the format it is planned for.
  await inventory.addToShortlist(t1, await publicKey(S.unit.cheap));
  const added = await strategy.addPlanItems(t1, planA, { units: [{ unit: await publicKey(S.unit.cheap), format: S.own.formatId }, { unit: S.unit.dear, format: S.own.formatId }] });
  assert.equal(added.added, 2);
  assert.deepEqual([S.unit.cheap, S.unit.dear].map((id) => itemOf(added.plan, id)).map((i) => [i.origin, i.format.id, i.annualRent, i.rentFinal, i.result]), [["shortlist", S.own.formatId, 30_000_000, true, null], ["manual", S.own.formatId, 80_000_000, true, null]]);
  assert.equal(added.plan.items.length, 2);
  assert.deepEqual([added.plan.totals.annualRent, added.plan.totals.stations, added.plan.totals.cities, added.plan.conflicts], [{ known: 110_000_000, unknown: 0 }, 1, 1, []]);
  // The same candidate again adds nothing.
  assert.equal((await strategy.addPlanItems(t1, planA, { units: [{ unit: S.unit.cheap, format: S.own.formatId }] })).added, 0);
  // The plan of the other brand is exactly as it was.
  const afterB = await strategy.getPlan(t1, planB);
  assert.deepEqual([afterB.items, afterB.plan.version, await n("SELECT count(*) AS n FROM plan_item WHERE plan_id = $1", [planB])], [[], emptyB.plan.version, 0]);
  // A plan is a list of candidates: nothing is reserved, allocated or opened by adding to it.
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = ANY($1::uuid[])", [[S.unit.cheap, S.unit.dear]]), 0);

  // A format of another brand does not belong in this plan; neither does a matching result of another brand.
  await fieldError(strategy.addPlanItems(t1, planA, { units: [{ unit: S.unit.cheap, format: S.other.formatId }] }), "units", "validation.plan_format");
  await fieldError(strategy.addPlanItems(t1, planA, { units: [{ unit: "unit-yang-tidak-ada", format: S.own.formatId }] }), "units", "validation.plan_unit");
  await fieldError(strategy.addPlanItems(t1, planA, {}), "results", "validation.required");
  const three = [S.unit.cheap, S.unit.dear, S.unit.noTariff];
  const otherRun = await intelligence.runMatching(t1, { brief: S.other.briefId, mode: "official", units: three });
  const otherResults = (await intelligence.listRunResults(t1, otherRun.runId, { limit: 100 })).items;
  const foreign = otherResults.find((r) => r.unit.uuid === S.unit.noTariff);
  await fieldError(strategy.addPlanItems(t1, planA, { results: [foreign.id] }), "results", "validation.plan_result");
  assert.equal((await strategy.getPlan(t1, planA)).items.length, 2);
  // In the plan of its own brand the result is welcome and keeps its origin.
  const intoB = await strategy.addPlanItems(t1, planB, { results: [foreign.id] });
  assert.equal(intoB.added, 1);
  const fromResult = itemOf(intoB.plan, S.unit.noTariff);
  assert.deepEqual([fromResult.origin, fromResult.format.id, fromResult.result.id, fromResult.result.runId, fromResult.result.eligibility, fromResult.result.stale, fromResult.annualRent], ["matching", S.other.formatId, foreign.id, otherRun.runId, foreign.eligibility, false, null]);
  // A tariff that is not on record is unknown in the totals, never zero.
  assert.deepEqual(intoB.plan.totals.annualRent, { known: 0, unknown: 1 });
  assert.equal((await strategy.getPlan(t1, planA)).items.length, 2, "and again the other plan did not move");
  // A result from NFR's own exploration is not the tenant's to plan with.
  const nfrRun = await intelligence.runMatching(o, { brief: S.other.briefId, mode: "official", units: three });
  const nfrResult = (await intelligence.listRunResults(o, nfrRun.runId, { limit: 100 })).items[0];
  await fieldError(strategy.addPlanItems(t1, planB, { results: [nfrResult.id] }), "results", "validation.plan_result");

  // Readers: the tenant's own organisation. Another tenant and NFR are told the plan does not exist.
  assert.deepEqual((await strategy.listPlans(t1)).map((p) => p.id).sort(), [planA, planB].sort());
  assert.ok(!(await strategy.listPlans(t2)).some((p) => [planA, planB].includes(p.id)));
  for (const actor of [t2, o, m, await dealer1()]) await rejectsWith(strategy.getPlan(actor, planA), "not_found");
  for (const actor of [o, m]) assert.ok(!(await strategy.listPlans(actor)).some((p) => [planA, planB].includes(p.id)), "a registered tenant's plan is not on NFR's list");
  for (const actor of [t2, o, m]) await rejectsWith(strategy.addPlanItems(actor, planA, { units: [{ unit: S.unit.noTariff, format: S.own.formatId }] }), "forbidden");
  await rejectsWith(strategy.removePlanItem(t2, itemOf(added.plan, S.unit.cheap).id), "not_found");
  for (const actor of [await dealer1(), await admin()]) await rejectsWith(strategy.listPlans(actor), "forbidden");
  assert.equal((await strategy.getPlan(t1, planA)).items.length, 2);

  // For a prospect nobody has signed in for, the Officer keeps the plan; NFR reads it, with the fee as a labelled simulation.
  const kept = (await strategy.createPlan(o, { brand: S.prospectBrand, name: "Rencana prospek 2027", region: "Jakarta" })).id;
  await fieldError(strategy.addPlanItems(o, kept, { units: [{ unit: S.unit.cheap, format: S.prospectFormat }] }), "units", "validation.plan_unit");
  const real = (await inventory.loadCatalog(db)).lahan.find((l) => !l.simulasi && l.label === "available" && l.tarif?.annualAmount);
  assert.ok(real, "the snapshot offers real units");
  const keptPlan = (await strategy.addPlanItems(o, kept, { units: [{ unit: real.id, format: S.prospectFormat }] })).plan;
  assert.deepEqual([keptPlan.items.length, keptPlan.items[0].unit.synthetic, keptPlan.can.manage, (await strategy.getPlan(m, kept)).can.manage], [1, false, true, false]);
  const [simulation] = keptPlan.feeSimulations;
  assert.deepEqual([simulation.scenario, simulation.counted.length, simulation.parametersLabel, simulation.pertaminaContribution.unknown], ["fixed-6m", 1, "demo", 0]);
  near(simulation.pertaminaContribution.known, 6_000_000 * yearsOf({ from: keptPlan.plan.from, to: keptPlan.plan.to }), 1e-3, "simulated fee of one unit");
  near(simulation.dealerRentalIncome.known, real.tarif.annualAmount * yearsOf({ from: keptPlan.plan.from, to: keptPlan.plan.to }), 1e-3, "dealer rental income, kept apart");
  assert.ok((await strategy.listPlans(o)).some((p) => p.id === kept));
  await rejectsWith(strategy.getPlan(t1, kept), "not_found");
  await rejectsWith(strategy.addPlanItems(m, kept, { units: [{ unit: real.id, format: S.prospectFormat }] }), "forbidden");

  // NFR's working plan for a partner that has an account (M4 demonstration step 7). It is NFR's document:
  // the tenant neither lists nor opens it, cannot change it, and its own plans stay closed to NFR.
  const working = (await strategy.createPlan(o, { brand: BRAND.express, name: "Rencana kerja NFR 2027", region: "Jakarta Selatan" })).id;
  const [stored] = await db.query("SELECT kept_by, organization_id FROM plan WHERE id = $1", [working]);
  assert.deepEqual([stored.kept_by, stored.organization_id], ["nfr", t1.organizationId]);
  // It takes results of NFR's own run, never those of the tenant's run.
  await fieldError(strategy.addPlanItems(o, working, { results: [foreign.id] }), "results", "validation.plan_result");
  const workingPlan = (await strategy.addPlanItems(o, working, { results: [nfrResult.id] })).plan;
  assert.deepEqual([workingPlan.items.length, workingPlan.can.manage, (await strategy.getPlan(m, working)).can.manage, Array.isArray(workingPlan.feeSimulations)], [1, true, false, true]);
  assert.ok((await strategy.listPlans(o)).some((p) => p.id === working) && (await strategy.listPlans(m)).some((p) => p.id === working));
  assert.ok(!(await strategy.listPlans(t1)).some((p) => p.id === working), "NFR's working plan is not on the tenant's list");
  await rejectsWith(strategy.getPlan(t1, working), "not_found");
  await rejectsWith(strategy.addPlanItems(t1, working, { units: [{ unit: S.unit.cheap, format: S.other.formatId }] }), "not_found");
  await rejectsWith(strategy.removePlanItem(t1, workingPlan.items[0].id), "not_found");
  await rejectsWith(strategy.createPlan(m, { brand: BRAND.express, name: "Rencana manajer", region: "Jakarta" }), "forbidden");
  // The tenant's own plans did not move and stay closed to NFR.
  assert.deepEqual((await strategy.listPlans(t1)).map((p) => p.id).sort(), [planA, planB].sort());
  for (const actor of [o, m]) await rejectsWith(strategy.getPlan(actor, planB), "not_found");
  assert.deepEqual((await db.query("SELECT kept_by FROM plan WHERE id = ANY($1::uuid[]) ORDER BY kept_by", [[planA, planB, kept]])).map((r) => r.kept_by), ["nfr", "tenant", "tenant"]);
});

test("AC-062: candidates that share floor are marked as exclusive and the totals count only what can run together", async () => {
  const t1 = await tenant1();
  const plan = (await strategy.createPlan(t1, { brand: BRAND.uji, name: "Ekspansi unit gabungan", region: "Kota Simulasi" })).id;
  // Unit A is a part of unit C (cells A and B): a parent and its child for the same period.
  let view = (await strategy.addPlanItems(t1, plan, { units: [{ unit: UNIT.A, format: S.own.formatId }, { unit: UNIT.C, format: S.own.formatId }] })).plan;
  const a = itemOf(view, UNIT.A), c = itemOf(view, UNIT.C);
  assert.ok(a.cells.length === 1 && c.cells.includes(a.cells[0]));
  assert.deepEqual(view.conflicts, [{ a: [a.id, c.id].sort()[0], b: [a.id, c.id].sort()[1], reason: "shared_cell", kind: "exclusive" }]);
  assert.deepEqual(view.alternatives.map((x) => [x.station, [...x.items].sort()]), [[S.s1.id, [a.id, c.id].sort()]]);
  // One of the two is counted. The other is listed with the candidate that excludes it; its rent is not in the total.
  assert.equal(view.totals.counted.length, 1);
  const counted = view.items.find((i) => i.id === view.totals.counted[0]), left = view.items.find((i) => i.id !== counted.id);
  assert.deepEqual(view.totals.excluded, [{ id: left.id, because: counted.id }]);
  assert.deepEqual(view.totals.annualRent, counted.annualRent === null ? { known: 0, unknown: 1 } : { known: counted.annualRent, unknown: 0 });
  assert.equal(view.totals.stations, 1);

  // The planner prefers the combined unit and says why: the choice is counted first and the reason is kept.
  await fieldError(strategy.selectPlanItem(t1, c.id, { selected: true }), "reason", "validation.reason");
  await strategy.selectPlanItem(t1, c.id, { selected: true, reason: "Uji: gabungan lebih sesuai untuk konsep gerai." });
  view = await strategy.getPlan(t1, plan);
  assert.deepEqual([view.totals.counted, view.totals.excluded, itemOf(view, UNIT.C).selected, itemOf(view, UNIT.C).selectionReason], [[c.id], [{ id: a.id, because: c.id }], true, "Uji: gabungan lebih sesuai untuk konsep gerai."]);
  assert.deepEqual(view.totals.annualRent, c.annualRent === null ? { known: 0, unknown: 1 } : { known: c.annualRent, unknown: 0 });
  assert.equal(view.conflicts.length, 1, "the marker stays whatever is chosen");
  await rejectsWith(strategy.selectPlanItem(await tenant2(), c.id, { selected: false }), "not_found");

  // Two formats planned on one unit target the same unit: counted once as well.
  view = (await strategy.addPlanItems(t1, plan, { units: [{ unit: S.unit.cheap, format: S.own.formatId }, { unit: S.unit.cheap, format: FORMAT.cafe }] })).plan;
  const twins = view.items.filter((i) => i.unit.uuid === S.unit.cheap).map((i) => i.id).sort();
  assert.deepEqual(view.conflicts.find((x) => x.reason === "same_unit"), { a: twins[0], b: twins[1], reason: "same_unit", kind: "exclusive" });
  assert.deepEqual([view.items.length, view.totals.counted.length, view.totals.excluded.length], [4, 2, 2]);
  assert.deepEqual(view.totals.annualRent, { known: (c.annualRent ?? 0) + 30_000_000, unknown: c.annualRent === null ? 1 : 0 });

  // Market overlap between two candidate stations is an indication next to the exclusions, not an exclusion.
  view = (await strategy.addPlanItems(t1, plan, { units: [{ unit: UNIT.X, format: S.own.formatId }] })).plan;
  const points = await db.query("SELECT id, latitude::float8 AS lat, longitude::float8 AS lng FROM station WHERE id = ANY($1::uuid[]) ORDER BY id", [[S.s1.id, S.s2.id]]);
  assert.equal(view.overlaps.length, 1);
  assert.deepEqual([view.overlaps[0].a, view.overlaps[0].b].sort(), [S.s1.id, S.s2.id].sort());
  near(view.overlaps[0].distanceM, intelligence.distanceMeters(points[0].lat, points[0].lng, points[1].lat, points[1].lng), 1e-6, "distance between the stations");
  assert.ok(view.overlaps[0].share > 0 && view.overlaps[0].share < 1 && view.radius === 1000);
  assert.deepEqual([view.totals.counted.length, view.totals.stations, view.conflicts.length], [3, 2, 2]);

  // Taking the combined unit out frees its part.
  await strategy.removePlanItem(t1, c.id);
  view = await strategy.getPlan(t1, plan);
  assert.deepEqual([view.items.some((i) => i.id === c.id), view.conflicts.map((x) => x.reason), view.totals.counted.includes(a.id)], [false, ["same_unit"], true]);
  await assert.rejects(strategy.selectPlanItem(t1, c.id, { selected: false }), (e) => e.code === "plan_state" && e.message === "removed");
});

test("AC-063: scenarios show which candidates enter and leave when the rent ceiling changes, and one of them is chosen as the version to go forward with", async () => {
  const t1 = await tenant1(), t2 = await tenant2();
  const plan = (await strategy.createPlan(t1, { brand: BRAND.uji, name: "Ekspansi dengan plafon", region: "Kota Simulasi" })).id;
  const view = (await strategy.addPlanItems(t1, plan, { units: [S.unit.cheap, S.unit.dear, S.unit.noTariff].map((unit) => ({ unit, format: S.own.formatId })) })).plan;
  const [cheap, dear, unknown] = [S.unit.cheap, S.unit.dear, S.unit.noTariff].map((id) => itemOf(view, id).id);
  assert.deepEqual([view.scenarios, view.diff, view.totals.annualRent], [[], null, { known: 110_000_000, unknown: 1 }]);

  // Base: at most Rp50 juta per location and year.
  const base = await strategy.savePlanScenario(t1, plan, { name: "Dasar • plafon 50 juta", maxAnnualRent: 50_000_000 });
  let now = await strategy.getPlan(t1, plan);
  assert.deepEqual([now.scenarios.length, now.diff], [1, null]);
  assert.deepEqual([now.scenarios[0].assumptions, now.scenarios[0].members, now.scenarios[0].totals.annualRent, now.scenarios[0].selected], [{ maxAnnualRent: 50_000_000, cities: null }, [cheap], { known: 30_000_000, unknown: 0 }, false]);
  // A candidate without a tariff cannot be tested against a ceiling: left out and listed, not counted as costing nothing.
  assert.deepEqual(now.scenarios[0].unknownRent, [unknown]);

  // Revised: the ceiling goes up to Rp90 juta. One candidate enters, none leaves.
  const revised = await strategy.savePlanScenario(t1, plan, { name: "Revisi • plafon 90 juta", maxAnnualRent: "90000000" });
  now = await strategy.getPlan(t1, plan);
  assert.deepEqual(now.diff, { entered: [dear], left: [], kept: [cheap], base: base.id, revised: revised.id });
  const second = now.scenarios.find((s) => s.id === revised.id);
  assert.deepEqual([second.members, second.totals.annualRent, second.totals.counted, second.unknownRent], [[cheap, dear].sort(), { known: 110_000_000, unknown: 0 }, [cheap, dear].sort(), [unknown]]);
  // Earlier scenarios are kept as they were saved.
  assert.deepEqual(now.scenarios.find((s) => s.id === base.id).members, [cheap]);

  // The planner chooses the revised version.
  await rejectsWith(strategy.selectPlanScenario(t1, S.planA, revised.id), "not_found");
  await strategy.selectPlanScenario(t1, plan, revised.id);
  now = await strategy.getPlan(t1, plan);
  assert.deepEqual(now.scenarios.map((s) => [s.id, s.selected]), [[base.id, false], [revised.id, true]]);
  assert.equal((await one("SELECT selected_scenario_id FROM plan WHERE id = $1", [plan])).selected_scenario_id, revised.id);

  // A stricter ceiling afterwards: the difference is read against the scenario before it.
  const strict = await strategy.savePlanScenario(t1, plan, { name: "Hemat • plafon 40 juta", maxAnnualRent: 40_000_000 });
  now = await strategy.getPlan(t1, plan);
  assert.deepEqual(now.diff, { entered: [], left: [dear], kept: [cheap], base: revised.id, revised: strict.id });
  assert.deepEqual(now.scenarios.filter((s) => s.selected).map((s) => s.id), [revised.id], "saving another scenario does not change the chosen one");
  // Without a ceiling every candidate is a member and the unknown tariff stays unknown in the total.
  const open = await strategy.savePlanScenario(t1, plan, { name: "Tanpa plafon" });
  const last = (await strategy.getPlan(t1, plan)).scenarios.find((s) => s.id === open.id);
  assert.deepEqual([last.members, last.unknownRent, last.totals.annualRent, last.assumptions], [[cheap, dear, unknown].sort(), [], { known: 110_000_000, unknown: 1 }, { maxAnnualRent: null, cities: null }]);
  await fieldError(strategy.savePlanScenario(t1, plan, { name: "Plafon nol", maxAnnualRent: 0 }), "maxAnnualRent", "validation.requirement_value");

  // The ceiling is the tenant's own figure: not in the audit trail, and the plan is closed to everyone else.
  const audit = await db.query("SELECT metadata FROM audit_event WHERE action = 'plan.save_scenario' AND object_id = $1", [plan]);
  assert.equal(audit.length, 4);
  assert.ok(audit.every((e) => Object.keys(e.metadata).sort().join() === "members,scenarioId") && !JSON.stringify(audit).includes("0000000"));
  await rejectsWith(strategy.savePlanScenario(t2, plan, { name: "Skenario selundupan", maxAnnualRent: 1 }), "forbidden");
  await rejectsWith(strategy.selectPlanScenario(t2, plan, base.id), "forbidden");
  for (const actor of [t2, await officer(), await manager()]) await rejectsWith(strategy.getPlan(actor, plan), "not_found");
  assert.equal(await n("SELECT count(*) AS n FROM plan_scenario WHERE plan_id = $1", [plan]), 4);
});
