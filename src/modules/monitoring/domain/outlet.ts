/**
 * Outlet monitoring (BI-01, BI-05). Pure rules.
 *
 * Five facts are kept apart: the opportunity was won, the contract was signed, the contract is
 * active, the outlet operates, revenue was realised. An outlet operates only after a person
 * recorded its opening. What is observed afterwards never rewrites that day.
 * The tenant's turnover is optional and an absent figure stays absent (BR-089).
 */
export const OUTLET_STATES = ["onboarding", "operating", "paused", "closed"] as const;
export type OutletState = (typeof OUTLET_STATES)[number];
export const OUTLET_STEPS = ["handover", "fit_out", "permits", "utilities", "ready"] as const;
export type OutletStep = (typeof OUTLET_STEPS)[number];
export const OBSERVATION_STATES = ["operating", "paused", "closed", "not_open"] as const;
export type ObservationState = (typeof OBSERVATION_STATES)[number];
export const TURNOVER_PERIODS = ["month", "quarter", "year"] as const;
export type Side = "nfr" | "tenant" | "dealer";
export const ISSUE_KINDS = ["payment", "operations", "space_condition", "compliance", "dispute", "reconciliation", "other"] as const;
export const ISSUE_SEVERITIES = ["low", "medium", "high"] as const;
export const ISSUE_STATES = ["open", "in_progress", "resolved"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];

/** A contract under which an outlet can be prepared: signed or active. Before the signature there is nothing to prepare for. */
export const canOnboard = (contractStatus: string): boolean => contractStatus === "signed" || contractStatus === "active";

export type ObservationFacts = { outletStatus: OutletState; openedOn: string | null; observedOn: string; today: string; status: ObservationState; side: Side; turnover: number | null; turnoverPeriod: string | null; shareTurnover: boolean };

/**
 * Why an observation cannot be recorded, as the field it concerns and a message key, or null.
 * "Not open yet" is what one sees before the opening; after it the outlet operates, pauses or has closed.
 * Seeing an outlet trade does not record its opening: that is a fact of its own with its own day.
 */
export function observationProblem(f: ObservationFacts): { field: string; message: string } | null {
  if (f.observedOn > f.today) return { field: "observedOn", message: "validation.date_not_future" };
  if (f.outletStatus === "onboarding") {
    if (f.status !== "not_open") return { field: "status", message: "validation.observation_before_opening" };
  } else {
    if (f.status === "not_open") return { field: "status", message: "validation.observation_after_opening" };
    if (f.openedOn && f.observedOn < f.openedOn) return { field: "observedOn", message: "validation.observation_before_opening_day" };
  }
  if (f.turnover !== null && f.side !== "tenant") return { field: "turnover", message: "validation.turnover_tenant_only" };
  if ((f.turnover === null) !== (f.turnoverPeriod === null)) return { field: f.turnover === null ? "turnover" : "turnoverPeriod", message: "validation.turnover_period" };
  if (f.shareTurnover && f.turnover === null) return { field: "shareTurnover", message: "validation.turnover_missing" };
  return null;
}

/**
 * The state of the outlet after an observation. Only the newest observation by its day speaks for
 * the present: an older one recorded late is kept as history and changes nothing.
 */
export function stateAfterObservation(current: OutletState, observed: ObservationState, isNewest: boolean): OutletState {
  if (!isNewest || current === "onboarding" || observed === "not_open") return current;
  return observed;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);
}

/**
 * The reminder to send now, or null. `daysLeft` counts to the first day the space is free again.
 * A threshold is reached when no more days than it are left. The tightest reached threshold that
 * was not sent yet is sent, and every wider one counts as sent with it, so a contract first seen
 * late gets one reminder and not three.
 */
export function reminderDue(daysLeft: number, thresholds: readonly number[], sent: readonly number[]): { send: number; cover: number[] } | null {
  if (daysLeft <= 0) return null;
  const reached = [...new Set(thresholds)].filter((t) => daysLeft <= t && !sent.includes(t)).sort((a, b) => a - b);
  if (reached.length === 0) return null;
  // Nothing is sent again for a wider threshold once a tighter one went out.
  if (sent.some((s) => s <= reached[0])) return null;
  return { send: reached[0], cover: reached };
}

export const RENEWAL_STATES = ["not_due", "pending", "in_progress", "renewed", "declined", "lapsed"] as const;
export type RenewalState = (typeof RENEWAL_STATES)[number];
export type RenewalFacts = {
  /** The contract is signed or active. */
  inForce: boolean;
  /** It ended: its period ran out or it was terminated. */
  ended: boolean;
  daysLeft: number; windowDays: number;
  /** Status of the renewal contract that names this one, if any (cancelled ones do not count). */
  successor: string | null;
  intents: readonly ("renew" | "not_renew")[];
};

/**
 * Where a contract stands on renewal. "Renewed" needs a signed renewal contract: an intention or a
 * draft is not a renewal. A side that said no makes it "declined" until a renewal is signed anyway.
 */
export function renewalState(f: RenewalFacts): RenewalState {
  if (f.successor === "signed" || f.successor === "active" || f.successor === "expired" || f.successor === "terminated") return "renewed";
  if (f.successor) return "in_progress";
  if (f.intents.includes("not_renew")) return "declined";
  if (f.ended) return "lapsed";
  if (!f.inForce || f.daysLeft > f.windowDays) return "not_due";
  return "pending";
}

/** Who may move an issue to which state. Raising is open to the parties; handling and closing is NFR's. */
export function issueTransitionProblem(from: IssueState, to: IssueState): "issue_closed" | "same_state" | null {
  if (from === "resolved") return "issue_closed";
  if (from === to) return "same_state";
  return null;
}

/** What a reader may see of a turnover figure: the tenant its own, NFR only what the tenant shared, the dealer nothing. */
export function turnoverVisibility(reader: Side, shared: boolean): "value" | "given_not_shared" | "hidden" {
  if (reader === "tenant") return "value";
  if (reader === "nfr") return shared ? "value" : "given_not_shared";
  return "hidden";
}
