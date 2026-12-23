// M6-3 and M6-4 • Pure rules of the reports and of attribution (BI-02, BI-04, BI-06; G07).
import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyUnits, historyProblem, materialStep, median, missingFor, occupancyOf, OCCUPANCY_BASIS, ratio, suggestedChannel, supportedChannels } from "../../src/modules/monitoring/domain/reports.ts";

const unit = (id, extra = {}) => ({ id, stationId: "s1", verified: true, onHold: false, cells: [id], occupancy: "unknown", covered: false, ...extra });

test("AC-086: two valid units and one in conflict: the conflict is outside the denominator and counted beside it", () => {
  const units = [unit("a", { occupancy: "occupied" }), unit("b", { occupancy: "vacant" }), unit("c", { occupancy: "occupied", onHold: true, covered: true })];
  const o = occupancyOf(units);
  assert.deepEqual([o.eligible, o.occupied, o.vacant, o.unknown], [2, 1, 1, 0]);
  assert.deepEqual(o.excluded, { conflict: 1, unverified: 0, parent: 0, total: 1 });
  assert.equal(o.rate, 0.5);
  // The unit on hold is under a contract: it is reported as covered outside the denominator, not inside it.
  assert.deepEqual([o.covered, o.coveredOutside, o.coverageRate], [0, 1, 0]);
  assert.match(OCCUPANCY_BASIS, /verified_eligible_units_on_reference_date/);
});

test("an unverified unit, and a unit on hold that is also unverified, leave the denominator once each", () => {
  const classes = classifyUnits([unit("a"), unit("b", { verified: false }), unit("c", { verified: false, onHold: true })]);
  assert.deepEqual([...classes.entries()], [["b", "unverified"], ["c", "conflict"], ["a", "eligible"]]);
});

test("a combined unit is left out when its parts are counted, and counted when they are not", () => {
  const parts = [unit("p", { cells: ["c1"], occupancy: "occupied" }), unit("q", { cells: ["c2"] }), unit("pq", { cells: ["c1", "c2"], occupancy: "occupied" })];
  const o = occupancyOf(parts);
  assert.deepEqual([o.eligible, o.occupied, o.excluded.parent], [2, 1, 1]);
  // The same combined unit beside parts that are not counted (unverified, on hold) is the unit that counts.
  const alone = occupancyOf([unit("p", { cells: ["c1"], verified: false }), unit("q", { cells: ["c2"], onHold: true }), unit("pq", { cells: ["c1", "c2"], occupancy: "occupied" })]);
  assert.deepEqual([alone.eligible, alone.occupied, alone.excluded.parent, alone.excluded.unverified, alone.excluded.conflict], [1, 1, 0, 1, 1]);
  // Two units that overlap without one containing the other are both counted: neither is the parent of the other.
  const overlap = occupancyOf([unit("x", { cells: ["c1", "c2"] }), unit("y", { cells: ["c2", "c3"] })]);
  assert.deepEqual([overlap.eligible, overlap.excluded.parent], [2, 0]);
  // Three levels: the parts count, both combinations above them are left out.
  const deep = occupancyOf([unit("a", { cells: ["1"] }), unit("b", { cells: ["2"] }), unit("c", { cells: ["3"] }), unit("ab", { cells: ["1", "2"] }), unit("abc", { cells: ["1", "2", "3"] })]);
  assert.deepEqual([deep.eligible, deep.excluded.parent], [3, 2]);
  // A unit with no cell on record stands alone.
  assert.equal(occupancyOf([unit("n", { cells: [] }), unit("m", { cells: [] })]).eligible, 2);
});

test("an empty denominator gives no ratio, never 0%; unknown occupancy stays in the denominator and is counted", () => {
  const none = occupancyOf([unit("a", { verified: false })]);
  assert.deepEqual([none.eligible, none.rate, none.coverageRate], [0, null, null]);
  assert.equal(ratio(0, 0), null);
  assert.equal(ratio(0, 4), 0);
  const o = occupancyOf([unit("a", { occupancy: "occupied" }), unit("b"), unit("c"), unit("d", { covered: true })]);
  assert.deepEqual([o.eligible, o.occupied, o.unknown, o.rate, o.covered, o.coverageRate], [4, 1, 3, 0.25, 1, 0.25]);
});

test("AC-090: a day before the first record has no data; a day to come is refused; no record at all is no history", () => {
  assert.equal(historyProblem("2026-01-31", "2026-02-01", "2026-12-23"), "before_history");
  assert.equal(historyProblem("2026-02-01", "2026-02-01", "2026-12-23"), null);
  assert.equal(historyProblem("2026-12-23", "2026-02-01", "2026-12-23"), null);
  assert.equal(historyProblem("2026-12-24", "2026-02-01", "2026-12-23"), "future");
  assert.equal(historyProblem("2026-12-23", null, "2026-12-23"), "no_history");
});

test("the median of days to offer: empty is null, even lists take the middle of the two", () => {
  assert.equal(median([]), null);
  assert.equal(median([7]), 7);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([1, 2, 10, 20]), 6);
});

const evidence = (extra = {}) => ({ leadSource: "nfr_outbound", leadRecordedOn: "2026-10-01", leadRecordedRole: "officer", fromRecommendation: true, planBeforeLead: false, proposalSentOn: null, proposalAccepted: false, bidAwarded: false, signedOn: "2026-11-01", openedOn: "2026-12-01", ...extra });

test("AC-088: an existing lead helped by a proposal is assisted when the evidence is complete; without a trail it is unknown", () => {
  // The old lead with a proposal sent through the platform and accepted there.
  const helped = evidence({ proposalSentOn: "2026-10-05", proposalAccepted: true });
  assert.deepEqual(supportedChannels(helped), ["assisted", "unknown"]);
  assert.equal(suggestedChannel(helped), "assisted");
  // A proposal that was sent and never answered on the platform is not complete evidence.
  const half = evidence({ proposalSentOn: "2026-10-05" });
  assert.equal(materialStep(half), false);
  assert.deepEqual(supportedChannels(half), ["organic", "unknown"]);
  assert.equal(missingFor(half, "assisted"), "no_material_step");
  // A lead whose origin nobody stated: unknown, whatever happened afterwards.
  const noTrail = evidence({ leadSource: "other", proposalSentOn: "2026-10-05", proposalAccepted: true });
  assert.deepEqual(supportedChannels(noTrail), ["unknown"]);
  assert.deepEqual([missingFor(noTrail, "assisted"), missingFor(noTrail, "organic"), missingFor(noTrail, "generated"), missingFor(noTrail, "unknown")], ["lead_not_external", "lead_not_external", "lead_not_platform", null]);
});

test("generated needs the first record of the lead to be the platform's, with its trail", () => {
  assert.deepEqual(supportedChannels(evidence({ leadSource: "matching" })), ["generated", "unknown"]);
  // Stated as a recommendation, with no run before it: the trail is missing.
  const bare = evidence({ leadSource: "matching", fromRecommendation: false });
  assert.deepEqual(supportedChannels(bare), ["unknown"]);
  assert.equal(missingFor(bare, "generated"), "trail_missing");
  assert.deepEqual(supportedChannels(evidence({ leadSource: "tenant_interest", leadRecordedRole: "tenant" })), ["generated", "unknown"]);
  // Interest of a tenant typed in by NFR was not stated on the platform by the tenant.
  assert.deepEqual(supportedChannels(evidence({ leadSource: "tenant_interest", leadRecordedRole: "officer" })), ["unknown"]);
  assert.deepEqual(supportedChannels(evidence({ leadSource: "expansion_plan", planBeforeLead: true })), ["generated", "unknown"]);
  assert.deepEqual(supportedChannels(evidence({ leadSource: "expansion_plan" })), ["unknown"]);
  // A platform lead is never "assisted" or "organic": those say the lead came from elsewhere.
  assert.equal(missingFor(evidence({ leadSource: "matching" }), "assisted"), "lead_not_external");
});

test("passing the eligibility check is not a material step; a round awarded on the platform is", () => {
  assert.equal(materialStep(evidence({ fromRecommendation: true })), false);
  assert.deepEqual(supportedChannels(evidence({ leadSource: "dealer_referral" })), ["organic", "unknown"]);
  assert.deepEqual(supportedChannels(evidence({ leadSource: "dealer_referral", bidAwarded: true })), ["assisted", "unknown"]);
  assert.equal(missingFor(evidence({ leadSource: "dealer_referral", bidAwarded: true }), "organic"), "material_step_on_record");
  assert.equal(missingFor(evidence({ leadSource: "renewal" }), "generated"), "lead_not_platform");
});
