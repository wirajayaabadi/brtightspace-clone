/**
 * Mutually exclusive candidates, fee projections and portfolio totals. Pure module: no I/O, unit tested.
 *
 * Two candidates exclude each other when they would use the same physical floor in overlapping
 * periods: the same unit, or two units that share a cell (a combined unit and one of its parts).
 * A total counts only candidates that can run together, so one space is never counted twice
 * (BR-060, BR-062).
 *
 * Money is kept in two separate lines that are never added to each other (business rule 21):
 *   dealer rental income        what the tenant would pay the dealer
 *   Pertamina contribution      what Pertamina would receive, under a named fee scenario
 * The management fee is not known. Every fee here comes from a scenario labelled as a simulation
 * (business rules 19 and 20).
 */

export type Period = { from: string; to: string };
/** Half-open comparison of ISO dates: [from, to). */
export const periodsOverlap = (a: Period, b: Period): boolean => a.from < b.to && b.from < a.to;

export type Candidate = {
  id: string;
  unitId: string;
  /** Physical cells the unit occupies. Empty when the dealer has not confirmed the layout. */
  cells: readonly string[];
  period: Period;
};

/** True when both candidates need the same floor at the same time. */
export function excludes(a: Candidate, b: Candidate): boolean {
  if (a.id === b.id || !periodsOverlap(a.period, b.period)) return false;
  if (a.unitId === b.unitId) return true;
  return a.cells.some((c) => b.cells.includes(c));
}

export type Conflict = { a: string; b: string; reason: "same_unit" | "shared_cell" };

/** Every pair of candidates that exclude each other, in a stable order. */
export function conflictsOf(candidates: readonly Candidate[]): Conflict[] {
  const out: Conflict[] = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i], b = candidates[j];
      if (!excludes(a, b)) continue;
      const [first, second] = a.id < b.id ? [a, b] : [b, a];
      out.push({ a: first.id, b: second.id, reason: a.unitId === b.unitId ? "same_unit" : "shared_cell" });
    }
  }
  return out.sort((x, y) => x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
}

export type Selection<T> = { counted: T[]; excluded: { item: T; because: string }[] };

/**
 * Chooses the candidates that can run together. Order of preference: explicitly selected first,
 * then the larger `value`, then the id. A candidate is left out when one already chosen excludes
 * it. The rule is greedy and deterministic; a Manager who prefers another combination marks the
 * candidates as selected and records the reason.
 */
export function executableSet<T extends Candidate & { selected?: boolean; value?: number | null }>(candidates: readonly T[]): Selection<T> {
  const order = [...candidates].sort((a, b) => Number(b.selected === true) - Number(a.selected === true) || (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.id.localeCompare(b.id));
  const counted: T[] = [];
  const excluded: { item: T; because: string }[] = [];
  for (const c of order) {
    const blocker = counted.find((k) => excludes(k, c));
    if (blocker) excluded.push({ item: c, because: blocker.id });
    else counted.push(c);
  }
  return { counted, excluded };
}

/** A sum that keeps unknown values apart: `known` is the sum of the values on record, `unknown` counts the items without one. */
export type PartialSum = { known: number; unknown: number };
export const partialSum = (values: readonly (number | null)[]): PartialSum => values.reduce<PartialSum>((s, v) => (v === null ? { ...s, unknown: s.unknown + 1 } : { ...s, known: s.known + v }), { known: 0, unknown: 0 });

// ------------------------------------------------------------------ fee scenarios

export const FEE_BASES = ["fixed_per_unit_year", "share_of_rent"] as const;
export type FeeScenario = { key: string; label: string; basis: (typeof FEE_BASES)[number]; amount: number };

export function feeScenarioProblem(s: FeeScenario): string | null {
  if (!s.key || !s.label) return "validation.required";
  if (!(FEE_BASES as readonly string[]).includes(s.basis)) return "validation.fee_basis";
  if (!Number.isFinite(s.amount) || s.amount < 0) return "validation.fee_amount";
  if (s.basis === "share_of_rent" && s.amount > 1) return "validation.fee_share";
  return null;
}

/**
 * Years covered by a period, by the calendar: whole months count as twelfths of a year, the days
 * left over as 365ths. So 36 months are exactly 3 years whether or not a leap day falls inside.
 */
export function yearsOf(p: Period): number {
  const [y1, m1, d1] = p.from.slice(0, 10).split("-").map(Number), [y2, m2, d2] = p.to.slice(0, 10).split("-").map(Number);
  const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86_400_000;
  if (![y1, m1, d1, y2, m2, d2].every(Number.isFinite) || day(y2, m2, d2) <= day(y1, m1, d1)) return 0;
  // The same day of the month, or the last day of a shorter month, `months` months after the start.
  const anchor = (months: number) => { const y = y1 + Math.floor((m1 - 1 + months) / 12), m = ((m1 - 1 + months) % 12) + 1; return day(y, m, Math.min(d1, new Date(Date.UTC(y, m, 0)).getUTCDate())); };
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (anchor(months) > day(y2, m2, d2)) months -= 1;
  return months / 12 + (day(y2, m2, d2) - anchor(months)) / 365;
}

/** Simulated fee of one candidate under a scenario. Null when the scenario needs a rent that is not on record. */
export function simulatedFee(scenario: FeeScenario, annualRent: number | null, period: Period): number | null {
  const years = yearsOf(period);
  if (scenario.basis === "fixed_per_unit_year") return scenario.amount * years;
  return annualRent === null ? null : scenario.amount * annualRent * years;
}

export type Projection = Candidate & { selected?: boolean; annualRent: number | null };
export type ScenarioTotals = {
  scenario: string;
  counted: string[];
  excluded: { id: string; because: string }[];
  /** What tenants would pay dealers. Reported next to the contribution, never added to it. */
  dealerRentalIncome: PartialSum;
  /** Simulated contribution to Pertamina under this fee scenario. */
  pertaminaContribution: PartialSum;
};

/**
 * Totals of a scenario. Alternatives for the same floor and period enter once: two formats
 * projected on one outlet do not double the fee (BR-060).
 */
export function scenarioTotals(scenario: FeeScenario, projections: readonly Projection[]): ScenarioTotals {
  const valued = projections.map((p) => ({ ...p, value: simulatedFee(scenario, p.annualRent, p.period) }));
  const { counted, excluded } = executableSet(valued);
  return {
    scenario: scenario.key,
    counted: counted.map((c) => c.id).sort(),
    excluded: excluded.map((e) => ({ id: e.item.id, because: e.because })).sort((a, b) => a.id.localeCompare(b.id)),
    dealerRentalIncome: partialSum(counted.map((c) => (c.annualRent === null ? null : c.annualRent * yearsOf(c.period)))),
    pertaminaContribution: partialSum(counted.map((c) => c.value)),
  };
}

// ------------------------------------------------------------------ expansion scenarios

export type ScenarioDiff = { entered: string[]; left: string[]; kept: string[] };
/** Members that enter, leave or stay when a plan's assumptions change. */
export function scenarioDiff(base: readonly string[], revised: readonly string[]): ScenarioDiff {
  const a = new Set(base), b = new Set(revised);
  return { entered: [...b].filter((x) => !a.has(x)).sort(), left: [...a].filter((x) => !b.has(x)).sort(), kept: [...a].filter((x) => b.has(x)).sort() };
}
