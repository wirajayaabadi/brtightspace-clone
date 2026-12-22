import "server-only";
import type { Reason } from "@/modules/intelligence/index";
import type { AssessmentView, PlanConflict, PlanItem } from "@/modules/strategy/index";

/**
 * Shapes of the M3 operations of `/api/v1`. The contract closes every response
 * (`additionalProperties: false`) and carries reasons, conflicts and sensitivity as lists of
 * strings, so the structured values of the use cases are written as stable codes here.
 * The formats are listed in docs/brightmatch/API_M3.md.
 */

/** `code`, `code:criterion` or `code:criterion:action` (`code::action` when no criterion is involved). */
export const reasonCode = (r: Reason): string => [r.code, r.criterion ?? "", r.action ?? ""].join(":").replace(/:+$/, "");

/** `reason:itemA:itemB`, the two plan items that exclude each other. */
export const conflictCode = (c: PlanConflict): string => `${c.reason}:${c.a}:${c.b}`;

/** A plan item in the contract's result shape. Without a matching result the eligibility is `not_evaluated`. */
export function planItemShape(i: PlanItem): { id: string; unit: string; eligibility: string; reasons: string[]; score?: number } {
  const reasons = [`origin:${i.origin}`];
  if (i.result?.stale) reasons.push("result_stale");
  // An unknown tariff is said, never counted as zero.
  if (i.annualRent === null) reasons.push("rent_unknown");
  else if (i.rentFinal === false) reasons.push("rent_not_final");
  if (i.unit.underReview) reasons.push("unit_under_review");
  if (!i.unit.current) reasons.push("unit_not_listed");
  if (i.selected) reasons.push("selected");
  const score = i.result?.score;
  return { id: i.id, unit: i.unit.uuid, eligibility: i.result?.eligibility ?? "not_evaluated", reasons, ...(typeof score === "number" ? { score } : {}) };
}

/** `axis:criterion:change:quadrant:shifted|stable`, e.g. `x:net_contribution:-10%:priority:stable`. */
export function sensitivityCodes(a: AssessmentView): string[] {
  return a.sensitivity.map((row) => {
    const key = a.factors.filter((f) => f.axis === row.axis)[row.criterion]?.criterion ?? String(row.criterion);
    const pct = Math.round(row.relativeChange * 1000) / 10;
    return `${row.axis}:${key}:${pct > 0 ? "+" : ""}${pct}%:${row.quadrant}:${row.shifted ? "shifted" : "stable"}`;
  });
}
