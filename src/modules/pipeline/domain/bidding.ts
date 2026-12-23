/**
 * Invitation-based bidding (NEG-02 .. NEG-05, G05). Pure rules.
 *
 * A round puts one commercial object (units of one station, one period, one set of terms) to the
 * tenants that were invited. They compete on the rental rate only. Bids are sealed. The ranking is
 * a recommendation: the mandate holder selects, and the selected tenant accepts.
 *
 * Every rule that DEC-309 leaves open (single bid, tie, no valid bid, withdrawal of the winner,
 * replacement, cancellation) is applied here as a working assumption, not as approved policy.
 */
export const ROUND_STATES = ["draft", "open", "closed", "evaluated", "awarded", "no_award", "cancelled"] as const;
export type RoundState = (typeof ROUND_STATES)[number];
export const ROUND_OUTCOMES = ["winner", "no_valid_bid", "single_bid", "tie", "direct_negotiation", "additional_round", "not_awarded"] as const;
export type RoundOutcome = (typeof ROUND_OUTCOMES)[number];
export const TIE_BREAKS = ["additional_round", "earliest_bid"] as const;
export type TieBreak = (typeof TIE_BREAKS)[number];

/** A bid received exactly at the deadline is late (BR-078). Both times come from the database server. */
export const isLate = (receivedAt: Date, deadline: Date): boolean => receivedAt.getTime() >= deadline.getTime();

/** A round whose deadline has passed takes no bid, whatever its stored status still says. */
export const acceptsBids = (status: RoundState, deadline: Date, now: Date): boolean => status === "open" && !isLate(now, deadline);

/** States in which a round still occupies its units and its participants: nothing else is opened on them. */
export const isLiveRound = (status: RoundState): boolean => status === "open" || status === "closed" || status === "evaluated" || status === "awarded";
/** A round can be cancelled until its selection has been accepted. */
export const mayCancel = (status: RoundState, awardAccepted: boolean): boolean => status === "draft" || (isLiveRound(status) && !awardAccepted);

export type BidFact = {
  versionId: string; organizationId: string;
  /** Total rent per year: the only thing a round compares. */
  annualRent: number;
  /** When the server received the version that counts. */
  receivedAt: Date;
  /** The bid binds its author until then. */
  validUntil: Date;
  /** The bid was taken back, or its author is no longer in the round. */
  withdrawn: boolean;
};

/** Bids that count at `now`: not taken back and still binding. Lateness never gets this far: a late bid is not stored. */
export const validBids = (bids: readonly BidFact[], now: Date): BidFact[] => bids.filter((b) => !b.withdrawn && now.getTime() < b.validUntil.getTime());

export type Ranked = { versionId: string; organizationId: string; annualRent: number; receivedAt: Date; rank: number };
export type Recommendation = {
  outcome: "winner" | "no_valid_bid" | "single_bid" | "tie";
  /** The bid the evaluation recommends. Null unless the outcome is `winner`. A recommendation binds nobody (BR-079). */
  versionId: string | null;
  /** Valid bids, highest rent first. Equal rents share a rank. */
  ranking: Ranked[];
  /** Organisations whose bids share the first rank, when the tie is not resolved by the announced rule. */
  tied: string[];
};

/**
 * What the evaluation of a closed round recommends.
 * - no valid bid: no winner;
 * - one valid bid: no winner by competition, the bid may be taken into direct negotiation;
 * - several: the highest rent; equal highest rents follow the tie rule announced with the round
 *   (`earliest_bid`: the one received first; `additional_round`: a new round among the tied).
 */
export function recommend(bids: readonly BidFact[], tieBreak: TieBreak, now: Date): Recommendation {
  const valid = validBids(bids, now).sort((a, b) => b.annualRent - a.annualRent || a.receivedAt.getTime() - b.receivedAt.getTime() || a.versionId.localeCompare(b.versionId));
  let rank = 0;
  const ranking: Ranked[] = valid.map((b, i) => {
    if (i === 0 || b.annualRent !== valid[i - 1].annualRent) rank = i + 1;
    return { versionId: b.versionId, organizationId: b.organizationId, annualRent: b.annualRent, receivedAt: b.receivedAt, rank };
  });
  if (ranking.length === 0) return { outcome: "no_valid_bid", versionId: null, ranking, tied: [] };
  if (ranking.length === 1) return { outcome: "single_bid", versionId: null, ranking, tied: [] };
  const top = ranking.filter((r) => r.rank === 1);
  if (top.length === 1) return { outcome: "winner", versionId: top[0].versionId, ranking, tied: [] };
  // Equal at the top. "Earliest" decides only when one bid was really received first.
  if (tieBreak === "earliest_bid" && top[0].receivedAt.getTime() < top[1].receivedAt.getTime()) return { outcome: "winner", versionId: top[0].versionId, ranking, tied: [] };
  return { outcome: "tie", versionId: null, ranking, tied: top.map((t) => t.organizationId) };
}

/** Why a bid cannot be selected, or null. The mandate holder may select any valid bid, with a reason; it need not be the recommended one. */
export function awardProblem(status: RoundState, rec: Recommendation, versionId: string): "round_not_evaluated" | "single_bid" | "tie_unresolved" | "bid_not_valid" | null {
  if (status !== "evaluated") return "round_not_evaluated";
  // One bid is no competition: it goes to direct negotiation, where both parties approve a version.
  if (rec.outcome === "single_bid") return "single_bid";
  // The tie rule was announced to every participant: picking one of the tied bids by hand would break it.
  if (rec.outcome === "tie") return "tie_unresolved";
  if (!rec.ranking.some((r) => r.versionId === versionId)) return "bid_not_valid";
  return null;
}

/** What a participant is told about the end of a round. Never an amount or a name of a competitor. */
export type ParticipantResult = "pending" | "selected" | "won" | "not_selected" | "no_award" | "cancelled" | "additional_round";
export function participantResult(a: { status: RoundState; outcome: RoundOutcome | null; awardStatus: "selected" | "accepted" | null; isAwardee: boolean; tied: boolean }): ParticipantResult {
  if (a.status === "cancelled") return "cancelled";
  if (a.status === "no_award") return a.outcome === "additional_round" && a.tied ? "additional_round" : "no_award";
  if (a.status === "awarded" && a.isAwardee) return a.awardStatus === "accepted" ? "won" : "selected";
  // The others learn the result when the selection is final; until then another bid may still be selected.
  if (a.status === "awarded" && a.awardStatus === "accepted") return "not_selected";
  return "pending";
}
