// Reservation rules (AST-05): what makes a hold possible, and when a hold stops counting.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdExpiry, holdProblem, isHoldLive } from "../../src/modules/pipeline/domain/reservation.ts";

const ok = { opportunityState: "selected", agreedVersionId: "v1", offerState: "agreed", versionState: "agreed", approvalsComplete: true, mandatesStand: true, unitsUnchanged: true };

test("AC-021: only a complete agreement that still stands makes a hold possible", () => {
  assert.equal(holdProblem(ok), null);
  // Interest, a proposal, a negotiation and a survey hold nothing.
  for (const state of ["qualified", "proposed", "negotiating", "reserved", "won", "lost", "cancelled"]) assert.equal(holdProblem({ ...ok, opportunityState: state }), "not_selected");
  assert.equal(holdProblem({ ...ok, agreedVersionId: null }), "no_agreed_version");
  assert.equal(holdProblem({ ...ok, offerState: "withdrawn" }), "agreement_not_in_force");
  assert.equal(holdProblem({ ...ok, versionState: "superseded" }), "agreement_not_in_force");
  assert.equal(holdProblem({ ...ok, approvalsComplete: false }), "approval_incomplete");
  assert.equal(holdProblem({ ...ok, mandatesStand: false }), "mandate_ended");
  assert.equal(holdProblem({ ...ok, unitsUnchanged: false }), "unit_set_changed");
  // The first reason that applies is the one reported.
  assert.equal(holdProblem({ ...ok, opportunityState: "negotiating", approvalsComplete: false, mandatesStand: false }), "not_selected");
});

test("a hold lasts the configured number of hours and no longer counts at the moment it runs out", () => {
  const made = new Date("2027-03-01T08:00:00Z");
  assert.equal(holdExpiry(made, 72).toISOString(), "2027-03-04T08:00:00.000Z");
  assert.equal(holdExpiry(made, 1).toISOString(), "2027-03-01T09:00:00.000Z");
  const ends = holdExpiry(made, 72);
  assert.equal(isHoldLive("held", ends, new Date(ends.getTime() - 1)), true);
  assert.equal(isHoldLive("held", ends, ends), false);
  assert.equal(isHoldLive("held", ends, new Date(ends.getTime() + 1)), false);
  for (const status of ["released", "expired", "converted"]) assert.equal(isHoldLive(status, ends, made), false);
});
