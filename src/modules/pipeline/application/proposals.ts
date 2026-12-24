/**
 * Proposals (PRP-01 .. PRP-03, MAT-09, GEO-09, ADM-04).
 *
 * NFR writes a proposal for one organisation from one or several opportunities, reads it as the
 * recipient will, and sends it. Sending is one transaction: the recipient's view is frozen, the PDF
 * is made from that view, the opportunities move to Proposed and the recipient is told. If any of
 * it fails nothing is sent, and a failed sending is not an offer. Sending the same version again
 * changes nothing.
 *
 * The tenant reads sent versions only, and only the frozen view. It answers per location: accept
 * to discuss, reject, or ask for a revision. Rejecting one location leaves the others alone.
 * An answer here opens or closes a discussion. It is not a contract and reserves nothing.
 *
 * A recipient nobody has signed in for cannot read or answer here (DEC-429). NFR hands the PDF of
 * the sent version over outside the application, and an Officer records the answer the company
 * gave, with who gave it, when, by which channel and what backs it. Such an answer is marked as
 * recorded by NFR for good. As soon as the company has an account, only its PIC answers.
 */
import crypto from "node:crypto";
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { translator } from "../../../shared/i18n/index.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { getStationIntelligence } from "../../intelligence/index.ts";
import { isFinalTariff } from "../../inventory/index.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { canonical } from "../domain/finance.ts";
import { isOpen } from "../domain/lifecycle.ts";
import {
  BLOCKING_FLAGS, type ContentInput, DECISIONS, type DocLabels, type ItemInput, type ItemResponse, type LocationAnalysis, permittedLayers, type ProposalState, proposalPdf, RECIPIENT_LAYERS, recipientView, type RecipientView, rentKind, reviewFlags,
} from "../domain/proposal.ts";
import { storeSystemFile } from "./files.ts";
import { addEvent, rejectUnit, systemTransition } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";
export const PROPOSAL_OPPORTUNITY_LIMIT = 10;
/** How an answer given outside the application reached NFR. */
export const RESPONSE_CHANNELS = ["email", "letter", "meeting", "phone", "message"] as const;
export type ResponseChannel = (typeof RESPONSE_CHANNELS)[number];
/** Is any account a member of the receiving organisation right now? Without one the company cannot answer in the application. */
const hasAccount = async (q: Db, organizationId: string): Promise<boolean> =>
  (await q.query<{ yes: boolean }>("SELECT EXISTS (SELECT 1 FROM membership WHERE organization_id = $1 AND ends_at IS NULL) AS yes", [organizationId]))[0].yes;
/** Starting text of the recommended next action. Content of the document, editable by the Officer before sending. */
export const DEFAULT_NEXT_ACTION = "Tinjau lokasi yang ditawarkan, lalu berikan tanggapan per lokasi: terima untuk dibahas, tolak, atau minta revisi.";
const DOC_KEYS = ["document", "version", "to", "from", "sender", "date", "valid_until", "draft", "brand", "formats", "partner_overview", "business_opportunity", "locations", "location", "station", "unit", "size", "period", "period_note", "rent", "rent_final", "rent_indicative",
  "rent_unknown", "per_year", "note", "map", "analysis", "analysis_note", "population", "poi", "competition", "direct", "substitute", "complementary", "radius", "not_available", "coverage", "source", "commercial_terms", "rental_information", "rental_note",
  "supporting_evidence", "next_action", "synthetic", "footer", "response", "unknown"] as const;
/** Labels of the document. The document language is Indonesian; the page around it follows the reader's language. */
export function docLabels(locale: "id" | "en" = "id"): DocLabels {
  const t = translator(locale);
  return Object.fromEntries(DOC_KEYS.map((k) => [k, t.dynamic(`proposals.doc.${k}`)])) as DocLabels;
}

// ------------------------------------------------------------------ loading

type Head = { id: string; seriesId: string; version: number; previousId: string | null; recipientOrg: string; recipientName: string; title: string; status: ProposalState; content: ContentInput; internal: Record<string, string>;
  snapshot: RecipientView | null; pdfFile: string | null; sentAt: Date | null; rowVersion: number; synthetic: boolean; createdBy: string; withdrawnReason: string | null };

async function head(q: Db, id: string, lock = false): Promise<Head> {
  const [p] = await q.query<Raw>(`SELECT p.*, o.name AS recipient_name FROM proposal p JOIN organization o ON o.id = p.recipient_org WHERE p.id = $1 ${lock ? "FOR UPDATE OF p" : ""}`, [id]);
  if (!p) throw new AppError("not_found");
  return { id: p.id as string, seriesId: p.series_id as string, version: p.version_no as number, previousId: (p.previous_id as string) ?? null, recipientOrg: p.recipient_org as string, recipientName: p.recipient_name as string, title: p.title as string,
    status: p.status as ProposalState, content: (p.content ?? {}) as ContentInput, internal: (p.internal ?? {}) as Record<string, string>, snapshot: (p.snapshot as RecipientView) ?? null, pdfFile: (p.pdf_file as string) ?? null,
    sentAt: (p.sent_at as Date) ?? null, rowVersion: p.row_version as number, synthetic: p.is_synthetic as boolean, createdBy: p.created_by as string, withdrawnReason: (p.withdrawn_reason as string) ?? null };
}

type ItemRow = {
  id: string; opportunityId: string; unitId: string; stationId: string; position: number; note: string | null; internalNote: string | null; response: ItemResponse; responseReason: string | null; respondedAt: Date | null; carried: boolean;
  /** Set when the answer was recorded by NFR from what the company said outside the application. */
  recorded: { conveyedBy: string; conveyedOn: string; channel: ResponseChannel; evidence: string } | null;
  unitVersion: number; tariffId: string | null; tariffMode: string | null; listedRent: number | null; briefVersion: number; reviewedAt: Date;
  unit: { code: string; label: string | null; sizeM2: number | null; synthetic: boolean }; station: { number: string; name: string; city: string | null; lat: number | null; lng: number | null };
  period: { from: string; to: string }; brand: { name: string; category: string }; formatName: string;
  opportunityStatus: string; unitState: string; dealerState: string; flags: string[];
};

async function items(q: Db, proposalId: string): Promise<ItemRow[]> {
  const rows = await q.query<Raw>(
    `SELECT i.*, to_char(i.response_conveyed_on, 'YYYY-MM-DD') AS conveyed_day, u.space_code, u.label, u.size_m2::float8 AS size_m2, u.is_synthetic, u.row_version AS unit_now, u.lifecycle, u.reconciliation_hold, s.number, s.name AS station_name, s.city, s.latitude, s.longitude,
            to_char(o.period_from, 'YYYY-MM-DD') AS d_from, to_char(o.period_to, 'YYYY-MM-DD') AS d_to, o.status AS opportunity_status, br.name AS brand_name, br.category, f.name AS format_name,
            ou.state AS unit_state, ou.dealer_state, b.status AS brief_status, b.version_no AS brief_now, t.id AS tariff_now,
            EXISTS (SELECT 1 FROM allocation al WHERE al.unit_id = i.unit_id AND al.active AND al.kind = 'contract' AND al.span && daterange(o.period_from, o.period_to)) AS committed,
            (SELECT max(di.resolved_at) FROM data_issue di JOIN data_issue_subject ds ON ds.issue_id = di.id WHERE ds.object_type = 'unit' AND ds.object_id = i.unit_id AND di.status <> 'open') AS issue_resolved_at
     FROM proposal_item i JOIN unit u ON u.id = i.unit_id JOIN station s ON s.id = i.station_id JOIN opportunity o ON o.id = i.opportunity_id JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id
     JOIN opportunity_unit ou ON ou.opportunity_id = i.opportunity_id AND ou.unit_id = i.unit_id JOIN brief b ON b.id = o.brief_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
     WHERE i.proposal_id = $1 ORDER BY i.position, u.space_code`, [proposalId]);
  return rows.map((r) => ({
    id: r.id as string, opportunityId: r.opportunity_id as string, unitId: r.unit_id as string, stationId: r.station_id as string, position: r.position as number, note: (r.note as string) ?? null, internalNote: (r.internal_note as string) ?? null,
    response: r.response as ItemResponse, responseReason: (r.response_reason as string) ?? null, respondedAt: (r.responded_at as Date) ?? null, carried: r.carried as boolean,
    recorded: r.response_basis === "recorded_by_nfr" ? { conveyedBy: r.response_conveyed_by as string, conveyedOn: r.conveyed_day as string, channel: r.response_channel as ResponseChannel, evidence: r.response_evidence as string } : null,
    unitVersion: r.unit_version as number, tariffId: (r.tariff_id as string) ?? null, tariffMode: (r.tariff_mode as string) ?? null, listedRent: r.listed_rent === null ? null : Number(r.listed_rent), briefVersion: r.brief_version as number, reviewedAt: r.reviewed_at as Date,
    unit: { code: r.space_code as string, label: (r.label as string) ?? null, sizeM2: r.size_m2 as number | null, synthetic: r.is_synthetic as boolean },
    station: { number: r.number as string, name: r.station_name as string, city: (r.city as string) ?? null, lat: r.latitude === null ? null : Number(r.latitude), lng: r.longitude === null ? null : Number(r.longitude) },
    period: { from: r.d_from as string, to: r.d_to as string }, brand: { name: r.brand_name as string, category: r.category as string }, formatName: r.format_name as string,
    opportunityStatus: r.opportunity_status as string, unitState: r.unit_state as string, dealerState: r.dealer_state as string,
    flags: reviewFlags({ unitVersion: r.unit_version as number, tariffId: (r.tariff_id as string) ?? null, briefVersion: r.brief_version as number, reviewedAt: r.reviewed_at as Date },
      { unitVersion: r.unit_now as number, tariffId: (r.tariff_now as string) ?? null, unitLifecycle: r.lifecycle as string, unitOnHold: r.reconciliation_hold as boolean, briefStatus: r.brief_status as string, briefVersion: r.brief_now as number, committed: r.committed as boolean, issueResolvedAt: (r.issue_resolved_at as Date) ?? null }),
  }));
}

/** Readings around a station for the brand's category, as far as they exist. Unknown stays unknown. */
async function analysisOf(actor: SessionActor, stationId: string, category: string, ctx: RequestContext): Promise<LocationAnalysis> {
  const none: LocationAnalysis = { state: "not_available", radiusM: null, population: null, poi: null, competition: null, source: null, synthetic: false };
  try {
    const s = await getStationIntelligence(actor, stationId, ctx);
    if (s.state !== "ready") return none;
    const r = s.radii.find((x) => x.radius === s.analysisRadius);
    const c = s.categories.find((x) => x.category === category);
    return {
      state: "ready", radiusM: s.analysisRadius, population: r ? { total: r.population.total, coverage: r.population.coverage } : null, poi: r ? { total: r.poi.total, coverage: r.poi.coverage } : null,
      competition: c ? { direct: c.direct, substitute: c.substitute, complementary: c.complementary } : null,
      source: [s.source?.places?.attribution ?? s.source?.places?.name, s.source?.population?.attribution ?? s.source?.population?.name].filter(Boolean).join("; ") || null, synthetic: s.source?.synthetic ?? false,
    };
  } catch (e) {
    if (e instanceof AppError) return none;
    throw e;
  }
}

/** The recipient's view of a proposal as it stands now. `offerable` items only: a location already rejected is carried as history. */
async function buildView(actor: SessionActor, p: Head, list: ItemRow[], sentAt: string | null, ctx: RequestContext): Promise<RecipientView> {
  const { allowed } = permittedLayers(p.content.layers ?? []);
  const wantsAnalysis = allowed.some((l) => l !== "location_map");
  const perStation = new Map<string, LocationAnalysis>();
  if (wantsAnalysis) for (const i of list) if (!perStation.has(i.stationId)) perStation.set(i.stationId, await analysisOf(actor, i.stationId, i.brand.category, ctx));
  const input: ItemInput[] = list.map((i) => ({
    itemId: i.id, opportunityId: i.opportunityId, unitId: i.unitId, station: i.station, unit: i.unit, period: i.period,
    rent: { annual: i.listedRent, kind: rentKind(i.listedRent, i.tariffMode ? isFinalTariff(i.tariffMode as never) : null), mode: i.tariffMode },
    note: i.note, analysis: perStation.get(i.stationId) ?? null, response: i.response, responseReason: i.responseReason, respondedAt: i.respondedAt ? i.respondedAt.toISOString() : null,
  }));
  return recipientView({ proposalId: p.id, seriesId: p.seriesId, version: p.version, title: p.title, sentAt, recipientName: p.recipientName, brandName: list[0]?.brand.name ?? "", category: list[0]?.brand.category ?? "", formats: [...new Set(list.map((i) => i.formatName))], synthetic: p.synthetic }, p.content, input);
}

// ------------------------------------------------------------------ writing a draft

const createSchema = z.object({
  opportunities: z.array(uuid, { error: "validation.required" }).min(1, "validation.required").max(PROPOSAL_OPPORTUNITY_LIMIT, "validation.too_many"),
  recipient: uuid,
  title: z.string().trim().min(2, "validation.required").max(160, "validation.too_long").optional(),
});

async function snapshotItems(tx: Tx, proposalId: string, opportunityIds: string[], recipientOrg: string): Promise<number> {
  const rows = await tx.query<Raw>(
    `SELECT o.id AS opportunity_id, o.organization_id, o.status, o.brief_version, ou.unit_id, ou.station_id, ou.position, u.row_version, t.id AS tariff_id, t.mode, t.annual_amount
     FROM opportunity o JOIN opportunity_unit ou ON ou.opportunity_id = o.id AND ou.state = 'active' JOIN unit u ON u.id = ou.unit_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
     WHERE o.id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], o.id), ou.position`, [opportunityIds]);
  const found = new Set(rows.map((r) => r.opportunity_id as string));
  if (opportunityIds.some((id) => !found.has(id))) throw new AppError("invalid_input", { fieldErrors: { opportunities: "validation.opportunity_unknown" } });
  // A proposal goes to one organisation: every opportunity in it is that organisation's.
  if (rows.some((r) => r.organization_id !== recipientOrg)) throw new AppError("invalid_input", { fieldErrors: { recipient: "validation.recipient_mismatch" } });
  if (rows.some((r) => !isOpen(r.status as string))) throw new AppError("opportunity_state", { detail: "closed" });
  let position = Number((await tx.query<{ n: number }>("SELECT coalesce(max(position), -1)::int AS n FROM proposal_item WHERE proposal_id = $1", [proposalId]))[0].n) + 1;
  let added = 0;
  for (const r of rows) {
    const inserted = await tx.query(
      `INSERT INTO proposal_item (proposal_id, opportunity_id, unit_id, station_id, position, unit_version, tariff_id, tariff_mode, listed_rent, brief_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (proposal_id, opportunity_id, unit_id) DO NOTHING RETURNING id`,
      [proposalId, r.opportunity_id, r.unit_id, r.station_id, position, r.row_version, r.tariff_id ?? null, r.mode ?? null, r.annual_amount ?? null, r.brief_version]);
    if (inserted.length) { position += 1; added += 1; }
  }
  return added;
}

/** Creates a draft from one or several opportunities of one organisation (POST /proposals). */
export async function createProposal(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; version: number }> {
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal" });
  const v = parse(createSchema, input);
  const ids = [...new Set(v.opportunities.map((x) => x.toLowerCase()))];
  return transaction(async (tx) => {
    const [org] = await tx.query<Raw>("SELECT id, name, kind FROM organization WHERE id = $1", [v.recipient]);
    if (!org || org.kind !== "corporate_tenant") throw new AppError("invalid_input", { fieldErrors: { recipient: "validation.recipient" } });
    const [first] = await tx.query<Raw>("SELECT br.name AS brand, f.name AS format, o.is_synthetic FROM opportunity o JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id WHERE o.id = $1", [ids[0]]);
    if (!first) throw new AppError("invalid_input", { fieldErrors: { opportunities: "validation.opportunity_unknown" } });
    const seriesId = crypto.randomUUID();
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO proposal (series_id, recipient_org, title, content, is_synthetic, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [seriesId, v.recipient, v.title ?? `Proposal lokasi ${first.brand as string} • ${first.format as string}`, JSON.stringify({ layers: [...RECIPIENT_LAYERS], nextAction: DEFAULT_NEXT_ACTION }), first.is_synthetic === true, actor.accountId]);
    const added = await snapshotItems(tx, row.id, ids, v.recipient);
    if (added === 0) throw new AppError("proposal_empty");
    await recordAudit(tx, { action: "proposal.create", objectType: "proposal", objectId: row.id, actor: who(actor), organizationId: v.recipient, outcome: "success", requestId: ctx.requestId, metadata: { opportunities: ids.length, items: added } });
    return { id: row.id, version: 1 };
  });
}

const text = (max: number) => z.string().trim().max(max, "validation.too_long").nullish();
const updateSchema = z.object({
  title: z.string().trim().min(2, "validation.required").max(160, "validation.too_long").optional(),
  content: z.object({ partnerOverview: text(3000), businessOpportunity: text(3000), commercialTerms: text(3000), supportingEvidence: text(3000), nextAction: text(1000),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date").nullish().or(z.literal("")), layers: z.array(z.string().max(40)).max(20).optional() }).partial().optional(),
  internal: z.object({ assessment: text(3000), confidentialFee: text(500), notes: text(3000) }).partial().optional(),
  items: z.array(z.object({ id: uuid, note: text(1000), internalNote: text(2000) })).max(100).optional(),
});

/** Edits a draft: what the recipient will read, NFR's own notes, and the note of each location. */
export async function updateProposal(actor: SessionActor, proposalId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ version: number }> {
  const id = parse(uuid, proposalId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  const v = parse(updateSchema, input);
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if (p.status !== "draft") throw new AppError("proposal_state", { detail: p.status });
    if (expectedVersion !== undefined && expectedVersion !== p.rowVersion) throw new AppError("version_mismatch");
    const merge = (base: Record<string, unknown>, change: Record<string, unknown> | undefined): Record<string, unknown> => {
      const out = { ...base };
      for (const [k, value] of Object.entries(change ?? {})) { if (value === undefined) continue; if (value === null || value === "") delete out[k]; else out[k] = value; }
      return out;
    };
    const content = merge(p.content as Record<string, unknown>, v.content);
    const internal = merge(p.internal, v.internal);
    const [row] = await tx.query<{ row_version: number }>("UPDATE proposal SET title = $2, content = $3, internal = $4, updated_at = now(), row_version = row_version + 1 WHERE id = $1 RETURNING row_version", [id, v.title ?? p.title, JSON.stringify(content), JSON.stringify(internal)]);
    for (const i of v.items ?? []) {
      const changed = await tx.query("UPDATE proposal_item SET note = $3, internal_note = $4 WHERE id = $1 AND proposal_id = $2 RETURNING id", [i.id, id, i.note || null, i.internalNote || null]);
      if (!changed.length) throw new AppError("invalid_input", { fieldErrors: { items: "validation.invalid" } });
    }
    await recordAudit(tx, { action: "proposal.update", objectType: "proposal", objectId: id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId });
    return { version: row.row_version };
  });
}

/** Adds the active units of another opportunity of the same organisation to a draft. */
export async function addProposalOpportunity(actor: SessionActor, proposalId: unknown, opportunityId: unknown, ctx: RequestContext = {}): Promise<{ added: number }> {
  const id = parse(uuid, proposalId), opp = parse(uuid, opportunityId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if (p.status !== "draft") throw new AppError("proposal_state", { detail: p.status });
    const added = await snapshotItems(tx, id, [opp], p.recipientOrg);
    await tx.query("UPDATE proposal SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    return { added };
  });
}

/** Takes a location out of a draft. A draft keeps at least one. */
export async function removeProposalItem(actor: SessionActor, itemId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, itemId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal" });
  await transaction(async (tx) => {
    const [i] = await tx.query<{ proposal_id: string; carried: boolean }>("SELECT proposal_id, carried FROM proposal_item WHERE id = $1", [id]);
    if (!i) throw new AppError("not_found");
    const p = await head(tx, i.proposal_id, true);
    if (p.status !== "draft") throw new AppError("proposal_state", { detail: p.status });
    // An answer carried from an earlier version is history: it is not removed from the record.
    if (i.carried) throw new AppError("proposal_state", { detail: "carried_response" });
    if (Number((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM proposal_item WHERE proposal_id = $1 AND response <> 'rejected'", [p.id]))[0].n) <= 1) throw new AppError("proposal_empty");
    await tx.query("DELETE FROM proposal_item WHERE id = $1", [id]);
    await tx.query("UPDATE proposal SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [p.id]);
  });
}

/**
 * Looks at the offers of a draft again: every location that is still open takes the unit version,
 * tariff and brief version of this moment (MAT-09). What cannot be put right by looking again
 * (a retired unit, a unit under review, a changed brief) stays flagged and keeps the draft from being sent.
 */
export async function refreshProposal(actor: SessionActor, proposalId: unknown, ctx: RequestContext = {}): Promise<{ refreshed: number; flags: string[] }> {
  const id = parse(uuid, proposalId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if (p.status !== "draft") throw new AppError("proposal_state", { detail: p.status });
    const rows = await tx.query(
      `UPDATE proposal_item i SET unit_version = u.row_version, tariff_id = t.id, tariff_mode = t.mode, listed_rent = t.annual_amount, brief_version = o.brief_version, reviewed_at = now()
       FROM unit u LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL, opportunity o
       WHERE i.proposal_id = $1 AND u.id = i.unit_id AND o.id = i.opportunity_id AND i.response IN ('pending', 'revision_requested') RETURNING i.id`, [id]);
    await tx.query("UPDATE proposal SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await recordAudit(tx, { action: "proposal.refresh", objectType: "proposal", objectId: id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId, metadata: { items: rows.length } });
    return { refreshed: rows.length, flags: [...new Set((await items(tx, id)).filter((i) => i.response !== "rejected").flatMap((i) => i.flags))] };
  });
}

// ------------------------------------------------------------------ reading

export type ProposalItemView = {
  id: string; opportunityId: string; unitId: string; unitCode: string; stationName: string; stationNumber: string; note: string | null;
  /** NFR only. Null for the recipient. */
  internalNote: string | null;
  rent: { annual: number | null; kind: string }; response: ItemResponse; responseReason: string | null; respondedAt: Date | null; carried: boolean;
  /** The answer was recorded by NFR on the company's behalf: who gave it, when and how. `evidence` is NFR's note of what backs it; null for other readers. */
  recorded: { conveyedBy: string; conveyedOn: string; channel: ResponseChannel; evidence: string | null } | null;
  /** An Officer may record the company's answer for this location. */
  mayRecord: boolean;
  /** Why the offer of this location needs another look. Empty: nothing changed since it was reviewed. */
  flags: string[]; dealerState: string; opportunityStatus: string; mayRespond: boolean;
};
export type ProposalVersion = { id: string; version: number; status: ProposalState; sentAt: Date | null };
export type ProposalView = {
  id: string; seriesId: string; version: number; status: ProposalState; title: string;
  /** `hasAccount`: somebody of the receiving company is a member right now, so the company reads and answers for itself. */
  recipient: { id: string; name: string; hasAccount: boolean }; sentAt: Date | null; rowVersion: number; synthetic: boolean;
  /** For NFR: the editable content and its own notes. Null for the recipient. */
  content: ContentInput | null; internal: Record<string, string> | null;
  /** What the recipient reads: frozen for a sent version, built from the draft for NFR's preview. */
  view: RecipientView; frozen: boolean;
  items: ProposalItemView[]; versions: ProposalVersion[]; pdfFile: string | null;
  /** Why the draft cannot be sent yet. */
  blockers: string[]; needsReview: boolean;
  /** `record`: an Officer may record the answer of a recipient without an account. */
  can: { edit: boolean; send: boolean; revise: boolean; withdraw: boolean; respond: boolean; record: boolean };
};

function sendBlockers(p: Head, list: ItemRow[]): string[] {
  const offered = list.filter((i) => i.response !== "rejected");
  const out: string[] = [];
  if (offered.length === 0) out.push("no_location");
  if (offered.some((i) => !isOpen(i.opportunityStatus) || i.unitState !== "active")) out.push("opportunity_closed");
  if (offered.some((i) => i.dealerState !== "confirmed")) out.push("dealer_confirmation_pending");
  for (const f of new Set(offered.flatMap((i) => i.flags))) out.push(BLOCKING_FLAGS.includes(f) ? f : "needs_refresh");
  if (!p.content.nextAction) out.push("next_action_missing");
  return [...new Set(out)];
}

/**
 * A proposal for its reader. NFR reads any version with its internal part. A member of the
 * recipient organisation reads versions that were sent, as frozen at sending, and never a draft,
 * an internal note or a withdrawn version. Everybody else is told it does not exist.
 */
export async function getProposal(actor: SessionActor, proposalId: unknown, ctx: RequestContext = {}): Promise<ProposalView> {
  const id = parse(uuid, proposalId);
  const p = await head(db, id);
  try {
    await authorize(db, actor, "proposal.read", { organizationId: p.recipientOrg }, ctx, { type: "proposal", id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
  const nfr = isNfr(actor);
  if (!nfr && !(p.status === "sent" || p.status === "superseded")) throw new AppError("not_found");
  const list = await items(db, id);
  const frozen = p.snapshot !== null;
  let view = frozen ? (p.snapshot as RecipientView) : await buildView(actor, p, list, null, ctx);
  // Answers arrive after sending: the frozen offer is shown with the answers as they stand now.
  if (frozen) view = { ...view, locations: view.locations.map((l) => { const i = list.find((x) => x.id === l.itemId); return i ? { ...l, response: i.response, responseReason: i.responseReason, respondedAt: i.respondedAt ? i.respondedAt.toISOString() : null } : l; }) };
  const versions = (await db.query<Raw>(`SELECT id, version_no, status, sent_at FROM proposal WHERE series_id = $1 ${nfr ? "" : "AND status IN ('sent', 'superseded')"} ORDER BY version_no DESC`, [p.seriesId]))
    .map((r) => ({ id: r.id as string, version: r.version_no as number, status: r.status as ProposalState, sentAt: (r.sent_at as Date) ?? null }));
  const blockers = p.status === "draft" ? sendBlockers(p, list) : [];
  const newerDraft = versions.some((x) => x.version > p.version);
  const mayRespond = actor.role === "tenant" && actor.isPic && p.status === "sent";
  const represented = await hasAccount(db, p.recipientOrg);
  const mayRecord = actor.role === "officer" && p.status === "sent" && !represented;
  return {
    id: p.id, seriesId: p.seriesId, version: p.version, status: p.status, title: p.title, recipient: { id: p.recipientOrg, name: p.recipientName, hasAccount: represented }, sentAt: p.sentAt, rowVersion: p.rowVersion, synthetic: p.synthetic,
    content: nfr ? p.content : null, internal: nfr ? p.internal : null, view, frozen,
    items: list.map((i) => ({
      id: i.id, opportunityId: i.opportunityId, unitId: i.unitId, unitCode: i.unit.code, stationName: i.station.name, stationNumber: i.station.number, note: i.note, internalNote: nfr ? i.internalNote : null,
      rent: { annual: i.listedRent, kind: rentKind(i.listedRent, i.tariffMode ? isFinalTariff(i.tariffMode as never) : null) }, response: i.response, responseReason: i.responseReason, respondedAt: i.respondedAt, carried: i.carried,
      recorded: i.recorded ? { ...i.recorded, evidence: nfr ? i.recorded.evidence : null } : null, mayRecord: mayRecord && i.response === "pending" && isOpen(i.opportunityStatus),
      flags: nfr && i.response !== "rejected" ? i.flags : [], dealerState: i.dealerState, opportunityStatus: i.opportunityStatus, mayRespond: mayRespond && i.response === "pending" && isOpen(i.opportunityStatus),
    })),
    versions, pdfFile: p.pdfFile, blockers, needsReview: nfr && list.some((i) => i.response !== "rejected" && i.flags.length > 0),
    can: { edit: nfr && p.status === "draft", send: nfr && p.status === "draft" && blockers.length === 0, revise: nfr && p.status === "sent" && !newerDraft, withdraw: nfr && (p.status === "draft" || p.status === "sent"), respond: mayRespond, record: mayRecord },
  };
}

export type ProposalSummary = { id: string; seriesId: string; version: number; status: ProposalState; title: string; recipientName: string; sentAt: Date | null; updatedAt: Date; locations: number; pending: number; accepted: number; rejected: number; revision: number; needsReview: boolean; synthetic: boolean };

/** Proposals the reader may open, newest first. A tenant sees what was sent to its organisation. */
export async function listProposals(actor: SessionActor, filter: { opportunityId?: string } = {}, ctx: RequestContext = {}): Promise<ProposalSummary[]> {
  const nfr = isNfr(actor);
  await authorize(db, actor, "proposal.read", { organizationId: nfr ? null : actor.organizationId }, ctx, { type: "proposal" });
  const rows = await db.query<Raw>(
    `SELECT p.id, p.series_id, p.version_no, p.status, p.title, p.sent_at, p.updated_at, p.is_synthetic, o.name AS recipient_name FROM proposal p JOIN organization o ON o.id = p.recipient_org
     WHERE ($1::uuid IS NULL OR (p.recipient_org = $1 AND p.status IN ('sent', 'superseded')))
       AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM proposal_item i WHERE i.proposal_id = p.id AND i.opportunity_id = $2))
     ORDER BY coalesce(p.sent_at, p.updated_at) DESC, p.version_no DESC LIMIT 200`, [nfr ? null : actor.organizationId, filter.opportunityId ?? null]);
  const out: ProposalSummary[] = [];
  for (const r of rows) {
    const list = await items(db, r.id as string);
    const n = (response: ItemResponse): number => list.filter((i) => i.response === response).length;
    out.push({ id: r.id as string, seriesId: r.series_id as string, version: r.version_no as number, status: r.status as ProposalState, title: r.title as string, recipientName: r.recipient_name as string, sentAt: (r.sent_at as Date) ?? null, updatedAt: r.updated_at as Date,
      locations: list.length, pending: n("pending"), accepted: n("accepted"), rejected: n("rejected"), revision: n("revision_requested"),
      needsReview: nfr && (r.status === "draft" || r.status === "sent") && list.some((i) => i.response !== "rejected" && i.flags.length > 0), synthetic: r.is_synthetic as boolean });
  }
  return out;
}

// ------------------------------------------------------------------ sending

/**
 * Sends a draft (POST /proposals/{id}/send). Everything happens in one transaction or not at all.
 * Sending a version that was already sent returns the same answer and repeats nothing (BR-072).
 */
export async function sendProposal(actor: SessionActor, proposalId: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: ProposalState; sentAt: Date; repeated: boolean }> {
  const id = parse(uuid, proposalId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  // Built before the transaction: the readings around the stations are read-only and may take a moment.
  const draft = await head(db, id);
  const preview = draft.status === "draft" ? await buildView(actor, draft, await items(db, id), null, ctx) : null;
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if ((p.status === "sent" || p.status === "superseded") && p.sentAt) return { state: p.status, sentAt: p.sentAt, repeated: true };
    if (p.status !== "draft" || !preview) throw new AppError("proposal_state", { detail: p.status });
    // The sender saw another version of the draft than the one that would go out.
    if (expectedVersion !== undefined && expectedVersion !== p.rowVersion) throw new AppError("version_mismatch");
    if (p.rowVersion !== draft.rowVersion) throw new AppError("conflict", { detail: "changed_while_sending" });
    const list = await items(tx, id);
    const blockers = sendBlockers(p, list);
    if (blockers.length) {
      const code = blockers.includes("no_location") ? "proposal_empty" : blockers.includes("dealer_confirmation_pending") ? "unit_not_confirmed" : blockers.includes("opportunity_closed") ? "opportunity_state" : "proposal_state";
      throw new AppError(code, { detail: blockers.join(",") });
    }
    const sentAt = new Date();
    // The frozen view is the preview with the moment of sending. Internal notes were never part of it.
    const view: RecipientView = { ...preview, sentAt: sentAt.toISOString() };
    const digest = crypto.createHash("sha256").update(canonical(view)).digest("hex");
    const pdf = proposalPdf(view, docLabels("id"));
    const fileId = await storeSystemFile(tx, { purpose: "proposal_snapshot", name: `proposal-${p.seriesId.slice(0, 8)}-v${p.version}.pdf`, mediaType: "application/pdf", bytes: pdf, objectType: "proposal", objectId: id, owner: actor.accountId, organizationId: p.recipientOrg });
    await tx.query("UPDATE proposal SET status = 'sent', snapshot = $2, snapshot_digest = $3, pdf_file = $4, sent_at = $5, sent_by = $6, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, JSON.stringify(view), digest, fileId, sentAt, actor.accountId]);
    // The version it replaces stays readable as history, marked as superseded.
    if (p.previousId) await tx.query("UPDATE proposal SET status = 'superseded', updated_at = now(), row_version = row_version + 1 WHERE series_id = $1 AND status = 'sent' AND id <> $2", [p.seriesId, id]);
    for (const opportunityId of new Set(list.filter((i) => i.response !== "rejected").map((i) => i.opportunityId))) {
      const [o] = await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1 FOR UPDATE", [opportunityId]);
      if (o.status === "qualified") await systemTransition(tx, opportunityId, actor, "proposed", "proposal_sent", { proposal: id, version: p.version });
      else await addEvent(tx, { opportunityId, kind: "proposal_sent", actor, payload: { proposal: id, version: p.version } });
    }
    await recordAudit(tx, { action: "proposal.send", objectType: "proposal", objectId: id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId, metadata: { version: p.version, locations: list.length, digest } });
    // Delivery inside the application: the PIC of the recipient is told. No mail leaves the system.
    const [pic] = await tx.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [p.recipientOrg]);
    if (pic) await notify(tx, pic.account_id, "notification.proposal_received", {}, `/dashboard/proposals/${id}`);
    return { state: "sent" as const, sentAt, repeated: false };
  });
}

// ------------------------------------------------------------------ the recipient's answer

const respondSchema = z.object({
  opportunity: uuid,
  unit: uuid.optional().or(z.literal("")),
  decision: z.enum(DECISIONS, { error: "validation.invalid" }),
  reason: z.string().trim().max(1000, "validation.too_long").optional(),
});

/**
 * The recipient's answer for one location, or for every location of one opportunity
 * (POST /proposals/{id}/responses). Accept opens the discussion (Negotiating); reject closes that
 * location only; revise asks NFR for a new version. None of them is a contract or a reservation.
 */
export async function respondProposal(actor: SessionActor, proposalId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: string; answered: number }> {
  const id = parse(uuid, proposalId);
  const v = parse(respondSchema, input);
  const scope = await head(db, id);
  try {
    await authorize(db, actor, "proposal.respond", { organizationId: scope.recipientOrg }, ctx, { type: "proposal", id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && !isNfr(actor) && actor.organizationId !== scope.recipientOrg) throw new AppError("not_found");
    throw e;
  }
  const reason = (v.reason ?? "").trim();
  if (v.decision !== "accept" && reason.length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  return transaction(async (tx) => applyAnswer(tx, id, { ...v, reason }, actor, null, ctx));
}

type Answer = { opportunity: string; unit?: string; decision: (typeof DECISIONS)[number]; reason: string };
type AnswerSource = { conveyedBy: string; conveyedOn: string; channel: ResponseChannel; evidence: string };

/** Writes an answer and what follows from it. `source` is set when an Officer records what the company said outside the application. */
async function applyAnswer(tx: Tx, id: string, v: Answer, actor: SessionActor, source: AnswerSource | null, ctx: RequestContext): Promise<{ state: string; answered: number }> {
  const p = await head(tx, id, true);
  // Only the version in force can be answered: not a draft, not one that was replaced or withdrawn.
  if (p.status !== "sent") throw new AppError("proposal_state", { detail: p.status });
  const rows = await tx.query<Raw>("SELECT id, unit_id, response FROM proposal_item WHERE proposal_id = $1 AND opportunity_id = $2 AND ($3::uuid IS NULL OR unit_id = $3) ORDER BY position FOR UPDATE", [id, v.opportunity, v.unit || null]);
  if (rows.length === 0) throw new AppError("not_found");
  const open = rows.filter((r) => r.response === "pending");
  if (open.length === 0) throw new AppError("proposal_state", { detail: "already_answered" });
  const response: ItemResponse = v.decision === "accept" ? "accepted" : v.decision === "reject" ? "rejected" : "revision_requested";
  const onBehalf = source !== null;
  let state = "";
  for (const r of open) {
    await tx.query(
      `UPDATE proposal_item SET response = $2, response_reason = $3, responded_by = $4, responded_at = now(), response_basis = $5, response_conveyed_by = $6, response_conveyed_on = $7::date, response_channel = $8, response_evidence = $9 WHERE id = $1`,
      [r.id, response, v.reason || "accepted", actor.accountId, onBehalf ? "recorded_by_nfr" : "recipient", source?.conveyedBy ?? null, source?.conveyedOn ?? null, source?.channel ?? null, source?.evidence ?? null]);
    if (v.decision === "reject") state = await rejectUnit(tx, v.opportunity, r.unit_id as string, actor, v.reason);
  }
  // On the history of the case the event says whether the company answered itself or NFR recorded its answer.
  const payload = { proposal: id, decision: v.decision, ...(onBehalf ? { recordedByNfr: true, channel: source.channel, conveyedOn: source.conveyedOn } : {}) };
  if (v.decision === "accept") {
    const [o] = await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1 FOR UPDATE", [v.opportunity]);
    // The tenant accepts to discuss the offer: the case moves to Negotiating. Selection, reservation and contract are later, separate acts.
    if (o.status === "proposed") await systemTransition(tx, v.opportunity, actor, "negotiating", "proposal_response", payload);
    else await addEvent(tx, { opportunityId: v.opportunity, kind: "proposal_response", actor, payload });
  } else if (v.decision === "revise" || onBehalf) {
    await addEvent(tx, { opportunityId: v.opportunity, kind: "proposal_response", actor, reason: v.reason, payload });
  }
  if (!state) state = (await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1", [v.opportunity]))[0].status;
  await tx.query("UPDATE proposal SET updated_at = now() WHERE id = $1", [id]);
  await recordAudit(tx, { action: onBehalf ? "proposal.record_response" : "proposal.respond", objectType: "proposal", objectId: id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId,
    metadata: { opportunity: v.opportunity, decision: v.decision, locations: open.length, ...(onBehalf ? { basis: "recorded_by_nfr", channel: source.channel, conveyedOn: source.conveyedOn } : {}) } });
  const [owner] = await tx.query<{ owner_account: string }>("SELECT owner_account FROM opportunity WHERE id = $1", [v.opportunity]);
  // The owner of the case is told, unless the owner is the one who just recorded the answer.
  if (owner.owner_account !== actor.accountId) await notify(tx, owner.owner_account, "notification.proposal_response", {}, `/dashboard/proposals/${id}`);
  return { state, answered: open.length };
}

const recordSchema = respondSchema.extend({
  conveyedBy: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  conveyedOn: z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date"),
  channel: z.enum(RESPONSE_CHANNELS, { error: "validation.required" }),
  evidence: z.string({ error: "validation.evidence" }).trim().min(10, "validation.evidence").max(1000, "validation.too_long"),
});

/**
 * An Officer records the answer a recipient without an account gave outside the application
 * (DEC-429): the decision per location, who gave it, when, by which channel and what backs it.
 * The effect on the case is the same as the company's own answer, which is to open or close a
 * discussion. It approves no rent, holds no space and signs nothing: those need the company's own
 * account. Refused when the company has an account, and for an answer dated before the proposal was sent.
 */
export async function recordProposalResponse(actor: SessionActor, proposalId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: string; answered: number }> {
  const id = parse(uuid, proposalId);
  const v = parse(recordSchema, input);
  const reason = (v.reason ?? "").trim();
  if (v.decision !== "accept" && reason.length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  // Decided outside the transaction, so that a denial stays in the audit trail.
  const peek = await head(db, id);
  await authorize(db, actor, "proposal.record_response", { organizationId: peek.recipientOrg, noAccount: !(await hasAccount(db, peek.recipientOrg)) }, ctx, { type: "proposal", id });
  return transaction(async (tx) => {
    const scope = await head(tx, id, true);
    // The organisation row is locked and looked at again: an account accepted for the company in the meantime is seen.
    await tx.query("SELECT id FROM organization WHERE id = $1 FOR UPDATE", [scope.recipientOrg]);
    if (await hasAccount(tx, scope.recipientOrg)) throw new AppError("forbidden", { detail: "company_has_account" });
    const [day] = await tx.query<{ today: string; sent: string | null }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS today, to_char($1::timestamptz::date, 'YYYY-MM-DD') AS sent", [scope.sentAt]);
    if (v.conveyedOn > day.today) throw new AppError("invalid_input", { fieldErrors: { conveyedOn: "validation.date_not_future" } });
    // An answer cannot be older than the offer it answers.
    if (day.sent && v.conveyedOn < day.sent) throw new AppError("invalid_input", { fieldErrors: { conveyedOn: "validation.answer_before_sending" } });
    return applyAnswer(tx, id, { opportunity: v.opportunity, unit: v.unit || undefined, decision: v.decision, reason }, actor, { conveyedBy: v.conveyedBy, conveyedOn: v.conveyedOn, channel: v.channel, evidence: v.evidence }, ctx);
  });
}

// ------------------------------------------------------------------ revision and withdrawal

/**
 * Opens the next version of a sent proposal as a draft. The content and the locations are copied.
 * A location that was rejected or accepted keeps its answer and is marked as carried; a location
 * whose revision was asked for is open again and takes the offer of this moment (BR-073).
 */
export async function reviseProposal(actor: SessionActor, proposalId: unknown, ctx: RequestContext = {}): Promise<{ id: string; version: number }> {
  const id = parse(uuid, proposalId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if (p.status !== "sent") throw new AppError("proposal_state", { detail: p.status });
    const [draft] = await tx.query("SELECT 1 FROM proposal WHERE series_id = $1 AND status = 'draft'", [p.seriesId]);
    if (draft) throw new AppError("proposal_state", { detail: "draft_exists" });
    const [row] = await tx.query<{ id: string; version_no: number }>(
      `INSERT INTO proposal (series_id, version_no, previous_id, recipient_org, title, content, internal, is_synthetic, created_by)
       SELECT series_id, (SELECT max(version_no) + 1 FROM proposal WHERE series_id = $2), id, recipient_org, title, content, internal, is_synthetic, $3 FROM proposal WHERE id = $1 RETURNING id, version_no`, [id, p.seriesId, actor.accountId]);
    await tx.query(
      `INSERT INTO proposal_item (proposal_id, opportunity_id, unit_id, station_id, position, unit_version, tariff_id, tariff_mode, listed_rent, brief_version, reviewed_at, note, internal_note, response, response_reason, responded_by, responded_at, carried,
                                  response_basis, response_conveyed_by, response_conveyed_on, response_channel, response_evidence)
       SELECT $2, i.opportunity_id, i.unit_id, i.station_id, i.position,
              CASE WHEN keep THEN i.unit_version ELSE u.row_version END, CASE WHEN keep THEN i.tariff_id ELSE t.id END, CASE WHEN keep THEN i.tariff_mode ELSE t.mode END, CASE WHEN keep THEN i.listed_rent ELSE t.annual_amount END,
              CASE WHEN keep THEN i.brief_version ELSE o.brief_version END, CASE WHEN keep THEN i.reviewed_at ELSE now() END, i.note, i.internal_note,
              CASE WHEN keep THEN i.response ELSE 'pending' END, CASE WHEN keep THEN i.response_reason END, CASE WHEN keep THEN i.responded_by END, CASE WHEN keep THEN i.responded_at END, keep,
              CASE WHEN keep THEN i.response_basis ELSE 'recipient' END, CASE WHEN keep THEN i.response_conveyed_by END, CASE WHEN keep THEN i.response_conveyed_on END, CASE WHEN keep THEN i.response_channel END, CASE WHEN keep THEN i.response_evidence END
       FROM proposal_item i JOIN unit u ON u.id = i.unit_id JOIN opportunity o ON o.id = i.opportunity_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL, LATERAL (SELECT i.response IN ('accepted', 'rejected') AS keep) k
       WHERE i.proposal_id = $1`, [id, row.id]);
    await recordAudit(tx, { action: "proposal.revise", objectType: "proposal", objectId: row.id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId, metadata: { from: id, version: row.version_no } });
    return { id: row.id, version: row.version_no };
  });
}

const withdrawSchema = z.object({ reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(500, "validation.reason") });

/** Takes a draft or a sent version back. The recipient can no longer open it or its PDF; the record stays. */
export async function withdrawProposal(actor: SessionActor, proposalId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: "withdrawn" }> {
  const id = parse(uuid, proposalId);
  const v = parse(withdrawSchema, input);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  return transaction(async (tx) => {
    const p = await head(tx, id, true);
    if (!(p.status === "draft" || p.status === "sent")) throw new AppError("proposal_state", { detail: p.status });
    await tx.query("UPDATE proposal SET status = 'withdrawn', withdrawn_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, v.reason]);
    await recordAudit(tx, { action: "proposal.withdraw", objectType: "proposal", objectId: id, actor: who(actor), organizationId: p.recipientOrg, outcome: "success", requestId: ctx.requestId, metadata: { was: p.status } });
    if (p.status === "sent") {
      const [pic] = await tx.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [p.recipientOrg]);
      if (pic) await notify(tx, pic.account_id, "notification.proposal_withdrawn", {}, "/dashboard/proposals");
    }
    return { state: "withdrawn" as const };
  });
}

/** The PDF of a draft as it would be sent now, for NFR's own check before sending. Nothing is stored. */
export async function previewPdf(actor: SessionActor, proposalId: unknown, ctx: RequestContext = {}): Promise<{ filename: string; bytes: Buffer }> {
  const id = parse(uuid, proposalId);
  await authorize(db, actor, "proposal.manage", {}, ctx, { type: "proposal", id });
  const p = await head(db, id);
  const view = p.snapshot ?? (await buildView(actor, p, await items(db, id), null, ctx));
  return { filename: `proposal-${p.seriesId.slice(0, 8)}-v${p.version}${p.snapshot ? "" : "-draft"}.pdf`, bytes: proposalPdf(view, docLabels("id")) };
}
