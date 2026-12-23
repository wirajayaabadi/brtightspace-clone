// OPT-02: an opportunity is assessed at the Commercial Opportunity level. The dealer's rent and the
// Group's simulated contribution are separate lines, the facts of the moment are kept with each
// assessment, and assessing again adds a version instead of rewriting one.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import * as strategy from "../../src/modules/strategy/index.ts";
import { actorOf, closePool, db, rejectsWith, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const admin = () => actorOf("admin.uji@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const M = 1_000_000;
const S = { unit: {} };
const f = (axis, criterion, value, valueKind = "estimated", evidence = null) => ({ axis, criterion, value, valueKind, evidence });
const FACTORS = [f("x", "economic_contribution", 80, "simulated"), f("x", "strategic_value", 70), f("x", "rental_condition", 60), f("y", "partnership_viability", 90), f("y", "unit_readiness", 80), f("y", "risk_control", 60)];

before(async () => {
  const s1 = await station("S1");
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
  const d1 = await dealer1(), t1 = await tenant1(), o = await officer();
  for (const [key, code, amount] of [["cheap", "OPT-MURAH", 30 * M], ["dear", "OPT-MAHAL", 48 * M], ["none", "OPT-TANPA-TARIF", null]]) {
    const { unitId } = await inventory.createUnit(d1, s1.id, { spaceCode: code, label: `Unit uji ${code}`, sizeM2: 12, electricityW: 2200, position: "inside" });
    await inventory.publishTariff(d1, unitId, amount === null ? { mode: "on_request", amount: null, period: null } : { mode: "fixed", amount, period: "year" });
    await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M4: tersedia" });
    S.unit[key] = unitId;
  }
  inventory.touchCatalog();
  const format = await partner.createFormat(t1, BRAND.uji, { name: "Kios Optimasi Uji" });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Optimasi (uji M4)", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, draft.id);
  await intelligence.runMatching(o, { brief: draft.id, mode: "official", units: Object.values(S.unit) });
  S.opp = (await pipeline.promote(o, { brief: draft.id, units: Object.values(S.unit), start: "2027-06-01", end: "2030-06-01", owner: o.accountId, action: "Nilai peluang pada tingkat Commercial Opportunity" })).id;
});

test("AC-055: two locations of one format show the dealer's rent apart from the Group's estimated contribution", async () => {
  const o = await officer();
  const e = await pipeline.opportunityEconomics(o, S.opp);
  assert.deepEqual([e.valueKind, e.period.years, e.feeScenario.key, e.feeScenario.basis], ["simulated", 3, "fixed-6m", "fixed_per_unit_year"]);
  const unit = Object.fromEntries(e.units.map((u) => [u.unitCode, u]));
  // The same fee, different rent: the two lines do not move together and are never one number.
  assert.deepEqual([unit["OPT-MURAH"].annualRent, unit["OPT-MURAH"].dealerRentalIncome, unit["OPT-MURAH"].pertaminaContribution, unit["OPT-MURAH"].rentKind], [30 * M, 90 * M, 18 * M, "final"]);
  assert.deepEqual([unit["OPT-MAHAL"].annualRent, unit["OPT-MAHAL"].dealerRentalIncome, unit["OPT-MAHAL"].pertaminaContribution], [48 * M, 144 * M, 18 * M]);
  // No published amount: the dealer's line is unknown, not zero, and the total says how many are missing.
  assert.deepEqual([unit["OPT-TANPA-TARIF"].annualRent, unit["OPT-TANPA-TARIF"].dealerRentalIncome, unit["OPT-TANPA-TARIF"].rentKind, unit["OPT-TANPA-TARIF"].pertaminaContribution], [null, null, "unknown", 18 * M]);
  assert.deepEqual([e.dealerRentalIncome, e.pertaminaContribution], [{ known: 234 * M, unknown: 1 }, { known: 54 * M, unknown: 0 }]);
  assert.ok(!("total" in e) && !Object.keys(e).some((k) => /combined|sum/i.test(k)));
  // Internal to NFR: the tenant and the dealer of the case, and the administrator, do not get it.
  await rejectsWith(pipeline.opportunityEconomics(await tenant1(), S.opp), "forbidden");
  await rejectsWith(pipeline.opportunityEconomics(await dealer1(), S.opp), "forbidden");
  await rejectsWith(pipeline.opportunityEconomics(await admin(), S.opp), "not_found");
  await assert.rejects(pipeline.opportunityEconomics(o, S.opp, "tidak-ada"), (err) => err.code === "invalid_input" && err.fieldErrors.feeScenario === "validation.invalid");
});

test("OPT-02: an assessment of an opportunity keeps the facts it was made on, and a new one leaves the old one as it was", async () => {
  const o = await officer(), m = await manager();
  // The opportunity level goes through the pipeline; the bare call is refused, and an opportunity is no target of the offer level.
  await assert.rejects(strategy.createAssessment(o, { target: S.opp, level: "opportunity", factors: FACTORS, horizonMonths: 36 }), (e) => e.code === "invalid_input" && e.fieldErrors.target === "validation.target");
  await assert.rejects(strategy.createAssessment(o, { target: S.opp, level: "offer", factors: [], horizonMonths: 36 }), (e) => e.code === "invalid_input" && e.fieldErrors.target === "validation.target");
  await rejectsWith(pipeline.assessOpportunity(await tenant1(), S.opp, { factors: FACTORS }), "forbidden");
  await rejectsWith(pipeline.assessOpportunity(await dealer1(), S.opp, { factors: FACTORS }), "forbidden");

  const first = await pipeline.assessOpportunity(o, S.opp, { factors: FACTORS, note: "Penilaian awal sebelum proposal" });
  const view = await strategy.getAssessment(o, first.id);
  // X = 0.5714*80 + 0.2857*70 + 0.1429*60 = 74.29; Y = 0.5714*90 + 0.2857*80 + 0.1429*60 = 82.86; both above 70.
  assert.deepEqual([view.level, view.stage, view.quadrant, Math.round(view.x.score * 100) / 100, Math.round(view.y.score * 100) / 100, view.horizonMonths], ["opportunity", "preliminary", "prioritize", 74.29, 82.86, 36]);
  assert.deepEqual([view.target.opportunityId, view.target.brandName, view.rubric.label], [S.opp, "Brand Uji", "demo"]);
  assert.deepEqual([view.context.valueKind, view.context.units.length, view.context.dealerRentalIncome, view.context.pertaminaContribution, view.context.rubricVersion], ["simulated", 3, { known: 234 * M, unknown: 1 }, { known: 54 * M, unknown: 0 }, view.rubric.versionNo]);
  // A simulated factor cannot be validated, whoever asks.
  assert.ok(view.blockers.length > 0 && view.can.validate === false);
  await rejectsWith(strategy.validateAssessment(m, first.id, { reason: "Mencoba memvalidasi angka simulasi" }), "assessment_state");
  // An opportunity assessment is not rewritten.
  await assert.rejects(strategy.updateAssessmentFactors(o, first.id, { factors: FACTORS }), (e) => e.code === "assessment_state" && e.message === "new_version_required");
  // The quadrant view of partners is not mixed with opportunities.
  assert.ok(!(await strategy.listAssessments(o)).some((a) => a.id === first.id));

  // The world moves: the dealer raises a tariff, a Manager publishes a new rubric, the unit without a tariff is declined.
  await inventory.publishTariff(await dealer1(), S.unit.cheap, { mode: "fixed", amount: 36 * M, period: "year" });
  await pipeline.decideUnit(await dealer1(), S.opp, S.unit.none, { decision: "decline", reason: "Unit dipakai sendiri oleh dealer" });
  await strategy.publishRubric(m, { level: "opportunity", matrixX: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], matrixY: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], reason: "Uji M4: bobot rata untuk tingkat peluang, versi kedua." });
  const second = await pipeline.assessOpportunity(m, S.opp, { factors: FACTORS.map((x) => (x.criterion === "risk_control" ? { ...x, value: 40 } : x)), note: "Penilaian ulang setelah tarif berubah" });
  const history = await pipeline.opportunityAssessments(o, S.opp);
  assert.deepEqual(history.map((h) => [h.id, h.rubricVersion, h.note, h.createdByName]), [[second.id, 2, "Penilaian ulang setelah tarif berubah", m.name], [first.id, 1, "Penilaian awal sebelum proposal", o.name]]);
  // The new version reads today's facts; the old one still says what was true then.
  assert.deepEqual([history[0].context.dealerRentalIncome, history[0].context.units.find((u) => u.unitCode === "OPT-MURAH").annualRent], [{ known: 252 * M, unknown: 0 }, 36 * M]);
  assert.deepEqual([history[1].context.dealerRentalIncome, history[1].context.units.find((u) => u.unitCode === "OPT-MURAH").annualRent], [{ known: 234 * M, unknown: 1 }, 30 * M]);
  const kept = await strategy.getAssessment(o, first.id);
  assert.deepEqual([kept.rubric.versionNo, kept.rubric.status, Math.round(kept.x.score * 100) / 100, kept.quadrant], [1, "retired", 74.29, "prioritize"]);
  const again = await strategy.getAssessment(o, second.id);
  assert.deepEqual([Math.round(again.x.score * 100) / 100, Math.round(again.y.score * 100) / 100], [70, 70]);

  // The case records, for NFR only, that it was assessed. The assessment changes no status.
  const events = await db.query("SELECT audience, payload->>'assessment' AS assessment FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'assessment_recorded' ORDER BY at", [S.opp]);
  assert.deepEqual(events.map((e) => [e.audience, e.assessment]), [["internal", first.id], ["internal", second.id]]);
  assert.equal((await one("SELECT status FROM opportunity WHERE id = $1", [S.opp])).status, "qualified");
  assert.ok(!(await pipeline.getOpportunity(await tenant1(), S.opp)).timeline.some((e) => e.kind === "assessment_recorded"));
  await rejectsWith(pipeline.opportunityAssessments(await tenant1(), S.opp), "forbidden");
  await rejectsWith(strategy.getAssessment(await tenant1(), first.id), "forbidden");
});
