// Economic contribution rules (M6-2 • BI-03, business rule 21): one payment is one event, four kinds of value, rent is not Pertamina's by default.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  beneficiaryOf, canBook, contractedSplit, entitlementPerYear, overlap, overPeriod, periodYears, realizedTotals, reconcile, resolutionProblem, simulatedFeePerYear,
} from "../../src/modules/monitoring/domain/economics.ts";

const ref = (source, reference, amount) => ({ source, reference, amount });
const event = (id, refs, over = {}) => ({ id, seq: 1, state: "confirmed", amount: refs[0].amount, refs, ...over });

test("AC-087, BR-087: one fee reported by two entities is one event; the second report is attached", () => {
  const retail = ref("pertamina_retail", "PR-2027-0001", 6_000_000);
  assert.deepEqual(reconcile([], retail), { action: "create" });
  // PPN reports the same fee of the same day: attached, nothing held, nothing added.
  assert.deepEqual(reconcile([event("e1", [retail])], ref("ppn", "PPN-88/2027", 6_000_000)), { action: "attach", eventId: "e1", held: null });
  // A third entity with the same amount is still the same payment.
  assert.deepEqual(reconcile([event("e1", [retail, ref("ppn", "PPN-88/2027", 6_000_000)])], ref("bank", "TRX-1", 6_000_000)), { action: "attach", eventId: "e1", held: null });
});

test("the same report again changes nothing; the same reference with another amount is refused", () => {
  const known = [event("e1", [ref("pertamina_retail", "PR-2027-0001", 6_000_000)])];
  assert.deepEqual(reconcile(known, ref("pertamina_retail", "PR-2027-0001", 6_000_000)), { action: "replay", eventId: "e1" });
  assert.deepEqual(reconcile(known, ref("pertamina_retail", " pr-2027-0001 ", 6_000_000)), { action: "replay", eventId: "e1" });
  assert.deepEqual(reconcile(known, ref("pertamina_retail", "PR-2027-0001", 6_500_000)), { action: "refuse", eventId: "e1" });
});

test("a report that does not clearly match holds the event: another amount, or a second reference of the same source", () => {
  const known = [event("e1", [ref("pertamina_retail", "PR-2027-0001", 6_000_000)])];
  assert.deepEqual(reconcile(known, ref("ppn", "PPN-88/2027", 5_000_000)), { action: "attach", eventId: "e1", held: "amount_mismatch" });
  assert.deepEqual(reconcile(known, ref("pertamina_retail", "PR-2027-0002", 6_000_000)), { action: "attach", eventId: "e1", held: "ambiguous_reference" });
  // An event already on hold stays the place where further reports of that day gather.
  const held = [event("e1", [ref("pertamina_retail", "PR-1", 6_000_000), ref("ppn", "PPN-1", 5_000_000)], { state: "held" })];
  assert.equal(reconcile(held, ref("bank", "TRX-9", 6_000_000)).action, "attach");
  assert.notEqual(reconcile(held, ref("bank", "TRX-9", 6_000_000)).held, null);
});

test("after a Manager separated two payments of one source, a second entity's report joins the payment it matches", () => {
  const two = [event("e1", [ref("pertamina_retail", "PR-1", 6_000_000)]), event("e2", [ref("pertamina_retail", "PR-2", 4_000_000)], { seq: 2 })];
  assert.deepEqual(reconcile(two, ref("ppn", "PPN-2", 4_000_000)), { action: "attach", eventId: "e2", held: null });
  assert.deepEqual(reconcile(two, ref("ppn", "PPN-1", 6_000_000)), { action: "attach", eventId: "e1", held: null });
});

test("a Manager's decision: the amount must be one a source reported; separating is only for several references of one source", () => {
  const mismatch = [ref("pertamina_retail", "PR-1", 6_000_000), ref("ppn", "PPN-1", 5_000_000)];
  assert.equal(resolutionProblem("held", mismatch, "same_payment", 6_000_000), null);
  assert.equal(resolutionProblem("held", mismatch, "same_payment", 5_000_000), null);
  assert.equal(resolutionProblem("held", mismatch, "same_payment", 5_500_000), "amount_unknown");
  assert.equal(resolutionProblem("held", mismatch, "same_payment", null), "amount_required");
  // Two entities on one day are two views of one payment: splitting them would be the double count.
  assert.equal(resolutionProblem("held", mismatch, "separate_payments", null), "sources_differ");
  const sameSource = [ref("pertamina_retail", "PR-1", 6_000_000), ref("pertamina_retail", "PR-2", 6_000_000)];
  assert.equal(resolutionProblem("held", sameSource, "separate_payments", null), null);
  assert.equal(resolutionProblem("held", [sameSource[0]], "separate_payments", null), "single_reference");
  // Only an event on hold is decided; any event that is not void can be voided.
  assert.equal(resolutionProblem("confirmed", sameSource, "same_payment", 6_000_000), "not_held");
  assert.equal(resolutionProblem("confirmed", sameSource, "void", null), null);
  assert.equal(resolutionProblem("void", sameSource, "void", null), "not_held");
});

test("business rule 21: rent stays with the holder of the space; only an entitlement on record makes it Pertamina's", () => {
  assert.equal(beneficiaryOf("rent", false), "mandate_holder");
  assert.equal(beneficiaryOf("rent", true), "pertamina");
  assert.equal(beneficiaryOf("management_fee", false), "pertamina");
  assert.equal(beneficiaryOf("revenue_share", false), "pertamina");
  for (const s of ["signed", "active", "expired", "terminated"]) assert.equal(canBook(s), true, s);
  for (const s of ["draft", "in_review", "approved", "cancelled"]) assert.equal(canBook(s), false, s);
});

test("contracted value: the rent is split once, a fee is paid out of the holder's rent, nothing is counted twice", () => {
  const RENT = 60_000_000;
  // No entitlement on record: all of the rent is the holder's, Pertamina's contracted value is zero by record (not by assumption of a fee).
  assert.deepEqual(contractedSplit(RENT, []), { mandateHolder: RENT, pertamina: 0, pertaminaUnknown: 0, mandateHolderNet: RENT });
  // The worked example: a fixed fee of Rp6 juta per year.
  const fee = { kind: "management_fee", basis: "fixed_per_year", amount: 6_000_000, percent: null };
  assert.deepEqual(contractedSplit(RENT, [fee]), { mandateHolder: RENT, pertamina: 6_000_000, pertaminaUnknown: 0, mandateHolderNet: 54_000_000 });
  const share = { kind: "management_fee", basis: "percent_of_rent", amount: null, percent: 10 };
  assert.deepEqual(contractedSplit(RENT, [share]), { mandateHolder: RENT, pertamina: 6_000_000, pertaminaUnknown: 0, mandateHolderNet: 54_000_000 });
  // A share of turnover has no contracted value: it is counted as unknown, never as zero and never guessed.
  const turnover = { kind: "revenue_share", basis: "percent_of_turnover", amount: null, percent: 5 };
  assert.equal(entitlementPerYear(turnover, RENT), null);
  assert.deepEqual(contractedSplit(RENT, [turnover]), { mandateHolder: RENT, pertamina: 0, pertaminaUnknown: 1, mandateHolderNet: RENT });
  // A space Pertamina holds itself: the rent moves to Pertamina and is not also counted for the holder.
  const rent = { kind: "rent", basis: "percent_of_rent", amount: null, percent: 100 };
  const own = contractedSplit(RENT, [rent]);
  assert.deepEqual(own, { mandateHolder: 0, pertamina: RENT, pertaminaUnknown: 0, mandateHolderNet: 0 });
  for (const split of [contractedSplit(RENT, []), contractedSplit(RENT, [fee]), own, contractedSplit(RENT, [{ ...rent, percent: 40 }, fee])]) {
    assert.equal(split.mandateHolderNet + split.pertamina, RENT, "holder net + Pertamina = rent, always");
  }
});

test("simulated fee: computed from a labelled scenario, per year", () => {
  assert.equal(simulatedFeePerYear({ key: "fixed-6m", label: "Simulasi A", basis: "fixed_per_unit_year", amount: 6_000_000 }, 2, 60_000_000), 12_000_000);
  assert.equal(simulatedFeePerYear({ key: "share", label: "Simulasi B", basis: "share_of_rent", amount: 0.1 }, 2, 60_000_000), 6_000_000);
});

test("realized totals: only confirmed events count; an event on hold is beside the total, with what its references say", () => {
  const r = realizedTotals([
    { state: "confirmed", beneficiary: "pertamina", amount: 6_000_000, refAmounts: [6_000_000, 6_000_000] },
    { state: "confirmed", beneficiary: "mandate_holder", amount: 60_000_000, refAmounts: [60_000_000] },
    { state: "held", beneficiary: "pertamina", amount: 6_000_000, refAmounts: [6_000_000, 5_000_000] },
    { state: "void", beneficiary: "pertamina", amount: 9_000_000, refAmounts: [9_000_000] },
  ]);
  // Two references on the first event: counted once.
  assert.deepEqual([r.pertamina, r.mandateHolder, r.events], [6_000_000, 60_000_000, 2]);
  assert.deepEqual(r.held, { events: 1, low: 5_000_000, high: 11_000_000 });
  assert.deepEqual(realizedTotals([]), { pertamina: 0, mandateHolder: 0, events: 0, held: { events: 0, low: 0, high: 0 } });
});

test("period arithmetic: whole months on the same day of the month, days over 365 otherwise", () => {
  assert.equal(periodYears("2027-01-01", "2028-01-01"), 1);
  assert.equal(periodYears("2027-01-01", "2029-01-01"), 2);
  assert.equal(periodYears("2027-01-01", "2027-07-01"), 0.5);
  assert.equal(periodYears("2027-01-01", "2027-01-01"), 0);
  assert.equal(overPeriod(60_000_000, "2027-01-01", "2028-01-01"), 60_000_000);
  assert.equal(overPeriod(60_000_000, "2027-01-01", "2027-07-01"), 30_000_000);
  assert.equal(overPeriod(36_500_000, "2027-01-01", "2027-01-11"), 1_000_000);
  assert.deepEqual(overlap("2027-01-01", "2028-01-01", "2027-06-01", "2027-09-01"), { from: "2027-06-01", to: "2027-09-01" });
  // Adjacent periods do not meet: the end is exclusive.
  assert.equal(overlap("2027-01-01", "2028-01-01", "2028-01-01", "2029-01-01"), null);
});
