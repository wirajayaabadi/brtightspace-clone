/**
 * Portfolio Optimization: AHP weights, consistency, axis scores, quadrant and sensitivity.
 * Pure module: no I/O, unit tested against the worked example of Paket 2 section 10.
 *
 * Two axes are scored separately and never added together:
 *   X  Economic Contribution to Pertamina
 *   Y  Partnership Viability
 * The Matching Score is not an input of either axis (business rule 11). Thresholds, the scale and
 * the perturbation size are parameters of a rubric version (demo values, status: Proposed).
 */

export const AXES = ["x", "y"] as const;
export type Axis = (typeof AXES)[number];

/** Saaty's random index by matrix size. The consistency ratio is not computed for n < 3. */
export const RANDOM_INDEX: Record<number, number> = { 3: 0.58, 4: 0.9, 5: 1.12, 6: 1.24, 7: 1.32, 8: 1.41, 9: 1.45, 10: 1.49 };
export const MAX_CRITERIA = 10;
export const SCALE_MAX = 9;
const RECIPROCAL_TOLERANCE = 1e-6;

/** Returns a message key for the first problem of a pairwise comparison matrix, or null. */
export function matrixProblem(m: unknown): string | null {
  if (!Array.isArray(m) || m.length < 2 || m.length > MAX_CRITERIA) return "validation.matrix_size";
  const n = m.length;
  for (let i = 0; i < n; i++) {
    const row = m[i];
    if (!Array.isArray(row) || row.length !== n) return "validation.matrix_square";
    for (let j = 0; j < n; j++) {
      const v = row[j];
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return "validation.matrix_positive";
      if (v > SCALE_MAX + RECIPROCAL_TOLERANCE || v < 1 / SCALE_MAX - RECIPROCAL_TOLERANCE) return "validation.matrix_scale";
    }
    if (Math.abs(row[i] - 1) > RECIPROCAL_TOLERANCE) return "validation.matrix_diagonal";
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.abs(m[i][j] * m[j][i] - 1) > 1e-3) return "validation.matrix_reciprocal";
  return null;
}

export type AhpResult = {
  weights: number[];
  lambdaMax: number;
  consistencyIndex: number;
  /** Null for fewer than three criteria. */
  consistencyRatio: number | null;
};

/**
 * Weights by the geometric mean of each row, normalised to 1.
 * λmax is estimated as the mean of (A·w)ᵢ / wᵢ, CI = (λmax − n) / (n − 1), CR = CI / RI.
 */
export function ahp(matrix: readonly (readonly number[])[]): AhpResult {
  const n = matrix.length;
  const means = matrix.map((row) => Math.exp(row.reduce((sum, v) => sum + Math.log(v), 0) / n));
  const total = means.reduce((a, b) => a + b, 0);
  const weights = means.map((g) => g / total);
  const lambdaMax = matrix.reduce((sum, row, i) => sum + row.reduce((s, v, j) => s + v * weights[j], 0) / weights[i], 0) / n;
  const consistencyIndex = n > 1 ? (lambdaMax - n) / (n - 1) : 0;
  const ri = RANDOM_INDEX[n];
  // A tiny negative CI is rounding noise of a perfectly consistent matrix.
  const ci = Math.abs(consistencyIndex) < 1e-12 ? 0 : consistencyIndex;
  return { weights, lambdaMax, consistencyIndex: ci, consistencyRatio: n >= 3 && ri ? ci / ri : null };
}

/** A matrix whose consistency ratio reaches the limit goes back for review and may not be used (BR-058). Demo limit: 0.10. */
export const isConsistent = (cr: number | null, limit: number): boolean => cr === null || cr < limit;

// ------------------------------------------------------------------ axis score

export type FactorValue = {
  /** Rubric value 0..100, or null when no evidence is available. Null is unknown, not zero. */
  value: number | null;
  /** The rubric marks this criterion as required for a quadrant. */
  mandatory: boolean;
};
export type AxisScore = {
  /** Weighted sum when every factor is known, otherwise null. */
  score: number | null;
  /** Bounds of the score when unknown factors are let range over 0..100. Equal to the score when all are known. */
  low: number; high: number;
  missingMandatory: number[]; missingOptional: number[];
};

/** Axis score = Σ weightᵢ × valueᵢ, compared unrounded. No weight is moved away from an unknown factor. */
export function axisScore(weights: readonly number[], factors: readonly FactorValue[]): AxisScore {
  let known = 0, unknownWeight = 0;
  const missingMandatory: number[] = [], missingOptional: number[] = [];
  weights.forEach((w, i) => {
    const f = factors[i];
    if (!f || f.value === null) {
      unknownWeight += w;
      (f?.mandatory ? missingMandatory : missingOptional).push(i);
    } else known += w * Math.max(0, Math.min(100, f.value));
  });
  const complete = missingMandatory.length === 0 && missingOptional.length === 0;
  return { score: complete ? known : null, low: known, high: known + unknownWeight * 100, missingMandatory, missingOptional };
}

// ------------------------------------------------------------------ quadrant

export const QUADRANTS = ["prioritize", "resolve_barriers", "review_strategic_value", "defer", "withheld"] as const;
export type Quadrant = (typeof QUADRANTS)[number];

/**
 *            Y high                     Y low
 * X high     prioritize                 resolve_barriers
 * X low      review_strategic_value     defer
 *
 * The quadrant is withheld when a mandatory factor is missing, or when an unknown optional factor
 * could move an axis across the threshold: a decision is not drawn from evidence that is not there (BR-059).
 */
export function quadrantOf(x: AxisScore, y: AxisScore, threshold: number): { quadrant: Quadrant; reasons: string[] } {
  const reasons: string[] = [];
  if (x.missingMandatory.length > 0) reasons.push("x_mandatory_evidence_missing");
  if (y.missingMandatory.length > 0) reasons.push("y_mandatory_evidence_missing");
  const side = (a: AxisScore, name: string): boolean | null => {
    const low = a.low >= threshold, high = a.high >= threshold;
    if (low !== high) { reasons.push(`${name}_unknown_evidence_decides`); return null; }
    return low;
  };
  const xHigh = side(x, "x"), yHigh = side(y, "y");
  if (reasons.length > 0 || xHigh === null || yHigh === null) return { quadrant: "withheld", reasons };
  return { quadrant: xHigh ? (yHigh ? "prioritize" : "resolve_barriers") : yHigh ? "review_strategic_value" : "defer", reasons };
}

// ------------------------------------------------------------------ sensitivity

/** Changes one weight by a relative amount and renormalises all weights to 1. E.g. 4:2:1 with the first reduced 10% becomes 3.6:2:1. */
export function perturbWeights(weights: readonly number[], index: number, relativeChange: number): number[] {
  const changed = weights.map((w, i) => (i === index ? Math.max(0, w * (1 + relativeChange)) : w));
  const total = changed.reduce((a, b) => a + b, 0);
  return total > 0 ? changed.map((w) => w / total) : [...weights];
}

export type SensitivityRow = { axis: Axis; criterion: number; relativeChange: number; score: number | null; quadrant: Quadrant; shifted: boolean };

/**
 * One-at-a-time sensitivity: each weight of each axis is moved down and up by `relativeChange`,
 * the other axis stays as it is, and the quadrant is recomputed. A row is `shifted` when the
 * quadrant differs from the baseline; such a result needs a Manager's review before a decision.
 */
export function sensitivity(input: { weightsX: readonly number[]; weightsY: readonly number[]; factorsX: readonly FactorValue[]; factorsY: readonly FactorValue[]; threshold: number; relativeChange: number }): { baseline: Quadrant; rows: SensitivityRow[] } {
  const baseX = axisScore(input.weightsX, input.factorsX), baseY = axisScore(input.weightsY, input.factorsY);
  const baseline = quadrantOf(baseX, baseY, input.threshold).quadrant;
  const rows: SensitivityRow[] = [];
  for (const axis of AXES) {
    const weights = axis === "x" ? input.weightsX : input.weightsY;
    for (let i = 0; i < weights.length; i++) {
      for (const change of [-input.relativeChange, input.relativeChange]) {
        const moved = perturbWeights(weights, i, change);
        const x = axis === "x" ? axisScore(moved, input.factorsX) : baseX;
        const y = axis === "y" ? axisScore(moved, input.factorsY) : baseY;
        const quadrant = quadrantOf(x, y, input.threshold).quadrant;
        rows.push({ axis, criterion: i, relativeChange: change, score: (axis === "x" ? x : y).score, quadrant, shifted: quadrant !== baseline });
      }
    }
  }
  return { baseline, rows };
}

// ------------------------------------------------------------------ rubric values

/** X: achievement of a positive target, capped to 0..100. Null when either number is unknown or the target is not positive. */
export const achievement = (achieved: number | null, target: number | null): number | null =>
  achieved === null || target === null || !(target > 0) ? null : Math.max(0, Math.min(100, (100 * achieved) / target));

/** Y: 0 when proven not met, 50 when partly met, 100 when fully met. Unknown stays unknown. */
export const VIABILITY_LEVELS = { not_met: 0, partial: 50, complete: 100 } as const;
export type ViabilityLevel = keyof typeof VIABILITY_LEVELS;

// ------------------------------------------------------------------ stage

export const STAGES = ["preliminary", "validated"] as const;
export type AssessmentStage = (typeof STAGES)[number];
export type EvidenceState = { valueKind: "reported" | "derived" | "estimated" | "simulated"; evidenceReviewed: boolean; value: number | null };

/**
 * Reasons an assessment may not be called Validated. Empty means the evidence gate is passed; a
 * Manager must still review it. A value from a scenario or an estimate never validates, however
 * the scenario is changed (BR-057, business rule 20).
 */
export function validationBlockers(factors: readonly EvidenceState[]): string[] {
  const blockers = new Set<string>();
  for (const f of factors) {
    if (f.value === null) blockers.add("evidence_missing");
    else if (f.valueKind === "simulated" || f.valueKind === "estimated") blockers.add("value_from_scenario");
    else if (!f.evidenceReviewed) blockers.add("evidence_not_reviewed");
  }
  return [...blockers];
}
