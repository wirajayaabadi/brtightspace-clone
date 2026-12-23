// Contract rules (CTR-01 to CTR-04): the template, approvals per document version, and the
// conditions of signature, activation, end and renewal.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activationProblem, contractPdf, endProblem, isFullyApproved, isInForce, isPreSignature, lastDay, missingContractApprovals, renderTemplate, renewalProblem, REQUIRED_TEMPLATE_FIELDS, signatureProblem,
  templateProblems, templateValues,
} from "../../src/modules/pipeline/domain/contract.ts";
import { pdfText } from "../../src/shared/pdf.ts";

const LABELS = { document: "Perjanjian", footer: "Privat", synthetic: "Data simulasi.", none: "Tidak ada", unit: "Unit", size: "Luas", rent: "Sewa", perYear: "per tahun", demoTemplate: "Contoh (demo).",
  schedules: { annual_upfront: "tahunan di muka", monthly: "bulanan" } };
const TERMS = { number: "BM-2027-000001", tenantName: "PT Tenant Uji", brandName: "Kopi Uji", dealerName: "PT Dealer Uji", station: "SPBU 31.000.01 Uji", units: [{ code: "A-1", label: "Kios depan", sizeMt: null, sizeM2: 12, annualRent: 60_000_000 }],
  from: "2027-01-01", to: "2028-01-01", annualRent: 60_000_000, paymentSchedule: "annual_upfront", deposit: null, includedServices: null, conditions: "Listrik 2.200 W.", clauses: null, basis: "penawaran yang disepakati versi 3", synthetic: true };
const BODY = "# Pihak\n{{dealer_name}} dan {{tenant_name}} di {{station}}.\n# Objek\n{{unit_table}}\n# Waktu\n{{period_from}} sampai {{period_until}}, bebas lagi {{period_to}}.\n# Sewa\n{{annual_rent}} dibayar {{payment_schedule}}. Jaminan: {{deposit}}. Dasar: {{basis}}.";

test("AC-081: a template must carry the agreed terms and may use only fields the system knows", () => {
  assert.deepEqual(templateProblems(BODY), { unknown: [], missing: [] });
  assert.deepEqual(templateProblems(BODY.replace("{{annual_rent}}", "sewa menyusul")).missing, ["annual_rent"]);
  assert.deepEqual(templateProblems(`${BODY} {{diskon_khusus}} {{ management_fee }}`).unknown, ["diskon_khusus", "management_fee"]);
  assert.deepEqual(templateProblems("teks tanpa isian").missing, [...REQUIRED_TEMPLATE_FIELDS]);
});

test("AC-081: the document is the template filled with the terms; the last day is the day before the exclusive end", () => {
  const values = templateValues(TERMS, LABELS);
  assert.deepEqual([values.annual_rent, values.period_rent, values.period_until, values.period_to, values.deposit, values.payment_schedule, values.clauses], ["Rp 60.000.000", "Rp 60.000.000", "2027-12-31", "2028-01-01", "Tidak ada", "tahunan di muka", "Tidak ada"]);
  assert.equal(lastDay("2028-01-01"), "2027-12-31");
  assert.equal(renderTemplate("{{tenant_name}} {{ tenant_name }} {{tidak_dikenal}}", values), "PT Tenant Uji PT Tenant Uji {{tidak_dikenal}}");
  const pdf = contractPdf("Perjanjian Sewa", BODY, TERMS, LABELS, "demo");
  const text = pdfText(pdf).replace(/\s+/g, " ");
  for (const part of ["BM-2027-000001", "PT Dealer Uji dan PT Tenant Uji di SPBU 31.000.01 Uji.", "A-1 (Kios depan)", "Rp 60.000.000 per tahun", "2027-01-01 sampai 2027-12-31, bebas lagi 2028-01-01.", "penawaran yang disepakati versi 3", "Contoh (demo).", "Data simulasi."]) assert.ok(text.includes(part), part);
  assert.equal(text.includes("{{"), false);
  // The same terms and template give the same file, byte for byte; another rent gives another file.
  assert.ok(contractPdf("Perjanjian Sewa", BODY, TERMS, LABELS, "demo").equals(pdf));
  assert.equal(contractPdf("Perjanjian Sewa", BODY, { ...TERMS, annualRent: 66_000_000 }, LABELS, "demo").equals(pdf), false);
  assert.equal(pdfText(contractPdf("Perjanjian Sewa", BODY, { ...TERMS, synthetic: false }, LABELS, "approved")).includes("demo"), false);
});

test("three approvals make a document version approved; a version sent back is approved by nobody", () => {
  assert.deepEqual(missingContractApprovals([]), ["tenant", "dealer", "nfr"]);
  assert.deepEqual(missingContractApprovals([{ side: "tenant", decision: "approve" }, { side: "nfr", decision: "approve" }]), ["dealer"]);
  assert.equal(isFullyApproved([{ side: "tenant", decision: "approve" }, { side: "dealer", decision: "approve" }]), false);
  assert.equal(isFullyApproved([{ side: "tenant", decision: "approve" }, { side: "dealer", decision: "approve" }, { side: "nfr", decision: "approve" }]), true);
  assert.equal(isFullyApproved([{ side: "tenant", decision: "approve" }, { side: "dealer", decision: "return" }, { side: "nfr", decision: "approve" }]), false);
  assert.deepEqual(["draft", "in_review", "approved", "signed", "active", "expired", "terminated", "cancelled"].map(isPreSignature), [true, true, true, false, false, false, false, false]);
  assert.deepEqual(["approved", "signed", "active", "expired"].map(isInForce), [false, true, true, false]);
});

test("only the approved, current document version is signed, and not with a date in the future", () => {
  const c = { status: "approved", currentDocumentId: "d2" };
  assert.equal(signatureProblem(c, "d2", "2027-03-01", "2027-03-01"), null);
  for (const status of ["draft", "in_review", "signed", "active", "cancelled"]) assert.equal(signatureProblem({ ...c, status }, "d2", "2027-03-01", "2027-03-01"), "not_approved");
  assert.equal(signatureProblem(c, "d1", "2027-03-01", "2027-03-01"), "document_changed");
  assert.equal(signatureProblem(c, "d2", "2027-03-02", "2027-03-01"), "signed_in_future");
});

test("AC-082: a signature alone activates nothing; the allocation must be valid and the effective date must have come", () => {
  const ok = { status: "signed", hasSignedDocument: true, allocationValid: true, from: "2027-01-01", to: "2028-01-01", today: "2027-01-01" };
  assert.equal(activationProblem(ok), null);
  assert.equal(activationProblem({ ...ok, allocationValid: false }), "allocation_missing");
  assert.equal(activationProblem({ ...ok, hasSignedDocument: false }), "no_signed_document");
  assert.equal(activationProblem({ ...ok, today: "2026-12-31" }), "not_yet_effective");
  assert.equal(activationProblem({ ...ok, today: "2028-01-01" }), "period_over");
  for (const status of ["draft", "approved", "active", "terminated"]) assert.equal(activationProblem({ ...ok, status }), "not_signed");
  // A missing allocation is reported even when the date has not come: it is the more serious fact.
  assert.equal(activationProblem({ ...ok, allocationValid: false, today: "2026-12-31" }), "allocation_missing");
});

test("an end lies inside the period and is not back-dated; a renewal starts on the day the earlier contract ends", () => {
  const c = { status: "active", from: "2027-01-01", to: "2028-01-01" };
  assert.equal(endProblem(c, "2027-06-01", "2027-03-01"), null);
  assert.equal(endProblem(c, "2028-01-01", "2027-03-01"), null);
  assert.equal(endProblem(c, "2028-01-02", "2027-03-01"), "after_period");
  assert.equal(endProblem(c, "2027-02-28", "2027-03-01"), "in_the_past");
  assert.equal(endProblem({ ...c, status: "approved" }, "2027-06-01", "2027-03-01"), "not_in_force");
  assert.equal(renewalProblem({ status: "active", to: "2028-01-01" }, { from: "2028-01-01", to: "2029-01-01" }), null);
  assert.equal(renewalProblem({ status: "signed", to: "2028-01-01" }, { from: "2028-01-01", to: "2029-01-01" }), null);
  assert.equal(renewalProblem({ status: "active", to: "2028-01-01" }, { from: "2028-01-02", to: "2029-01-01" }), "not_adjacent");
  assert.equal(renewalProblem({ status: "active", to: "2028-01-01" }, { from: "2028-01-01", to: "2028-01-01" }), "period_order");
  for (const status of ["expired", "terminated", "cancelled", "approved"]) assert.equal(renewalProblem({ status, to: "2028-01-01" }, { from: "2028-01-01", to: "2029-01-01" }), "not_in_force");
});
