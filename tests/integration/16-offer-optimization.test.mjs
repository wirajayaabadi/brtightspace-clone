// OPT-03 (M5.3): actual commercial offers in Portfolio Optimization. An assessment belongs to one
// offer version; the comparison keeps rent, the dealer's benefit and Pertamina's simulated
// contribution apart; the highest rent is not the highest contribution by itself (AC-056).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import * as strategy from "../../src/modules/strategy/index.ts";
import { closePool, db, rejectsWith, station } from "./helpers.mjs";
import { admin, briefFor, caseOf, dealer1, failsWith, makeUnit, manager, n, officer, smallMarketGroup, tenant1, terms, verifiedTenant } from "./m5-helpers.mjs";

after(closePool);
const PERIOD = { start: "2027-08-01", end: "2030-08-01" };
const S = { unit: {}, opp: {} };
const factor = (axis, criterion, value, valueKind = "estimated") => ({ axis, criterion, value, valueKind });
const judged = (contribution, strategic, dealer, viability, readiness, certainty) => [
  factor("x", "pertamina_contribution", contribution, "simulated"), factor("x", "strategic_value", strategic), factor("x", "dealer_benefit", dealer),
  factor("y", "partnership_viability", viability), factor("y", "operational_readiness", readiness), factor("y", "terms_certainty", certainty),
];
const row = (cmp, versionId) => cmp.rows.find((r) => r.versionId === versionId);

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["neg", "bid"]) S.unit[key] = await makeUnit(S.s1.id, `OO-${key.toUpperCase()}`, 48_000_000);
  S.t1 = await tenant1();
  S.B = await verifiedTenant("PT Pembanding Penawaran B (simulasi)");
  S.tB = S.B.actor;
  const units = Object.values(S.unit);
  const b1 = (await briefFor(S.t1, BRAND.uji, "Kios Optimasi Penawaran", units)).briefId;
  const bB = (await briefFor(S.tB, S.B.brandId, "Gerai Optimasi Penawaran B", units)).briefId;
  S.opp.neg = await caseOf(S.t1, b1, [S.unit.neg], PERIOD);
  S.opp.bidT1 = await caseOf(S.t1, b1, [S.unit.bid], PERIOD, "confirmed");
  S.opp.bidB = await caseOf(S.tB, bB, [S.unit.bid], PERIOD, "confirmed");
  // A second fee scenario next to the fixed one, so that the comparison shows how the order depends on the scenario. Demo label, like every fee.
  const fees = await intelligence.activeParameter("fee_scenarios");
  await intelligence.publishParameter(await manager(), { key: "fee_scenarios", reason: "Uji M5: skenario bagi hasil di samping fee tetap, keduanya simulasi.",
    params: { scenarios: [...fees.params.scenarios, { key: "share-10", label: "Simulasi B • 10% dari sewa (angka uji)", basis: "share_of_rent", amount: 0.1 }] } });
});

test("the offer level is part of Portfolio Optimization: a demo rubric exists, and its target is one version of an actual offer", async () => {
  const o = await officer();
  const rubric = (await strategy.listRubrics(o)).rubrics.find((r) => r.level === "offer" && r.status === "active");
  assert.deepEqual([rubric.label, rubric.criteriaX.map((c) => c.key), rubric.criteriaY.map((c) => c.key)],
    ["demo", ["pertamina_contribution", "strategic_value", "dealer_benefit"], ["partnership_viability", "operational_readiness", "terms_certainty"]]);
  // The rent is not a criterion of the rubric: it is the dealer's line.
  assert.equal(JSON.stringify(rubric).includes("rent"), false);
  // No offer, nothing to assess: an opportunity or a brand is not a target of this level.
  for (const target of [S.opp.neg, BRAND.uji]) await rejectsWith(pipeline.assessOffer(o, target, { factors: judged(70, 70, 70, 70, 70, 70) }), "not_found");
});

test("AC-056: the assessment follows the offer version; after a counter offer the newest version is assessed and the earlier one stays as comparator", async () => {
  const o = await officer(), m = await manager(), d1 = await dealer1();
  const first = await pipeline.openOffer(d1, S.opp.neg, terms({ [S.unit.neg]: 60_000_000 }));
  // What NFR reads about the offer: the actual rent, the dealer's income over the period and the simulated contribution, as separate lines.
  const eco = await pipeline.offerEconomics(o, first.versionId);
  assert.deepEqual([eco.valueKind, eco.annualRent, eco.units[0].publishedRent, eco.period.years, eco.dealerRentalIncome, eco.pertaminaContribution], ["simulated", 60_000_000, 48_000_000, 3, 180_000_000, { known: 18_000_000, unknown: 0 }]);
  assert.deepEqual(eco.scenarios.map((x) => [x.key, x.contribution]), [["fixed-6m", 18_000_000], ["share-10", 18_000_000]]);
  assert.deepEqual([eco.feeScenario.key, eco.feeScenario.parametersLabel], ["fixed-6m", "demo"]);
  // Internal to NFR: a party of the case reads neither the contribution nor the assessment.
  for (const party of [S.t1, d1]) {
    for (const call of [() => pipeline.offerEconomics(party, first.versionId), () => pipeline.assessOffer(party, first.versionId, { factors: judged(70, 70, 70, 70, 70, 70) }), () => pipeline.compareOpportunityOffers(party, S.opp.neg)]) await rejectsWith(call(), "forbidden");
  }
  for (const outsider of [S.tB, await admin()]) await rejectsWith(pipeline.compareOpportunityOffers(outsider, S.opp.neg), "not_found");
  await rejectsWith(pipeline.offerEconomics(o, first.versionId, "tidak-ada"), "invalid_input");

  const a1 = await pipeline.assessOffer(o, first.versionId, { factors: judged(80, 70, 85, 60, 55, 50), note: "Versi 1: sewa tinggi, kesiapan tenant belum terbukti." });
  assert.equal(a1.quadrant, "resolve_barriers");
  // The tenant answers with a lower rent and a deposit.
  const counter = await pipeline.reviseOffer(S.t1, first.id, { ...terms({ [S.unit.neg]: 54_000_000 }, { deposit: 10_000_000 }), basedOn: first.versionId });
  let cmp = await pipeline.compareOpportunityOffers(o, S.opp.neg);
  // The version in force has no assessment yet: the old assessment did not move to it.
  assert.deepEqual(cmp.rows.map((r) => [r.versionNo, r.current, r.assessment?.quadrant ?? null]), [[2, true, null], [1, false, "resolve_barriers"]]);
  assert.deepEqual([cmp.recommended, cmp.reasons.includes("no_assessment")], [null, true]);

  const a2 = await pipeline.assessOffer(m, counter.versionId, { factors: judged(80, 75, 70, 85, 80, 90), feeScenario: "fixed-6m", note: "Versi 2: jaminan sewa menambah kepastian." });
  assert.equal(a2.quadrant, "prioritize");
  await pipeline.decideOfferVersion(d1, counter.versionId, { decision: "approve" });
  cmp = await pipeline.compareOpportunityOffers(o, S.opp.neg);
  // After the counter offer was accepted the evaluation refers to the newest version, and the earlier comparator is still shown.
  assert.deepEqual(cmp.rows.map((r) => [r.versionNo, r.state, r.current, r.annualRent, r.assessment.id, r.assessment.quadrant]), [[2, "agreed", true, 54_000_000, a2.id, "prioritize"], [1, "superseded", false, 60_000_000, a1.id, "resolve_barriers"]]);
  assert.equal(cmp.recommended, counter.versionId);
  // The six things compared: rent, the dealer's benefit, Pertamina's contribution, viability, readiness, strategic value.
  const v2 = row(cmp, counter.versionId), v1 = row(cmp, first.versionId);
  assert.deepEqual([v2.annualRent, v2.dealerRentalIncome, v2.contributions, v2.assessment.partnershipViability, v2.assessment.operationalReadiness, v2.assessment.strategicValue],
    [54_000_000, 162_000_000, { "fixed-6m": 18_000_000, "share-10": 16_200_000 }, 85, 80, 75]);
  // The higher rent of version 1 gave the Group nothing more under the fixed fee, and it is not the recommended version.
  assert.deepEqual([v1.flags, v2.flags], [{ highestRent: true, highestContribution: ["fixed-6m", "share-10"], recommended: false }, { highestRent: false, highestContribution: ["fixed-6m"], recommended: true }]);
  assert.ok(cmp.reasons.includes("rent_is_not_contribution:fixed-6m") && cmp.reasons.includes("prioritized_by_assessment"));
  // The basis of the recommendation is on the page: which fee parameters, under which label, and which rule decides.
  assert.deepEqual([cmp.valueKind, cmp.basis.feeParameters.label, cmp.basis.scenarios.map((x) => x.key), cmp.basis.rule, v2.assessment.rubricLabel], ["simulated", "demo", ["fixed-6m", "share-10"], "assessment_decides_not_rent", "demo"]);
  // The stored assessment keeps the facts it was made on, and the earlier one was not rewritten.
  const stored = await strategy.getAssessment(o, a1.id);
  assert.deepEqual([stored.level, stored.context.offer.versionNo, stored.context.annualRent, stored.quadrant], ["offer", 1, 60_000_000, "resolve_barriers"]);
  assert.equal(await n("SELECT count(*) AS n FROM assessment WHERE level = 'offer' AND offer_ref = ANY($1::uuid[])", [[first.versionId, counter.versionId]]), 2);
  // Assessing the same version again adds a version of the judgement; the newest one is shown and the count of earlier ones with it.
  await pipeline.assessOffer(o, counter.versionId, { factors: judged(82, 75, 70, 85, 80, 90) });
  assert.equal(row(await pipeline.compareOpportunityOffers(o, S.opp.neg), counter.versionId).assessment.earlier, 1);
  // Nothing of this is on the timeline the parties read.
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'assessment_recorded' AND audience <> 'internal'", [S.opp.neg]), 0);
});

test("bids of a round: sealed bids are not assessed; afterwards the highest rent is not by itself the recommended offer", async () => {
  const o = await officer(), d1 = await dealer1();
  const { id } = await pipeline.createRound(o, { station: S.s1.id, units: [S.unit.bid], ...PERIOD, title: "Putaran uji optimasi penawaran", paymentSchedule: "annual_upfront",
    selectionCriteria: "Sewa per tahun tertinggi di antara bid yang sah.", deadline: new Date(Date.now() + 48 * 3_600_000).toISOString() });
  for (const opp of [S.opp.bidT1, S.opp.bidB]) await pipeline.inviteToRound(o, id, { opportunity: opp });
  await pipeline.openRound(o, id);
  const low = await pipeline.submitBid(S.t1, id, { units: [{ unit: S.unit.bid, annualRent: 60_000_000 }] });
  const high = await pipeline.submitBid(S.tB, id, { units: [{ unit: S.unit.bid, annualRent: 72_000_000 }] });
  // Sealed: no economics, no assessment and no comparison before the deadline, for anybody.
  for (const nfr of [o, await manager()]) {
    await failsWith(pipeline.offerEconomics(nfr, high.versionId), "round_state", "sealed");
    await failsWith(pipeline.assessOffer(nfr, high.versionId, { factors: judged(70, 70, 70, 70, 70, 70) }), "round_state", "sealed");
    await failsWith(pipeline.compareRoundOffers(nfr, id), "round_state", "sealed");
  }
  assert.equal(await n("SELECT count(*) AS n FROM assessment WHERE offer_ref = ANY($1::uuid[])", [[low.versionId, high.versionId]]), 0);

  await db.query("UPDATE bid_round SET opens_at = now() - interval '1 hour', deadline = clock_timestamp() WHERE id = $1", [id]);
  // The comparison of the Group's side is NFR's: the dealer reads the rents in the round itself, the participants nothing.
  for (const other of [d1, S.t1, S.tB, await admin()]) await rejectsWith(pipeline.compareRoundOffers(other, id), "forbidden");
  let cmp = await pipeline.compareRoundOffers(o, id);
  assert.deepEqual(cmp.rows.map((r) => [r.annualRent, r.flags.highestRent, r.flags.highestContribution]), [[72_000_000, true, ["fixed-6m", "share-10"]], [60_000_000, false, ["fixed-6m"]]]);
  // Under the fixed fee both bids contribute the same: the rent alone decides nothing for the Group, and nothing is recommended unassessed.
  assert.deepEqual([row(cmp, low.versionId).contributions["fixed-6m"], row(cmp, high.versionId).contributions["fixed-6m"], cmp.recommended], [18_000_000, 18_000_000, null]);
  assert.ok(cmp.reasons.includes("rent_is_not_contribution:fixed-6m") && cmp.reasons.includes("no_assessment"));

  // NFR assesses both: the lower bid is the sounder partnership, the higher one is not ready to operate.
  await pipeline.assessOffer(o, low.versionId, { factors: judged(80, 85, 70, 90, 85, 80) });
  await pipeline.assessOffer(o, high.versionId, { factors: judged(80, 60, 90, 45, 40, 60) });
  cmp = await pipeline.compareRoundOffers(o, id);
  assert.equal(cmp.recommended, low.versionId);
  assert.deepEqual([row(cmp, high.versionId).flags.highestRent, row(cmp, high.versionId).flags.recommended, row(cmp, high.versionId).assessment.quadrant], [true, false, "resolve_barriers"]);
  assert.ok(cmp.reasons.includes("recommended_is_not_highest_rent"));
  // The round still competes on the rental rate, and its own recommendation is the highest valid bid: NFR's view selects nobody.
  const ev = await pipeline.evaluateRound(o, id);
  assert.equal(ev.recommendedVersionId, high.versionId);
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1", [id]), 0);
});
