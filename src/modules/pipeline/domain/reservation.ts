/**
 * Reservation (AST-05, AST-06). Pure rules.
 *
 * A reservation is a hold on the physical cells of the agreed units for the agreed period. Only an
 * agreement that is complete and still stands can trigger it (AC-021): the tenant and the mandate
 * holder of every station approved the same offer version, and the opportunity is Selected.
 * The duration of the hold is a parameter (DEC-310 is a proposal: 72 hours is a demo value).
 */
export const RESERVATION_STATES = ["held", "converted", "released", "expired"] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];

/** When a hold made at `now` runs out. */
export const holdExpiry = (now: Date, holdHours: number): Date => new Date(now.getTime() + holdHours * 3_600_000);

/** A hold counts while it is held and its time has not run out. At the moment of expiry it no longer counts. */
export const isHoldLive = (status: ReservationState, holdExpiresAt: Date, now: Date): boolean => status === "held" && now.getTime() < holdExpiresAt.getTime();

export type HoldFacts = {
  opportunityState: string;
  /** The offer version the opportunity was selected on. */
  agreedVersionId: string | null;
  offerState: string | null; versionState: string | null;
  /** Both parties approved that version: the tenant and the mandate holder of every station. */
  approvalsComplete: boolean;
  /** Every mandate that approved for the dealer side still stands. */
  mandatesStand: boolean;
  /** The units of the agreed version are still exactly the units of the case. */
  unitsUnchanged: boolean;
};

/** Why no hold can be made, or null. The first reason that applies. */
export function holdProblem(f: HoldFacts): "not_selected" | "no_agreed_version" | "agreement_not_in_force" | "approval_incomplete" | "mandate_ended" | "unit_set_changed" | null {
  if (f.opportunityState !== "selected") return "not_selected";
  if (!f.agreedVersionId) return "no_agreed_version";
  if (f.offerState !== "agreed" || f.versionState !== "agreed") return "agreement_not_in_force";
  if (!f.approvalsComplete) return "approval_incomplete";
  if (!f.mandatesStand) return "mandate_ended";
  if (!f.unitsUnchanged) return "unit_set_changed";
  return null;
}
