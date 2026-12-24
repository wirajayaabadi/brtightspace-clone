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
  // commercial master data (M2)
  "station.create", "station.read_workspace", "unit.manage", "tariff.publish", "availability.set", "data.verify", "entitlement.manage",
  // data governance (M2)
  "issue.read", "issue.resolve", "import.read", "import.run", "history.read", "expiry.process",
  // partners, brands, briefs (M2)
  "partner.read", "partner.manage", "brand.manage", "brand.review.propose", "brand.review.decide",
  "brief.read", "brief.draft", "brief.confirm", "brief.record", "shortlist.manage",
  // geospatial intelligence (M3)
  "geo.read", "geo.save_station", "enrichment.manage", "outlet.manage", "outlet.read",
  // analysis configuration, matching (M3)
  "parameter.read", "parameter.publish", "weight_set.publish", "matching.run", "matching.read", "matching.feedback", "matching.evaluate",
  // portfolio optimization and expansion planning (M3)
  "rubric.publish", "assessment.create", "assessment.read", "assessment.validate", "plan.manage", "plan.read",
  // commercial pipeline, private financial feasibility, proposals, messaging (M4)
  "file.upload", "opportunity.create", "opportunity.read", "opportunity.manage", "opportunity.close", "opportunity.advance", "opportunity.unit.decide",
  "simulation.manage", "simulation.share", "simulation.read_shared", "proposal.manage", "proposal.read", "proposal.respond", "proposal.record_response", "thread.participate",
  // commercial transactions: negotiation, bidding, reservation, contract (M5)
  "offer.read", "offer.propose", "offer.decide", "round.manage", "round.read", "round.evaluate",
  "reservation.read", "reservation.create", "reservation.release",
  "contract.read", "contract.draft", "contract.approve", "contract.record_signature", "contract.activate", "contract.end", "contract.renew", "template.read", "template.manage",
  // monitoring, economic contribution, attribution and reports (M6)
  "monitoring.read", "monitoring.record", "issue.raise", "issue.handle", "renewal.intent", "economic.read", "economic.record", "economic.resolve", "attribution.decide", "report.read",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Business decisions. An administrator is denied all of these. */
export const BUSINESS_ACTIONS: readonly Action[] = [
  "claim.submit", "claim.withdraw", "claim.review", "mandate.revoke", "mandate.relinquish",
  "pic_transfer.request", "pic_transfer.cancel", "pic_transfer.review",
  "organization.profile.update", "station.manage", "offer.award", "bid.submit", "financial_input.read",
  "station.create", "station.read_workspace", "unit.manage", "tariff.publish", "availability.set", "data.verify", "entitlement.manage",
  "issue.read", "issue.resolve", "import.read", "import.run", "history.read", "expiry.process",
  "partner.read", "partner.manage", "brand.manage", "brand.review.propose", "brand.review.decide",
  "brief.read", "brief.draft", "brief.confirm", "brief.record", "shortlist.manage",
  "geo.read", "geo.save_station", "enrichment.manage", "outlet.manage", "outlet.read",
  "parameter.read", "parameter.publish", "weight_set.publish", "matching.run", "matching.read", "matching.feedback", "matching.evaluate",
  "rubric.publish", "assessment.create", "assessment.read", "assessment.validate", "plan.manage", "plan.read",
  "file.upload", "opportunity.create", "opportunity.read", "opportunity.manage", "opportunity.close", "opportunity.advance", "opportunity.unit.decide",
  "simulation.manage", "simulation.share", "simulation.read_shared", "proposal.manage", "proposal.read", "proposal.respond", "proposal.record_response", "thread.participate",
  "offer.read", "offer.propose", "offer.decide", "round.manage", "round.read", "round.evaluate",
  "reservation.read", "reservation.create", "reservation.release",
  "contract.read", "contract.draft", "contract.approve", "contract.record_signature", "contract.activate", "contract.end", "contract.renew", "template.read", "template.manage",
  "monitoring.read", "monitoring.record", "issue.raise", "issue.handle", "renewal.intent", "economic.read", "economic.record", "economic.resolve", "attribution.decide", "report.read",
];

export type Target = {
  /** Organisation that owns the object. */
  organizationId?: string | null;
  /** Account that owns or submitted the object. */
  accountId?: string | null;
  /** For station actions: is there a mandate for this actor's membership, valid right now? */
  mandateActive?: boolean;
  /** For partner objects: the organisation is a prospect kept by NFR, nobody has signed in for it yet. */
  prospect?: boolean;
  /** For a record made on a company's behalf: no account is a member of the organisation right now. */
  noAccount?: boolean;
  /** For expansion plans: the plan is NFR's own working plan (true) or the tenant's (false). */
  keptByNfr?: boolean;
  /** For a bidding round: a mandate for the station is on record with somebody, right now. Without one nothing is published. */
  mandateOnRecord?: boolean;
  /** For a bidding round: the actor's organisation holds an invitation to it. */
  invited?: boolean;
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
  const dealerWithMandate = role === "dealer" && actor.isPic && target.mandateActive === true;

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

    // ---- Commercial master data. A dealer acts only on stations it holds a mandate for (business rule 5).
    case "station.create":
      return role === "officer" ? allow("nfr_master_data") : deny("officer_only");

    case "station.read_workspace":
    case "issue.read":
    case "history.read":
      if (nfr) return allow("nfr_governance");
      return dealerWithMandate ? allow("active_mandate") : deny("no_active_mandate");

    case "unit.manage":
    case "availability.set":
    case "data.verify":
      if (role === "officer") return allow("nfr_master_data");
      return dealerWithMandate ? allow("active_mandate") : deny("no_active_mandate");

    case "tariff.publish":
      // The rental tariff is the dealer's commercial decision. NFR does not set it (business rule 24).
      return dealerWithMandate ? allow("active_mandate") : deny("no_active_mandate");

    case "entitlement.manage":
      return role === "officer" ? allow("nfr_master_data") : deny("officer_only");

    // ---- Data governance.
    case "issue.resolve":
    case "import.run":
    case "expiry.process":
      return role === "officer" ? allow("nfr_data_steward") : deny("officer_only");

    case "import.read":
      return nfr ? allow("nfr_governance") : deny("nfr_only");

    // ---- Partners, brands and briefs.
    case "partner.read":
      return nfr ? allow("nfr_governance") : deny("nfr_only");

    case "partner.manage":
      return role === "officer" ? allow("nfr_partner_data") : deny("officer_only");

    case "brand.manage":
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      // An Officer keeps the brands of a prospect until the company signs in and takes over.
      return role === "officer" && target.prospect === true ? allow("prospect_kept_by_nfr") : deny("not_pic_of_organization");

    case "brand.review.propose":
      return role === "officer" ? allow("officer_proposes") : deny("officer_only");

    case "brand.review.decide":
      if (role !== "manager") return deny("manager_only");
      return ownObject ? deny("self_review") : allow("independent_reviewer");

    case "brief.read":
      if (role === "tenant" && sameOrganization) return allow("member");
      return nfr ? allow("nfr_governance") : deny("other_organization");

    case "brief.draft":
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      // An Officer may write down what a tenant conveyed. It stays a draft until the tenant confirms it.
      return role === "officer" ? allow("officer_drafts_for_tenant") : deny("not_pic_of_organization");

    case "brief.confirm":
      // Only the tenant itself states its needs. Nobody confirms a brief on its behalf.
      return role === "tenant" && sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("tenant_pic_only");

    case "brief.record":
      // What a company without any account conveyed to NFR, written down by an Officer with its source (DEC-429).
      // Once somebody of the company has signed in, only that company states its needs.
      if (role !== "officer") return deny("officer_only");
      return target.noAccount === true ? allow("company_without_account") : deny("company_has_account");

    case "shortlist.manage":
      return role === "tenant" ? allow("own_shortlist") : deny("tenant_only");

    // ---- Geospatial intelligence. Location analysis is built from open data and is read by every business role.
    case "geo.read":
    case "geo.save_station":
      return allow("business_role");

    case "enrichment.manage":
    case "matching.evaluate":
      return role === "officer" ? allow("nfr_data_steward") : deny("officer_only");

    case "outlet.manage":
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      return role === "officer" && target.prospect === true ? allow("prospect_kept_by_nfr") : deny("not_pic_of_organization");

    case "outlet.read":
      // Declared outlets are private to the brand's organisation (BR-039). NFR sees them only for a prospect it keeps.
      if (role === "tenant" && sameOrganization) return allow("member");
      return role === "officer" && target.prospect === true ? allow("prospect_kept_by_nfr") : deny("private_to_organization");

    // ---- Analysis configuration. Weights, thresholds and rubrics are NFR's to set; a Manager publishes them.
    case "parameter.read":
      return nfr ? allow("nfr_governance") : deny("nfr_only");

    case "parameter.publish":
    case "weight_set.publish":
    case "rubric.publish":
      return role === "manager" ? allow("manager_publishes") : deny("manager_only");

    // ---- Matching. A tenant works on the briefs of its own organisation; NFR explores any confirmed brief.
    case "matching.run":
    case "matching.read":
    case "matching.feedback":
      if (role === "tenant" && sameOrganization) return allow("member");
      return nfr ? allow("nfr_governance") : deny("other_organization");

    // ---- Portfolio Optimization is NFR's own prioritisation. It is not shown to tenants or dealers.
    case "assessment.create":
    case "assessment.read":
      return nfr ? allow("nfr_governance") : deny("nfr_only");

    case "assessment.validate":
      if (role !== "manager") return deny("manager_only");
      return ownObject ? deny("self_review") : allow("independent_reviewer");

    // ---- Expansion plans have one keeper. A tenant's plan is private to its organisation. A plan an Officer
    // prepares for a partner is NFR's working plan: the tenant does not read it, it reaches the tenant as a proposal.
    case "plan.manage":
      if (role === "tenant") return sameOrganization && actor.isPic && target.keptByNfr !== true ? allow("pic_of_organization") : deny("not_pic_of_organization");
      return role === "officer" && target.keptByNfr === true ? allow("kept_by_nfr") : deny("not_pic_of_organization");

    case "plan.read":
      // A tenant's plan may carry its own budget assumptions (business rule 15): NFR reads only the plans it keeps itself.
      if (role === "tenant") return sameOrganization && target.keptByNfr !== true ? allow("member") : deny("private_to_keeper");
      return nfr && target.keptByNfr === true ? allow("kept_by_nfr") : deny("private_to_organization");

    // ---- Private files. What a file may be read by is decided from the object it belongs to, at each download (G08).
    case "file.upload":
    case "thread.participate":
      // Membership of the thread, and the right to the object a file is attached to, are checked by the use case.
      return allow("business_role");

    // ---- Commercial pipeline. An opportunity exists only by a recorded promotion (business rule 23).
    case "opportunity.create":
      if (nfr) return allow("nfr_pipeline");
      return role === "tenant" && sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("not_pic_of_organization");

    case "opportunity.read":
      if (nfr) return allow("nfr_pipeline");
      if (role === "tenant" && sameOrganization) return allow("member");
      // A dealer reads an opportunity only through a unit of a station it holds a mandate for.
      return dealerWithMandate ? allow("active_mandate") : deny("no_scope");

    case "opportunity.manage":
      return nfr ? allow("nfr_pipeline") : deny("nfr_only");

    case "opportunity.close":
    case "opportunity.advance":
      // NFR closes or advances a case it manages; the tenant's PIC speaks for the tenant's own interest.
      if (nfr) return allow("nfr_pipeline");
      return role === "tenant" && sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("not_pic_of_organization");

    case "opportunity.unit.decide":
      // Only the dealer says whether its own space may be offered (flow F01 step 05, business rule 5).
      return dealerWithMandate ? allow("active_mandate") : deny("no_active_mandate");

    // ---- Financial feasibility is the tenant's private work (business rule 15). NFR reads only what a grant names.
    case "simulation.manage":
      return role === "tenant" && sameOrganization ? allow("own_private_data") : deny("private_to_tenant");

    case "simulation.share":
      return role === "tenant" && sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("tenant_pic_only");

    case "simulation.read_shared":
      // Entry to the shared projection. Which metrics come back is decided per grant, per reader, per request.
      return nfr ? allow("by_grant_only") : deny("nfr_only");

    // ---- Proposals are NFR's offer to one organisation. The recipient reads the sent version only.
    case "proposal.manage":
      return nfr ? allow("nfr_pipeline") : deny("nfr_only");

    case "proposal.read":
      if (nfr) return allow("nfr_pipeline");
      return role === "tenant" && sameOrganization ? allow("recipient") : deny("other_organization");

    case "proposal.respond":
      return role === "tenant" && sameOrganization && actor.isPic ? allow("pic_of_organization") : deny("tenant_pic_only");

    case "proposal.record_response":
      // An answer the recipient gave outside the application, recorded with its source (DEC-429). It opens or closes
      // a discussion and commits nothing. A recipient that has an account answers for itself.
      if (role !== "officer") return deny("officer_only");
      return target.noAccount === true ? allow("company_without_account") : deny("company_has_account");

    // ---- Commercial transactions (M5). The rent is agreed between the tenant and the mandate holder.
    // NFR facilitates and keeps the record; its word alone never commits a space (business rules 5 and 24).
    case "offer.read":
    case "reservation.read":
    case "contract.read":
      if (nfr) return allow("nfr_pipeline");
      if (role === "tenant" && sameOrganization) return allow("member");
      return dealerWithMandate ? allow("active_mandate") : deny("no_scope");

    case "offer.propose":
    case "reservation.create":
    case "reservation.release":
      if (nfr) return allow("nfr_facilitates");
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      return dealerWithMandate ? allow("active_mandate") : deny("not_a_party");

    case "offer.decide":
      // Approving or refusing a version is a decision of a party. An Officer or Manager cannot make it for them.
      if (nfr) return deny("nfr_does_not_decide_rent");
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      return dealerWithMandate ? allow("active_mandate") : deny("not_a_party");

    case "round.manage":
      // The mandate holder runs its own round. NFR may run one only for a station whose mandate is on record.
      if (dealerWithMandate) return allow("active_mandate");
      return nfr && target.mandateOnRecord === true ? allow("nfr_organises_for_mandate_holder") : deny("no_mandate_on_record");

    case "round.read":
      if (nfr) return allow("nfr_pipeline");
      if (dealerWithMandate) return allow("active_mandate");
      return role === "tenant" && target.invited === true ? allow("invited") : deny("not_invited");

    case "round.evaluate":
      // Reading the comparison after closing and recording a recommendation. The award itself is "offer.award".
      if (nfr) return allow("nfr_evaluator");
      return dealerWithMandate ? allow("active_mandate") : deny("not_evaluator");

    case "contract.draft":
    case "contract.record_signature":
    case "contract.activate":
    case "contract.renew":
    case "template.read":
      return nfr ? allow("nfr_contract_administration") : deny("nfr_only");

    case "contract.approve":
      // A document version is approved by the tenant, by the mandate holder and by a Manager. An Officer prepares, it does not approve.
      if (role === "manager") return allow("manager_approves");
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      return dealerWithMandate ? allow("active_mandate") : deny("not_a_party");

    case "contract.end":
    case "template.manage":
      return role === "manager" ? allow("manager_only_decision") : deny("manager_only");

    // ---- Monitoring, economic contribution and reports (M6). "outlet.read" (M3) is the tenant's own outlet list, a different thing.
    case "monitoring.read":
      if (nfr) return allow("nfr_monitoring");
      if (role === "tenant" && sameOrganization) return allow("member");
      return dealerWithMandate ? allow("active_mandate") : deny("no_scope");

    case "monitoring.record":
    case "issue.raise":
      // The people who can see the outlet record what they saw: NFR, the tenant's organisation, the mandate holder.
      if (nfr) return allow("nfr_monitoring");
      if (role === "tenant" && sameOrganization) return allow("member");
      return dealerWithMandate ? allow("active_mandate") : deny("not_a_party");

    case "renewal.intent":
      // Each side speaks for itself. Saying "renew" commits nothing; the renewal is a contract of its own.
      if (nfr) return allow("nfr_side");
      if (role === "tenant" && sameOrganization && actor.isPic) return allow("pic_of_organization");
      return dealerWithMandate ? allow("active_mandate") : deny("not_a_party");

    case "issue.handle":
    case "economic.read":
    case "economic.record":
    case "attribution.decide":
    case "report.read":
      // Fees and Pertamina's entitlement are not shown to the tenant or the dealer (business rule 21).
      return nfr ? allow("nfr_monitoring") : deny("nfr_only");

    case "economic.resolve":
      // The person who records a receipt does not also decide an ambiguous one: that is a Manager's decision.
      return role === "manager" ? allow("manager_only_decision") : deny("manager_only");
  }
}

export const can = (actor: Actor | null, action: Action, target: Target = {}): boolean => decide(actor, action, target).allowed;
