// Direct negotiation, pure rules (NEG-01). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import * as nego from "../../src/modules/pipeline/domain/negotiation.ts";
import { dictionaries } from "../../src/shared/i18n/index.ts";

const T = new Date("2027-01-10T10:00:00Z");
const version = (over = {}) => ({ id: "v2", state: "current", validUntil: new Date("2027-01-20T10:00:00Z"), authorSide: "tenant", ...over });
const offer = (over = {}) => ({ status: "open", currentVersionId: "v2", ...over });

test("AC-076: only the version in force can be acted on; an earlier version is stale, whatever its state says", () => {
  assert.equal(nego.versionProblem(offer(), version(), T), null);
  assert.equal(nego.versionProblem(offer(), version({ id: "v1", state: "superseded" }), T), "version_superseded");
  // Even a row that still says "current" is stale when the offer points at another version.
  assert.equal(nego.versionProblem(offer(), version({ id: "v1" }), T), "version_superseded");
  assert.equal(nego.versionProblem(offer({ status: "rejected" }), version({ state: "rejected" }), T), "offer_closed");
  assert.equal(nego.versionProblem(offer({ status: "agreed" }), version({ state: "agreed" }), T), "offer_closed");
  assert.equal(nego.versionProblem(offer({ status: "withdrawn" }), version({ id: "v1", state: "rejected" }), T), "offer_closed");
});

test("validity: the moment named is already too late, and an expired version leaves the offer open", () => {
  const until = new Date("2027-01-20T10:00:00Z");
  assert.equal(nego.versionProblem(offer(), version({ validUntil: until }), new Date(until.getTime() - 1)), null);
  assert.equal(nego.versionProblem(offer(), version({ validUntil: until }), until), "version_expired");
  assert.equal(nego.versionProblem(offer(), version({ validUntil: until }), new Date(until.getTime() + 1)), "version_expired");
  assert.equal(nego.versionProblem(offer(), version({ state: "expired" }), T), "version_expired");
});

test("agreement needs the tenant and the mandate holder of every station, on the same version", () => {
  const ok = (side, stationId = null) => ({ side, stationId, decision: "approve" });
  assert.deepEqual(nego.missingApprovals(["s1"], []), { tenant: true, stations: ["s1"] });
  assert.equal(nego.isAgreed(["s1"], [ok("tenant")]), false);
  assert.equal(nego.isAgreed(["s1"], [ok("dealer", "s1")]), false);
  assert.equal(nego.isAgreed(["s1"], [ok("tenant"), ok("dealer", "s1")]), true);
  // Two stations, two mandate holders: one dealer cannot agree for the other.
  assert.equal(nego.isAgreed(["s1", "s2"], [ok("tenant"), ok("dealer", "s1")]), false);
  assert.deepEqual(nego.missingApprovals(["s1", "s2", "s1"], [ok("tenant"), ok("dealer", "s1")]), { tenant: false, stations: ["s2"] });
  assert.equal(nego.isAgreed(["s1", "s2"], [ok("tenant"), ok("dealer", "s1"), ok("dealer", "s2")]), true);
  // A refusal is not an approval, and nothing is agreed about no station at all.
  assert.equal(nego.isAgreed(["s1"], [ok("tenant"), { side: "dealer", stationId: "s1", decision: "reject" }]), false);
  assert.equal(nego.isAgreed([], [ok("tenant")]), false);
});

test("NFR facilitates and never decides; only the author takes its own version back", () => {
  assert.equal(nego.mayDecide("nfr"), false);
  assert.equal(nego.mayDecide("tenant"), true);
  assert.equal(nego.mayDecide("dealer"), true);
  assert.equal(nego.mayWithdraw({ authorSide: "tenant" }, "tenant"), true);
  assert.equal(nego.mayWithdraw({ authorSide: "tenant" }, "dealer"), false);
  assert.equal(nego.revisionKind("tenant", "tenant"), "revision");
  assert.equal(nego.revisionKind("tenant", "dealer"), "counter");
  assert.equal(nego.revisionKind("nfr", "tenant"), "counter");
});

test("comparison of two versions names what changed, unit rents included", () => {
  const a = { from: "2027-03-01", to: "2030-03-01", annualRent: 60_000_000, paymentSchedule: "annual_upfront", deposit: null, includedServices: null, conditions: null, validUntil: "x", rents: { u1: 60_000_000 } };
  assert.deepEqual(nego.termChanges(a, { ...a }), []);
  assert.deepEqual(nego.termChanges(a, { ...a, annualRent: 66_000_000, rents: { u1: 66_000_000 }, deposit: 5_000_000 }), ["annualRent", "deposit", "unitRents"]);
  assert.deepEqual(nego.termChanges(a, { ...a, to: "2029-03-01", paymentSchedule: "quarterly" }), ["to", "paymentSchedule"]);
  // Same total, other split between the units.
  assert.deepEqual(nego.termChanges({ ...a, rents: { u1: 40, u2: 20 } }, { ...a, rents: { u1: 30, u2: 30 } }), ["unitRents"]);
});

test("rent over a period is pro rata by days and is the dealer's income only", () => {
  assert.equal(nego.rentOverPeriod(36_500_000, "2027-01-01", "2028-01-01"), 36_500_000);
  assert.equal(nego.rentOverPeriod(36_500_000, "2027-01-01", "2027-01-11"), 1_000_000);
  assert.equal(nego.rentOverPeriod(60_000_000, "2027-03-01", "2030-03-01"), Math.round((60_000_000 * 1096) / 365));
});

test("demo transaction parameters are complete and every problem and state has a message in both languages", () => {
  assert.deepEqual(Object.keys(nego.DEMO_TRANSACTION_PARAMETERS).sort(), ["bidMinOpenHours", "holdHours", "offerValidityDays", "offerValidityMaxDays", "tieBreak"]);
  assert.equal(nego.DEMO_TRANSACTION_PARAMETERS.holdHours, 72);
  for (const lang of ["id", "en"]) {
    for (const key of ["error.offer_state", "error.offer_version_stale", "error.offer_expired", "validation.transition.needs_agreed_offer", "validation.transition.needs_reservation", "validation.transition.needs_signed_contract"]) assert.ok(dictionaries[lang][key], `${lang}: ${key}`);
  }
});
