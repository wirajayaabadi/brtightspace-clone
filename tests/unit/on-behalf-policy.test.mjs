// Records made on behalf of a company without an account (DEC-429): who may make them, and when no more.
// Run: node --test tests/unit/on-behalf-policy.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, BUSINESS_ACTIONS, can, decide } from "../../src/modules/platform/domain/policy.ts";

const ORG = "00000000-0000-4000-8000-0000000000aa";
const actor = (role, extra = {}) => ({ accountId: `acc-${role}`, role, state: "active", organizationId: role === "tenant" || role === "dealer" ? ORG : null, organizationKind: null, membershipId: "m1", isPic: true, ...extra });
const roles = ["officer", "manager", "tenant", "dealer", "admin"];
const NEW = ["brief.record", "proposal.record_response"];

test("only an Officer records on behalf of a company, and only while the company has no account", () => {
  for (const action of NEW) {
    assert.deepEqual(roles.map((r) => can(actor(r), action, { organizationId: ORG, noAccount: true })), [true, false, false, false, false], action);
    assert.deepEqual(roles.map((r) => can(actor(r), action, { organizationId: ORG, noAccount: false })), [false, false, false, false, false], action);
    assert.equal(decide(actor("officer"), action, { organizationId: ORG, noAccount: true }).reason, "company_without_account");
    assert.equal(decide(actor("officer"), action, { organizationId: ORG, noAccount: false }).reason, "company_has_account");
    // Without the fact the answer is no: the caller must have looked.
    assert.equal(can(actor("officer"), action, { organizationId: ORG }), false);
    assert.equal(decide(actor("manager"), action, { organizationId: ORG, noAccount: true }).reason, "officer_only");
    assert.ok(ACTIONS.includes(action) && BUSINESS_ACTIONS.includes(action), `${action} is a business action: an administrator is denied`);
  }
});

test("recording on behalf opens no other door: the company's own decisions stay the company's", () => {
  const target = { organizationId: ORG, noAccount: true, prospect: true };
  // An Officer still cannot confirm a brief as the company, answer as the recipient, or decide a rent.
  for (const action of ["brief.confirm", "proposal.respond", "offer.decide", "simulation.manage"]) assert.equal(can(actor("officer"), action, target), false, action);
  // The PIC of the company keeps every one of them.
  for (const action of ["brief.confirm", "proposal.respond", "offer.decide"]) assert.equal(can(actor("tenant"), action, { organizationId: ORG }), true, action);
  // A member who is not the PIC does not answer for the company either.
  assert.equal(can(actor("tenant", { isPic: false }), "proposal.respond", { organizationId: ORG }), false);
});
