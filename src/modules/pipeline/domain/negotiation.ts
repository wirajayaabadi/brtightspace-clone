/**
 * Direct negotiation (NEG-01). Pure rules: who stands where, which version may still be acted on,
 * and when a version is agreed.
 *
 * An offer is a chain of versions. Only the version in force can be approved, refused, answered
 * or withdrawn; an approval never moves to a later version (BR-076). A version is agreed when the
 * tenant and the mandate holder of every station it covers have approved that same version.
 * NFR may write a version as facilitator, which is no approval of anybody.
 */
export const OFFER_STATES = ["open", "agreed", "rejected", "withdrawn", "expired", "void"] as const;
export type OfferState = (typeof OFFER_STATES)[number];
export const VERSION_STATES = ["current", "superseded", "agreed", "rejected", "withdrawn", "expired"] as const;
export type VersionState = (typeof VERSION_STATES)[number];
export const OFFER_SIDES = ["tenant", "dealer", "nfr"] as const;
export type OfferSide = (typeof OFFER_SIDES)[number];
export const PAYMENT_SCHEDULES = ["annual_upfront", "semiannual", "quarterly", "monthly"] as const;
export type PaymentSchedule = (typeof PAYMENT_SCHEDULES)[number];

/** Numbers of the transaction rules. Demo values: DEC-309 and DEC-310 are proposals, not approved policy. */
export type TransactionParameters = {
  /** Hours a reservation holds the space after the last approval. */
  holdHours: number;
  /** Validity of an offer version when its author names none. */
  offerValidityDays: number;
  /** Longest validity an author may name. */
  offerValidityMaxDays: number;
  /** Shortest time between the opening of a bidding round and its deadline. */
  bidMinOpenHours: number;
  /** What happens when the best valid bids are equal. */
  tieBreak: "additional_round" | "earliest_bid";
};
export const DEMO_TRANSACTION_PARAMETERS: TransactionParameters = { holdHours: 72, offerValidityDays: 14, offerValidityMaxDays: 90, bidMinOpenHours: 24, tieBreak: "additional_round" };

export type VersionFacts = { id: string; state: VersionState; validUntil: Date; authorSide: OfferSide };
export type OfferFacts = { status: OfferState; currentVersionId: string | null };

/**
 * May anything still be done with `version` at `now` (server time)? Returns the reason it may not.
 * `version_superseded` is the answer to "accept the first version after a counter offer".
 */
export function versionProblem(offer: OfferFacts, version: VersionFacts, now: Date): "offer_closed" | "version_superseded" | "version_closed" | "version_expired" | null {
  if (version.id !== offer.currentVersionId) return version.state === "superseded" || offer.status === "open" ? "version_superseded" : "offer_closed";
  if (offer.status !== "open") return "offer_closed";
  // Valid until T means: T itself is already too late. An expired version leaves the offer open for a new version.
  if (version.state === "expired" || (version.state === "current" && now.getTime() >= version.validUntil.getTime())) return "version_expired";
  if (version.state !== "current") return "version_closed";
  return null;
}

export type ApprovalFact = { side: "tenant" | "dealer"; stationId: string | null; decision: "approve" | "reject" };

/** The approvals a version still needs: the tenant, and the mandate holder of each station. Empty: agreed. */
export function missingApprovals(stationIds: readonly string[], approvals: readonly ApprovalFact[]): { tenant: boolean; stations: string[] } {
  const ok = approvals.filter((a) => a.decision === "approve");
  return {
    tenant: !ok.some((a) => a.side === "tenant"),
    stations: [...new Set(stationIds)].filter((s) => !ok.some((a) => a.side === "dealer" && a.stationId === s)).sort(),
  };
}
export const isAgreed = (stationIds: readonly string[], approvals: readonly ApprovalFact[]): boolean => {
  const m = missingApprovals(stationIds, approvals);
  return !m.tenant && m.stations.length === 0 && stationIds.length > 0;
};

/** A new version by the side that wrote the version in force is a revision; by another side it is a counter offer. */
export const revisionKind = (previousSide: OfferSide, authorSide: OfferSide): "revision" | "counter" => (previousSide === authorSide ? "revision" : "counter");

/** Only the side that wrote the version in force takes it back. */
export const mayWithdraw = (version: Pick<VersionFacts, "authorSide">, side: OfferSide): boolean => version.authorSide === side;

/** NFR facilitates and never decides the rent: a decision belongs to the tenant or to a mandate holder. */
export const mayDecide = (side: OfferSide): boolean => side === "tenant" || side === "dealer";

export type Terms = { from: string; to: string; annualRent: number; paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null; validUntil: string; rents: Record<string, number> };
const TERM_KEYS = ["from", "to", "annualRent", "paymentSchedule", "deposit", "includedServices", "conditions", "validUntil"] as const;

/** What changed between two versions, for the comparison shown to the parties. Unit rents are compared line by line. */
export function termChanges(before: Terms, after: Terms): string[] {
  const changed: string[] = TERM_KEYS.filter((k) => (before[k] ?? null) !== (after[k] ?? null));
  const units = new Set([...Object.keys(before.rents), ...Object.keys(after.rents)]);
  if ([...units].some((u) => before.rents[u] !== after.rents[u])) changed.push("unitRents");
  return changed;
}

/** Whole days between two calendar dates. */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Rent over the whole period, pro rata by days (365 per year). The dealer's income; no fee of the Group is part of it. */
export const rentOverPeriod = (annualRent: number, from: string, to: string): number => Math.round((annualRent * daysBetween(from, to)) / 365);
