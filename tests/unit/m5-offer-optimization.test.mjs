// OPT-03: comparing actual offers. The highest rent is not the highest contribution by itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareOffers } from "../../src/modules/pipeline/domain/offer-optimization.ts";
import { simulatedFee } from "../../src/modules/strategy/domain/portfolio.ts";

const FIXED = { key: "fixed", label: "Fee tetap", basis: "fixed_per_unit_year", amount: 6_000_000 };
const SHARE = { key: "share", label: "Bagi hasil 10%", basis: "share_of_rent", amount: 0.1 };
const offer = (id, annualRent, period, assessment = null) => ({
  id, annualRent, dealerRentalIncome: annualRent * 3,
  contributions: { fixed: simulatedFee(FIXED, annualRent, period), share: simulatedFee(SHARE, annualRent, period) }, assessment,
});
const P3 = { from: "2027-06-01", to: "2030-06-01" }, P1 = { from: "2027-06-01", to: "2028-06-01" };

test("under a fixed fee the rent does not move Pertamina's contribution", () => {
  const r = compareOffers([offer("a", 60_000_000, P3), offer("b", 72_000_000, P3)], ["fixed", "share"]);
  assert.deepEqual(r.highestRent, ["b"]);
  // Both offers contribute the same under the fixed fee: the higher rent is the dealer's gain only.
  assert.deepEqual(r.highestContribution.fixed, ["a", "b"]);
  assert.deepEqual(r.highestContribution.share, ["b"]);
  assert.ok(r.reasons.includes("rent_is_not_contribution:fixed"));
  assert.equal(r.reasons.includes("rent_is_not_contribution:share"), false);
});

test("under a share of the rent a shorter period turns the order around", () => {
  // 80 juta a year for one year contributes less than 60 juta a year for three.
  const r = compareOffers([offer("long", 60_000_000, P3), offer("short", 80_000_000, P1)], ["share"]);
  assert.deepEqual([r.highestRent, r.highestContribution.share], [["short"], ["long"]]);
  assert.ok(r.reasons.includes("rent_is_not_contribution:share"));
});

test("an offer nobody assessed is never recommended, whatever its rent", () => {
  const none = compareOffers([offer("a", 60_000_000, P3), offer("b", 72_000_000, P3)], ["fixed"]);
  assert.deepEqual([none.recommended, none.reasons.includes("no_assessment")], [null, true]);
  const one = compareOffers([offer("a", 60_000_000, P3, { quadrant: "prioritize", x: 80, y: 75 }), offer("b", 72_000_000, P3)], ["fixed"]);
  assert.equal(one.recommended, "a");
  assert.ok(one.reasons.includes("some_not_assessed") && one.reasons.includes("recommended_is_not_highest_rent") && one.reasons.includes("prioritized_by_assessment"));
});

test("the recommendation follows the assessment: value to the Group against viability, never the rent alone", () => {
  const rows = [offer("low", 60_000_000, P3, { quadrant: "prioritize", x: 82, y: 90 }), offer("high", 72_000_000, P3, { quadrant: "resolve_barriers", x: 88, y: 40 })];
  const r = compareOffers(rows, ["fixed"]);
  assert.deepEqual([r.highestRent, r.recommended], [["high"], "low"]);
  assert.ok(r.reasons.includes("recommended_is_not_highest_rent"));
  // Nothing to prioritise: nothing is recommended.
  const weak = compareOffers(rows.map((x) => ({ ...x, assessment: { quadrant: "defer", x: 30, y: 30 } })), ["fixed"]);
  assert.deepEqual([weak.recommended, weak.reasons.includes("none_prioritized")], [null, true]);
  // Missing evidence is said, and an assessment withheld for it recommends nothing.
  const withheld = compareOffers([offer("a", 60_000_000, P3, { quadrant: "withheld", x: null, y: null })], ["fixed"]);
  assert.deepEqual([withheld.recommended, withheld.reasons.includes("evidence_missing")], [null, true]);
  // Equal assessments are not decided by the rent.
  const equal = compareOffers([offer("a", 60_000_000, P3, { quadrant: "prioritize", x: 80, y: 80 }), offer("b", 72_000_000, P3, { quadrant: "prioritize", x: 80, y: 80 })], ["fixed"]);
  assert.deepEqual([equal.recommended, equal.reasons.includes("assessments_equal")], [null, true]);
  // Among prioritised offers the higher value to the Group comes first.
  const two = compareOffers([offer("a", 60_000_000, P3, { quadrant: "prioritize", x: 80, y: 95 }), offer("b", 72_000_000, P3, { quadrant: "prioritize", x: 86, y: 75 })], ["fixed"]);
  assert.equal(two.recommended, "b");
});
