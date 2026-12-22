/**
 * Proposal rules that need no database (PRP-01, PRP-02, MAT-09, GEO-09). Pure module.
 *
 * The recipient's view is built in one place, `recipientView`, from an explicit list of fields.
 * NFR's internal notes, internal assessments and confidential fee figures are not parameters of
 * that function: they cannot leak through it. The same view feeds the preview, the frozen
 * snapshot and the PDF.
 */
import { PdfDocument } from "../../../shared/pdf.ts";

export const PROPOSAL_STATES = ["draft", "sent", "superseded", "withdrawn"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];
export const RESPONSES = ["pending", "accepted", "rejected", "revision_requested"] as const;
export type ItemResponse = (typeof RESPONSES)[number];
export const DECISIONS = ["accept", "reject", "revise"] as const;

/** Analysis layers a proposal may carry to a tenant: readings of public sources around the station. */
export const RECIPIENT_LAYERS = ["location_map", "population", "poi", "competition"] as const;
/** Layers of the map that hold other parties' private facts. They are never part of a proposal. */
export const INTERNAL_LAYERS = ["tariff_history", "contract_period", "tenant_mix", "matching_internal", "portfolio_assessment"] as const;
export type Layer = (typeof RECIPIENT_LAYERS)[number];

/** Saved layer choices checked again at the moment of use: what may go out, and what was dropped. */
export function permittedLayers(saved: readonly string[]): { allowed: Layer[]; dropped: string[] } {
  const allowed = RECIPIENT_LAYERS.filter((l) => saved.includes(l));
  return { allowed, dropped: saved.filter((l) => !(RECIPIENT_LAYERS as readonly string[]).includes(l)) };
}

/** What the offer of a location rested on, and what holds now. */
export type OfferBasis = { unitVersion: number; tariffId: string | null; briefVersion: number; reviewedAt: Date };
export type OfferNow = { unitVersion: number; tariffId: string | null; unitLifecycle: string; unitOnHold: boolean; briefStatus: string; briefVersion: number; committed: boolean; issueResolvedAt: Date | null };

/**
 * Reasons a location's offer needs another look (MAT-09, G03, ADM-04). A sent version is never
 * changed by these: it is marked, and the Officer reviews it in a new version.
 */
export function reviewFlags(basis: OfferBasis, now: OfferNow): string[] {
  const flags: string[] = [];
  if (now.unitLifecycle !== "active") flags.push("unit_retired");
  if (now.unitOnHold) flags.push("unit_under_review");
  if (now.tariffId !== basis.tariffId) flags.push("tariff_changed");
  else if (now.unitVersion !== basis.unitVersion) flags.push("unit_changed");
  if (now.briefStatus !== "confirmed" || now.briefVersion !== basis.briefVersion) flags.push("brief_changed");
  if (now.committed) flags.push("unit_committed");
  if (now.issueResolvedAt && now.issueResolvedAt.getTime() > basis.reviewedAt.getTime()) flags.push("issue_resolved");
  return flags;
}
/** Flags a refresh by the Officer cannot clear: the object itself must be put right first. */
export const BLOCKING_FLAGS: readonly string[] = ["unit_retired", "unit_under_review", "brief_changed", "unit_committed"];

export type RentKind = "final" | "indicative" | "unknown";
/** A listed tariff is final only when its mode says so. No tariff on record is "unknown", never zero. */
export const rentKind = (amount: number | null, final: boolean | null): RentKind => (amount === null ? (final === null ? "unknown" : "indicative") : final ? "final" : "indicative");

export type LocationAnalysis = {
  state: "ready" | "not_available";
  radiusM: number | null;
  population: { total: number | null; coverage: string } | null;
  poi: { total: number | null; coverage: string } | null;
  competition: { direct: number | null; substitute: number | null; complementary: number | null } | null;
  source: string | null; synthetic: boolean;
};
export type RecipientLocation = {
  itemId: string; opportunityId: string; unitId: string;
  station: { number: string; name: string; city: string | null; lat: number | null; lng: number | null };
  unit: { code: string; label: string | null; sizeM2: number | null; synthetic: boolean };
  period: { from: string; to: string };
  rent: { annual: number | null; kind: RentKind; mode: string | null };
  note: string | null;
  analysis: LocationAnalysis | null;
  response: ItemResponse; responseReason: string | null; respondedAt: string | null;
};
export type RecipientView = {
  proposalId: string; seriesId: string; version: number; title: string; sentAt: string | null; validUntil: string | null;
  recipient: { name: string }; brand: { name: string; category: string }; formats: string[];
  partnerOverview: string | null; businessOpportunity: string | null; commercialTerms: string | null; supportingEvidence: string | null; nextAction: string | null;
  layers: Layer[]; droppedLayers: string[];
  locations: RecipientLocation[];
  synthetic: boolean;
};

export type ContentInput = { partnerOverview?: string | null; businessOpportunity?: string | null; commercialTerms?: string | null; supportingEvidence?: string | null; nextAction?: string | null; validUntil?: string | null; layers?: string[] };
export type ItemInput = Omit<RecipientLocation, "analysis"> & { analysis: LocationAnalysis | null };

const blank = (v: string | null | undefined): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * What the recipient reads. Takes the editable content and the locations, and nothing internal.
 * Analysis is carried only for the layers that may go out at this moment.
 */
export function recipientView(head: { proposalId: string; seriesId: string; version: number; title: string; sentAt: string | null; recipientName: string; brandName: string; category: string; formats: string[]; synthetic: boolean }, content: ContentInput, items: ItemInput[]): RecipientView {
  const { allowed, dropped } = permittedLayers(content.layers ?? []);
  const has = (l: Layer): boolean => allowed.includes(l);
  return {
    proposalId: head.proposalId, seriesId: head.seriesId, version: head.version, title: head.title, sentAt: head.sentAt, validUntil: blank(content.validUntil),
    recipient: { name: head.recipientName }, brand: { name: head.brandName, category: head.category }, formats: head.formats,
    partnerOverview: blank(content.partnerOverview), businessOpportunity: blank(content.businessOpportunity), commercialTerms: blank(content.commercialTerms), supportingEvidence: blank(content.supportingEvidence), nextAction: blank(content.nextAction),
    layers: allowed, droppedLayers: dropped,
    locations: items.map((i) => ({
      ...i,
      station: { ...i.station, lat: has("location_map") ? i.station.lat : null, lng: has("location_map") ? i.station.lng : null },
      analysis: i.analysis === null || !(has("population") || has("poi") || has("competition")) ? null : {
        ...i.analysis, population: has("population") ? i.analysis.population : null, poi: has("poi") ? i.analysis.poi : null, competition: has("competition") ? i.analysis.competition : null,
      },
    })),
    synthetic: head.synthetic,
  };
}

/** Labels of the document, resolved by the caller in the document's language. */
export type DocLabels = Record<
  "document" | "version" | "to" | "from" | "sender" | "date" | "valid_until" | "draft" | "brand" | "formats" | "partner_overview" | "business_opportunity" | "locations" | "location" | "station" | "unit" | "size" | "period" | "period_note"
  | "rent" | "rent_final" | "rent_indicative" | "rent_unknown" | "per_year" | "note" | "map" | "analysis" | "analysis_note" | "population" | "poi" | "competition" | "direct" | "substitute" | "complementary" | "radius" | "not_available"
  | "coverage" | "source" | "commercial_terms" | "rental_information" | "rental_note" | "supporting_evidence" | "next_action" | "synthetic" | "footer" | "response" | "unknown", string>;

const idr = (v: number): string => `Rp ${Math.round(v).toLocaleString("id-ID").replace(/\u00a0/g, " ")}`;
const count = (v: number | null, unknown: string): string => (v === null ? unknown : Math.round(v).toLocaleString("id-ID"));

/** The PDF of the recipient's view. Deterministic: the same view gives the same bytes. */
export function proposalPdf(view: RecipientView, l: DocLabels): Buffer {
  const pdf = new PdfDocument({ title: view.title, author: l.sender, subject: l.document, footer: l.footer });
  pdf.paragraph(l.document.toUpperCase(), { size: 9, muted: true }).heading(view.title, 1);
  pdf.pairs([
    [l.to, view.recipient.name], [l.from, l.sender], [l.version, String(view.version)], [l.date, view.sentAt ? view.sentAt.slice(0, 10) : l.draft],
    ...(view.validUntil ? [[l.valid_until, view.validUntil] as [string, string]] : []), [l.brand, `${view.brand.name} (${view.brand.category})`], [l.formats, view.formats.join(", ")],
  ]);
  if (view.synthetic) pdf.paragraph(l.synthetic, { size: 9, muted: true });
  pdf.rule();
  if (view.partnerOverview) pdf.heading(l.partner_overview).paragraph(view.partnerOverview);
  if (view.businessOpportunity) pdf.heading(l.business_opportunity).paragraph(view.businessOpportunity);
  pdf.heading(`${l.locations} (${view.locations.length})`);
  pdf.table([l.station, l.unit, l.size, l.period, l.rent], view.locations.map((x) => [
    `SPBU ${x.station.number} ${x.station.name}${x.station.city ? `, ${x.station.city}` : ""}`, `${x.unit.code}${x.unit.label ? ` (${x.unit.label})` : ""}`, x.unit.sizeM2 === null ? l.unknown : `${x.unit.sizeM2} m\u00b2`, `${x.period.from} - ${x.period.to}`,
    x.rent.annual === null ? l.rent_unknown : `${idr(x.rent.annual)} ${l.per_year} (${x.rent.kind === "final" ? l.rent_final : l.rent_indicative})`,
  ]), [3, 2, 1, 2.2, 2.8]);
  pdf.paragraph(l.period_note, { size: 8, muted: true });
  view.locations.forEach((x, index) => {
    pdf.heading(`${l.location} ${index + 1}: SPBU ${x.station.number} ${x.station.name} \u2022 ${x.unit.code}`, 3);
    const rows: [string, string][] = [];
    if (x.station.lat !== null && x.station.lng !== null) rows.push([l.map, `${x.station.lat.toFixed(5)}, ${x.station.lng.toFixed(5)}`]);
    if (x.note) rows.push([l.note, x.note]);
    if (x.response !== "pending") rows.push([l.response, `${x.response}${x.responseReason ? `: ${x.responseReason}` : ""}`]);
    if (x.analysis) {
      if (x.analysis.state !== "ready") rows.push([l.analysis, l.not_available]);
      else {
        if (x.analysis.radiusM !== null) rows.push([l.radius, `${x.analysis.radiusM} m`]);
        if (x.analysis.population) rows.push([l.population, `${count(x.analysis.population.total, l.unknown)} (${l.coverage}: ${x.analysis.population.coverage})`]);
        if (x.analysis.poi) rows.push([l.poi, `${count(x.analysis.poi.total, l.unknown)} (${l.coverage}: ${x.analysis.poi.coverage})`]);
        if (x.analysis.competition) rows.push([l.competition, `${l.direct} ${count(x.analysis.competition.direct, l.unknown)}, ${l.substitute} ${count(x.analysis.competition.substitute, l.unknown)}, ${l.complementary} ${count(x.analysis.competition.complementary, l.unknown)}`]);
        if (x.analysis.source) rows.push([l.source, x.analysis.source]);
      }
    }
    if (rows.length) pdf.pairs(rows, 130);
  });
  if (view.locations.some((x) => x.analysis)) pdf.paragraph(l.analysis_note, { size: 8, muted: true });
  pdf.heading(l.rental_information).paragraph(l.rental_note);
  if (view.commercialTerms) pdf.heading(l.commercial_terms).paragraph(view.commercialTerms);
  if (view.supportingEvidence) pdf.heading(l.supporting_evidence).paragraph(view.supportingEvidence);
  if (view.nextAction) pdf.heading(l.next_action).paragraph(view.nextAction);
  return pdf.finish();
}
