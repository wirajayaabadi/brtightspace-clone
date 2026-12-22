/**
 * Central authorisation policy. Pure function: no I/O, so it is unit tested exhaustively.
 *
 * Every decision takes the narrowest of: role, organisation, PIC status and, for station
 * actions, an active mandate. Deny by default. The Technical Administrator never receives
 * a business right (business rule 24, BR-091), whatever account it has just activated.
 */
import type { AccountState, OrganizationKind, Role } from "./roles.ts";

export type Actor = {
  accountId: string;
  role: Role;
  state: AccountState;
  organizationId: string | null;
  organizationKind: OrganizationKind | null;
  membershipId: string | null;
  isPic: boolean;
  onboardingCompleted: boolean;
};

export const ACTIONS = [
  "workspace.access",
  // technical administration
  "account.list", "account.invite", "account.set_status", "account.send_reset", "audit.view",
  // organisation and profile
  "organization.read", "organization.profile.update", "organization.search",
  // claims and mandates
  "claim.submit", "claim.withdraw", "claim.review", "claim.read",
  "mandate.revoke", "mandate.relinquish",
  // PIC transfer
  "pic_transfer.request", "pic_transfer.cancel", "pic_transfer.review",
  // business actions on a station or an offer (built in later milestones, rule defined now)
  "station.manage", "offer.award", "bid.submit", "financial_input.read",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Business decisions. An administrator is denied all of these. */
export const BUSINESS_ACTIONS: readonly Action[] = [
  "claim.submit", "claim.withdraw", "claim.review", "mandate.revoke", "mandate.relinquish",
  "pic_transfer.request", "pic_transfer.cancel", "pic_transfer.review",
  "organization.profile.update", "station.manage", "offer.award", "bid.submit", "financial_input.read",
];

export type Target = {
  /** Organisation that owns the object. */
  organizationId?: string | null;
  /** Account that owns or submitted the object. */
  accountId?: string | null;
  /** For station actions: is there a mandate for this actor's membership, valid right now? */
  mandateActive?: boolean;
};

export type Decision = { allowed: boolean; reason: string };
const allow = (reason: string): Decision => ({ allowed: true, reason });
const deny = (reason: string): Decision => ({ allowed: false, reason });

export function decide(actor: Actor | null, action: Action, target: Target = {}): Decision {
  if (!actor) return deny("no_session");
  if (actor.state !== "active") return deny("account_not_active");

  const { role } = actor;
  const sameOrganization = !!actor.organizationId && !!target.organizationId && actor.organizationId === target.organizationId;
  const ownObject = !!target.accountId && target.accountId === actor.accountId;
  const nfr = role === "manager" || role === "officer";

  if (role === "admin" && BUSINESS_ACTIONS.includes(action)) return deny("admin_has_no_business_rights");

  switch (action) {
    case "workspace.access":
      return allow("active_account");

    case "account.list":
    case "account.invite":
    case "account.set_status":
    case "account.send_reset":
      return role === "admin" ? allow("technical_administration") : deny("admin_only");

    case "audit.view":
      // Admin sees technical events, Manager sees review decisions. The query applies the split.
      return role === "admin" || role === "manager" ? allow("reviewer") : deny("no_audit_scope");

    case "organization.read":
      if (sameOrganization) return allow("member");
      return nfr ? allow("nfr_review_scope") : deny("other_organization");

    case "organization.search":
      // Safe projection only (name, kind, verification). Needed to find claim candidates.
      return role !== "admin" ? allow("candidate_search") : deny("admin_only_technical");

    case "organization.profile.update":
      return sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("not_pic_of_organization");

    case "claim.submit":
      return role === "dealer" || role === "tenant" ? allow("own_claim") : deny("external_roles_only");

    case "claim.withdraw":
      return ownObject ? allow("own_claim") : deny("not_own_claim");

    case "claim.read":
      if (ownObject || sameOrganization) return allow("own_or_member");
      return nfr ? allow("nfr_review_scope") : deny("other_organization");

    case "claim.review":
      if (!nfr) return deny("nfr_only");
      return ownObject ? deny("self_review") : allow("independent_reviewer");

    case "mandate.revoke":
      return nfr ? allow("nfr_governance") : deny("nfr_only");

    case "mandate.relinquish":
      return sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("not_pic_of_organization");

    case "pic_transfer.request":
    case "pic_transfer.cancel":
      return role === "tenant" && sameOrganization && actor.isPic ? allow("current_pic") : deny("not_current_pic");

    case "pic_transfer.review":
      if (role !== "manager") return deny("manager_only");
      return ownObject ? deny("self_review") : allow("independent_reviewer");

    case "station.manage":
      // Ownership or a matching station number is never enough (business rules 5, 6, 7).
      return role === "dealer" && actor.isPic && target.mandateActive === true ? allow("active_mandate") : deny("no_active_mandate");

    case "offer.award":
      if (role === "officer") return deny("officer_cannot_award");
      if (role === "manager" || role === "dealer") return target.mandateActive === true ? allow("active_mandate") : deny("no_active_mandate");
      return deny("no_award_right");

    case "bid.submit":
      return role === "tenant" && sameOrganization && actor.isPic ? allow("tenant_pic") : deny("tenant_pic_only");

    case "financial_input.read":
      // Tenant financial input is private to the tenant (business rule 15).
      return role === "tenant" && sameOrganization ? allow("own_private_data") : deny("private_to_tenant");
  }
}

export const can = (actor: Actor | null, action: Action, target: Target = {}): boolean => decide(actor, action, target).allowed;
