/**
 * Commercial Offer Optimization (OPT-03). Pure rules for comparing actual offers.
 *
 * Three lines are kept apart and never added together:
 *   the rental rate              what the offer says, per year;
 *   the dealer's benefit         that rent over the period: the dealer's income;
 *   Pertamina's contribution     a fee under a named scenario: always a simulation.
 * The highest rent is not the highest contribution by itself. Under a fixed fee per unit the rent
 * does not move the contribution at all; under a share of the rent a shorter period or fewer units
 * can turn the order around. A recommendation follows the assessment of the offer (value to the
 * Group against viability), never the rent alone, and an offer nobody assessed is never recommended.
 */
export type ComparedOffer = {
  id: string;
  annualRent: number;
  /** Rent over the whole period. */
  dealerRentalIncome: number;
  /** Simulated contribution per fee scenario. Null: the scenario cannot be computed for this offer. */
  contributions: Record<string, number | null>;
  /** The newest assessment of this offer version, when there is one. */
  assessment: { quadrant: string; x: number | null; y: number | null } | null;
};

export type OfferComparisonResult = {
  /** Offers with the highest rent per year. More than one when they are equal. */
  highestRent: string[];
  /** Per fee scenario: the offers with the highest simulated contribution. */
  highestContribution: Record<string, string[]>;
  /** The offer the comparison recommends, or null. Only an assessed offer in the quadrant "prioritize" can be recommended. */
  recommended: string | null;
  /** Why, as codes the screen explains in words. */
  reasons: string[];
};

const top = <T>(rows: readonly T[], value: (r: T) => number | null, id: (r: T) => string): string[] => {
  const known = rows.filter((r) => value(r) !== null);
  if (known.length === 0) return [];
  const best = Math.max(...known.map((r) => value(r) as number));
  return known.filter((r) => value(r) === best).map(id).sort();
};

export function compareOffers(rows: readonly ComparedOffer[], scenarioKeys: readonly string[]): OfferComparisonResult {
  const reasons: string[] = [];
  const highestRent = top(rows, (r) => r.annualRent, (r) => r.id);
  const highestContribution: Record<string, string[]> = {};
  for (const key of scenarioKeys) {
    highestContribution[key] = top(rows, (r) => r.contributions[key] ?? null, (r) => r.id);
    // Said out loud whenever the two orders differ: the dealer's best offer and the Group's best offer are two questions.
    if (rows.length > 1 && highestContribution[key].join() !== highestRent.join()) reasons.push(`rent_is_not_contribution:${key}`);
  }
  const assessed = rows.filter((r) => r.assessment !== null);
  if (assessed.length === 0) return { highestRent, highestContribution, recommended: null, reasons: [...reasons, "no_assessment"] };
  if (assessed.length < rows.length) reasons.push("some_not_assessed");
  if (assessed.some((r) => r.assessment!.quadrant === "withheld")) reasons.push("evidence_missing");
  const candidates = assessed.filter((r) => r.assessment!.quadrant === "prioritize")
    .sort((a, b) => (b.assessment!.x ?? -1) - (a.assessment!.x ?? -1) || (b.assessment!.y ?? -1) - (a.assessment!.y ?? -1) || a.id.localeCompare(b.id));
  if (candidates.length === 0) return { highestRent, highestContribution, recommended: null, reasons: [...reasons, "none_prioritized"] };
  if (candidates.length > 1 && candidates[0].assessment!.x === candidates[1].assessment!.x && candidates[0].assessment!.y === candidates[1].assessment!.y) return { highestRent, highestContribution, recommended: null, reasons: [...reasons, "assessments_equal"] };
  const recommended = candidates[0].id;
  reasons.push("prioritized_by_assessment");
  if (!highestRent.includes(recommended)) reasons.push("recommended_is_not_highest_rent");
  return { highestRent, highestContribution, recommended, reasons };
}
