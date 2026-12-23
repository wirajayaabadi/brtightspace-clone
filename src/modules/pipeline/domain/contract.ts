/**
 * Contract (CTR-01 to CTR-04, G06). Pure rules: states, the template, approvals, and the
 * conditions of signature, activation, renewal and end.
 *
 * The states of a contract and the facts around it are kept apart on purpose:
 * - Opportunity Won: the contractual allocation is on the ledger. Recorded with the signature, in one commit.
 * - Contract Signed: the signed document is on record.
 * - Contract Active: the effective date has come, the signed document is there and the allocation is valid.
 * - Outlet Operational: a person recorded that the outlet opened. Never derived from a date.
 * - Revenue Realized: not recorded here (monitoring).
 */
import { PdfDocument } from "../../../shared/pdf.ts";

export const CONTRACT_STATES = ["draft", "in_review", "approved", "signed", "active", "expired", "terminated", "cancelled"] as const;
export type ContractState = (typeof CONTRACT_STATES)[number];
export const ALLOCATION_STATES = ["none", "secured", "missing", "ended"] as const;
export type AllocationState = (typeof ALLOCATION_STATES)[number];

/** Before signature: the document may still change and the contract may be cancelled. */
export const isPreSignature = (s: string): boolean => s === "draft" || s === "in_review" || s === "approved";
/** Signed and not ended: the contract binds. */
export const isInForce = (s: string): boolean => s === "signed" || s === "active";

// ------------------------------------------------------------------ approvals

export const APPROVAL_SIDES = ["tenant", "dealer", "nfr"] as const;
export type ApprovalSide = (typeof APPROVAL_SIDES)[number];
export type ContractApprovalFact = { side: ApprovalSide; decision: "approve" | "return" };

/** Sides that have not approved the document version yet. A version sent back by anybody is approved by nobody. */
export function missingContractApprovals(given: readonly ContractApprovalFact[]): ApprovalSide[] {
  return APPROVAL_SIDES.filter((side) => !given.some((g) => g.side === side && g.decision === "approve"));
}
export const isFullyApproved = (given: readonly ContractApprovalFact[]): boolean =>
  missingContractApprovals(given).length === 0 && !given.some((g) => g.decision === "return");

// ------------------------------------------------------------------ template

/** Values a template may use. Every one comes from the agreed terms or from the parties on record. */
export const TEMPLATE_FIELDS = [
  "contract_number", "tenant_name", "brand_name", "dealer_name", "station", "unit_table", "period_from", "period_until", "period_to",
  "annual_rent", "period_rent", "payment_schedule", "deposit", "included_services", "conditions", "clauses", "basis",
] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];
/** A template that leaves one of these out could not show what was agreed. */
export const REQUIRED_TEMPLATE_FIELDS: readonly TemplateField[] = ["tenant_name", "dealer_name", "station", "unit_table", "period_from", "period_to", "annual_rent", "payment_schedule"];

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** Why a template text cannot be published, or an empty list. */
export function templateProblems(body: string): { unknown: string[]; missing: string[] } {
  const used = new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]));
  return {
    unknown: [...used].filter((f) => !(TEMPLATE_FIELDS as readonly string[]).includes(f)).sort(),
    missing: REQUIRED_TEMPLATE_FIELDS.filter((f) => !used.has(f)),
  };
}

export type ContractTerms = {
  number: string; tenantName: string; brandName: string; dealerName: string; station: string;
  units: { code: string; label: string | null; sizeM2: number | null; annualRent: number }[];
  from: string; to: string; annualRent: number; paymentSchedule: string; deposit: number | null;
  includedServices: string | null; conditions: string | null; clauses: string | null;
  /** Where the terms come from: the agreed offer version, or the contract that is renewed. */
  basis: string; synthetic: boolean;
};
export type ContractLabels = { document: string; footer: string; synthetic: string; none: string; unit: string; size: string; rent: string; perYear: string; schedules: Record<string, string>; demoTemplate: string };

const idr = (v: number): string => `Rp ${Math.round(v).toLocaleString("id-ID").replace(/\u00a0/g, " ")}`;
const DAY = 86_400_000;
/** The last day of a period [from, to). */
export const lastDay = (to: string): string => new Date(Date.parse(`${to}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** The value of every field for these terms. `unit_table` is a marker: the table is drawn where it stands. */
export function templateValues(t: ContractTerms, l: ContractLabels): Record<TemplateField, string> {
  return {
    contract_number: t.number, tenant_name: t.tenantName, brand_name: t.brandName, dealer_name: t.dealerName, station: t.station, unit_table: "\u0000unit_table\u0000",
    period_from: t.from, period_until: lastDay(t.to), period_to: t.to,
    annual_rent: idr(t.annualRent), period_rent: idr(Math.round((t.annualRent * daysBetween(t.from, t.to)) / 365)),
    payment_schedule: l.schedules[t.paymentSchedule] ?? t.paymentSchedule, deposit: t.deposit === null ? l.none : idr(t.deposit),
    included_services: t.includedServices?.trim() || l.none, conditions: t.conditions?.trim() || l.none, clauses: t.clauses?.trim() || l.none, basis: t.basis,
  };
}

/** The template text with the values filled in. A field the template does not know stays visible, so nothing is silently dropped. */
export function renderTemplate(body: string, values: Record<string, string>): string {
  return body.replace(PLACEHOLDER, (whole, name: string) => values[name] ?? whole);
}

/** The contract document: the rendered template as a PDF. The same terms and template always give the same file. */
export function contractPdf(title: string, body: string, t: ContractTerms, l: ContractLabels, templateLabel: "demo" | "approved"): Buffer {
  const pdf = new PdfDocument({ title: `${title} ${t.number}`, author: "Pertamina NFR", subject: l.document, footer: `${l.footer} ${t.number}` });
  pdf.paragraph(l.document.toUpperCase(), { size: 9, muted: true }).heading(title, 1).paragraph(t.number, { bold: true });
  if (templateLabel === "demo") pdf.paragraph(l.demoTemplate, { size: 9, muted: true });
  if (t.synthetic) pdf.paragraph(l.synthetic, { size: 9, muted: true });
  pdf.rule();
  const text = renderTemplate(body, templateValues(t, l));
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("# ")) { pdf.heading(line.slice(2)); continue; }
    const parts = line.split("\u0000unit_table\u0000");
    parts.forEach((part, i) => {
      if (part.trim()) pdf.paragraph(part.trim());
      if (i < parts.length - 1) pdf.table([l.unit, l.size, l.rent], t.units.map((u) => [`${u.code}${u.label ? ` (${u.label})` : ""}`, u.sizeM2 === null ? l.none : `${u.sizeM2} m\u00b2`, `${idr(u.annualRent)} ${l.perYear}`]), [3, 1.2, 2.4]);
    });
  }
  return pdf.finish();
}

// ------------------------------------------------------------------ signature, activation, end, renewal

/** Why the signature cannot be recorded, or null. Only a document version that all three sides approved is signed. */
export function signatureProblem(c: { status: string; currentDocumentId: string | null }, basedOn: string, signedOn: string, today: string): "not_approved" | "document_changed" | "signed_in_future" | null {
  if (c.status !== "approved") return "not_approved";
  if (c.currentDocumentId !== basedOn) return "document_changed";
  if (signedOn > today) return "signed_in_future";
  return null;
}

export type ActivationFacts = { status: string; hasSignedDocument: boolean; allocationValid: boolean; from: string; to: string; today: string };
/**
 * Why a contract cannot become active, or null. A signature alone activates nothing: the space
 * must be committed to this contract on the ledger for its whole period (BR-082).
 */
export function activationProblem(f: ActivationFacts): "not_signed" | "no_signed_document" | "allocation_missing" | "not_yet_effective" | "period_over" | null {
  if (f.status !== "signed") return "not_signed";
  if (!f.hasSignedDocument) return "no_signed_document";
  if (!f.allocationValid) return "allocation_missing";
  if (f.today < f.from) return "not_yet_effective";
  if (f.today >= f.to) return "period_over";
  return null;
}

/** Why a contract cannot be ended on `endsOn`, or null. An end lies inside the period and is not back-dated. */
export function endProblem(c: { status: string; from: string; to: string }, endsOn: string, today: string): "not_in_force" | "after_period" | "in_the_past" | null {
  if (!isInForce(c.status)) return "not_in_force";
  if (endsOn > c.to) return "after_period";
  if (endsOn < today) return "in_the_past";
  return null;
}

/**
 * Why a renewal cannot be drafted, or null. A renewal is a new contract for the period that
 * follows directly: it starts on the day the earlier one ends, and it leaves the earlier one as it is.
 */
export function renewalProblem(predecessor: { status: string; to: string }, renewal: { from: string; to: string }): "not_in_force" | "not_adjacent" | "period_order" | null {
  if (!isInForce(predecessor.status)) return "not_in_force";
  if (renewal.from !== predecessor.to) return "not_adjacent";
  if (renewal.from >= renewal.to) return "period_order";
  return null;
}

export type ContractMilestones = {
  opportunityWon: Date | null; contractSigned: Date | null; contractActive: Date | null;
  /** The day the outlet opened, as recorded by a person. */
  outletOperational: string | null;
  /** Not recorded at this milestone: revenue is a monitoring fact. */
  revenueRealized: "not_recorded";
};
