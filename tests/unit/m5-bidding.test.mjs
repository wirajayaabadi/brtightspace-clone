// NEG-02 .. NEG-05, G05: the pure rules of invitation-based bidding.
import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptsBids, awardProblem, isLate, isLiveRound, mayCancel, participantResult, recommend, validBids } from "../../src/modules/pipeline/domain/bidding.ts";

const T = (s) => new Date(`2027-03-01T${s}Z`);
const DEADLINE = T("10:00:00.000");
const NOW = T("12:00:00.000");
const bid = (org, rent, at, extra = {}) => ({ versionId: `v-${org}`, organizationId: org, annualRent: rent, receivedAt: T(at), validUntil: new Date("2027-03-15T10:00:00Z"), withdrawn: false, ...extra });

test("BR-078: a bid received exactly at the deadline is late", () => {
  assert.equal(isLate(T("09:59:59.999"), DEADLINE), false);
  assert.equal(isLate(DEADLINE, DEADLINE), true);
  assert.equal(isLate(T("10:00:00.001"), DEADLINE), true);
  assert.equal(acceptsBids("open", DEADLINE, T("09:00:00")), true);
  // The stored status may still say open for a moment after the deadline: the clock decides.
  assert.equal(acceptsBids("open", DEADLINE, DEADLINE), false);
  for (const s of ["draft", "closed", "evaluated", "awarded", "no_award", "cancelled"]) assert.equal(acceptsBids(s, DEADLINE, T("09:00:00")), false);
});

test("only bids that were not taken back and still bind are valid", () => {
  const bids = [bid("a", 60, "08:00:00"), bid("b", 70, "08:30:00", { withdrawn: true }), bid("c", 80, "09:00:00", { validUntil: NOW })];
  assert.deepEqual(validBids(bids, NOW).map((b) => b.organizationId), ["a"]);
});

test("G05: no valid bid, one valid bid and several bids lead to different outcomes", () => {
  assert.deepEqual(recommend([], "additional_round", NOW), { outcome: "no_valid_bid", versionId: null, ranking: [], tied: [] });
  assert.equal(recommend([bid("a", 60, "08:00:00", { withdrawn: true })], "additional_round", NOW).outcome, "no_valid_bid");
  const single = recommend([bid("a", 60, "08:00:00"), bid("b", 99, "08:10:00", { withdrawn: true })], "additional_round", NOW);
  // One bid is no competition: nobody is recommended, however high it is.
  assert.deepEqual([single.outcome, single.versionId, single.ranking.length], ["single_bid", null, 1]);
  const several = recommend([bid("a", 60, "08:00:00"), bid("b", 72, "09:30:00"), bid("c", 66, "08:10:00")], "additional_round", NOW);
  assert.deepEqual([several.outcome, several.versionId], ["winner", "v-b"]);
  assert.deepEqual(several.ranking.map((r) => [r.organizationId, r.rank]), [["b", 1], ["c", 2], ["a", 3]]);
});

test("G05: equal highest bids follow the rule announced with the round", () => {
  const bids = [bid("a", 70, "09:00:00"), bid("b", 70, "08:00:00"), bid("c", 60, "07:00:00")];
  const extra = recommend(bids, "additional_round", NOW);
  assert.deepEqual([extra.outcome, extra.versionId, extra.tied.sort()], ["tie", null, ["a", "b"]]);
  assert.deepEqual(extra.ranking.map((r) => r.rank), [1, 1, 3]);
  const earliest = recommend(bids, "earliest_bid", NOW);
  assert.deepEqual([earliest.outcome, earliest.versionId], ["winner", "v-b"]);
  // Received at the same instant, "earliest" decides nothing: the tie stays a tie.
  const same = recommend([bid("a", 70, "08:00:00"), bid("b", 70, "08:00:00")], "earliest_bid", NOW);
  assert.equal(same.outcome, "tie");
});

test("BR-079: the mandate holder may select any valid bid, but not across a single bid or an unresolved tie", () => {
  const rec = recommend([bid("a", 60, "08:00:00"), bid("b", 72, "09:30:00")], "additional_round", NOW);
  assert.equal(awardProblem("evaluated", rec, "v-b"), null);
  // The ranking recommends and binds nobody: the second bid can be selected as well, with a reason.
  assert.equal(awardProblem("evaluated", rec, "v-a"), null);
  assert.equal(awardProblem("evaluated", rec, "v-x"), "bid_not_valid");
  for (const s of ["draft", "open", "closed", "awarded", "no_award", "cancelled"]) assert.equal(awardProblem(s, rec, "v-b"), "round_not_evaluated");
  assert.equal(awardProblem("evaluated", recommend([bid("a", 60, "08:00:00")], "additional_round", NOW), "v-a"), "single_bid");
  assert.equal(awardProblem("evaluated", recommend([bid("a", 60, "08:00:00"), bid("b", 60, "09:00:00")], "additional_round", NOW), "v-a"), "tie_unresolved");
  assert.equal(awardProblem("evaluated", recommend([], "additional_round", NOW), "v-a"), "bid_not_valid");
});

test("a round can be cancelled until its selection has been accepted", () => {
  for (const s of ["draft", "open", "closed", "evaluated", "awarded"]) assert.equal(mayCancel(s, false), true);
  assert.equal(mayCancel("awarded", true), false);
  for (const s of ["no_award", "cancelled"]) assert.equal(mayCancel(s, false), false);
  assert.deepEqual(["draft", "open", "closed", "evaluated", "awarded", "no_award", "cancelled"].map(isLiveRound), [false, true, true, true, true, false, false]);
});

test("a participant learns its own result only, and the others only when the selection is final", () => {
  const base = { outcome: null, awardStatus: null, isAwardee: false, tied: false };
  assert.equal(participantResult({ ...base, status: "open" }), "pending");
  assert.equal(participantResult({ ...base, status: "evaluated", outcome: "winner" }), "pending");
  assert.equal(participantResult({ ...base, status: "awarded", awardStatus: "selected", isAwardee: true }), "selected");
  // Not yet accepted: another participant is told nothing, because another bid may still be selected.
  assert.equal(participantResult({ ...base, status: "awarded", awardStatus: "selected" }), "pending");
  assert.equal(participantResult({ ...base, status: "awarded", awardStatus: "accepted", isAwardee: true }), "won");
  assert.equal(participantResult({ ...base, status: "awarded", awardStatus: "accepted" }), "not_selected");
  assert.equal(participantResult({ ...base, status: "no_award", outcome: "no_valid_bid" }), "no_award");
  assert.equal(participantResult({ ...base, status: "no_award", outcome: "additional_round", tied: true }), "additional_round");
  assert.equal(participantResult({ ...base, status: "no_award", outcome: "additional_round" }), "no_award");
  assert.equal(participantResult({ ...base, status: "cancelled" }), "cancelled");
});
