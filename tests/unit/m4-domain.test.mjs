// M4 pure rules: opportunity lifecycle, duplicate key, promotion holds, and the financial engine
// checked against the worked example of Paket 2 section 11. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import * as finance from "../../src/modules/pipeline/domain/finance.ts";
import * as lifecycle from "../../src/modules/pipeline/domain/lifecycle.ts";
import { dictionaries } from "../../src/shared/i18n/index.ts";

const near = (actual, expected, tolerance, message) => assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= tolerance, `${message ?? "value"}: ${actual} is not within ${tolerance} of ${expected}`);
const M = 1_000_000;
/** Paket 2 section 11: 100 transactions a day at Rp20.000 on 300 days, variable cost 55%, opex 159, rent 60, fee 6, investment 100, three years at 10% (juta rupiah). */
const ORACLE = { initialInvestment: 100 * M, dailyTransactions: 100, averageTransactionValue: 20_000, operatingDays: 300, cogsRate: 55, operatingExpenses: 159 * M, rent: 60 * M, managementFee: 6 * M, horizonYears: 3, discountRate: 10 };

test("lifecycle: only real transitions can be recorded by hand", () => {
  const t = lifecycle.manualTransition;
  assert.deepEqual(t("qualified", "proposed", "nfr"), { allowed: false, problem: "needs_sent_proposal" });
  assert.deepEqual(t("qualified", "negotiating", "nfr"), { allowed: false, problem: "needs_sent_proposal" });
  assert.equal(t("proposed", "negotiating", "nfr").allowed, true);
  assert.equal(t("proposed", "negotiating", "tenant_pic").allowed, true);
  assert.deepEqual(t("proposed", "negotiating", "dealer"), { allowed: false, problem: "not_a_party_to_decide" });
  assert.deepEqual(t("proposed", "negotiating", "tenant_member"), { allowed: false, problem: "not_a_party_to_decide" });
  for (const [to, problem] of [["selected", "needs_agreed_offer"], ["reserved", "needs_reservation"], ["won", "needs_signed_contract"]]) {
    assert.deepEqual(t("negotiating", to, "nfr"), { allowed: false, problem });
  }
  // Since M5 no state is "not available yet": the three above are refused because they are never set by hand.
  assert.deepEqual(lifecycle.NOT_YET_AVAILABLE, []);
  assert.deepEqual(t("negotiating", "qualified", "nfr"), { allowed: false, problem: "no_way_back" });
  assert.deepEqual(t("lost", "cancelled", "nfr"), { allowed: false, problem: "closed" });
  assert.deepEqual(t("qualified", "qualified", "nfr"), { allowed: false, problem: "same_state" });
  assert.deepEqual(t("qualified", "menang", "nfr"), { allowed: false, problem: "unknown_target" });
  for (const from of lifecycle.OPEN_STATES) {
    assert.deepEqual(t(from, "lost", "nfr"), { allowed: true, reasonCodes: lifecycle.LOST_REASONS });
    assert.deepEqual(t(from, "cancelled", "nfr"), { allowed: true, reasonCodes: lifecycle.CANCEL_REASONS });
    assert.deepEqual(t(from, "cancelled", "tenant_pic"), { allowed: false, problem: "nfr_only" });
    assert.equal(t(from, "lost", "tenant_pic").allowed, true);
    assert.equal(t(from, "lost", "dealer").allowed, false);
  }
});

test("AC-065: the combination key ignores unit order, letter case and repeats, and separates format and period", () => {
  const a = "00000000-0000-4000-8000-00000000000a", b = "00000000-0000-4000-8000-00000000000b", f = "00000000-0000-4000-8000-0000000000f1";
  const key = lifecycle.combinationKey(f, "2027-03-01", "2030-03-01", [a, b]);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(lifecycle.combinationKey(f.toUpperCase(), "2027-03-01", "2030-03-01", [b.toUpperCase(), a, b]), key);
  assert.notEqual(lifecycle.combinationKey(f, "2027-03-01", "2030-03-02", [a, b]), key);
  assert.notEqual(lifecycle.combinationKey(f, "2027-03-01", "2030-03-01", [a]), key);
  assert.notEqual(lifecycle.combinationKey(a, "2027-03-01", "2030-03-01", [a, b]), key);
});

test("OPP-01: promotion holds name every unclear point; a failed mandatory requirement is never outweighed", () => {
  const ok = { unitId: "u", lifecycle: "active", onHold: false, availability: "available", mandateOpen: true, eligibility: "eligible", resultStale: false, committed: false };
  assert.deepEqual(lifecycle.promotionHolds(ok), []);
  assert.deepEqual(lifecycle.promotionHolds({ ...ok, mandateOpen: false }), ["no_mandate_holder"]);
  assert.deepEqual(lifecycle.promotionHolds({ ...ok, eligibility: null }), ["not_evaluated"]);
  assert.deepEqual(lifecycle.promotionHolds({ ...ok, resultStale: true }), ["evaluation_stale"]);
  assert.deepEqual(lifecycle.promotionHolds({ ...ok, eligibility: "conditionally_eligible" }), ["not_eligible:conditionally_eligible"]);
  assert.deepEqual(lifecycle.promotionHolds({ ...ok, lifecycle: "retired", onHold: true, availability: "not_offered", committed: true }), ["unit_retired", "unit_under_review", "unit_not_offered", "unit_committed_in_period"]);
  assert.equal(lifecycle.closureAfterUnits(["active", "declined"]), "open");
  assert.equal(lifecycle.closureAfterUnits(["declined", "declined"]), "dealer_declined");
  assert.equal(lifecycle.closureAfterUnits(["declined", "rejected"]), "tenant_declined");
});

test("AC-068: the base case reproduces the worked example of Paket 2 section 11", () => {
  const p = finance.project(ORACLE);
  assert.equal(p.formulaVersion, "fin-v1");
  assert.deepEqual(p.missing, []);
  const y1 = p.years[0];
  assert.deepEqual({ sales: y1.sales, cogs: y1.cogs, opex: y1.operatingExpenses, rent: y1.rent, fee: y1.managementFee, tax: y1.tax, cash: y1.cashFlow }, { sales: 600 * M, cogs: 330 * M, opex: 159 * M, rent: 60 * M, fee: 6 * M, tax: 0, cash: 45 * M });
  // Fixed cost 225: rent and fee are counted once each, beside operating expenses.
  assert.equal(y1.operatingExpenses + y1.rent + y1.managementFee, 225 * M);
  assert.deepEqual(p.core.flows, [-100 * M, 45 * M, 45 * M, 45 * M]);
  near(p.breakEvenSales.value, 500 * M, 1, "break-even sales");
  near(p.breakEvenDailyTransactions.value, 500 * M / (20_000 * 300), 1e-9, "break-even transactions a day");
  near(p.core.paybackYears.value, 100 / 45, 1e-9, "payback");
  near(p.core.npv.value / M, 11.91, 0.005, "NPV");
  near(p.core.irr.value, 16.65, 0.005, "IRR");
  assert.deepEqual(p.years.map((y) => y.cumulative), [-55 * M, -10 * M, 35 * M]);
  // The published measures, as a reader is shown them.
  const m = Object.fromEntries(finance.metricsOf(p, ORACLE).map((x) => [x.key, x]));
  assert.equal(m.npv.value, 11_908_340);
  assert.equal(m.irr.value, 16.65);
  assert.equal(m.payback_years.value, 2.22);
  assert.equal(m.break_even_sales.value, 500 * M);
  assert.equal(m.sales_year1.value, 600 * M);
  assert.equal(m.operating_cost_year1.value, 555 * M);
  assert.equal(m.cash_flow_year1.value, 45 * M);
  assert.equal(m.initial_investment.value, 100 * M);
  assert.equal(m.viability_status.text, "meets_criteria");
});

test("AC-068: the downside of the worked example, sales 10% lower, in the same units", () => {
  const [down, base, up] = finance.scenariosOf(ORACLE);
  assert.deepEqual([down.key, base.key, up.key], ["downside", "base", "upside"]);
  assert.equal(down.sales, 540 * M);
  assert.equal(down.cashFlow, 18 * M);
  near(down.npv / M, -55.24, 0.005, "downside NPV");
  assert.equal(down.viability, "does_not_meet");
  near(base.npv / M, 11.91, 0.005, "base NPV");
  assert.ok(up.npv > base.npv);
  const p = finance.project({ ...ORACLE, dailyTransactions: 90 });
  assert.equal(p.years[0].cogs, 297 * M);
  // Three years of 18 never return 100: pay-back is reported as not reached, not as a number.
  assert.deepEqual(p.core.paybackYears, { value: null, reason: "not_recovered_in_horizon" });
  assert.equal(p.core.irr.value < 0, true);
});

test("FIN-02: a missing required input makes the result unavailable and is named; it is never read as zero", () => {
  const { rent: _rent, ...withoutRent } = ORACLE;
  for (const inputs of [withoutRent, { ...ORACLE, rent: null }, { ...ORACLE, rent: undefined }]) {
    const p = finance.project(inputs);
    assert.deepEqual(p.missing, ["rent"]);
    assert.equal(p.core, null);
    assert.deepEqual(p.years, []);
    assert.equal(p.viability.status, "not_computable");
    for (const m of finance.metricsOf(p, inputs)) {
      if (m.key === "initial_investment") { assert.equal(m.value, 100 * M); continue; }
      assert.equal(m.value, null, m.key);
      assert.ok(m.reason, `${m.key} carries a reason`);
    }
    assert.equal(finance.sensitivityOf(inputs).length, 0);
  }
  // Zero typed on purpose is a value: the outlet pays no rent, and the result says so.
  const free = finance.project({ ...ORACLE, rent: 0 });
  assert.equal(free.years[0].cashFlow, 105 * M);
  // Optional items left empty are listed as not included.
  assert.deepEqual(finance.project(ORACLE).notIncluded, [...finance.ADVANCED_INPUTS]);
  assert.deepEqual(finance.project({ ...ORACLE, taxRate: 0, workingCapital: 0 }).notIncluded, ["salesGrowthRate", "costGrowthRate", "salvageValue", "additionalInvestment"]);
});

test("FIN-02: measures that cannot be defined carry their reason", () => {
  // Variable cost at or above sales: no contribution margin, no break-even.
  const noMargin = finance.project({ ...ORACLE, cogsRate: 100 });
  assert.deepEqual(noMargin.breakEvenSales, { value: null, reason: "margin_not_positive" });
  assert.deepEqual(noMargin.breakEvenDailyTransactions, { value: null, reason: "margin_not_positive" });
  // Flows that never change sign: no rate makes the value zero.
  assert.deepEqual(finance.irrOf([-100, -5, -5]), { value: null, reason: "no_sign_change" });
  assert.deepEqual(finance.irrOf([100, 5, 5]), { value: null, reason: "no_sign_change" });
  // More than one change of sign: several rates may solve it, so none is chosen.
  assert.deepEqual(finance.irrOf([-100, 230, -132]), { value: null, reason: "multiple_sign_changes" });
  assert.deepEqual(finance.paybackOf([-100, 10, 10]), { value: null, reason: "not_recovered_in_horizon" });
  assert.deepEqual(finance.paybackOf([0, 10]), { value: null, reason: "nothing_to_recover" });
  // Uneven flows: cumulative pay-back with the fraction of the year.
  near(finance.paybackOf([-100, 20, 40, 80]).value, 2.5, 1e-12, "uneven payback");
  near(finance.irrOf([-100, 110]).value, 10, 1e-6, "one-year IRR");
  near(finance.npvOf([-100, 110], 10), 0, 1e-9, "NPV at the IRR");
  // An undefined IRR cannot be judged against a hurdle: the status is "not computable", not "fails".
  const judged = finance.viabilityOf(finance.coreOf([-100, 230, -132], 10), { minIrr: 12 });
  assert.equal(judged.status, "not_computable");
});

test("FIN-02: advanced items enter the flows only when filled", () => {
  const base = finance.project(ORACLE);
  const adv = finance.project({ ...ORACLE, workingCapital: 20 * M, salvageValue: 10 * M, taxRate: 20, salesGrowthRate: 5, costGrowthRate: 3, additionalInvestment: 15 * M, additionalInvestmentYear: 2 });
  assert.deepEqual(adv.notIncluded, []);
  assert.equal(adv.core.flows[0], -120 * M);
  // Year 1: 45 before tax, 20% tax on the positive result.
  assert.equal(adv.years[0].tax, 9 * M);
  assert.equal(adv.years[0].cashFlow, 36 * M);
  // Year 2: sales 630, cogs 346.5, opex 163.77, rent and fee unchanged; tax on 53.73; additional investment paid.
  const y2 = adv.years[1];
  assert.deepEqual([y2.sales, y2.cogs, y2.operatingExpenses, y2.rent, y2.managementFee], [630_000_000, 346_500_000, 163_770_000, 60 * M, 6 * M]);
  assert.equal(y2.tax, 10_746_000);
  assert.equal(y2.capital, -15 * M);
  // Final year: working capital returned and salvage received.
  assert.equal(adv.years[2].capital, 30 * M);
  assert.notEqual(adv.core.npv.value, base.core.npv.value);
  // A loss pays no tax.
  assert.equal(finance.project({ ...ORACLE, dailyTransactions: 50, taxRate: 20 }).years[0].tax, 0);
  // Limits: refused, not clipped.
  assert.deepEqual(finance.invalidInputs({ ...ORACLE, operatingDays: 400, cogsRate: -1, horizonYears: 2.5 }), ["operatingDays", "cogsRate", "horizonYears"]);
  assert.deepEqual(finance.invalidInputs({ ...ORACLE, additionalInvestment: 5 * M }), ["additionalInvestmentYear"]);
  assert.deepEqual(finance.invalidInputs({ ...ORACLE, additionalInvestment: 5 * M, additionalInvestmentYear: 4 }), ["additionalInvestmentYear"]);
  assert.deepEqual(finance.invalidInputs(ORACLE), []);
});

test("FIN-02: flows typed by hand give the same measures, and no component figures", () => {
  const p = finance.projectFlows(100 * M, [45 * M, 45 * M, 45 * M], 10);
  near(p.core.npv.value / M, 11.91, 0.005, "NPV");
  near(p.core.irr.value, 16.65, 0.005, "IRR");
  const m = Object.fromEntries(finance.metricsOf(p, null).map((x) => [x.key, x]));
  assert.equal(m.initial_investment.value, 100 * M);
  assert.deepEqual([m.sales_year1.reason, m.break_even_sales.reason, m.operating_cost_year1.reason], ["not_in_flows_mode", "not_in_flows_mode", "not_in_flows_mode"]);
  assert.equal(m.cash_flow_year1.value, 45 * M);
});

test("FIN-02: sensitivity changes one input at a time and is ordered by its effect", () => {
  const rows = finance.sensitivityOf(ORACLE);
  assert.deepEqual(rows.map((r) => r.driver).sort(), [...finance.SENSITIVITY_DRIVERS].sort());
  const row = (d) => rows.find((r) => r.driver === d);
  // Sales 10% lower through transactions is the downside of the worked example.
  near(row("dailyTransactions").points.find((p) => p.change === -10).npv / M, -55.24, 0.005, "transactions −10%");
  near(row("averageTransactionValue").points.find((p) => p.change === -10).npv / M, -55.24, 0.005, "ticket −10%");
  // Rent 10% higher costs 6 a year: 6 × 2.48685 off the value.
  near(row("rent").points.find((p) => p.change === 10).delta / M, -6 * 2.4868520, 0.001, "rent +10%");
  near(row("initialInvestment").points.find((p) => p.change === 10).delta / M, -10, 1e-6, "investment +10%");
  for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i - 1].range >= rows[i].range, "ordered by range");
  // The result is the same every time: nothing random, nothing dated.
  assert.deepEqual(finance.sensitivityOf(ORACLE), rows);
  assert.equal(finance.canonical({ b: 1, a: [2, { d: null, c: "x" }] }), finance.canonical({ a: [2, { c: "x", d: null }], b: 1 }));
});

test("FIN-02: viability follows the tenant's own criteria; the default is marked as a default", () => {
  const core = finance.project(ORACLE).core;
  assert.deepEqual(finance.viabilityOf(core), { status: "meets_criteria", criteria: [{ key: "npv", threshold: 0, outcome: "met", isDefault: true }] });
  assert.equal(finance.viabilityOf(core, { maxPaybackYears: 2 }).status, "does_not_meet");
  assert.deepEqual(finance.viabilityOf(core, { maxPaybackYears: 2 }).criteria, [{ key: "payback", threshold: 2, outcome: "not_met", isDefault: false }]);
  assert.equal(finance.viabilityOf(core, { maxPaybackYears: 3, minIrr: 15, minNpv: 10 * M }).status, "meets_criteria");
  assert.equal(finance.viabilityOf(core, { minIrr: 20 }).status, "does_not_meet");
  assert.equal(finance.viabilityOf(finance.project({ ...ORACLE, dailyTransactions: 90 }).core, { maxPaybackYears: 3 }).status, "does_not_meet");
});

test("M4 dictionary: every key built at run time exists in both languages", () => {
  const need = [];
  for (const s of [...lifecycle.PIPELINE_COLUMNS, "lost", "cancelled"]) need.push(`pipeline.state.${s}`);
  for (const s of lifecycle.LEAD_SOURCES) need.push(`pipeline.source.${s}`);
  for (const s of [...lifecycle.LOST_REASONS, ...lifecycle.CANCEL_REASONS]) need.push(`pipeline.reason.${s}`);
  for (const s of lifecycle.ACTIVITY_KINDS) need.push(`pipeline.activity.${s}`);
  for (const s of ["open", "done", "cancelled"]) need.push(`pipeline.activity_status.${s}`);
  for (const s of lifecycle.SURVEY_RESULTS) need.push(`pipeline.survey.${s}`);
  for (const s of lifecycle.SURVEY_FINDINGS) need.push(`pipeline.finding.${s}`);
  for (const s of lifecycle.SURVEY_RATINGS) need.push(`pipeline.rating.${s}`);
  for (const s of ["pending", "confirmed", "declined"]) need.push(`pipeline.dealer_state.${s}`);
  for (const s of ["officer", "manager", "tenant", "dealer", "admin", "system"]) need.push(`pipeline.side.${s}`);
  for (const s of ["nfr", "tenant", "dealer"]) need.push(`pipeline.intro_${s}`);
  for (const s of ["dealer_confirmation_pending", "brief_changed", "unit_under_review", "closed"]) need.push(`pipeline.blocker.${s}`);
  for (const s of ["tariff_changed", "unit_retired", "unit_under_review"]) need.push(`pipeline.changed.${s}`);
  for (const s of ["promoted", "interest", "transition", "owner_changed", "next_action", "unit_confirmed", "unit_declined", "unit_rejected", "unit_withdrawn", "activity_added", "activity_done", "activity_cancelled", "survey_recorded", "proposal_sent", "proposal_response", "assessment_recorded", "thread_opened", "note"]) need.push(`pipeline.event.${s}`);
  const ok = { unitId: "u", lifecycle: "active", onHold: false, availability: "available", mandateOpen: true, eligibility: "eligible", resultStale: false, committed: false };
  const holds = [...lifecycle.promotionHolds({ ...ok, lifecycle: "retired", onHold: true, availability: "not_offered", committed: true, mandateOpen: false, eligibility: null }), ...lifecycle.promotionHolds({ ...ok, resultStale: true }), ...lifecycle.promotionHolds({ ...ok, eligibility: "ineligible" })];
  for (const h of holds) need.push(`validation.hold.${h.split(":")[0]}`);
  for (const p of ["unknown_target", "closed", "same_state", "no_way_back", "needs_sent_proposal", "needs_agreed_offer", "needs_reservation", "needs_signed_contract", "not_a_party_to_decide", "nfr_only"]) need.push(`validation.transition.${p}`);
  for (const locale of ["id", "en"]) assert.deepEqual(need.filter((k) => !(k in dictionaries[locale])), [], locale);
});
