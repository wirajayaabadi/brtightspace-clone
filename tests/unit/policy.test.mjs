// Authorisation policy and workspace navigation. Pure rules, no database. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIONS, BUSINESS_ACTIONS, can, decide } from "../../src/modules/platform/domain/policy.ts";
import { PAGE_ROLES, workspaceNavigation } from "../../src/modules/platform/domain/navigation.ts";
import { ROLES } from "../../src/modules/platform/domain/roles.ts";

const ORG_A = "org-a";
const ORG_B = "org-b";
const actor = (role, over = {}) => ({ accountId: `acc-${role}`, role, state: "active", organizationId: role === "tenant" || role === "dealer" ? ORG_A : null, organizationKind: null, membershipId: "m1", isPic: true, onboardingCompleted: true, ...over });

test("no session and inactive accounts are denied everything", () => {
  for (const action of ACTIONS) {
    assert.equal(can(null, action), false, `null actor: ${action}`);
    for (const state of ["deactivated", "invited", "pending_verification"]) assert.equal(can(actor("manager", { state }), action), false, `${state}: ${action}`);
  }
});

test("administrator: technical administration only, never a business right (AC-091, business rule 24)", () => {
  const admin = actor("admin");
  for (const action of BUSINESS_ACTIONS) {
    for (const target of [{}, { organizationId: ORG_A, mandateActive: true }, { accountId: admin.accountId }]) {
      const d = decide(admin, action, target);
      assert.equal(d.allowed, false, action);
      assert.equal(d.reason, "admin_has_no_business_rights");
    }
  }
  for (const action of ["account.list", "account.invite", "account.set_status", "account.send_reset", "audit.view"]) assert.equal(can(admin, action), true, action);
  for (const role of ROLES.filter((r) => r !== "admin")) for (const action of ["account.list", "account.invite", "account.set_status", "account.send_reset"]) assert.equal(can(actor(role), action), false, `${role}: ${action}`);
});

test("organisation isolation: another organisation's profile, claims and mandates are out of reach (AC-007)", () => {
  for (const role of ["tenant", "dealer"]) {
    const a = actor(role);
    assert.equal(can(a, "organization.profile.update", { organizationId: ORG_A }), true);
    assert.equal(can(a, "organization.profile.update", { organizationId: ORG_B }), false);
    assert.equal(can(a, "organization.read", { organizationId: ORG_B }), false);
    assert.equal(can(a, "claim.read", { organizationId: ORG_B, accountId: "someone-else" }), false);
    assert.equal(can(a, "claim.withdraw", { accountId: "someone-else" }), false);
    assert.equal(can(a, "mandate.relinquish", { organizationId: ORG_B }), false);
    assert.equal(can(actor(role, { isPic: false }), "organization.profile.update", { organizationId: ORG_A }), false, "member who is not PIC");
  }
  assert.equal(can(actor("tenant"), "financial_input.read", { organizationId: ORG_A }), true);
  for (const role of ["manager", "officer", "dealer", "admin"]) assert.equal(can(actor(role, { organizationId: ORG_A }), "financial_input.read", { organizationId: ORG_A }), false, `${role} reads no tenant financial input (business rule 15)`);
});

test("station authority comes from an active mandate, not from ownership or a number (AC-009)", () => {
  const dealer = actor("dealer");
  assert.equal(can(dealer, "station.manage", {}), false);
  assert.equal(can(dealer, "station.manage", { organizationId: ORG_A }), false, "same organisation is not enough");
  assert.equal(can(dealer, "station.manage", { mandateActive: false }), false);
  assert.equal(can(dealer, "station.manage", { mandateActive: true }), true);
  assert.equal(can(actor("dealer", { isPic: false }), "station.manage", { mandateActive: true }), false);
  assert.equal(can(actor("tenant"), "station.manage", { mandateActive: true }), false);
});

test("reviews: NFR only, never on one's own submission; PIC transfer is decided by the Manager (AC-008, AC-092)", () => {
  assert.equal(can(actor("officer"), "claim.review", { accountId: "other" }), true);
  assert.equal(can(actor("manager"), "claim.review", { accountId: "other" }), true);
  assert.equal(decide(actor("officer"), "claim.review", { accountId: "acc-officer" }).reason, "self_review");
  for (const role of ["tenant", "dealer", "admin"]) assert.equal(can(actor(role), "claim.review", { accountId: "other" }), false, role);
  assert.equal(can(actor("manager"), "pic_transfer.review", { accountId: "other" }), true);
  assert.equal(can(actor("manager"), "pic_transfer.review", { accountId: "acc-manager" }), false);
  for (const role of ["officer", "tenant", "dealer", "admin"]) assert.equal(can(actor(role), "pic_transfer.review", { accountId: "other" }), false, role);
  assert.equal(can(actor("tenant"), "pic_transfer.request", { organizationId: ORG_A }), true);
  assert.equal(can(actor("tenant", { isPic: false }), "pic_transfer.request", { organizationId: ORG_A }), false);
  assert.equal(can(actor("tenant"), "pic_transfer.request", { organizationId: ORG_B }), false);
  assert.equal(can(actor("officer"), "offer.award", { mandateActive: true }), false, "an officer never awards");
});

test("navigation: every workspace menu entry opens a page the role may open", () => {
  for (const role of ROLES) {
    const items = workspaceNavigation(actor(role));
    assert.equal(new Set(items.map((i) => i.href)).size, items.length, `${role}: no duplicate entries`);
    for (const item of items) {
      const allowed = PAGE_ROLES[item.href];
      if (allowed) assert.ok(allowed.includes(role), `${role} sees ${item.href} but may not open it`);
    }
    for (const [href, roles] of Object.entries(PAGE_ROLES)) assert.equal(items.some((i) => i.href === href), roles.includes(role), `${role}: ${href}`);
    for (const href of ["/explore", "/map/lahan", "/mitra"]) assert.ok(items.some((i) => i.href === href), `${role}: marketplace link ${href}`);
  }
});

test("expansion plans have one keeper: a tenant's plan is closed to NFR, NFR's working plan is closed to the tenant (EXP-01, DEC-404)", () => {
  const pic = actor("tenant"), member = actor("tenant", { isPic: false });
  const own = { organizationId: ORG_A, keptByNfr: false }, working = { organizationId: ORG_A, keptByNfr: true };
  // The tenant's own plan: its PIC manages, its members read, nobody else.
  assert.deepEqual([can(pic, "plan.manage", own), can(member, "plan.manage", own), can(member, "plan.read", own)], [true, false, true]);
  for (const role of ["officer", "manager", "dealer", "admin"]) for (const action of ["plan.manage", "plan.read"]) assert.equal(can(actor(role), action, own), false, `${role} ${action} on a tenant plan`);
  assert.equal(can(actor("tenant", { organizationId: ORG_B }), "plan.read", own), false);
  // NFR's working plan about the same organisation: the Officer manages, NFR reads, the tenant does neither.
  assert.deepEqual([can(actor("officer"), "plan.manage", working), can(actor("manager"), "plan.manage", working), can(actor("officer"), "plan.read", working), can(actor("manager"), "plan.read", working)], [true, false, true, true]);
  for (const a of [pic, member]) for (const action of ["plan.manage", "plan.read"]) assert.equal(can(a, action, working), false, `tenant ${action} on NFR's working plan`);
  for (const role of ["dealer", "admin"]) assert.equal(can(actor(role), "plan.read", working), false);
});
