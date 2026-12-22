/**
 * Explicit business requirements of a brief. Pure module: no I/O, unit tested.
 *
 * A requirement exists only because a person stated it. It is never filled in from where a brand
 * operates today: a historical profile is not a preference (business rule 22). A criterion that is
 * not stated stays absent; it is never treated as zero or as "anything goes".
 */

export const REQUIREMENT_KINDS = ["mandatory", "preference", "alternative"] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];
export const OPERATORS = ["min", "max", "between", "equals", "one_of"] as const;
export type Operator = (typeof OPERATORS)[number];

type CriterionSpec = {
  type: "number" | "choice" | "text_list";
  operators: readonly Operator[];
  choices?: readonly string[];
  /** May never be a mandatory screening criterion. */
  neverMandatory?: boolean;
  /** Financial input of the tenant: only the tenant enters it and only the tenant reads its value (business rule 15). */
  private?: boolean;
  max?: number;
};

export const CRITERIA = {
  size_m2: { type: "number", operators: ["min", "max", "between"], max: 1_000_000 },
  height_m: { type: "number", operators: ["min"], max: 1000 },
  // Minimum electricity is useful to know but is never a mandatory screening criterion (business rule 12).
  electricity_w: { type: "number", operators: ["min"], neverMandatory: true, max: 100_000_000 },
  position: { type: "choice", operators: ["equals", "one_of"], choices: ["inside", "outside"] },
  rent_period: { type: "choice", operators: ["equals"], choices: ["year", "month"] },
  city: { type: "text_list", operators: ["one_of"] },
  annual_rent: { type: "number", operators: ["max", "between"], private: true, max: 1_000_000_000_000 },
  // Smallest distance, in metres, the tenant wants between a new location and its own declared outlets (GEO-05, M3).
  own_outlet_distance_m: { type: "number", operators: ["min"], max: 100_000 },
} as const satisfies Record<string, CriterionSpec>;
export type Criterion = keyof typeof CRITERIA;
export const CRITERION_KEYS = Object.keys(CRITERIA) as Criterion[];
export const isCriterion = (v: unknown): v is Criterion => typeof v === "string" && v in CRITERIA;
export const isPrivateCriterion = (c: Criterion): boolean => (CRITERIA[c] as CriterionSpec).private === true;

export type RequirementValue = { value?: number | string; min?: number; max?: number; values?: string[] };
export type Requirement = { criterion: Criterion; operator: Operator; value: RequirementValue; kind: RequirementKind; note?: string | null };

const positive = (v: unknown, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max;

/** Returns a message key describing the first problem, or null. */
export function requirementProblem(r: { criterion: string; operator: string; value: RequirementValue; kind: string }): string | null {
  if (!isCriterion(r.criterion)) return "validation.criterion";
  const spec = CRITERIA[r.criterion] as CriterionSpec;
  if (!(REQUIREMENT_KINDS as readonly string[]).includes(r.kind)) return "validation.requirement_kind";
  if (spec.neverMandatory && r.kind === "mandatory") return "validation.electricity_not_mandatory";
  if (!(spec.operators as readonly string[]).includes(r.operator)) return "validation.operator";
  const v = r.value ?? {};
  if (spec.type === "number") {
    const max = spec.max ?? Number.MAX_SAFE_INTEGER;
    if (r.operator === "between") {
      if (!positive(v.min, max) || !positive(v.max, max)) return "validation.requirement_value";
      // An inverted range is refused, never swapped silently.
      if (v.min > v.max) return "validation.requirement_range";
      return null;
    }
    return positive(v.value, max) ? null : "validation.requirement_value";
  }
  if (spec.type === "choice") {
    if (r.operator === "equals") return typeof v.value === "string" && spec.choices!.includes(v.value) ? null : "validation.requirement_value";
    return Array.isArray(v.values) && v.values.length > 0 && v.values.every((x) => spec.choices!.includes(x)) ? null : "validation.requirement_value";
  }
  return Array.isArray(v.values) && v.values.length > 0 && v.values.length <= 50 && v.values.every((x) => typeof x === "string" && x.trim().length >= 2 && x.length <= 80) ? null : "validation.requirement_value";
}

/**
 * Builds a requirement from flat form fields. Returns null when the criterion was left empty:
 * an empty field means "not stated" and creates no requirement.
 */
export function requirementFromForm(criterion: Criterion, f: { operator?: string; value?: string; min?: string; max?: string; kind?: string; note?: string }): { criterion: Criterion; operator: string; value: RequirementValue; kind: string; note: string | null } | null {
  const spec = CRITERIA[criterion] as CriterionSpec;
  const clean = (x?: string) => (x ?? "").trim();
  const numberOf = (x?: string): number | undefined => (clean(x) === "" ? undefined : Number(clean(x).replace(/[.\s]/g, "").replace(",", ".")));
  const decimalOf = (x?: string): number | undefined => (clean(x) === "" ? undefined : Number(clean(x).replace(",", ".")));
  const read = criterion === "annual_rent" ? numberOf : decimalOf;
  const operator = clean(f.operator) || spec.operators[0];
  const kind = clean(f.kind) || "preference";
  const note = clean(f.note) || null;
  if (spec.type === "number") {
    if (operator === "between") {
      if (clean(f.min) === "" && clean(f.max) === "") return null;
      return { criterion, operator, value: { min: read(f.min), max: read(f.max) }, kind, note };
    }
    if (clean(f.value) === "") return null;
    return { criterion, operator, value: { value: read(f.value) }, kind, note };
  }
  if (clean(f.value) === "") return null;
  if (spec.type === "choice" && operator === "equals") return { criterion, operator, value: { value: clean(f.value) }, kind, note };
  return { criterion, operator, value: { values: clean(f.value).split(/[,;\n]/).map((x) => x.trim()).filter(Boolean) }, kind, note };
}

/** What a reader without the right to see a private value gets instead of the value. */
export const maskValue = (r: Requirement, mayReadPrivate: boolean): RequirementValue | null => (isPrivateCriterion(r.criterion) && !mayReadPrivate ? null : r.value);

/**
 * Progressive profile completion of a brief: which core criteria are stated and which are not.
 * A list of names for the reader. It is not a score and is not used to rank anything.
 */
export const CORE_CRITERIA: readonly Criterion[] = ["size_m2", "city", "position"];
export function briefCompleteness(requirements: { criterion: string }[]): { stated: Criterion[]; missing: Criterion[] } {
  const stated = new Set(requirements.map((r) => r.criterion));
  return { stated: CORE_CRITERIA.filter((c) => stated.has(c)), missing: CORE_CRITERIA.filter((c) => !stated.has(c)) };
}
