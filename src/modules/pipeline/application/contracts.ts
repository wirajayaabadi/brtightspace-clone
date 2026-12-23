/**
 * Contracts (M5-4 • CTR-01 to CTR-04, closes G06).
 *
 * A contract is drafted by NFR from a template and the terms the parties agreed (the agreed offer
 * version, or for a renewal the terms written for the new period). Its text is a document version.
 * The tenant's PIC, the mandate holder of the station and a Manager approve one version; a changed
 * document is a new version that nobody has approved (BR-081). An Officer prepares and never approves.
 *
 * Recording the signature is the moment the space becomes contractual. In one transaction:
 * the signed copy is recorded, the hold of the reservation is turned into the allocation of the
 * contract in place (the same ledger rows change their kind, so the cells are never free in
 * between), the reservation is closed as converted and the opportunity becomes Won. When there is
 * no valid hold the space is committed directly if it is still free. When it is not, the signature
 * is still recorded as the fact it is, but nothing is committed: the contract is "signed,
 * allocation missing", the opportunity is not Won, activation is refused and the case is escalated
 * to the Managers (BR-082). No path writes a second commitment on a taken cell.
 *
 * Lock order: the opportunity first, always. Then the contract, the reservation, the units, the cells.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { translator } from "../../../shared/i18n/index.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { allocateIn, commitmentState, convertHoldIn, endCommitmentIn, processExpiries } from "../../inventory/index.ts";
import { authorize, notify, notifyRole, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  activationProblem, type AllocationState, type ApprovalSide, type ContractLabels, type ContractMilestones, contractPdf, type ContractState, type ContractTerms, endProblem, isFullyApproved, isInForce,
  isPreSignature, missingContractApprovals, renewalProblem, signatureProblem, templateProblems,
} from "../domain/contract.ts";
import { PAYMENT_SCHEDULES } from "../domain/negotiation.ts";
import { attachFile, storeSystemFile } from "./files.ts";
import { addEvent, MANDATE_OPEN, opportunityScope, systemTransition } from "./opportunities.ts";
import { settleHold } from "./reservations.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const reasonText = z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason");
const optionalText = (max: number) => z.string().trim().max(max, "validation.too_long").optional().or(z.literal(""));
const link = (id: string) => `/dashboard/contracts/${id}`;
const dbToday = async (q: Db): Promise<string> => (await q.query<{ d: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS d"))[0].d;

const DOC_KEYS = ["document", "footer", "synthetic", "none", "unit", "size", "rent", "per_year", "demo_template"] as const;
/** Labels of the contract document. The document language is Indonesian. */
function contractLabels(locale: "id" | "en" = "id"): ContractLabels {
  const t = translator(locale);
  const l = Object.fromEntries(DOC_KEYS.map((k) => [k, t.dynamic(`contracts.doc.${k}`)])) as Record<(typeof DOC_KEYS)[number], string>;
  return { document: l.document, footer: l.footer, synthetic: l.synthetic, none: l.none, unit: l.unit, size: l.size, rent: l.rent, perYear: l.per_year, demoTemplate: l.demo_template,
    schedules: Object.fromEntries(PAYMENT_SCHEDULES.map((s) => [s, t.dynamic(`offers.schedule.${s}`)])) };
}

// ------------------------------------------------------------------ loading

type Head = {
  id: string; number: string; opportunityId: string; organizationId: string; stationId: string; versionId: string | null; predecessorId: string | null; templateId: string;
  from: string; to: string; annualRent: number; paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null;
  status: ContractState; currentDocumentId: string | null; signedDocumentId: string | null; signedOn: string | null; signedAt: Date | null;
  allocationState: AllocationState; allocationProblem: string | null; securedAt: Date | null; escalatedAt: Date | null; activatedAt: Date | null;
  operationalOn: string | null; operationalNote: string | null; endedOn: string | null; endedAt: Date | null; endReason: string | null;
  synthetic: boolean; createdBy: string; createdAt: Date; version: number;
};

async function head(q: Db, id: string, lock = false): Promise<Head> {
  const [r] = await q.query<Raw>(
    `SELECT c.*, to_char(c.period_from, 'YYYY-MM-DD') AS d_from, to_char(c.period_to, 'YYYY-MM-DD') AS d_to, to_char(c.signed_on, 'YYYY-MM-DD') AS d_signed,
            to_char(c.operational_on, 'YYYY-MM-DD') AS d_operational, to_char(c.ended_on, 'YYYY-MM-DD') AS d_ended FROM contract c WHERE c.id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return {
    id: r.id as string, number: r.number as string, opportunityId: r.opportunity_id as string, organizationId: r.organization_id as string, stationId: r.station_id as string,
    versionId: (r.version_id as string) ?? null, predecessorId: (r.predecessor_id as string) ?? null, templateId: r.template_id as string, from: r.d_from as string, to: r.d_to as string,
    annualRent: Number(r.annual_rent), paymentSchedule: r.payment_schedule as string, deposit: r.deposit === null ? null : Number(r.deposit), includedServices: (r.included_services as string) ?? null, conditions: (r.conditions as string) ?? null,
    status: r.status as ContractState, currentDocumentId: (r.current_document_id as string) ?? null, signedDocumentId: (r.signed_document_id as string) ?? null, signedOn: (r.d_signed as string) ?? null, signedAt: (r.signed_at as Date) ?? null,
    allocationState: r.allocation_state as AllocationState, allocationProblem: (r.allocation_problem as string) ?? null, securedAt: (r.secured_at as Date) ?? null, escalatedAt: (r.escalated_at as Date) ?? null,
    activatedAt: (r.activated_at as Date) ?? null, operationalOn: (r.d_operational as string) ?? null, operationalNote: (r.operational_note as string) ?? null,
    endedOn: (r.d_ended as string) ?? null, endedAt: (r.ended_at as Date) ?? null, endReason: (r.end_reason as string) ?? null,
    synthetic: r.is_synthetic as boolean, createdBy: r.created_by as string, createdAt: r.created_at as Date, version: r.row_version as number,
  };
}

/** The mandate the dealer holds on the station at this moment, or null. With `lock`, it cannot be revoked until the transaction ends. */
async function ownMandate(q: Db, actor: SessionActor, stationId: string, lock = false): Promise<string | null> {
  if (actor.role !== "dealer" || !actor.membershipId || !actor.isPic) return null;
  const [m] = await q.query<{ id: string }>(
    `SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND md.membership_id = $2 AND ${MANDATE_OPEN} ${lock ? "FOR SHARE OF md" : ""}`, [stationId, actor.membershipId]);
  return m?.id ?? null;
}

/** The mandate holder on record for a station: the other party of the contract. */
async function holderOf(q: Db, stationId: string): Promise<{ accountId: string; organizationName: string } | null> {
  const [m] = await q.query<{ account_id: string; name: string }>(
    `SELECT mb.account_id, o.name FROM mandate md JOIN membership mb ON mb.id = md.membership_id JOIN organization o ON o.id = mb.organization_id WHERE md.station_id = $1 AND ${MANDATE_OPEN} ORDER BY md.starts_at DESC LIMIT 1`, [stationId]);
  return m ? { accountId: m.account_id, organizationName: m.name } : null;
}

type Side = "nfr" | "tenant" | "dealer";
/** How the reader stands to the contract, or "not found": people outside it do not learn that it exists. */
async function access(q: Db, actor: SessionActor, c: Head, ctx: RequestContext): Promise<{ side: Side; mandateId: string | null }> {
  const mandateId = await ownMandate(q, actor, c.stationId);
  try {
    await authorize(q, actor, "contract.read", { organizationId: c.organizationId, mandateActive: mandateId !== null }, ctx, { type: "contract", id: c.id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
  return { side: isNfr(actor) ? "nfr" : actor.role === "tenant" ? "tenant" : "dealer", mandateId };
}

async function event(tx: Db, contractId: string, kind: string, actor: SessionActor | null, e: { from?: string | null; to?: string | null; reason?: string | null; payload?: Record<string, string | number | boolean | null> } = {}): Promise<void> {
  await tx.query("INSERT INTO contract_event (contract_id, kind, from_status, to_status, actor_account, actor_role, reason, payload) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [contractId, kind, e.from ?? null, e.to ?? null, actor?.accountId ?? null, actor?.role ?? "system", e.reason ?? null, JSON.stringify(e.payload ?? {})]);
}

/** Tells the parties of a contract: the tenant's PIC, the mandate holder, and the person who drafted it. */
async function tell(tx: Db, c: Head, except: string | null, key: string, params: Record<string, string | number> = {}): Promise<void> {
  const [pic] = await tx.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [c.organizationId]);
  const holder = await holderOf(tx, c.stationId);
  for (const a of new Set([pic?.account_id, holder?.accountId, c.createdBy].filter((x): x is string => !!x && x !== except))) await notify(tx, a, key, { number: c.number, ...params }, link(c.id));
}

// ------------------------------------------------------------------ templates

export type TemplateView = { id: string; key: string; version: number; title: string; body: string; status: "published" | "retired"; label: "demo" | "approved"; note: string | null; createdAt: Date };

/** The templates on record, newest first (GET /templates). */
export async function listTemplates(actor: SessionActor, ctx: RequestContext = {}): Promise<TemplateView[]> {
  await authorize(db, actor, "template.read", {}, ctx, { type: "template" });
  return (await db.query<Raw>("SELECT * FROM contract_template ORDER BY key, version DESC")).map((r) => ({
    id: r.id as string, key: r.key as string, version: r.version as number, title: r.title as string, body: r.body as string, status: r.status as "published" | "retired", label: r.label as "demo" | "approved", note: (r.note as string) ?? null, createdAt: r.created_at as Date }));
}

const templateSchema = z.object({
  key: z.string({ error: "validation.required" }).trim().regex(/^[a-z][a-z0-9_]{2,40}$/, "validation.invalid"),
  title: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(200, "validation.too_long"),
  body: z.string({ error: "validation.required" }).min(50, "validation.required").max(40_000, "validation.too_long"),
  label: z.enum(["demo", "approved"], { error: "validation.invalid" }).default("demo"),
  note: optionalText(1000),
});

/**
 * Publishes a new version of a template (Manager). The earlier version is retired, not changed:
 * documents made from it keep naming it. A text with a field the system does not know, or without
 * the fields that carry the agreed terms, is refused.
 */
export async function publishTemplate(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; version: number }> {
  await authorize(db, actor, "template.manage", {}, ctx, { type: "template" });
  const v = parse(templateSchema, input);
  const problems = templateProblems(v.body);
  if (problems.unknown.length > 0) throw new AppError("invalid_input", { detail: `unknown: ${problems.unknown.join(", ")}`, fieldErrors: { body: "validation.template_unknown_field" } });
  if (problems.missing.length > 0) throw new AppError("invalid_input", { detail: `missing: ${problems.missing.join(", ")}`, fieldErrors: { body: "validation.template_missing_field" } });
  return transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext('contract_template:' || $1))", [v.key]);
    const [last] = await tx.query<{ version: number }>("SELECT max(version) AS version FROM contract_template WHERE key = $1", [v.key]);
    await tx.query("UPDATE contract_template SET status = 'retired', retired_at = now() WHERE key = $1 AND status = 'published'", [v.key]);
    const [row] = await tx.query<{ id: string; version: number }>(
      "INSERT INTO contract_template (key, version, title, body, label, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, version", [v.key, (last?.version ?? 0) + 1, v.title, v.body, v.label, v.note || null, actor.accountId]);
    await recordAudit(tx, { action: "template.publish", objectType: "template", objectId: row.id, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { key: v.key, version: row.version, label: v.label } });
    return row;
  });
}

// ------------------------------------------------------------------ documents

/** Builds the terms a document shows, from what is on record for the contract. */
async function termsOf(q: Db, c: Head, clauses: string | null): Promise<{ terms: ContractTerms; template: { title: string; body: string; label: "demo" | "approved"; ref: string } }> {
  const [names] = await q.query<Raw>(
    `SELECT org.name AS tenant, br.name AS brand, st.number, st.name AS station, st.city FROM opportunity o JOIN organization org ON org.id = o.organization_id JOIN brand br ON br.id = o.brand_id, station st WHERE o.id = $1 AND st.id = $2`, [c.opportunityId, c.stationId]);
  const holder = await holderOf(q, c.stationId);
  if (!holder) throw new AppError("mandate_invalid", { detail: "no mandate on record for the station" });
  const units = await q.query<Raw>("SELECT u.space_code, u.label, u.size_m2::float8 AS size_m2, cu.annual_rent FROM contract_unit cu JOIN unit u ON u.id = cu.unit_id WHERE cu.contract_id = $1 ORDER BY u.space_code", [c.id]);
  const [tpl] = await q.query<Raw>("SELECT key, version, title, body, label FROM contract_template WHERE id = $1", [c.templateId]);
  let basis: string;
  if (c.predecessorId) {
    const [p] = await q.query<{ number: string }>("SELECT number FROM contract WHERE id = $1", [c.predecessorId]);
    basis = `perpanjangan kontrak ${p.number} untuk periode berikutnya`;
  } else {
    const [v] = await q.query<{ version_no: number; kind: string }>("SELECT v.version_no, o.kind FROM offer_version v JOIN offer o ON o.id = v.offer_id WHERE v.id = $1", [c.versionId]);
    basis = `${v.kind === "bid" ? "bid terpilih" : "penawaran yang disepakati"} versi ${v.version_no}`;
  }
  return {
    terms: {
      number: c.number, tenantName: names.tenant as string, brandName: names.brand as string, dealerName: holder.organizationName,
      station: `SPBU ${names.number as string} ${names.station as string}${names.city ? `, ${names.city as string}` : ""}`,
      units: units.map((u) => ({ code: u.space_code as string, label: (u.label as string) ?? null, sizeM2: u.size_m2 === null ? null : Number(u.size_m2), annualRent: Number(u.annual_rent) })),
      from: c.from, to: c.to, annualRent: c.annualRent, paymentSchedule: c.paymentSchedule, deposit: c.deposit, includedServices: c.includedServices, conditions: c.conditions, clauses, basis, synthetic: c.synthetic,
    },
    template: { title: tpl.title as string, body: tpl.body as string, label: tpl.label as "demo" | "approved", ref: `${tpl.key as string}@${tpl.version as number}` },
  };
}

/** Adds a document version and makes it the one under consideration. The version before it is superseded. */
async function addDocument(tx: Tx, actor: SessionActor, c: Head, d: { kind: "draft" | "signed"; source: "template" | "upload"; fileId: string; clauses: string | null; note: string | null }): Promise<{ id: string; versionNo: number }> {
  const [file] = await tx.query<{ sha256: string }>("SELECT sha256 FROM file_object WHERE id = $1", [d.fileId]);
  const [last] = await tx.query<{ n: number | null }>("SELECT max(version_no) AS n FROM contract_document WHERE contract_id = $1", [c.id]);
  if (d.kind === "draft") await tx.query("UPDATE contract_document SET state = 'superseded' WHERE contract_id = $1 AND kind = 'draft' AND state = 'current'", [c.id]);
  const [row] = await tx.query<{ id: string; version_no: number }>(
    "INSERT INTO contract_document (contract_id, version_no, kind, source, file_id, sha256, clauses, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, version_no",
    [c.id, (last?.n ?? 0) + 1, d.kind, d.source, d.fileId, file.sha256, d.clauses, d.note, actor.accountId]);
  return { id: row.id, versionNo: row.version_no };
}

/** Makes the document from the template and the terms on record, and stores it as a private file of the contract. */
async function generateDocument(tx: Tx, actor: SessionActor, c: Head, clauses: string | null, note: string | null): Promise<{ id: string; versionNo: number }> {
  const { terms, template } = await termsOf(tx, c, clauses);
  const bytes = contractPdf(template.title, template.body, terms, contractLabels("id"), template.label);
  const [last] = await tx.query<{ n: number | null }>("SELECT max(version_no) AS n FROM contract_document WHERE contract_id = $1", [c.id]);
  const fileId = await storeSystemFile(tx, { purpose: "contract_document", name: `kontrak-${c.number}-v${(last?.n ?? 0) + 1}.pdf`, mediaType: "application/pdf", bytes, objectType: "contract", objectId: c.id, owner: actor.accountId, organizationId: c.organizationId });
  return addDocument(tx, actor, c, { kind: "draft", source: "template", fileId, clauses, note: note ?? `template ${template.ref}` });
}

const numberSql = "'BM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('contract_number_seq')::text, 6, '0')";

// ------------------------------------------------------------------ drafting

const draftSchema = z.object({ template: z.string().trim().regex(/^[a-z][a-z0-9_]{2,40}$/, "validation.invalid").default("lease_standard"), clauses: optionalText(8000) });

/**
 * Drafts the contract of a reserved opportunity from the published template and the agreed version
 * (POST /contracts). The terms are copied from that version and cannot be edited afterwards: a
 * different rent or period is a new agreement, not a change of the document.
 */
export async function draftContract(actor: SessionActor, opportunityId: unknown, input: unknown = {}, ctx: RequestContext = {}): Promise<{ id: string; number: string; documentId: string }> {
  const oid = parse(uuid, opportunityId);
  const v = parse(draftSchema, input);
  await authorize(db, actor, "contract.draft", {}, ctx, { type: "opportunity", id: oid });
  await opportunityScope(db, oid);
  return transaction(async (tx) => {
    await opportunityScope(tx, oid, true);
    await settleHold(tx, oid);
    const s = await opportunityScope(tx, oid);
    // A hold comes first: the document is written for a space that is actually kept for these parties.
    if (s.status !== "reserved") throw new AppError("contract_state", { detail: "needs_reservation" });
    const [open] = await tx.query("SELECT 1 FROM contract WHERE opportunity_id = $1 AND predecessor_id IS NULL AND status NOT IN ('cancelled', 'expired', 'terminated')", [oid]);
    if (open) throw new AppError("contract_state", { detail: "contract_exists" });
    const [r] = await tx.query<{ version_id: string }>("SELECT version_id FROM reservation WHERE opportunity_id = $1 AND status = 'held' FOR UPDATE", [oid]);
    const [ver] = await tx.query<Raw>(
      `SELECT v.annual_rent, v.payment_schedule, v.deposit, v.included_services, v.conditions, v.state, to_char(v.period_from, 'YYYY-MM-DD') AS d_from, to_char(v.period_to, 'YYYY-MM-DD') AS d_to FROM offer_version v WHERE v.id = $1`, [r.version_id]);
    if (ver.state !== "agreed") throw new AppError("contract_state", { detail: "agreement_not_in_force" });
    const lines = await tx.query<{ unit_id: string; station_id: string; annual_rent: string }>("SELECT unit_id, station_id, annual_rent FROM offer_version_unit WHERE version_id = $1 ORDER BY unit_id", [r.version_id]);
    const stations = [...new Set(lines.map((l) => l.station_id))];
    // One contract, one station, one mandate holder. A case across stations would show one dealer the rent of another.
    if (stations.length !== 1) throw new AppError("contract_state", { detail: "multi_station" });
    if (!(await holderOf(tx, stations[0]))) throw new AppError("mandate_invalid", { detail: "no mandate on record for the station" });
    const [tpl] = await tx.query<{ id: string }>("SELECT id FROM contract_template WHERE key = $1 AND status = 'published'", [v.template]);
    if (!tpl) throw new AppError("invalid_input", { fieldErrors: { template: "validation.template_unknown" } });

    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO contract (number, opportunity_id, organization_id, station_id, version_id, template_id, period_from, period_to, annual_rent, payment_schedule, deposit, included_services, conditions, is_synthetic, created_by)
       VALUES (${numberSql}, $1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [oid, s.organizationId, stations[0], r.version_id, tpl.id, ver.d_from, ver.d_to, ver.annual_rent, ver.payment_schedule, ver.deposit, ver.included_services, ver.conditions, s.synthetic, actor.accountId]);
    await tx.query("INSERT INTO contract_unit (contract_id, unit_id, annual_rent) SELECT $1, t.unit_id, t.annual_rent FROM jsonb_to_recordset($2::jsonb) AS t(unit_id uuid, annual_rent bigint)", [row.id, JSON.stringify(lines)]);
    const c = await head(tx, row.id);
    const doc = await generateDocument(tx, actor, c, v.clauses || null, null);
    await tx.query("UPDATE contract SET current_document_id = $2 WHERE id = $1", [row.id, doc.id]);
    await event(tx, row.id, "drafted", actor, { to: "draft", payload: { document: doc.versionNo } });
    await addEvent(tx, { opportunityId: oid, kind: "contract_drafted", actor, payload: { contract: row.id, number: c.number } });
    await recordAudit(tx, { action: "contract.draft", objectType: "contract", objectId: row.id, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: oid, number: c.number, units: lines.length } });
    return { id: row.id, number: c.number, documentId: doc.id };
  });
}

const reviseSchema = z.object({ clauses: optionalText(8000), file: uuid.optional(), note: optionalText(1000) });

/**
 * Changes the document before signature (POST /contracts/{id}/documents): either the additional
 * clauses, with the text made again from the template, or an uploaded PDF. Either way it is a new
 * version. Approvals given to the earlier version stay on record with that version and count for
 * nothing: a contract under review or approved goes back to review (BR-081).
 */
export async function reviseContract(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ documentId: string; versionNo: number; status: ContractState }> {
  const id = parse(uuid, contractId);
  const v = parse(reviseSchema, input);
  await authorize(db, actor, "contract.draft", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== c.version) throw new AppError("version_mismatch");
    if (!isPreSignature(c.status)) throw new AppError("contract_state", { detail: c.status });
    const note = (v.note ?? "").trim();
    // Once others have read a version, the next one says what changed.
    if (c.status !== "draft" && note.length < 5) throw new AppError("invalid_input", { fieldErrors: { note: "validation.reason" } });
    let doc: { id: string; versionNo: number };
    if (v.file) {
      await attachFile(tx, actor, v.file, "contract_document", "contract", id);
      doc = await addDocument(tx, actor, c, { kind: "draft", source: "upload", fileId: v.file, clauses: null, note: note || null });
    } else {
      doc = await generateDocument(tx, actor, c, (v.clauses ?? "").trim() || null, note || null);
    }
    const status: ContractState = c.status === "draft" ? "draft" : "in_review";
    await tx.query("UPDATE contract SET current_document_id = $2, status = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, doc.id, status]);
    await event(tx, id, "revised", actor, { from: c.status, to: status, reason: note || null, payload: { document: doc.versionNo, source: v.file ? "upload" : "template" } });
    await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_revised", actor, payload: { contract: id, document: doc.versionNo } });
    await recordAudit(tx, { action: "contract.revise", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { document: doc.versionNo, source: v.file ? "upload" : "template", backToReview: c.status !== "draft" } });
    if (status === "in_review") await tell(tx, c, actor.accountId, "notification.contract_revised", { version: doc.versionNo });
    return { documentId: doc.id, versionNo: doc.versionNo, status };
  });
}

/** Sends the draft to the parties for review (POST /contracts/{id}/submit). */
export async function submitContract(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<{ status: "in_review" }> {
  const id = parse(uuid, contractId);
  await authorize(db, actor, "contract.draft", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (c.status !== "draft") throw new AppError("contract_state", { detail: c.status });
    if (!c.currentDocumentId) throw new AppError("contract_state", { detail: "no_document" });
    await tx.query("UPDATE contract SET status = 'in_review', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await event(tx, id, "submitted", actor, { from: "draft", to: "in_review" });
    await tell(tx, c, actor.accountId, "notification.contract_review");
    await notifyRole(tx, "manager", "notification.contract_review", { number: c.number }, link(id));
    return { status: "in_review" as const };
  });
}

const withdrawDocumentSchema = z.object({ reason: reasonText });

/**
 * Takes a document version back (a wrong file, a text sent by mistake). From that moment the
 * tenant and the dealer can no longer open it, whatever address they kept; NFR still can, and the
 * record of who read it stays. Only a version nobody relies on: a superseded one, or the current
 * one of a contract that is still a draft. The signed copy is evidence and is never taken back.
 */
export async function withdrawContractDocument(actor: SessionActor, documentId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: "withdrawn" }> {
  const did = parse(uuid, documentId);
  const v = parse(withdrawDocumentSchema, input);
  await authorize(db, actor, "contract.draft", {}, ctx, { type: "contract_document", id: did });
  const [seen] = await db.query<{ contract_id: string }>("SELECT contract_id FROM contract_document WHERE id = $1", [did]);
  if (!seen) throw new AppError("not_found");
  const c0 = await head(db, seen.contract_id);
  return transaction(async (tx) => {
    await opportunityScope(tx, c0.opportunityId, true);
    const c = await head(tx, c0.id, true);
    const [d] = await tx.query<{ kind: string; state: string; version_no: number }>("SELECT kind, state, version_no FROM contract_document WHERE id = $1 FOR UPDATE", [did]);
    if (d.kind !== "draft" || d.state === "withdrawn" || (d.state === "current" && c.status !== "draft")) throw new AppError("contract_state", { detail: d.kind === "signed" ? "signed_copy" : d.state === "withdrawn" ? "withdrawn" : "document_in_use" });
    await tx.query("UPDATE contract_document SET state = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2, withdrawn_reason = $3 WHERE id = $1", [did, actor.accountId, v.reason]);
    if (c.currentDocumentId === did) await tx.query("UPDATE contract SET current_document_id = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [c.id]);
    await event(tx, c.id, "document_withdrawn", actor, { reason: v.reason, payload: { document: d.version_no } });
    await recordAudit(tx, { action: "contract.document.withdraw", objectType: "contract", objectId: c.id, actor: who(actor), organizationId: c.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { document: d.version_no } });
    return { state: "withdrawn" as const };
  });
}

// ------------------------------------------------------------------ approval

const decideSchema = z.object({ document: uuid, decision: z.enum(["approve", "return"], { error: "validation.invalid" }), reason: optionalText(1000) });
export type ContractDecision = { status: ContractState; side: ApprovalSide; missing: ApprovalSide[] };

/**
 * Approves the document version under review, or sends it back with a reason
 * (POST /contracts/{id}/approvals). Three approvals make a version approved: the tenant's PIC, the
 * dealer that holds the mandate of the station at this moment, and a Manager who did not write the
 * version. The request names the version it was made on: an approval of a replaced version is refused.
 */
export async function decideContract(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<ContractDecision> {
  const id = parse(uuid, contractId);
  const v = parse(decideSchema, input);
  const reason = (v.reason ?? "").trim();
  if (v.decision === "return" && reason.length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  const seen = await head(db, id);
  const a = await access(db, actor, seen, ctx);
  await authorize(db, actor, "contract.approve", { organizationId: seen.organizationId, mandateActive: a.mandateId !== null }, ctx, { type: "contract", id });
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== c.version) throw new AppError("version_mismatch");
    if (c.status !== "in_review") throw new AppError("contract_state", { detail: c.status });
    if (c.currentDocumentId !== v.document) throw new AppError("contract_state", { detail: "document_changed" });
    const side: ApprovalSide = actor.role === "manager" ? "nfr" : actor.role === "tenant" ? "tenant" : "dealer";
    // The mandate is read again under the lock: one revoked a moment ago approves nothing (G02).
    const mandateId = side === "dealer" ? await ownMandate(tx, actor, c.stationId, true) : null;
    if (side === "dealer" && !mandateId) throw new AppError("mandate_invalid");
    const [doc] = await tx.query<{ created_by: string; version_no: number }>("SELECT created_by, version_no FROM contract_document WHERE id = $1", [v.document]);
    // Four eyes: the person who wrote the version does not approve it for NFR.
    if (side === "nfr" && doc.created_by === actor.accountId) throw new AppError("self_review");
    const given = await tx.query<{ side: ApprovalSide; decision: "approve" | "return" }>("SELECT side, decision FROM contract_approval WHERE document_id = $1", [v.document]);
    const mine = given.find((g) => g.side === side);
    if (mine && mine.decision !== v.decision) throw new AppError("contract_state", { detail: "already_decided" });
    // Saying the same thing twice changes nothing and writes nothing.
    if (mine) return { status: c.status, side, missing: missingContractApprovals(given) };
    await tx.query("INSERT INTO contract_approval (contract_id, document_id, side, actor_account, actor_role, mandate_id, decision, reason) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [id, v.document, side, actor.accountId, actor.role, mandateId, v.decision, reason || null]);
    given.push({ side, decision: v.decision });
    const meta = { document: doc.version_no, side, decision: v.decision };
    if (v.decision === "return") {
      await tx.query("UPDATE contract SET status = 'draft', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
      await event(tx, id, "returned", actor, { from: "in_review", to: "draft", reason, payload: meta });
      await recordAudit(tx, { action: "contract.return", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", reason, requestId: ctx.requestId, metadata: meta });
      await tell(tx, c, actor.accountId, "notification.contract_returned", { version: doc.version_no });
      return { status: "draft" as const, side, missing: missingContractApprovals([]) };
    }
    const full = isFullyApproved(given);
    await event(tx, id, "approved", actor, { payload: meta });
    await recordAudit(tx, { action: "contract.approve", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { ...meta, complete: full } });
    if (!full) return { status: "in_review" as const, side, missing: missingContractApprovals(given) };
    await tx.query("UPDATE contract SET status = 'approved', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await event(tx, id, "fully_approved", actor, { from: "in_review", to: "approved", payload: { document: doc.version_no } });
    await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_approved", actor, payload: { contract: id, document: doc.version_no } });
    await tell(tx, c, actor.accountId, "notification.contract_approved", { version: doc.version_no });
    return { status: "approved" as const, side, missing: [] };
  });
}

const cancelSchema = z.object({ reason: reasonText });

/** Cancels a contract that has not been signed (POST /contracts/{id}/cancel). The reservation and the agreement are not touched. */
export async function cancelContract(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ status: "cancelled" }> {
  const id = parse(uuid, contractId);
  const v = parse(cancelSchema, input);
  await authorize(db, actor, "contract.draft", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (!isPreSignature(c.status)) throw new AppError("contract_state", { detail: c.status });
    await tx.query("UPDATE contract SET status = 'cancelled', ended_at = now(), ended_by = $2, end_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId, v.reason]);
    await event(tx, id, "cancelled", actor, { from: c.status, to: "cancelled", reason: v.reason });
    await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_cancelled", actor, reason: v.reason, payload: { contract: id } });
    await recordAudit(tx, { action: "contract.cancel", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId });
    if (c.status !== "draft") await tell(tx, c, actor.accountId, "notification.contract_cancelled");
    return { status: "cancelled" as const };
  });
}

// ------------------------------------------------------------------ signature and the contractual allocation

/**
 * Commits the space to the contract on the ledger, inside the caller's transaction, or says why it
 * could not. First choice: the hold of the reservation becomes the contract's allocation in place.
 * Without a valid hold (it ran out, it was released, or this is a renewal) the cells are committed
 * directly when they are free for the whole period. Nothing is written when they are not.
 */
async function secureIn(tx: Tx, actor: SessionActor, c: Head, ctx: RequestContext): Promise<{ secured: true; via: "hold" | "direct" } | { secured: false; problem: string }> {
  const unitIds = (await tx.query<{ unit_id: string }>("SELECT unit_id FROM contract_unit WHERE contract_id = $1 ORDER BY unit_id", [c.id])).map((u) => u.unit_id);
  if (!c.predecessorId) {
    await settleHold(tx, c.opportunityId);
    const [r] = await tx.query<{ id: string; version_id: string }>("SELECT id, version_id FROM reservation WHERE opportunity_id = $1 AND status = 'held' FOR UPDATE", [c.opportunityId]);
    if (r && r.version_id === c.versionId) {
      try {
        await convertHoldIn(tx, { reservationRef: r.id, contractRef: c.id, unitIds, from: c.from, to: c.to }, ctx);
      } catch (e) {
        if (e instanceof AppError && e.code === "allocation_missing") return { secured: false, problem: e.message };
        throw e;
      }
      await tx.query("UPDATE reservation SET status = 'converted', contract_id = $2, ended_at = now(), ended_by = $3, end_reason = 'contract_signed', row_version = row_version + 1 WHERE id = $1", [r.id, c.id, actor.accountId]);
      return { secured: true, via: "hold" };
    }
    // A hold made for another agreed version is not this contract's hold.
    if (r) return { secured: false, problem: "hold_for_other_version" };
  }
  try {
    await allocateIn(tx, { unitIds, from: c.from, to: c.to, kind: "contract", commitmentKind: "contract", commitmentRef: c.id, actorId: actor.accountId }, ctx);
  } catch (e) {
    if (e instanceof AppError && (e.code === "allocation_conflict" || e.code === "unit_retired" || e.code === "unit_on_hold")) return { secured: false, problem: e.code };
    throw e;
  }
  return { secured: true, via: "direct" };
}

/** Records that the space is committed and, for a first contract, that the opportunity is Won. Same transaction as the ledger rows. */
async function markSecured(tx: Tx, actor: SessionActor, c: Head, via: string): Promise<void> {
  await tx.query("UPDATE contract SET allocation_state = 'secured', allocation_problem = NULL, secured_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [c.id]);
  await event(tx, c.id, "allocation_secured", actor, { payload: { via } });
  if (!c.predecessorId) await systemTransition(tx, c.opportunityId, actor, "won", "contract_signed", { contract: c.id, number: c.number });
  else await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_signed", actor, payload: { contract: c.id, number: c.number, renewal: true } });
}

/** Records that the space could not be committed, and escalates: Managers and the parties are told, once. */
async function markMissing(tx: Tx, actor: SessionActor | null, c: Head, problem: string, kind: "allocation_missing" | "activation_refused"): Promise<void> {
  await tx.query("UPDATE contract SET allocation_state = 'missing', allocation_problem = $2, escalated_at = coalesce(escalated_at, now()), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [c.id, problem.slice(0, 200)]);
  await event(tx, c.id, kind, actor, { reason: problem.slice(0, 200) });
  if (c.escalatedAt) return;
  await event(tx, c.id, "escalated", actor, { reason: problem.slice(0, 200) });
  await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_escalated", actor, payload: { contract: c.id, number: c.number, problem: problem.slice(0, 200) } });
  await notifyRole(tx, "manager", "notification.contract_escalated", { number: c.number }, link(c.id));
  await tell(tx, c, null, "notification.contract_escalated");
}

const signSchema = z.object({ document: uuid, signedOn: day, file: uuid });
export type SignatureResult = { status: "signed"; allocation: "secured" | "missing"; problem: string | null; opportunityState: string; /** The signed copy as a document of the contract. */ documentId: string; documentVersion: number };

/**
 * Records the signature (POST /contracts/{id}/signature): the signed copy, the date on it, and the
 * document version it is a copy of. Only a version that all three sides approved. In the same
 * transaction the space is committed to the contract and the opportunity becomes Won; when the
 * space cannot be committed the signature is recorded, nothing is allocated, and the contract is
 * escalated instead (BR-082).
 */
export async function recordSignature(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<SignatureResult> {
  const id = parse(uuid, contractId);
  const v = parse(signSchema, input);
  await authorize(db, actor, "contract.record_signature", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== c.version) throw new AppError("version_mismatch");
    const problem = signatureProblem(c, v.document, v.signedOn, await dbToday(tx));
    if (problem === "not_approved") throw new AppError("contract_not_approved", { detail: c.status });
    if (problem === "document_changed") throw new AppError("contract_state", { detail: "document_changed" });
    if (problem === "signed_in_future") throw new AppError("invalid_input", { fieldErrors: { signedOn: "validation.date_not_future" } });
    // The status says "approved"; the approvals themselves are read again, on the version that is signed.
    const given = await tx.query<{ side: ApprovalSide; decision: "approve" | "return" }>("SELECT side, decision FROM contract_approval WHERE document_id = $1", [v.document]);
    if (!isFullyApproved(given)) throw new AppError("contract_not_approved", { detail: `missing: ${missingContractApprovals(given).join(", ")}` });

    await attachFile(tx, actor, v.file, "contract_signed", "contract", id);
    const doc = await addDocument(tx, actor, c, { kind: "signed", source: "upload", fileId: v.file, clauses: null, note: `signed copy of version ${(await tx.query<{ version_no: number }>("SELECT version_no FROM contract_document WHERE id = $1", [v.document]))[0].version_no}` });
    await tx.query("UPDATE contract SET status = 'signed', signed_on = $2::date, signed_at = now(), signed_by = $3, signed_document_id = $4, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, v.signedOn, actor.accountId, doc.id]);
    await event(tx, id, "signed", actor, { from: "approved", to: "signed", payload: { signedOn: v.signedOn, document: doc.versionNo } });

    const result = await secureIn(tx, actor, c, ctx);
    if (result.secured) await markSecured(tx, actor, c, result.via);
    else await markMissing(tx, actor, c, result.problem, "allocation_missing");
    await recordAudit(tx, { action: "contract.sign", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId,
      metadata: { number: c.number, signedOn: v.signedOn, allocation: result.secured ? `secured:${result.via}` : "missing", problem: result.secured ? null : result.problem.slice(0, 120) } });
    if (!result.secured) await recordAudit(tx, { action: "contract.allocation", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "failed", reason: result.problem.slice(0, 200), requestId: ctx.requestId });
    await tell(tx, c, actor.accountId, "notification.contract_signed");
    const [o] = await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1", [c.opportunityId]);
    return { status: "signed" as const, allocation: result.secured ? "secured" as const : "missing" as const, problem: result.secured ? null : result.problem, opportunityState: o.status, documentId: doc.id, documentVersion: doc.versionNo };
  });
}

/**
 * Tries again to commit the space of a signed contract whose allocation is missing
 * (POST /contracts/{id}/allocation). Succeeds only when every cell is free for the whole period.
 */
export async function secureAllocation(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<{ allocation: "secured"; opportunityState: string }> {
  const id = parse(uuid, contractId);
  await authorize(db, actor, "contract.record_signature", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  const outcome = await transaction(async (tx): Promise<{ allocation: "secured"; opportunityState: string } | { problem: string }> => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (c.status !== "signed" || c.allocationState !== "missing") throw new AppError("contract_state", { detail: `${c.status}:${c.allocationState}` });
    const result = await secureIn(tx, actor, c, ctx);
    if (!result.secured) { await event(tx, id, "allocation_missing", actor, { reason: result.problem.slice(0, 200) }); return { problem: result.problem }; }
    await markSecured(tx, actor, c, result.via);
    await recordAudit(tx, { action: "contract.allocation", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { via: result.via } });
    const [o] = await tx.query<{ status: string }>("SELECT status FROM opportunity WHERE id = $1", [c.opportunityId]);
    return { allocation: "secured" as const, opportunityState: o.status };
  });
  if ("problem" in outcome) throw new AppError("allocation_missing", { detail: outcome.problem });
  return outcome;
}

// ------------------------------------------------------------------ activation, outlet opening

/** Does the ledger hold this contract's allocation, valid, for exactly its units and its period? Locks the cells. */
async function allocationValid(tx: Tx, c: Head): Promise<boolean> {
  const state = await commitmentState(tx, { commitmentKind: "contract", commitmentRef: c.id }, true);
  const units = (await tx.query<{ unit_id: string }>("SELECT unit_id FROM contract_unit WHERE contract_id = $1 ORDER BY unit_id", [c.id])).map((u) => u.unit_id);
  return state.valid && state.kind === "contract" && state.units.join() === units.join() && state.from === c.from && state.to === c.to;
}

/**
 * Makes a signed contract active (POST /contracts/{id}/activate): the effective date has come, the
 * signed copy is on record and the ledger holds the contract's allocation. A signature without a
 * valid allocation does not activate: the refusal is recorded and the case escalated (AC-082).
 * The opening of the outlet is another fact and is not set here.
 */
export async function activateContract(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: "active" }> {
  const id = parse(uuid, contractId);
  await authorize(db, actor, "contract.activate", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  const outcome = await transaction(async (tx): Promise<{ status: "active" } | "allocation_missing"> => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== c.version) throw new AppError("version_mismatch");
    const valid = c.status === "signed" && c.allocationState === "secured" ? await allocationValid(tx, c) : false;
    const problem = activationProblem({ status: c.status, hasSignedDocument: c.signedDocumentId !== null, allocationValid: valid, from: c.from, to: c.to, today: await dbToday(tx) });
    if (problem === "allocation_missing") {
      await markMissing(tx, actor, c, c.allocationState === "secured" ? "ledger_rows_missing" : c.allocationProblem ?? "allocation_missing", "activation_refused");
      await recordAudit(tx, { action: "contract.activate", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "failed", reason: "allocation_missing", requestId: ctx.requestId });
      return "allocation_missing";
    }
    if (problem) throw new AppError("contract_state", { detail: problem });
    await tx.query("UPDATE contract SET status = 'active', activated_at = now(), activated_by = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId]);
    await event(tx, id, "activated", actor, { from: "signed", to: "active" });
    await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_activated", actor, payload: { contract: id, number: c.number } });
    await recordAudit(tx, { action: "contract.activate", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId });
    await tell(tx, c, actor.accountId, "notification.contract_activated");
    return { status: "active" as const };
  });
  if (outcome === "allocation_missing") throw new AppError("allocation_missing");
  return outcome;
}

const openingSchema = z.object({ openedOn: day, note: optionalText(1000), /** The outlet being prepared under this contract, when the caller names it. */ outlet: uuid.optional() });

export type OpeningResult = { operationalOn: string; openingId: string; outletId: string };

/**
 * Records the opening inside the caller's transaction (M6-1). The opening is a row of its own
 * (`opening`), one per outlet and never changed; the outlet is created here when nobody prepared
 * it before. The day is copied onto the contract, where the five milestones are read.
 * A renewal continues the outlet of the first contract and has no opening of its own.
 * Lock order: opportunity, contract, outlet. The caller has authorised the actor.
 */
export async function recordOpeningIn(tx: Tx, actor: SessionActor, contractId: string, v: { openedOn: string; note?: string; outlet?: string }, ctx: RequestContext = {}, expectedVersion?: number): Promise<OpeningResult> {
  const seen = await head(tx, contractId);
  const scope = await opportunityScope(tx, seen.opportunityId, true);
  const c = await head(tx, contractId, true);
  if (expectedVersion !== undefined && c.version !== expectedVersion) throw new AppError("version_mismatch");
  if (c.predecessorId) throw new AppError("contract_state", { detail: "renewal_continues_outlet" });
  if (c.status !== "active") throw new AppError("contract_state", { detail: c.status });
  if (c.operationalOn) throw new AppError("contract_state", { detail: "already_recorded" });
  if (v.openedOn > (await dbToday(tx))) throw new AppError("invalid_input", { fieldErrors: { openedOn: "validation.date_not_future" } });
  if (v.openedOn < c.from) throw new AppError("invalid_input", { fieldErrors: { openedOn: "validation.date_before_period" } });
  let [outlet] = await tx.query<{ id: string; status: string }>("SELECT id, status FROM outlet WHERE contract_id = $1 FOR UPDATE", [contractId]);
  if (v.outlet && (!outlet || outlet.id !== v.outlet.toLowerCase())) throw new AppError("invalid_input", { fieldErrors: { outlet: "validation.outlet_unknown" } });
  if (!outlet) {
    const [names] = await tx.query<{ brand: string; number: string }>("SELECT b.name AS brand, s.number FROM brand b, station s WHERE b.id = $1 AND s.id = $2", [scope.brandId, c.stationId]);
    [outlet] = await tx.query<{ id: string; status: string }>(
      "INSERT INTO outlet (contract_id, organization_id, brand_id, station_id, name, is_synthetic, created_by, created_role) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, status",
      [contractId, c.organizationId, scope.brandId, c.stationId, `${names.brand} • SPBU ${names.number}`.slice(0, 160), c.synthetic, actor.accountId, actor.role]);
  }
  if (outlet.status !== "onboarding") throw new AppError("contract_state", { detail: "already_recorded" });
  const [opening] = await tx.query<{ id: string }>("INSERT INTO opening (contract_id, outlet_id, opened_on, note, recorded_by, recorded_role) VALUES ($1, $2, $3::date, $4, $5, $6) RETURNING id", [contractId, outlet.id, v.openedOn, v.note || null, actor.accountId, actor.role]);
  await tx.query("UPDATE outlet SET status = 'operating', opened_on = $2::date, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [outlet.id, v.openedOn]);
  await tx.query("UPDATE contract SET operational_on = $2::date, operational_note = $3, operational_recorded_by = $4, operational_recorded_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [contractId, v.openedOn, v.note || null, actor.accountId]);
  await event(tx, contractId, "outlet_opened", actor, { payload: { openedOn: v.openedOn } });
  await recordAudit(tx, { action: "contract.outlet_opening", objectType: "contract", objectId: contractId, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { openedOn: v.openedOn, outlet: outlet.id, opening: opening.id } });
  return { operationalOn: v.openedOn, openingId: opening.id, outletId: outlet.id };
}

/** Records the day the outlet opened, by NFR from the contract page. A fact of its own: an active contract does not mean an open outlet. */
export async function recordOutletOpening(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ operationalOn: string }> {
  const id = parse(uuid, contractId);
  const v = parse(openingSchema, input);
  await authorize(db, actor, "contract.activate", {}, ctx, { type: "contract", id });
  await head(db, id);
  return transaction(async (tx) => ({ operationalOn: (await recordOpeningIn(tx, actor, id, v, ctx)).operationalOn }));
}

// ------------------------------------------------------------------ end

const endSchema = z.object({ endsOn: day, reason: reasonText, /** Optional: an uploaded PDF that supports the ending (a termination letter). */ evidence: uuid.optional() });

/**
 * Ends a contract before its agreed end (POST /contracts/{id}/end, Manager). `endsOn` is the first
 * day the space is no longer committed. The ledger rows are shortened to that day; once it has
 * come they stop blocking. A space still reported as occupied does not become available: the unit
 * goes to "needs confirmation" and a physical check is opened (BR-084).
 */
export async function endContract(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: "terminated"; endsOn: string; spaceReleased: boolean; verificationTasks: number }> {
  const id = parse(uuid, contractId);
  const v = parse(endSchema, input);
  await authorize(db, actor, "contract.end", {}, ctx, { type: "contract", id });
  const seen = await head(db, id);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const c = await head(tx, id, true);
    if (expectedVersion !== undefined && expectedVersion !== c.version) throw new AppError("version_mismatch");
    const problem = endProblem(c, v.endsOn, await dbToday(tx));
    if (problem === "not_in_force") throw new AppError("contract_state", { detail: c.status });
    if (problem) throw new AppError("invalid_input", { fieldErrors: { endsOn: problem === "after_period" ? "validation.date_after_period" : "validation.date_past" } });
    // The evidence becomes a private file of the contract: the parties read it under the same rule as its documents.
    if (v.evidence) await attachFile(tx, actor, v.evidence, "contract_document", "contract", id);
    const ledger = await endCommitmentIn(tx, { commitmentRef: id, endsOn: v.endsOn, reason: "terminated" }, ctx);
    await tx.query("UPDATE contract SET status = 'terminated', ended_on = $2::date, ended_at = now(), ended_by = $3, end_reason = $4, allocation_state = $5, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
      [id, v.endsOn, actor.accountId, v.reason, ledger.released || ledger.cells === 0 ? "ended" : c.allocationState]);
    await event(tx, id, "terminated", actor, { from: c.status, to: "terminated", reason: v.reason, payload: { endsOn: v.endsOn, spaceReleased: ledger.released, verificationTasks: ledger.verificationTasks, ...(v.evidence ? { evidence: v.evidence } : {}) } });
    await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_ended", actor, reason: v.reason, payload: { contract: id, number: c.number, endsOn: v.endsOn } });
    await recordAudit(tx, { action: "contract.end", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { endsOn: v.endsOn, cells: ledger.cells, released: ledger.released, tasks: ledger.verificationTasks } });
    await tell(tx, c, actor.accountId, "notification.contract_ended");
    return { status: "terminated" as const, endsOn: v.endsOn, spaceReleased: ledger.released, verificationTasks: ledger.verificationTasks };
  });
}

/**
 * The periodic check of contracts. Idempotent, one contract per transaction.
 * - A contract whose period is over becomes Expired. The ledger rows are closed by the expiry check
 *   of the ledger, which also sends a space that is still occupied to a physical check.
 * - A signed contract past its effective date with no allocation is escalated, once.
 */
export async function runContractClock(ctx: RequestContext = {}): Promise<{ expired: number; escalated: number; verificationTasks: number }> {
  const today = await dbToday(db);
  const ledger = await processExpiries(today, ctx);
  const over = await db.query<{ id: string; opportunity_id: string }>("SELECT id, opportunity_id FROM contract WHERE status IN ('signed', 'active') AND period_to <= $1::date ORDER BY period_to", [today]);
  let expired = 0, escalated = 0;
  for (const row of over) {
    await transaction(async (tx) => {
      await opportunityScope(tx, row.opportunity_id, true);
      const c = await head(tx, row.id, true);
      if (!isInForce(c.status) || c.to > today) return;
      await tx.query("UPDATE contract SET status = 'expired', ended_on = period_to, ended_at = now(), end_reason = 'period_over', allocation_state = 'ended', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [c.id]);
      await event(tx, c.id, "expired", null, { from: c.status, to: "expired", payload: { endsOn: c.to } });
      await addEvent(tx, { opportunityId: c.opportunityId, kind: "contract_ended", actor: null, payload: { contract: c.id, number: c.number, endsOn: c.to, reason: "period_over" } });
      await tell(tx, c, null, "notification.contract_expired");
      expired += 1;
    });
  }
  await db.query("UPDATE contract c SET allocation_state = 'ended' WHERE c.status = 'terminated' AND c.allocation_state = 'secured' AND NOT EXISTS (SELECT 1 FROM allocation a WHERE a.active AND a.commitment_kind = 'contract' AND a.commitment_ref = c.id::text)");
  const late = await db.query<{ id: string; opportunity_id: string }>("SELECT id, opportunity_id FROM contract WHERE status = 'signed' AND allocation_state = 'missing' AND escalated_at IS NULL AND period_from <= $1::date", [today]);
  for (const row of late) {
    await transaction(async (tx) => {
      await opportunityScope(tx, row.opportunity_id, true);
      const c = await head(tx, row.id, true);
      if (c.status !== "signed" || c.allocationState !== "missing" || c.escalatedAt) return;
      await markMissing(tx, null, c, c.allocationProblem ?? "allocation_missing", "activation_refused");
      escalated += 1;
    });
  }
  return { expired, escalated, verificationTasks: ledger.verificationTasks };
}

// ------------------------------------------------------------------ renewal

const renewSchema = z.object({
  end: day,
  units: z.array(z.object({ unit: uuid, annualRent: z.number({ error: "validation.number" }).int("validation.number").positive("validation.number").max(1_000_000_000_000, "validation.number") })).min(1, "validation.required").max(20),
  paymentSchedule: z.enum(PAYMENT_SCHEDULES, { error: "validation.invalid" }).optional(),
  deposit: z.number({ error: "validation.number" }).int("validation.number").min(0, "validation.number").max(1_000_000_000_000, "validation.number").nullable().optional(),
  includedServices: optionalText(1000), conditions: optionalText(2000), clauses: optionalText(8000),
});

/**
 * Drafts a renewal (POST /contracts/{id}/renewals): a new contract for the period that starts on
 * the day the earlier one ends, on the same units, with its own rent. The earlier contract is not
 * changed in any way, so its rent stays on record as it was (BR-083). The renewal is a draft like
 * any other: it binds nobody until the tenant, the mandate holder and a Manager approved it and it
 * was signed, and its space is committed at signature if nobody else holds the period by then.
 */
export async function renewContract(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ id: string; number: string; documentId: string }> {
  const pid = parse(uuid, contractId);
  const v = parse(renewSchema, input);
  await authorize(db, actor, "contract.renew", {}, ctx, { type: "contract", id: pid });
  const seen = await head(db, pid);
  return transaction(async (tx) => {
    await opportunityScope(tx, seen.opportunityId, true);
    const p = await head(tx, pid, true);
    if (expectedVersion !== undefined && expectedVersion !== p.version) throw new AppError("version_mismatch");
    const problem = renewalProblem({ status: p.status, to: p.to }, { from: p.to, to: v.end });
    if (problem === "not_in_force") throw new AppError("contract_state", { detail: p.status });
    if (problem) throw new AppError("invalid_input", { fieldErrors: { end: "validation.period_order" } });
    const [open] = await tx.query("SELECT 1 FROM contract WHERE predecessor_id = $1 AND status <> 'cancelled'", [pid]);
    if (open) throw new AppError("contract_state", { detail: "renewal_exists" });
    const units = (await tx.query<{ unit_id: string }>("SELECT unit_id FROM contract_unit WHERE contract_id = $1 ORDER BY unit_id", [pid])).map((u) => u.unit_id);
    // The same space. Other units are another opportunity, with its own matching and agreement.
    if ([...new Set(v.units.map((u) => u.unit))].sort().join() !== units.join() || v.units.length !== units.length) throw new AppError("invalid_input", { fieldErrors: { units: "validation.unit_unknown" } });
    if (!(await holderOf(tx, p.stationId))) throw new AppError("mandate_invalid", { detail: "no mandate on record for the station" });
    const [tpl] = await tx.query<{ id: string }>("SELECT t2.id FROM contract_template t1 JOIN contract_template t2 ON t2.key = t1.key AND t2.status = 'published' WHERE t1.id = $1", [p.templateId]);
    if (!tpl) throw new AppError("invalid_input", { fieldErrors: { template: "validation.template_unknown" } });
    const rent = v.units.reduce((sum, u) => sum + u.annualRent, 0);
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO contract (number, opportunity_id, organization_id, station_id, predecessor_id, template_id, period_from, period_to, annual_rent, payment_schedule, deposit, included_services, conditions, is_synthetic, created_by)
       VALUES (${numberSql}, $1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
      [p.opportunityId, p.organizationId, p.stationId, pid, tpl.id, p.to, v.end, rent, v.paymentSchedule ?? p.paymentSchedule, v.deposit === undefined ? p.deposit : v.deposit,
        v.includedServices === undefined ? p.includedServices : v.includedServices || null, v.conditions === undefined ? p.conditions : v.conditions || null, p.synthetic, actor.accountId]);
    await tx.query("INSERT INTO contract_unit (contract_id, unit_id, annual_rent) SELECT $1, t.unit, t.\"annualRent\" FROM jsonb_to_recordset($2::jsonb) AS t(unit uuid, \"annualRent\" bigint)", [row.id, JSON.stringify(v.units)]);
    const c = await head(tx, row.id);
    const doc = await generateDocument(tx, actor, c, v.clauses || null, null);
    await tx.query("UPDATE contract SET current_document_id = $2 WHERE id = $1", [row.id, doc.id]);
    await event(tx, row.id, "drafted", actor, { to: "draft", payload: { document: doc.versionNo, renewalOf: p.number } });
    await event(tx, pid, "renewal_drafted", actor, { payload: { renewal: c.number, from: c.from, to: c.to } });
    await addEvent(tx, { opportunityId: p.opportunityId, kind: "contract_renewed", actor, payload: { contract: row.id, number: c.number, predecessor: p.number } });
    await recordAudit(tx, { action: "contract.renew", objectType: "contract", objectId: row.id, actor: who(actor), organizationId: p.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { predecessor: p.number, number: c.number, from: c.from, to: c.to } });
    return { id: row.id, number: c.number, documentId: doc.id };
  });
}

// ------------------------------------------------------------------ reading

export type ContractDocumentView = { id: string; versionNo: number; kind: "draft" | "signed"; source: "template" | "upload"; state: "current" | "superseded" | "withdrawn"; fileId: string | null; sha256: string; note: string | null; createdByName: string | null; createdAt: Date; withdrawnReason: string | null };
export type ContractApprovalView = { documentVersion: number; side: ApprovalSide; actorName: string | null; actorRole: string; decision: "approve" | "return"; reason: string | null; at: Date; current: boolean };
export type ContractEventView = { kind: string; from: string | null; to: string | null; actorName: string | null; actorRole: string | null; reason: string | null; payload: Record<string, unknown>; at: Date };
export type ContractSummary = {
  id: string; number: string; status: ContractState; allocationState: AllocationState; opportunityId: string; tenantName: string; brandName: string; stationNumber: string; stationName: string;
  from: string; to: string; annualRent: number; renewalOf: string | null; synthetic: boolean; escalated: boolean; updatedAt: Date;
};
export type ContractView = ContractSummary & {
  paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null; basis: { kind: "offer" | "renewal"; versionNo: number | null; predecessor: { id: string; number: string } | null };
  units: { unitId: string; code: string; label: string | null; annualRent: number }[];
  currentDocumentId: string | null; documents: ContractDocumentView[]; approvals: ContractApprovalView[]; missingApprovals: ApprovalSide[]; history: ContractEventView[];
  milestones: ContractMilestones; allocationProblem: string | null; signedOn: string | null; endedOn: string | null; endReason: string | null;
  renewal: { id: string; number: string; status: ContractState } | null; template: { key: string; version: number; label: "demo" | "approved" };
  side: Side; today: string;
  can: { revise: boolean; submit: boolean; decide: boolean; cancel: boolean; sign: boolean; secure: boolean; activate: boolean; recordOpening: boolean; end: boolean; renew: boolean };
};

const SUMMARY = `SELECT c.id, c.number, c.status, c.allocation_state, c.opportunity_id, org.name AS tenant, br.name AS brand, st.number AS station_number, st.name AS station_name,
  to_char(c.period_from, 'YYYY-MM-DD') AS d_from, to_char(c.period_to, 'YYYY-MM-DD') AS d_to, c.annual_rent, p.number AS renewal_of, c.is_synthetic, c.escalated_at, c.updated_at
  FROM contract c JOIN organization org ON org.id = c.organization_id JOIN opportunity o ON o.id = c.opportunity_id JOIN brand br ON br.id = o.brand_id JOIN station st ON st.id = c.station_id LEFT JOIN contract p ON p.id = c.predecessor_id`;
const summaryOf = (r: Raw): ContractSummary => ({
  id: r.id as string, number: r.number as string, status: r.status as ContractState, allocationState: r.allocation_state as AllocationState, opportunityId: r.opportunity_id as string, tenantName: r.tenant as string, brandName: r.brand as string,
  stationNumber: r.station_number as string, stationName: r.station_name as string, from: r.d_from as string, to: r.d_to as string, annualRent: Number(r.annual_rent), renewalOf: (r.renewal_of as string) ?? null,
  synthetic: r.is_synthetic as boolean, escalated: r.escalated_at !== null, updatedAt: r.updated_at as Date });

/** The contracts the reader is a party to (GET /contracts). NFR reads all; a tenant its organisation's; a dealer those of stations it holds the mandate for now. */
export async function listContracts(actor: SessionActor, filter: { status?: string; opportunity?: string } = {}, ctx: RequestContext = {}): Promise<ContractSummary[]> {
  const stations = actor.role === "dealer" && actor.membershipId && actor.isPic
    ? (await db.query<{ station_id: string }>(`SELECT md.station_id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.membership_id = $1 AND ${MANDATE_OPEN}`, [actor.membershipId])).map((r) => r.station_id) : [];
  await authorize(db, actor, "contract.read", { organizationId: actor.organizationId, mandateActive: stations.length > 0 }, ctx, { type: "contract" });
  const where: string[] = [], params: unknown[] = [];
  if (!isNfr(actor)) {
    if (actor.role === "tenant") { params.push(actor.organizationId); where.push(`c.organization_id = $${params.length}`); }
    else { params.push(stations); where.push(`c.station_id = ANY($${params.length}::uuid[])`); }
  }
  if (filter.status) { params.push(filter.status); where.push(`c.status = $${params.length}`); }
  if (filter.opportunity) { params.push(parse(uuid, filter.opportunity)); where.push(`c.opportunity_id = $${params.length}`); }
  return (await db.query<Raw>(`${SUMMARY} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.updated_at DESC LIMIT 200`, params)).map(summaryOf);
}

/** One contract with its documents, approvals and history, as the reader may see it (GET /contracts/{id}). */
export async function getContract(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<ContractView> {
  const id = parse(uuid, contractId);
  const c = await head(db, id);
  const a = await access(db, actor, c, ctx);
  const [summary] = await db.query<Raw>(`${SUMMARY} WHERE c.id = $1`, [id]);
  const units = await db.query<Raw>("SELECT cu.unit_id, u.space_code, u.label, cu.annual_rent FROM contract_unit cu JOIN unit u ON u.id = cu.unit_id WHERE cu.contract_id = $1 ORDER BY u.space_code", [id]);
  const docs = await db.query<Raw>("SELECT d.*, ac.name AS created_by_name FROM contract_document d LEFT JOIN account ac ON ac.id = d.created_by WHERE d.contract_id = $1 ORDER BY d.version_no DESC", [id]);
  const approvals = await db.query<Raw>(
    "SELECT ap.side, ap.actor_role, ap.decision, ap.reason, ap.at, ap.document_id, d.version_no, ac.name FROM contract_approval ap JOIN contract_document d ON d.id = ap.document_id LEFT JOIN account ac ON ac.id = ap.actor_account WHERE ap.contract_id = $1 ORDER BY ap.at DESC", [id]);
  const events = await db.query<Raw>("SELECT e.*, ac.name FROM contract_event e LEFT JOIN account ac ON ac.id = e.actor_account WHERE e.contract_id = $1 ORDER BY e.at DESC, e.id DESC LIMIT 200", [id]);
  const [tpl] = await db.query<Raw>("SELECT key, version, label FROM contract_template WHERE id = $1", [c.templateId]);
  const [basis] = c.versionId ? await db.query<{ version_no: number }>("SELECT version_no FROM offer_version WHERE id = $1", [c.versionId]) : [];
  const [pred] = c.predecessorId ? await db.query<{ id: string; number: string }>("SELECT id, number FROM contract WHERE id = $1", [c.predecessorId]) : [];
  const [renewal] = await db.query<{ id: string; number: string; status: ContractState }>("SELECT id, number, status FROM contract WHERE predecessor_id = $1 AND status <> 'cancelled'", [id]);
  const [won] = await db.query<{ at: Date }>("SELECT at FROM opportunity_event WHERE opportunity_id = $1 AND to_state = 'won' ORDER BY at LIMIT 1", [c.opportunityId]);
  const today = await dbToday(db);
  // A renewal continues the outlet of the first contract of its chain: its opening is that outlet's.
  const [chain] = c.predecessorId ? await db.query<{ opened: string | null }>(
    `WITH RECURSIVE up AS (SELECT id, predecessor_id FROM contract WHERE id = $1 UNION ALL SELECT p.id, p.predecessor_id FROM contract p JOIN up ON p.id = up.predecessor_id)
     SELECT to_char(o.opened_on, 'YYYY-MM-DD') AS opened FROM up JOIN outlet o ON o.contract_id = up.id LIMIT 1`, [id]) : [];
  const current = approvals.filter((x) => x.document_id === c.currentDocumentId).map((x) => ({ side: x.side as ApprovalSide, decision: x.decision as "approve" | "return" }));
  const nfr = a.side === "nfr";
  const mayApprove = c.status === "in_review" && (actor.role === "manager" || (actor.role === "tenant" && actor.isPic) || (actor.role === "dealer" && a.mandateId !== null));
  const mySide: ApprovalSide = actor.role === "manager" ? "nfr" : actor.role === "tenant" ? "tenant" : "dealer";
  return {
    ...summaryOf(summary), paymentSchedule: c.paymentSchedule, deposit: c.deposit, includedServices: c.includedServices, conditions: c.conditions,
    basis: { kind: c.predecessorId ? "renewal" : "offer", versionNo: basis?.version_no ?? null, predecessor: pred ?? null },
    units: units.map((u) => ({ unitId: u.unit_id as string, code: u.space_code as string, label: (u.label as string) ?? null, annualRent: Number(u.annual_rent) })),
    currentDocumentId: c.currentDocumentId,
    // A version NFR took back is listed for the parties without its file: they know it existed, they cannot open it.
    documents: docs.map((d) => ({ id: d.id as string, versionNo: d.version_no as number, kind: d.kind as "draft" | "signed", source: d.source as "template" | "upload", state: d.state as "current" | "superseded" | "withdrawn",
      fileId: d.state === "withdrawn" && !nfr ? null : (d.file_id as string), sha256: d.sha256 as string, note: nfr ? ((d.note as string) ?? null) : null, createdByName: (d.created_by_name as string) ?? null, createdAt: d.created_at as Date,
      withdrawnReason: (d.withdrawn_reason as string) ?? null })),
    approvals: approvals.map((x) => ({ documentVersion: x.version_no as number, side: x.side as ApprovalSide, actorName: (x.name as string) ?? null, actorRole: x.actor_role as string, decision: x.decision as "approve" | "return", reason: (x.reason as string) ?? null, at: x.at as Date, current: x.document_id === c.currentDocumentId })),
    missingApprovals: c.status === "in_review" || c.status === "draft" ? missingContractApprovals(current) : [],
    history: events.map((e) => ({ kind: e.kind as string, from: (e.from_status as string) ?? null, to: (e.to_status as string) ?? null, actorName: (e.name as string) ?? null, actorRole: (e.actor_role as string) ?? null, reason: (e.reason as string) ?? null, payload: (e.payload ?? {}) as Record<string, unknown>, at: e.at as Date })),
    milestones: { opportunityWon: c.predecessorId ? null : won?.at ?? null, contractSigned: c.signedAt, contractActive: c.activatedAt, outletOperational: c.operationalOn ?? chain?.opened ?? null, revenueRealized: "not_recorded" },
    allocationProblem: nfr ? c.allocationProblem : c.allocationState === "missing" ? "allocation_missing" : null, signedOn: c.signedOn, endedOn: c.endedOn, endReason: c.endReason,
    renewal: renewal ?? null, template: { key: tpl.key as string, version: tpl.version as number, label: tpl.label as "demo" | "approved" }, side: a.side, today,
    can: {
      revise: nfr && isPreSignature(c.status), submit: nfr && c.status === "draft" && c.currentDocumentId !== null, decide: mayApprove && !current.some((x) => x.side === mySide), cancel: nfr && isPreSignature(c.status),
      sign: nfr && c.status === "approved", secure: nfr && c.status === "signed" && c.allocationState === "missing", activate: nfr && c.status === "signed" && c.allocationState === "secured" && today >= c.from && today < c.to,
      recordOpening: nfr && c.status === "active" && c.operationalOn === null && !c.predecessorId, end: actor.role === "manager" && isInForce(c.status), renew: nfr && isInForce(c.status) && !renewal,
    },
  };
}
