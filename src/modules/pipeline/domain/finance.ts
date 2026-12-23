/**
 * Financial feasibility of one outlet (FIN-01, FIN-02; Paket 2 section 11). Pure module: the same
 * inputs and the same formula version always give the same result, so a stored simulation can be
 * recomputed and compared (G04).
 *
 * One unit of time and one currency throughout: whole rupiah per year, rates in percent per year,
 * the horizon in whole years. Year 0 carries what is paid before opening; years 1..n carry operation.
 *
 * Rules that the code keeps:
 * - An empty input is never read as zero. A required input that is missing makes the result
 *   "not available" and names the input. An optional input that is missing is "not included" and listed.
 * - Rent and management fee are entered once, in their own fields. `operatingExpenses` excludes both.
 *   Flows typed by hand and components are two modes: a simulation uses one of them, never both.
 * - A measure that cannot be defined (no break-even, no pay-back, no or several IRR) is reported as
 *   unavailable with its reason, never as a number.
 */

export const FORMULA_VERSION = "fin-v1";

/** Inputs of the standard mode. Every amount is whole rupiah per year unless said otherwise. */
export type FinanceInputs = {
  initialInvestment?: number | null;
  dailyTransactions?: number | null;
  /** Rupiah per transaction. */
  averageTransactionValue?: number | null;
  /** Days of operation per year. */
  operatingDays?: number | null;
  /** Cost of goods sold, percent of sales. */
  cogsRate?: number | null;
  /** Per year. Staff, utilities, marketing and the like. Excludes rent and management fee. */
  operatingExpenses?: number | null;
  rent?: number | null;
  managementFee?: number | null;
  horizonYears?: number | null;
  /** Percent per year. */
  discountRate?: number | null;
  // Advanced mode. Left empty, an item is not included in the calculation.
  workingCapital?: number | null;
  salesGrowthRate?: number | null;
  costGrowthRate?: number | null;
  taxRate?: number | null;
  salvageValue?: number | null;
  additionalInvestment?: number | null;
  additionalInvestmentYear?: number | null;
};

export const REQUIRED_INPUTS = ["initialInvestment", "dailyTransactions", "averageTransactionValue", "operatingDays", "cogsRate", "operatingExpenses", "rent", "managementFee", "horizonYears", "discountRate"] as const;
export const ADVANCED_INPUTS = ["workingCapital", "salesGrowthRate", "costGrowthRate", "taxRate", "salvageValue", "additionalInvestment"] as const;
/** The advanced boxes of the form: the optional items, and the year of the additional investment that goes with it. */
export const ADVANCED_FIELDS = [...ADVANCED_INPUTS, "additionalInvestmentYear"] as const;
export type InputKey = keyof FinanceInputs;

/** Limits of each input. Outside them the input is refused, not clipped. */
export const INPUT_LIMITS: Record<InputKey, { min: number; max: number; integer?: boolean; exclusiveMin?: boolean }> = {
  initialInvestment: { min: 0, max: 1e13, integer: true },
  dailyTransactions: { min: 0, max: 1e6, exclusiveMin: true },
  averageTransactionValue: { min: 0, max: 1e10, exclusiveMin: true },
  operatingDays: { min: 1, max: 366, integer: true },
  cogsRate: { min: 0, max: 100 },
  operatingExpenses: { min: 0, max: 1e13, integer: true },
  rent: { min: 0, max: 1e13, integer: true },
  managementFee: { min: 0, max: 1e13, integer: true },
  horizonYears: { min: 1, max: 20, integer: true },
  discountRate: { min: 0, max: 100 },
  workingCapital: { min: 0, max: 1e13, integer: true },
  salesGrowthRate: { min: -50, max: 100 },
  costGrowthRate: { min: -50, max: 100 },
  taxRate: { min: 0, max: 100 },
  salvageValue: { min: 0, max: 1e13, integer: true },
  additionalInvestment: { min: 0, max: 1e13, integer: true },
  additionalInvestmentYear: { min: 1, max: 20, integer: true },
};

const given = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Names of inputs outside their limits. Empty inputs are not errors here: they are handled as missing. */
export function invalidInputs(inputs: FinanceInputs): InputKey[] {
  const bad: InputKey[] = [];
  for (const key of Object.keys(INPUT_LIMITS) as InputKey[]) {
    const v = inputs[key];
    if (v === null || v === undefined) continue;
    const l = INPUT_LIMITS[key];
    if (!Number.isFinite(v) || v < l.min || v > l.max || (l.exclusiveMin && v <= l.min) || (l.integer && !Number.isInteger(v))) bad.push(key);
  }
  if (given(inputs.additionalInvestment) !== given(inputs.additionalInvestmentYear)) bad.push("additionalInvestmentYear");
  if (given(inputs.additionalInvestmentYear) && given(inputs.horizonYears) && inputs.additionalInvestmentYear > inputs.horizonYears) bad.push("additionalInvestmentYear");
  return [...new Set(bad)];
}

/** A measure: a number, or the reason there is none. */
export type Measure = { value: number; reason: null } | { value: null; reason: string };
const some = (value: number): Measure => ({ value, reason: null });
const none = (reason: string): Measure => ({ value: null, reason });

export type YearRow = {
  year: number; sales: number; cogs: number; operatingExpenses: number; rent: number; managementFee: number; tax: number;
  /** What is invested or recovered in the year: additional investment, working capital returned, salvage. Negative: paid. */
  capital: number;
  cashFlow: number; cumulative: number; discounted: number;
};

export type Core = {
  /** Cash flow of year 0 (negative: paid) followed by years 1..n. */
  flows: number[];
  npv: Measure; irr: Measure; paybackYears: Measure;
};

// ------------------------------------------------------------------ measures on a series of flows

export function npvOf(flows: readonly number[], ratePercent: number): number {
  const r = ratePercent / 100;
  return flows.reduce((sum, f, t) => sum + f / (1 + r) ** t, 0);
}

/**
 * Internal rate of return in percent, or the reason there is none. With no change of sign no rate
 * makes the value zero. With more than one change of sign several rates may: the result is
 * reported as ambiguous rather than picking one (Paket 2 section 11).
 */
export function irrOf(flows: readonly number[]): Measure {
  const signs = flows.filter((f) => f !== 0).map((f) => Math.sign(f));
  const changes = signs.reduce((n, s, i) => (i > 0 && s !== signs[i - 1] ? n + 1 : n), 0);
  if (changes === 0) return none("no_sign_change");
  if (changes > 1) return none("multiple_sign_changes");
  let lo = -99, hi = 1000;
  let fLo = npvOf(flows, lo), fHi = npvOf(flows, hi);
  if (Math.sign(fLo) === Math.sign(fHi)) return none("out_of_range");
  for (let i = 0; i < 200; i += 1) {
    const mid = (lo + hi) / 2, fMid = npvOf(flows, mid);
    if (Math.sign(fMid) === Math.sign(fLo)) { lo = mid; fLo = fMid; } else { hi = mid; fHi = fMid; }
    if (hi - lo < 1e-10) break;
  }
  return some((lo + hi) / 2);
}

/**
 * Years until what was paid is recovered, on the cumulative flow, with the fraction of the year in
 * which it turns positive. With even flows this equals investment divided by yearly cash.
 */
export function paybackOf(flows: readonly number[]): Measure {
  if (flows[0] >= 0) return none("nothing_to_recover");
  let cumulative = flows[0];
  for (let t = 1; t < flows.length; t += 1) {
    const before = cumulative;
    cumulative += flows[t];
    if (cumulative >= 0) return flows[t] > 0 ? some(t - 1 + -before / flows[t]) : some(t);
  }
  return none("not_recovered_in_horizon");
}

export function coreOf(flows: readonly number[], discountRate: number): Core {
  return { flows: [...flows], npv: some(npvOf(flows, discountRate)), irr: irrOf(flows), paybackYears: paybackOf(flows) };
}

// ------------------------------------------------------------------ standard mode

export type Criteria = { minNpv?: number | null; maxPaybackYears?: number | null; minIrr?: number | null };
export type CriterionResult = { key: "npv" | "payback" | "irr"; threshold: number; outcome: "met" | "not_met" | "not_computable"; isDefault: boolean };
export type Viability = { status: "meets_criteria" | "does_not_meet" | "not_computable"; criteria: CriterionResult[] };

/**
 * Viability against the tenant's own criteria (Paket 2 section 11: the decision follows criteria the
 * tenant sets). Without any stated criterion one is applied and marked as the default: a net
 * present value of at least zero at the tenant's own discount rate.
 */
export function viabilityOf(core: Core | null, criteria: Criteria = {}): Viability {
  const list: CriterionResult[] = [];
  const stated = given(criteria.minNpv) || given(criteria.maxPaybackYears) || given(criteria.minIrr);
  const judge = (m: Measure | undefined, pass: (v: number) => boolean): CriterionResult["outcome"] => (!m || m.value === null ? "not_computable" : pass(m.value) ? "met" : "not_met");
  if (given(criteria.minNpv) || !stated) {
    const threshold = given(criteria.minNpv) ? criteria.minNpv : 0;
    list.push({ key: "npv", threshold, outcome: judge(core?.npv, (v) => v >= threshold), isDefault: !stated });
  }
  if (given(criteria.maxPaybackYears)) { const threshold = criteria.maxPaybackYears; list.push({ key: "payback", threshold, outcome: judge(core?.paybackYears, (v) => v <= threshold), isDefault: false }); }
  if (given(criteria.minIrr)) { const threshold = criteria.minIrr; list.push({ key: "irr", threshold, outcome: judge(core?.irr, (v) => v >= threshold), isDefault: false }); }
  // Money never recovered within the horizon fails a pay-back limit; an undefined IRR cannot be judged.
  for (const c of list) if (c.key === "payback" && c.outcome === "not_computable" && core?.paybackYears.reason === "not_recovered_in_horizon") c.outcome = "not_met";
  const status = list.some((c) => c.outcome === "not_computable") ? "not_computable" : list.every((c) => c.outcome === "met") ? "meets_criteria" : "does_not_meet";
  return { status, criteria: list };
}

export type Projection = {
  formulaVersion: string; mode: "components" | "flows";
  /** Required inputs that are empty. Not empty: nothing below is computed. */
  missing: string[];
  /** Optional items left empty: they are not part of the calculation. */
  notIncluded: string[];
  years: YearRow[];
  core: Core | null;
  breakEvenSales: Measure; breakEvenDailyTransactions: Measure;
  viability: Viability;
};

const round = (v: number): number => Math.round(v);
/** Inputs once every required one is known to be given. */
type CompleteInputs = { [K in (typeof REQUIRED_INPUTS)[number]]: number } & FinanceInputs;

/** Cash flows from the components, year by year. Assumes every required input is given. */
function yearsOf(i: CompleteInputs): { rows: YearRow[]; flows: number[] } {
  const n = i.horizonYears;
  const growth = given(i.salesGrowthRate) ? i.salesGrowthRate / 100 : 0;
  const costGrowth = given(i.costGrowthRate) ? i.costGrowthRate / 100 : 0;
  const year0 = -(i.initialInvestment + (given(i.workingCapital) ? i.workingCapital : 0));
  const flows = [year0];
  const rows: YearRow[] = [];
  let cumulative = year0;
  for (let t = 1; t <= n; t += 1) {
    const sales = i.dailyTransactions * i.averageTransactionValue * i.operatingDays * (1 + growth) ** (t - 1);
    const cogs = (sales * i.cogsRate) / 100;
    // Rent and fee follow their agreement, not the tenant's cost inflation: they stay as entered.
    const operatingExpenses = i.operatingExpenses * (1 + costGrowth) ** (t - 1);
    const before = sales - cogs - operatingExpenses - i.rent - i.managementFee;
    const tax = given(i.taxRate) && before > 0 ? (before * i.taxRate) / 100 : 0;
    let capital = 0;
    if (given(i.additionalInvestment) && i.additionalInvestmentYear === t) capital -= i.additionalInvestment;
    if (t === n) capital += (given(i.workingCapital) ? i.workingCapital : 0) + (given(i.salvageValue) ? i.salvageValue : 0);
    const cashFlow = before - tax + capital;
    cumulative += cashFlow;
    flows.push(cashFlow);
    rows.push({ year: t, sales: round(sales), cogs: round(cogs), operatingExpenses: round(operatingExpenses), rent: i.rent, managementFee: i.managementFee, tax: round(tax), capital: round(capital), cashFlow: round(cashFlow), cumulative: round(cumulative), discounted: round(cashFlow / (1 + i.discountRate / 100) ** t) });
  }
  return { rows, flows };
}

/** The whole projection of the standard mode. */
export function project(inputs: FinanceInputs, criteria: Criteria = {}): Projection {
  const missing = REQUIRED_INPUTS.filter((k) => !given(inputs[k]));
  const notIncluded = ADVANCED_INPUTS.filter((k) => !given(inputs[k]));
  if (missing.length > 0) {
    const reason = `missing_input:${missing.join(",")}`;
    return { formulaVersion: FORMULA_VERSION, mode: "components", missing: [...missing], notIncluded: [...notIncluded], years: [], core: null, breakEvenSales: none(reason), breakEvenDailyTransactions: none(reason), viability: viabilityOf(null, criteria) };
  }
  const i = inputs as CompleteInputs;
  const { rows, flows } = yearsOf(i);
  const core = coreOf(flows, i.discountRate);
  // Break-even of the first year: fixed costs over the contribution margin. Without a positive margin there is none.
  const margin = 1 - i.cogsRate / 100;
  const fixed = i.operatingExpenses + i.rent + i.managementFee;
  const breakEvenSales = margin > 0 ? some(fixed / margin) : none("margin_not_positive");
  const breakEvenDailyTransactions = breakEvenSales.value === null ? none(breakEvenSales.reason) : some(breakEvenSales.value / (i.averageTransactionValue * i.operatingDays));
  return { formulaVersion: FORMULA_VERSION, mode: "components", missing: [], notIncluded: [...notIncluded], years: rows, core, breakEvenSales, breakEvenDailyTransactions, viability: viabilityOf(core, criteria) };
}

/** Flows typed by hand (the published contract of POST /simulations): investment, yearly flows, discount rate. */
export function projectFlows(initial: number, flows: readonly number[], discountRate: number, criteria: Criteria = {}): Projection {
  const all = [-initial, ...flows];
  const core = coreOf(all, discountRate);
  let cumulative = -initial;
  const years = flows.map((f, index) => { cumulative += f; return { year: index + 1, sales: 0, cogs: 0, operatingExpenses: 0, rent: 0, managementFee: 0, tax: 0, capital: 0, cashFlow: round(f), cumulative: round(cumulative), discounted: round(f / (1 + discountRate / 100) ** (index + 1)) }; });
  return { formulaVersion: FORMULA_VERSION, mode: "flows", missing: [], notIncluded: [], years, core, breakEvenSales: none("not_in_flows_mode"), breakEvenDailyTransactions: none("not_in_flows_mode"), viability: viabilityOf(core, criteria) };
}

// ------------------------------------------------------------------ scenarios and sensitivity

export const SENSITIVITY_DRIVERS = ["dailyTransactions", "averageTransactionValue", "cogsRate", "operatingExpenses", "rent", "initialInvestment", "discountRate"] as const;
export const SENSITIVITY_STEPS = [-20, -10, 10, 20] as const;
export type SensitivityRow = { driver: (typeof SENSITIVITY_DRIVERS)[number]; points: { change: number; npv: number | null; delta: number | null }[]; /** Spread of NPV between the lowest and the highest step. Null when not computable. */ range: number | null };

/** Value of an input after a relative change, kept inside what the input can be. */
function shifted(inputs: FinanceInputs, driver: (typeof SENSITIVITY_DRIVERS)[number], changePercent: number): FinanceInputs {
  const base = inputs[driver] as number;
  let value = base * (1 + changePercent / 100);
  if (INPUT_LIMITS[driver].integer) value = Math.round(value);
  value = Math.min(Math.max(value, INPUT_LIMITS[driver].min), INPUT_LIMITS[driver].max);
  return { ...inputs, [driver]: value };
}

/** One input changed at a time by ±10% and ±20%, the others held: how far the net present value moves. */
export function sensitivityOf(inputs: FinanceInputs): SensitivityRow[] {
  const base = project(inputs);
  if (!base.core || base.core.npv.value === null) return [];
  const baseNpv = base.core.npv.value;
  return SENSITIVITY_DRIVERS.map((driver) => {
    const points = SENSITIVITY_STEPS.map((change) => {
      const npv = project(shifted(inputs, driver, change)).core?.npv.value ?? null;
      return { change, npv: npv === null ? null : round(npv), delta: npv === null ? null : round(npv - baseNpv) };
    });
    const values = points.map((p) => p.npv).filter((v): v is number => v !== null);
    return { driver, points, range: values.length === points.length ? Math.max(...values) - Math.min(...values) : null };
  }).sort((a, b) => (b.range ?? -1) - (a.range ?? -1));
}

export const AUTO_SCENARIOS = [{ key: "downside", salesChange: -10 }, { key: "base", salesChange: 0 }, { key: "upside", salesChange: 10 }] as const;
export type ScenarioSummary = { key: string; salesChange: number; sales: number | null; cashFlow: number | null; npv: number | null; irr: Measure; paybackYears: Measure; viability: Viability["status"] };

/** The same inputs with sales 10% lower and 10% higher (Paket 2 section 11 uses −10% as its downside). */
export function scenariosOf(inputs: FinanceInputs, criteria: Criteria = {}): ScenarioSummary[] {
  return AUTO_SCENARIOS.map((s) => {
    const p = project(s.salesChange === 0 || !given(inputs.dailyTransactions) ? inputs : { ...inputs, dailyTransactions: inputs.dailyTransactions * (1 + s.salesChange / 100) }, criteria);
    return {
      key: s.key, salesChange: s.salesChange, sales: p.years[0]?.sales ?? null, cashFlow: p.years[0]?.cashFlow ?? null, npv: p.core?.npv.value == null ? null : round(p.core.npv.value),
      irr: p.core?.irr ?? none("missing_input"), paybackYears: p.core?.paybackYears ?? none("missing_input"), viability: p.viability.status,
    };
  });
}

// ------------------------------------------------------------------ metrics that can be shared one by one

export const METRIC_KEYS = ["viability_status", "npv", "irr", "payback_years", "break_even_sales", "sales_year1", "operating_cost_year1", "cash_flow_year1", "initial_investment"] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export type Metric = { key: MetricKey; unit: "status" | "idr" | "percent" | "years"; value: number | null; text: string | null; reason: string | null };

/**
 * The figures of a projection as separate metrics. Consent is given per metric (FIN-03): sharing
 * the viability status opens nothing else. Money is rounded to whole rupiah, rates and years to
 * two decimals: that is what a reader is shown and what an export carries.
 */
export function metricsOf(p: Projection, inputs: FinanceInputs | null): Metric[] {
  const money = (m: Measure | undefined, fallback = "missing_input"): Pick<Metric, "value" | "reason"> => (!m ? { value: null, reason: fallback } : m.value === null ? { value: null, reason: m.reason } : { value: round(m.value), reason: null });
  const two = (m: Measure | undefined): Pick<Metric, "value" | "reason"> => (!m ? { value: null, reason: "missing_input" } : m.value === null ? { value: null, reason: m.reason } : { value: Math.round(m.value * 100) / 100, reason: null });
  const y1 = p.years[0];
  const missing = p.missing.length ? `missing_input:${p.missing.join(",")}` : "missing_input";
  const flowsMode = p.mode === "flows";
  const fromYear = (v: number | undefined): Pick<Metric, "value" | "reason"> => (flowsMode ? { value: null, reason: "not_in_flows_mode" } : v === undefined ? { value: null, reason: missing } : { value: v, reason: null });
  const investment = flowsMode ? (p.core ? { value: round(-p.core.flows[0]), reason: null } : { value: null, reason: missing }) : typeof inputs?.initialInvestment === "number" ? { value: inputs.initialInvestment, reason: null } : { value: null, reason: "missing_input:initialInvestment" };
  return [
    { key: "viability_status", unit: "status", value: null, text: p.viability.status, reason: p.viability.status === "not_computable" ? (p.missing.length ? missing : "criterion_not_computable") : null },
    { key: "npv", unit: "idr", text: null, ...money(p.core?.npv, missing) },
    { key: "irr", unit: "percent", text: null, ...(p.core ? two(p.core.irr) : { value: null, reason: missing }) },
    { key: "payback_years", unit: "years", text: null, ...(p.core ? two(p.core.paybackYears) : { value: null, reason: missing }) },
    { key: "break_even_sales", unit: "idr", text: null, ...money(p.breakEvenSales) },
    { key: "sales_year1", unit: "idr", text: null, ...fromYear(y1?.sales) },
    { key: "operating_cost_year1", unit: "idr", text: null, ...fromYear(y1 ? y1.cogs + y1.operatingExpenses + y1.rent + y1.managementFee + y1.tax : undefined) },
    { key: "cash_flow_year1", unit: "idr", text: null, ...(y1 ? { value: y1.cashFlow, reason: null } : { value: null, reason: missing }) },
    { key: "initial_investment", unit: "idr", text: null, ...investment },
  ];
}

/** Canonical text of inputs, for the digest that proves a stored result belongs to its inputs. */
export function canonical(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") return `{${Object.keys(value as object).sort().filter((k) => (value as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(value);
}
