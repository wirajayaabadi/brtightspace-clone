/**
 * Economic contribution (BI-03, business rule 21). Pure rules.
 *
 * Four kinds of value, never added to one another: estimated, simulated, contracted, realized.
 * The rent of a space is the income of whoever holds the space; it enters Pertamina's figures
 * only through an entitlement on record. One payment reported by two entities is one event.
 */
export const VALUE_CLASSES = ["estimated", "simulated", "contracted", "realized"] as const;
export type ValueClass = (typeof VALUE_CLASSES)[number];
export const EVENT_KINDS = ["rent", "management_fee", "revenue_share"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const PAYMENT_SOURCES = ["pertamina_retail", "ppn", "dealer", "tenant", "bank", "other"] as const;
export type PaymentSource = (typeof PAYMENT_SOURCES)[number];
export const ENTITLEMENT_KINDS = ["management_fee", "revenue_share", "rent"] as const;
export type EntitlementKind = (typeof ENTITLEMENT_KINDS)[number];
export const ENTITLEMENT_BASES = ["fixed_per_year", "percent_of_rent", "percent_of_turnover"] as const;
export type EntitlementBasis = (typeof ENTITLEMENT_BASES)[number];
export const ENTITLEMENT_BENEFICIARIES = ["pertamina_retail", "pertamina_patra_niaga", "pertamina_other"] as const;
export type Beneficiary = "mandate_holder" | "pertamina";
export type EventState = "confirmed" | "held" | "void";
export type HoldReason = "amount_mismatch" | "ambiguous_reference";

/** A contract against which money can have been received: it was signed at some point. */
export const canBook = (contractStatus: string): boolean => ["signed", "active", "expired", "terminated"].includes(contractStatus);

/**
 * Who a receipt is for. A fee or a share is Pertamina's by its kind. Rent is the mandate holder's,
 * unless an entitlement on record says the rent of this contract is Pertamina's.
 */
export const beneficiaryOf = (kind: EventKind, rentEntitlementOnRecord: boolean): Beneficiary => (kind === "rent" ? (rentEntitlementOnRecord ? "pertamina" : "mandate_holder") : "pertamina");

export type Reference = { source: PaymentSource; reference: string; amount: number };
export type KnownEvent = { id: string; seq: number; state: EventState; amount: number; refs: Reference[] };
export type Reconciliation =
  | { action: "create" }
  /** The same source and reference again, with the same amount: nothing new. */
  | { action: "replay"; eventId: string }
  /** The same source and reference with another amount: a reference names one payment once. */
  | { action: "refuse"; eventId: string }
  /** Another report of the same payment. `held` says why the event leaves the totals. */
  | { action: "attach"; eventId: string; held: HoldReason | null };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What a new report of a payment is, given the events already on record for the same contract,
 * kind and booking day (voided ones left out).
 *
 * A second source reporting the same amount is the same payment seen from another side: attached,
 * the total does not move (BR-087). Anything else that is not clearly the same payment is attached
 * and holds the event: another amount, or a second reference from a source that already reported.
 */
export function reconcile(known: readonly KnownEvent[], incoming: Reference): Reconciliation {
  for (const e of known) {
    const mine = e.refs.find((r) => r.source === incoming.source && same(r.reference, incoming.reference));
    if (mine) return mine.amount === incoming.amount ? { action: "replay", eventId: e.id } : { action: "refuse", eventId: e.id };
  }
  if (known.length === 0) return { action: "create" };
  const ordered = [...known].sort((a, b) => a.seq - b.seq);
  // The first event this source has not reported on and that carries the same amount everywhere.
  const clean = ordered.find((e) => e.state === "confirmed" && !e.refs.some((r) => r.source === incoming.source) && e.refs.every((r) => r.amount === incoming.amount));
  if (clean) return { action: "attach", eventId: clean.id, held: null };
  const target = ordered.find((e) => !e.refs.some((r) => r.source === incoming.source)) ?? ordered[ordered.length - 1];
  const sameSource = target.refs.some((r) => r.source === incoming.source);
  return { action: "attach", eventId: target.id, held: sameSource ? "ambiguous_reference" : "amount_mismatch" };
}

export type Resolution = "same_payment" | "separate_payments" | "void";

/**
 * Why a Manager's decision on an event cannot stand, or null.
 * "Separate payments" is open only when every reference comes from one source: two entities
 * reporting on the same day are two views of one payment, and splitting them is the double count
 * this rule exists to prevent.
 */
export function resolutionProblem(state: EventState, refs: readonly Reference[], resolution: Resolution, amount: number | null): "not_held" | "amount_required" | "amount_unknown" | "sources_differ" | "single_reference" | null {
  if (state === "void") return "not_held";
  if (resolution === "void") return null;
  if (state !== "held") return "not_held";
  if (resolution === "same_payment") {
    if (amount === null) return "amount_required";
    return refs.some((r) => r.amount === amount) ? null : "amount_unknown";
  }
  if (refs.length < 2) return "single_reference";
  return new Set(refs.map((r) => r.source)).size === 1 ? null : "sources_differ";
}

const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

/** Length of a period [from, to) in years: whole months when both ends fall on the same day of the month, days / 365 otherwise. */
export function periodYears(from: string, to: string): number {
  if (to <= from) return 0;
  if (from.slice(8) === to.slice(8)) return ((+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7))) / 12;
  return (utc(to) - utc(from)) / 86_400_000 / 365;
}

/** The value of an annual amount over a period, in whole rupiah. */
export const overPeriod = (annual: number, from: string, to: string): number => Math.round(annual * periodYears(from, to));

/** The part of [from, to) that lies in [start, end), as a period; null when they do not meet. */
export function overlap(from: string, to: string, start: string, end: string): { from: string; to: string } | null {
  const a = from > start ? from : start;
  const b = to < end ? to : end;
  return a < b ? { from: a, to: b } : null;
}

export type Entitlement = { kind: EntitlementKind; basis: EntitlementBasis; amount: number | null; percent: number | null };

/**
 * What an entitlement is worth per year under a contract, or null when it cannot be known from the
 * contract: a share of turnover depends on sales nobody has to report, so it has no contracted value.
 */
export function entitlementPerYear(e: Entitlement, annualRent: number): number | null {
  if (e.basis === "fixed_per_year") return e.amount;
  if (e.basis === "percent_of_rent") return Math.round((annualRent * (e.percent ?? 0)) / 100);
  return null;
}

export type FeeScenario = { key: string; label: string; basis: "fixed_per_unit_year" | "share_of_rent"; amount: number };

/** A fee per year under a labelled scenario. A simulation: it is shown with its label and never added to a contracted or realized value. */
export const simulatedFeePerYear = (s: FeeScenario, units: number, annualRent: number): number => (s.basis === "fixed_per_unit_year" ? Math.round(s.amount * units) : Math.round(annualRent * s.amount));

export type ContractedSplit = {
  /** Rent per year that stays with the mandate holder. */
  mandateHolder: number;
  /** What Pertamina is entitled to per year by the entitlements on record that have a value. */
  pertamina: number;
  /** Entitlements on record whose value cannot be read from the contract (share of turnover). */
  pertaminaUnknown: number;
  /** Rent less the fees the mandate holder owes Pertamina: what the space earns its holder. */
  mandateHolderNet: number;
};

/**
 * Splits the contracted value of one contract per year. A fee is owed by the mandate holder out of
 * its rent; an entitlement to the rent itself moves that part of the rent to Pertamina. Nothing is
 * counted on both sides.
 */
export function contractedSplit(annualRent: number, entitlements: readonly Entitlement[]): ContractedSplit {
  let rentToPertamina = 0, fees = 0, unknown = 0;
  for (const e of entitlements) {
    const v = entitlementPerYear(e, annualRent);
    if (v === null) unknown += 1;
    else if (e.kind === "rent") rentToPertamina += v;
    else fees += v;
  }
  rentToPertamina = Math.min(rentToPertamina, annualRent);
  const holderRent = annualRent - rentToPertamina;
  return { mandateHolder: holderRent, pertamina: rentToPertamina + fees, pertaminaUnknown: unknown, mandateHolderNet: holderRent - fees };
}

export type RealizedEvent = { state: EventState; beneficiary: Beneficiary; amount: number; refAmounts: number[] };
export type Realized = {
  pertamina: number; mandateHolder: number; events: number;
  /** Events on hold: in no total. The range is what the references say, lowest and highest reading. */
  held: { events: number; low: number; high: number };
};

/** Realized totals. Only confirmed events count; an event on hold is shown beside the total, never inside it. */
export function realizedTotals(events: readonly RealizedEvent[]): Realized {
  const out: Realized = { pertamina: 0, mandateHolder: 0, events: 0, held: { events: 0, low: 0, high: 0 } };
  for (const e of events) {
    if (e.state === "confirmed") {
      out.events += 1;
      if (e.beneficiary === "pertamina") out.pertamina += e.amount; else out.mandateHolder += e.amount;
    } else if (e.state === "held") {
      const amounts = e.refAmounts.length ? e.refAmounts : [e.amount];
      out.held.events += 1;
      out.held.low += Math.min(...amounts);
      out.held.high += amounts.reduce((a, b) => a + b, 0);
    }
  }
  return out;
}
