/**
 * Lifecycle of a commercial opportunity (Paket 2 section 06). Pure module.
 *
 * Candidate → Qualified → Proposed → Negotiating → Selected → Reserved → Won, with Lost and
 * Cancelled reachable from every open state. A candidate is not a stored opportunity: it is a
 * matching result that nobody has promoted yet. Promotion creates the opportunity as Qualified.
 *
 * M4 built the steps up to Negotiating. Since M5 the last three states are reached by the thing
 * they stand for and by nothing else: Selected by an offer version both parties approved (or an
 * accepted award), Reserved by a hold in the allocation ledger, Won by a signed contract whose
 * contractual allocation was recorded in the same commit. None of them can be set by hand.
 */
import crypto from "node:crypto";

export const OPPORTUNITY_STATES = ["qualified", "proposed", "negotiating", "selected", "reserved", "won", "lost", "cancelled"] as const;
export type OpportunityState = (typeof OPPORTUNITY_STATES)[number];
export const OPEN_STATES: readonly OpportunityState[] = ["qualified", "proposed", "negotiating", "selected", "reserved"];
export const CLOSED_STATES: readonly OpportunityState[] = ["won", "lost", "cancelled"];
/** Columns of the board, in order. `candidate` holds matching results that are not opportunities. */
export const PIPELINE_COLUMNS = ["candidate", "qualified", "proposed", "negotiating", "selected", "reserved", "won"] as const;

export const isOpen = (state: string): boolean => (OPEN_STATES as readonly string[]).includes(state);

export const LEAD_SOURCES = ["nfr_outbound", "tenant_interest", "dealer_referral", "matching", "expansion_plan", "renewal", "other"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** Lost: another party declined. Cancelled: the process itself was stopped. The lists are working lists, not policy. */
export const LOST_REASONS = ["tenant_declined", "dealer_declined", "terms_not_agreed", "unit_unavailable", "requirements_not_met", "other_location_chosen", "no_response", "other"] as const;
export const CANCEL_REASONS = ["duplicate", "brief_revoked", "data_error", "strategy_change", "mandate_ended", "other"] as const;
export type CloseReason = (typeof LOST_REASONS)[number] | (typeof CANCEL_REASONS)[number];

export const ACTIVITY_KINDS = ["call", "meeting", "message", "document", "site_survey", "other"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const SURVEY_RESULTS = ["suitable", "conditional", "unsuitable"] as const;
export const SURVEY_FINDINGS = ["access", "visibility", "utilities", "condition"] as const;
export const SURVEY_RATINGS = ["good", "fair", "poor"] as const;

/** Who is asking, in the terms the lifecycle cares about. */
export type Party = "nfr" | "tenant_pic" | "tenant_member" | "dealer";

export type TransitionCheck = { allowed: true; reasonCodes: readonly string[] | null } | { allowed: false; problem: string };

/**
 * May `party` move an opportunity from `from` to `to` by hand?
 *
 * - `proposed` is reached only by sending a proposal: there is no hand-made "proposed".
 * - `negotiating` is reached when the tenant accepts to discuss, or NFR records that it did.
 * - `selected`, `reserved` and `won` are never recorded by hand: they follow an agreed offer, a reservation and a signed contract.
 * - `lost` is recorded by NFR or by the tenant itself; `cancelled` by NFR only.
 */
export function manualTransition(from: string, to: string, party: Party): TransitionCheck {
  if (!(OPPORTUNITY_STATES as readonly string[]).includes(to)) return { allowed: false, problem: "unknown_target" };
  if (!isOpen(from)) return { allowed: false, problem: "closed" };
  if (from === to) return { allowed: false, problem: "same_state" };
  switch (to as OpportunityState) {
    case "qualified":
      return { allowed: false, problem: "no_way_back" };
    case "proposed":
      return { allowed: false, problem: "needs_sent_proposal" };
    case "negotiating":
      if (from !== "proposed") return { allowed: false, problem: "needs_sent_proposal" };
      return party === "nfr" || party === "tenant_pic" ? { allowed: true, reasonCodes: null } : { allowed: false, problem: "not_a_party_to_decide" };
    case "selected":
      return { allowed: false, problem: "needs_agreed_offer" };
    case "reserved":
      return { allowed: false, problem: "needs_reservation" };
    case "won":
      return { allowed: false, problem: "needs_signed_contract" };
    case "lost":
      return party === "nfr" || party === "tenant_pic" ? { allowed: true, reasonCodes: LOST_REASONS } : { allowed: false, problem: "not_a_party_to_decide" };
    case "cancelled":
      return party === "nfr" ? { allowed: true, reasonCodes: CANCEL_REASONS } : { allowed: false, problem: "nfr_only" };
  }
}

/** Problems that are a missing later milestone, not a wrong request. Empty since M5: every state has its use case. */
export const NOT_YET_AVAILABLE: readonly string[] = [];

/**
 * Identity of "the same combination": business format, period and the set of units, whatever the
 * order they were given in (BR-065). Two promotions with the same key are one case.
 */
export function combinationKey(formatId: string, from: string, to: string, unitIds: readonly string[]): string {
  const units = [...new Set(unitIds.map((u) => u.toLowerCase()))].sort();
  return crypto.createHash("sha256").update(`${formatId.toLowerCase()}|${from}|${to}|${units.join(",")}`).digest("hex");
}

/** Reasons a candidate cannot be promoted yet. Empty means it may be. Codes are shown to the reader as they are. */
export type UnitFacts = {
  unitId: string; lifecycle: string; onHold: boolean; availability: string; mandateOpen: boolean;
  /** Eligibility in the current official evaluation of the brief. Null: the unit was not evaluated. */
  eligibility: string | null; resultStale: boolean; committed: boolean;
};
export function promotionHolds(u: UnitFacts): string[] {
  const holds: string[] = [];
  if (u.lifecycle !== "active") holds.push("unit_retired");
  if (u.onHold) holds.push("unit_under_review");
  if (u.availability === "not_offered") holds.push("unit_not_offered");
  if (u.committed) holds.push("unit_committed_in_period");
  // The dealer's authority over the space must be clear before anybody is told it can be offered.
  if (!u.mandateOpen) holds.push("no_mandate_holder");
  if (u.eligibility === null) holds.push("not_evaluated");
  else if (u.resultStale) holds.push("evaluation_stale");
  // A failed or unclear mandatory requirement is never outweighed by anything else (business rule 12).
  else if (u.eligibility !== "eligible") holds.push(`not_eligible:${u.eligibility}`);
  return holds;
}

/** What is left of an opportunity after units were declined or rejected. */
export function closureAfterUnits(states: readonly string[]): "open" | "dealer_declined" | "tenant_declined" {
  if (states.some((s) => s === "active")) return "open";
  // Every unit is out. The case is lost for the reason of the last party that refused all that was left.
  return states.some((s) => s === "rejected") ? "tenant_declined" : "dealer_declined";
}
