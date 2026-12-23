// M4 unit tests without a database: the PDF writer, the recipient's view of a proposal, the review
// flags of an offer, and the dictionary keys the M4 pages build at run time.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as finance from "../../src/modules/pipeline/domain/finance.ts";
import * as proposal from "../../src/modules/pipeline/domain/proposal.ts";
import { dictionaries } from "../../src/shared/i18n/index.ts";
import { PdfDocument, pdfText, textWidth, wrapText } from "../../src/shared/pdf.ts";

const flat = (s) => s.replace(/\s+/g, " ");
const labels = Object.fromEntries(Object.entries(dictionaries.id).filter(([k]) => k.startsWith("proposals.doc.")).map(([k, v]) => [k.slice("proposals.doc.".length), v]));

const location = (over = {}) => ({
  itemId: "i1", opportunityId: "o1", unitId: "u1",
  station: { number: "31.000.01", name: "SPBU Sintetis Satu", city: "Jakarta Selatan", lat: -6.2441, lng: 106.7836 },
  unit: { code: "S1-A", label: "Sisi timur", sizeM2: 24, synthetic: true },
  period: { from: "2027-01-01", to: "2028-01-01" },
  rent: { annual: 60_000_000, kind: "final", mode: "fixed" },
  note: "Dekat pintu masuk.",
  analysis: { state: "ready", radiusM: 1000, population: { total: 18500, coverage: "full" }, poi: { total: 42, coverage: "full" }, competition: { direct: 2, substitute: 3, complementary: 5 }, source: "sintetis", synthetic: true },
  response: "pending", responseReason: null, respondedAt: null,
  ...over,
});
const head = { proposalId: "p1", seriesId: "s1", version: 1, title: "Penawaran lokasi Kopi Uji", sentAt: null, recipientName: "PT Tenant Uji", brandName: "Kopi Uji", category: "fnb", formats: ["Booth"], synthetic: true };

test("PDF writer: font widths cover the printable ASCII range and wrapping never exceeds the line", () => {
  assert.equal(textWidth(" ", 10), 2.78);
  assert.equal(textWidth("W", 10), 9.44);
  assert.ok(textWidth("Rp 60.000.000", 10, true) > textWidth("Rp 60.000.000", 10));
  for (let code = 32; code <= 126; code++) assert.ok(textWidth(String.fromCharCode(code), 1000) > 0, `width of ${code}`);
  const text = "Penawaran untuk dibahas, bukan persetujuan, reservasi atau kontrak. ".repeat(6) + "X".repeat(400);
  const lines = wrapText(text, 10, 200);
  assert.ok(lines.length > 6);
  for (const line of lines) assert.ok(textWidth(line, 10) <= 200, line);
  assert.equal(lines.join("").replace(/\s/g, ""), text.replace(/\s/g, ""), "nothing is dropped by wrapping");
  assert.deepEqual(wrapText("satu\n\ndua", 10, 200).filter(Boolean), ["satu", "dua"]);
});

test("PDF writer: the same content gives the same bytes; other content gives other bytes", () => {
  const make = (body) => { const d = new PdfDocument({ title: "Uji", footer: "kaki" }); d.heading("Judul", 1).paragraph(body).pairs([["Kepada", "PT Uji"]]).table(["A", "B"], [["1", "2"]], [1, 1]); return d.finish(); };
  const a = make("isi"), b = make("isi"), c = make("isi lain");
  assert.ok(a.equals(b));
  assert.ok(!a.equals(c));
  assert.equal(a.subarray(0, 8).toString("latin1"), "%PDF-1.4");
  assert.match(a.toString("latin1"), /%%EOF\s*$/);
  assert.match(flat(pdfText(a)), /Judul isi Kepada PT Uji A B 1 2/);
  // Characters outside WinAnsi are replaced visibly, not dropped; brackets and backslashes survive.
  const odd = new PdfDocument({ title: "Uji" }); odd.paragraph("a (b) \\ c \u4e2d d");
  assert.match(pdfText(odd.finish()), /a \(b\) \\ c \? d/);
});

test("PDF writer: long documents continue on further pages", () => {
  const d = new PdfDocument({ title: "Panjang", footer: "kaki" });
  for (let i = 0; i < 120; i++) d.paragraph(`Baris ${i} dari dokumen yang panjang.`);
  assert.ok(d.pageCount >= 3);
  const text = pdfText(d.finish());
  assert.ok(text.includes("Baris 0 ") && text.includes("Baris 119 "));
});

test("AC-072: the recipient's view is built from the content and the locations only", () => {
  const view = proposal.recipientView(head, { partnerOverview: "  Gambaran  ", businessOpportunity: "", nextAction: "Balas per lokasi", layers: ["location_map", "population", "poi", "competition"] }, [location()]);
  assert.equal(view.partnerOverview, "Gambaran");
  assert.equal(view.businessOpportunity, null, "an empty text is absent, not an empty paragraph");
  assert.deepEqual(Object.keys(view).sort(), ["brand", "businessOpportunity", "commercialTerms", "droppedLayers", "formats", "layers", "locations", "nextAction", "partnerOverview", "proposalId", "recipient", "sentAt", "seriesId", "supportingEvidence", "synthetic", "title", "validUntil", "version"]);
  assert.ok(!/internal|confidential|fee|assessment|score|flag/i.test(Object.keys(view).concat(Object.keys(view.locations[0])).join(" ")), "no internal field name in the view");
});

test("GEO-09: a layer leaves the document when it is not chosen, and internal layers never go out", () => {
  const all = proposal.recipientView(head, { layers: ["location_map", "population", "poi", "competition"] }, [location()]).locations[0];
  assert.equal(all.station.lat, -6.2441);
  assert.equal(all.analysis.population.total, 18500);
  const some = proposal.recipientView(head, { layers: ["poi"] }, [location()]).locations[0];
  assert.equal(some.station.lat, null);
  assert.equal(some.analysis.population, null);
  assert.equal(some.analysis.competition, null);
  assert.equal(some.analysis.poi.total, 42);
  const none = proposal.recipientView(head, { layers: [] }, [location()]).locations[0];
  assert.equal(none.analysis, null);
  assert.equal(none.station.lat, null);
  const mixed = proposal.recipientView(head, { layers: ["population", ...proposal.INTERNAL_LAYERS] }, [location()]);
  assert.deepEqual(mixed.layers, ["population"]);
  assert.deepEqual(mixed.droppedLayers, [...proposal.INTERNAL_LAYERS]);
  assert.deepEqual(proposal.permittedLayers(["unknown_layer"]), { allowed: [], dropped: ["unknown_layer"] });
});

test("PRP-02: the document names the rent kind, marks simulated data and states that it is not a contract", () => {
  const view = proposal.recipientView(head, { partnerOverview: "Gambaran mitra", commercialTerms: "Sewa mengikuti tarif dealer.", nextAction: "Balas per lokasi", validUntil: "2027-02-01", layers: ["population"] },
    [location(), location({ itemId: "i2", unitId: "u2", unit: { code: "S2-B", label: null, sizeM2: null, synthetic: true }, rent: { annual: null, kind: "unknown", mode: null }, analysis: null })]);
  const bytes = proposal.proposalPdf(view, labels);
  const text = flat(pdfText(bytes));
  assert.ok(proposal.proposalPdf(view, labels).equals(bytes), "same view, same bytes");
  for (const part of ["Penawaran lokasi Kopi Uji", "PT Tenant Uji", "S1-A", "S2-B", "Rp 60.000.000", labels.rent_final, labels.rent_unknown, labels.synthetic, labels.footer, "Balas per lokasi", "2027-02-01"]) assert.ok(text.includes(flat(part)), part);
  assert.ok(!text.includes("-6.2441"), "coordinates stay out when the map layer is not chosen");
  assert.ok(text.includes(labels.draft), "an unsent version says that it is a draft");
});

test("AC-052, AC-094: rent is final only when a figure exists and the dealer marked it final", () => {
  assert.equal(proposal.rentKind(60, true), "final");
  assert.equal(proposal.rentKind(60, false), "indicative");
  assert.equal(proposal.rentKind(60, null), "indicative");
  assert.equal(proposal.rentKind(null, null), "unknown");
  assert.equal(proposal.rentKind(null, false), "indicative");
});

test("MAT-09, G03, ADM-04: what changed since the offer was reviewed is named; some changes block sending", () => {
  const reviewedAt = new Date("2026-12-01T00:00:00Z");
  const basis = { unitVersion: 3, tariffId: "t1", briefVersion: 2, reviewedAt };
  const now = { unitVersion: 3, tariffId: "t1", unitLifecycle: "active", unitOnHold: false, briefStatus: "confirmed", briefVersion: 2, committed: false, issueResolvedAt: null };
  assert.deepEqual(proposal.reviewFlags(basis, now), []);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, tariffId: "t2", unitVersion: 4 }), ["tariff_changed"], "a new tariff is named once, not also as a unit change");
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, unitVersion: 4 }), ["unit_changed"]);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, briefStatus: "withdrawn" }), ["brief_changed"]);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, briefVersion: 3 }), ["brief_changed"]);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, unitLifecycle: "retired", unitOnHold: true, committed: true }), ["unit_retired", "unit_under_review", "unit_committed"]);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, issueResolvedAt: new Date("2026-12-02T00:00:00Z") }), ["issue_resolved"]);
  assert.deepEqual(proposal.reviewFlags(basis, { ...now, issueResolvedAt: new Date("2026-11-30T00:00:00Z") }), [], "an issue resolved before the review asks for nothing");
  for (const f of ["unit_retired", "unit_under_review", "brief_changed", "unit_committed"]) assert.ok(proposal.BLOCKING_FLAGS.includes(f));
  for (const f of ["tariff_changed", "unit_changed", "issue_resolved"]) assert.ok(!proposal.BLOCKING_FLAGS.includes(f));
});

test("M4 dictionary: keys of the finance, proposal and inbox pages built at run time exist in both languages", () => {
  const need = [];
  const inputs = [...finance.REQUIRED_INPUTS, ...finance.ADVANCED_FIELDS, "minNpv", "maxPaybackYears", "minIrr"];
  for (const k of inputs) need.push(`finance.input.${k}`, `finance.unit.${k}`, `finance.hint.${k}`);
  for (const k of finance.METRIC_KEYS) need.push(`finance.metric.${k}`, `finance.explain.${k}`);
  for (const k of ["meets_criteria", "does_not_meet", "not_computable"]) need.push(`finance.viability.${k}`);
  for (const k of ["met", "not_met", "not_computable"]) need.push(`finance.outcome.${k}`);
  for (const k of ["npv", "payback", "irr"]) need.push(`finance.criterion.${k}`);
  for (const k of ["margin_not_positive", "missing_input", "multiple_sign_changes", "no_sign_change", "not_in_flows_mode", "not_recovered_in_horizon", "nothing_to_recover", "out_of_range", "criterion_not_computable", "not_available"]) need.push(`finance.reason.${k}`);
  for (const k of finance.AUTO_SCENARIOS) need.push(`finance.scenario.${k.key}`);
  for (const k of ["base", "downside", "upside", "custom"]) need.push(`finance.kind.${k}`);
  for (const k of ["year", "sales", "cogs", "opex", "rent", "fee", "tax", "capital", "cash_flow", "cumulative"]) need.push(`finance.col.${k}`);
  for (const k of ["sales", "variable", "cash", "break_even", "payback", "npv", "irr", "viability"]) need.push(`finance.formula.${k}`);
  for (const k of ["active", "expired", "revoked"]) need.push(`finance.consent.${k}`);
  for (const k of ["granted", "denied"]) need.push(`finance.access.${k}`);
  for (const k of ["view", "api", "export", "proposal"]) need.push(`finance.channel.${k}`);
  for (const k of proposal.PROPOSAL_STATES) need.push(`proposals.state.${k}`);
  for (const k of proposal.RESPONSES) need.push(`proposals.response.${k}`);
  for (const k of proposal.DECISIONS) need.push(`proposals.answered.${k}`);
  for (const k of proposal.RECIPIENT_LAYERS) need.push(`proposals.layer.${k}`);
  for (const k of ["final", "indicative", "unknown"]) need.push(`proposals.rent.${k}`);
  for (const k of ["unit_retired", "unit_under_review", "tariff_changed", "unit_changed", "brief_changed", "unit_committed", "issue_resolved"]) need.push(`proposals.flag.${k}`);
  for (const k of ["no_location", "opportunity_closed", "dealer_confirmation_pending", "needs_refresh", "next_action_missing", ...proposal.BLOCKING_FLAGS]) need.push(`proposals.blocker.${k}`);
  for (const k of ["assessment", "confidentialFee", "notes"]) need.push(`proposals.internal.${k}`);
  for (const k of ["nfr", "tenant", "dealer"]) need.push(`inbox.party.${k}`);
  for (const k of ["economic_contribution", "strategic_value", "rental_condition", "partnership_viability", "unit_readiness", "risk_control"]) need.push(`pipeline.criterion.${k}`);
  for (const k of ["nfr", "tenant"]) need.push(`proposals.intro_${k}`, `proposals.detail_text_${k}`, `proposals.empty_text_${k}`, `pipeline.proposals_text_${k}`, `pipeline.finance_text_${k}`, `finance.intro_${k}`);
  for (const locale of ["id", "en"]) assert.deepEqual(need.filter((k) => !(k in dictionaries[locale])), [], locale);
});
