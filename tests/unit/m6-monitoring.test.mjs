// Outlet monitoring rules (M6-1 • BI-01, BI-05): observations, the optional turnover figure, reminders and renewal.
import assert from "node:assert/strict";
import { test } from "node:test";
import { canOnboard, daysBetween, issueTransitionProblem, observationProblem, reminderDue, renewalState, stateAfterObservation, turnoverVisibility } from "../../src/modules/monitoring/domain/outlet.ts";
import { can } from "../../src/modules/platform/domain/policy.ts";

const obs = (over = {}) => ({ outletStatus: "operating", openedOn: "2026-06-01", observedOn: "2026-07-01", today: "2026-12-01", status: "operating", side: "nfr", turnover: null, turnoverPeriod: null, shareTurnover: false, ...over });

test("BI-01: an outlet is prepared only under a signed or active contract", () => {
  for (const s of ["signed", "active"]) assert.equal(canOnboard(s), true, s);
  for (const s of ["draft", "in_review", "approved", "expired", "terminated", "cancelled"]) assert.equal(canOnboard(s), false, s);
});

test("BI-01: seeing an outlet trade does not record its opening; before the opening the only observation is 'not open yet'", () => {
  assert.equal(observationProblem(obs({ outletStatus: "onboarding", openedOn: null, status: "not_open" })), null);
  for (const status of ["operating", "paused", "closed"]) {
    assert.deepEqual(observationProblem(obs({ outletStatus: "onboarding", openedOn: null, status })), { field: "status", message: "validation.observation_before_opening" });
  }
  assert.deepEqual(observationProblem(obs({ status: "not_open" })), { field: "status", message: "validation.observation_after_opening" });
  assert.deepEqual(observationProblem(obs({ observedOn: "2026-05-31" })), { field: "observedOn", message: "validation.observation_before_opening_day" });
  assert.equal(observationProblem(obs({ observedOn: "2026-06-01" })), null);
  assert.deepEqual(observationProblem(obs({ observedOn: "2026-12-02" })), { field: "observedOn", message: "validation.date_not_future" });
});

test("AC-089, BR-089: an observation is complete without a turnover figure, and only the tenant states one", () => {
  // No figure at all: valid for every side.
  for (const side of ["nfr", "tenant", "dealer"]) assert.equal(observationProblem(obs({ side })), null, side);
  assert.equal(observationProblem(obs({ side: "tenant", turnover: 45_000_000, turnoverPeriod: "month" })), null);
  // Zero is a figure the tenant may state; it is not what an absent figure means.
  assert.equal(observationProblem(obs({ side: "tenant", turnover: 0, turnoverPeriod: "month" })), null);
  for (const side of ["nfr", "dealer"]) assert.deepEqual(observationProblem(obs({ side, turnover: 1, turnoverPeriod: "month" })), { field: "turnover", message: "validation.turnover_tenant_only" });
  assert.deepEqual(observationProblem(obs({ side: "tenant", turnover: 1 })), { field: "turnoverPeriod", message: "validation.turnover_period" });
  assert.deepEqual(observationProblem(obs({ side: "tenant", turnoverPeriod: "month" })), { field: "turnover", message: "validation.turnover_period" });
  assert.deepEqual(observationProblem(obs({ side: "tenant", shareTurnover: true })), { field: "shareTurnover", message: "validation.turnover_missing" });
});

test("turnover privacy: the tenant reads its own figure, NFR only a shared one, the dealer never", () => {
  assert.equal(turnoverVisibility("tenant", false), "value");
  assert.equal(turnoverVisibility("nfr", true), "value");
  assert.equal(turnoverVisibility("nfr", false), "given_not_shared");
  for (const shared of [true, false]) assert.equal(turnoverVisibility("dealer", shared), "hidden");
});

test("only the newest observation changes the state of the outlet, and nothing reopens an outlet that never opened", () => {
  assert.equal(stateAfterObservation("operating", "paused", true), "paused");
  assert.equal(stateAfterObservation("paused", "operating", true), "operating");
  assert.equal(stateAfterObservation("operating", "closed", true), "closed");
  // An older observation recorded late is history.
  assert.equal(stateAfterObservation("operating", "closed", false), "operating");
  assert.equal(stateAfterObservation("onboarding", "not_open", true), "onboarding");
  assert.equal(stateAfterObservation("onboarding", "operating", true), "onboarding");
});

test("contract expiry reminder: one per threshold, the tightest reached one, never repeated", () => {
  const T = [180, 90, 30];
  assert.equal(reminderDue(200, T, []), null);
  assert.deepEqual(reminderDue(180, T, []), { send: 180, cover: [180] });
  assert.equal(reminderDue(150, T, [180]), null);
  assert.deepEqual(reminderDue(90, T, [180]), { send: 90, cover: [90] });
  assert.deepEqual(reminderDue(30, T, [180, 90]), { send: 30, cover: [30] });
  assert.equal(reminderDue(10, T, [180, 90, 30]), null);
  // A contract first seen 20 days before its end gets one reminder, and the wider thresholds count as sent.
  assert.deepEqual(reminderDue(20, T, []), { send: 30, cover: [30, 90, 180] });
  // The period is over: nothing to remind of.
  assert.equal(reminderDue(0, T, []), null);
  assert.equal(reminderDue(-5, T, []), null);
  // The parameter was widened after a tighter reminder went out: the wider one is not sent late.
  assert.equal(reminderDue(25, [365, 30], [30]), null);
});

test("renewal: only a signed renewal contract is a renewal; an intention or a draft is not", () => {
  const f = (over = {}) => ({ inForce: true, ended: false, daysLeft: 100, windowDays: 180, successor: null, intents: [], ...over });
  assert.equal(renewalState(f({ daysLeft: 400 })), "not_due");
  assert.equal(renewalState(f()), "pending");
  assert.equal(renewalState(f({ intents: ["renew", "renew"] })), "pending");
  assert.equal(renewalState(f({ intents: ["renew", "not_renew"] })), "declined");
  for (const successor of ["draft", "in_review", "approved"]) assert.equal(renewalState(f({ successor })), "in_progress", successor);
  for (const successor of ["signed", "active", "expired", "terminated"]) assert.equal(renewalState(f({ successor })), "renewed", successor);
  // A side said no, and the renewal was signed anyway: the signed contract is the fact.
  assert.equal(renewalState(f({ successor: "signed", intents: ["not_renew"] })), "renewed");
  assert.equal(renewalState(f({ inForce: false, ended: true, daysLeft: -3 })), "lapsed");
  assert.equal(renewalState(f({ inForce: false, ended: true, daysLeft: -3, intents: ["not_renew"] })), "declined");
});

test("commercial issue: a closed issue stays closed", () => {
  assert.equal(issueTransitionProblem("open", "in_progress"), null);
  assert.equal(issueTransitionProblem("open", "resolved"), null);
  assert.equal(issueTransitionProblem("in_progress", "resolved"), null);
  assert.equal(issueTransitionProblem("in_progress", "in_progress"), "same_state");
  assert.equal(issueTransitionProblem("resolved", "in_progress"), "issue_closed");
});

test("days between two dates", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-31"), 30);
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
  assert.equal(daysBetween("2027-01-01", "2026-12-31"), -1);
  assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
});

test("policy M6: who records, who handles, who reads money", () => {
  const a = (role, over = {}) => ({ accountId: `acc-${role}`, role, state: "active", organizationId: role === "tenant" || role === "dealer" ? "org-a" : null, organizationKind: null, membershipId: "m1", isPic: true, onboardingCompleted: true, ...over });
  const own = { organizationId: "org-a" }, other = { organizationId: "org-b" };
  // Outlets: NFR, the tenant's organisation, the mandate holder.
  for (const action of ["monitoring.read", "monitoring.record", "issue.raise"]) {
    for (const role of ["officer", "manager"]) assert.equal(can(a(role), action, other), true, `${role} ${action}`);
    assert.equal(can(a("tenant"), action, own), true);
    assert.equal(can(a("tenant", { isPic: false }), action, own), true, "a member of the tenant records what it saw");
    assert.equal(can(a("tenant"), action, other), false);
    assert.equal(can(a("dealer"), action, { ...other, mandateActive: true }), true);
    assert.equal(can(a("dealer"), action, { ...own, mandateActive: false }), false, "organisation alone is not a mandate");
    assert.equal(can(a("admin"), action, own), false);
  }
  // Saying whether to renew: each side for itself, the tenant through its PIC.
  assert.equal(can(a("tenant"), "renewal.intent", own), true);
  assert.equal(can(a("tenant", { isPic: false }), "renewal.intent", own), false);
  assert.equal(can(a("dealer"), "renewal.intent", { mandateActive: true }), true);
  assert.equal(can(a("dealer"), "renewal.intent", { mandateActive: false }), false);
  // Fees, entitlement, attribution and reports: NFR only. Business rule 21.
  for (const action of ["issue.handle", "economic.read", "economic.record", "attribution.decide", "report.read"]) {
    for (const role of ["officer", "manager"]) assert.equal(can(a(role), action), true, `${role} ${action}`);
    assert.equal(can(a("tenant"), action, own), false, `tenant ${action}`);
    assert.equal(can(a("dealer"), action, { mandateActive: true }), false, `dealer ${action}`);
    assert.equal(can(a("admin"), action), false, `admin ${action}`);
  }
  // An ambiguous receipt is decided by a Manager, not by the person who records receipts.
  assert.equal(can(a("manager"), "economic.resolve"), true);
  for (const role of ["officer", "tenant", "dealer", "admin"]) assert.equal(can(a(role), "economic.resolve", { ...own, mandateActive: true }), false, role);
});
