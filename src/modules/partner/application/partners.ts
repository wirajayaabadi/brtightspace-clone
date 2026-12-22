/**
 * Partner database (PRT-01): prospects kept by NFR, bulk import, entity resolution and merge.
 *
 * A look-alike name is a candidate for a person to review. It never merges, links or creates
 * anything by itself (BR-010). A merge moves relations and records exactly what it moved, so a
 * revert restores them (AC-033). Nothing is deleted by a merge.
 */
import crypto from "node:crypto";
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, reason as reasonText, uuid, z } from "../../../shared/validation.ts";
import { parseCsv, recordChanges, stageBatch } from "../../governance/index.ts";
import { authorize, BUSINESS_TYPES, organizationNameKey, type RequestContext, type SessionActor } from "../../platform/index.ts";

export const PARTNER_KINDS = ["corporate_tenant", "dealer"] as const;
export type PartnerKind = (typeof PARTNER_KINDS)[number];
export const LIFECYCLES = ["prospect", "registered", "active", "inactive", "merged"] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export type PartnerRow = {
  id: string; name: string; kind: PartnerKind; lifecycle: Lifecycle; origin: string; verification: "unverified" | "verified";
  isSynthetic: boolean; brands: number; strategicBrands: number; members: number; createdAt: Date; version: number;
};
export type Candidate = { id: string; name: string; kind: PartnerKind; lifecycle: Lifecycle; verification: string; exact: boolean };

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const nameSchema = z.string({ error: "validation.organization_name" }).trim().min(2, "validation.organization_name").max(120, "validation.organization_name");
const optionalNote = z.string().trim().max(2000, "validation.too_long").optional().transform((v) => (v ? v : null));

const ROW = `SELECT o.id, o.name, o.kind, o.lifecycle, o.origin, o.verification, o.is_synthetic, o.created_at, o.row_version,
    (SELECT count(*)::int FROM brand b WHERE b.organization_id = o.id AND b.status = 'active') AS brands,
    (SELECT count(*)::int FROM brand b WHERE b.organization_id = o.id AND b.status = 'active' AND b.strategic = 'strategic') AS strategic_brands,
    (SELECT count(*)::int FROM membership m WHERE m.organization_id = o.id AND m.ends_at IS NULL) AS members
  FROM organization o`;
type Raw = Record<string, unknown>;
const toRow = (r: Raw): PartnerRow => ({
  id: r.id as string, name: r.name as string, kind: r.kind as PartnerKind, lifecycle: r.lifecycle as Lifecycle, origin: r.origin as string,
  verification: r.verification as "unverified" | "verified", isSynthetic: r.is_synthetic as boolean, brands: r.brands as number,
  strategicBrands: r.strategic_brands as number, members: r.members as number, createdAt: r.created_at as Date, version: r.row_version as number,
});

const listSchema = z.object({
  search: z.string().trim().max(120).optional(),
  kind: z.enum(PARTNER_KINDS).optional(),
  lifecycle: z.enum(LIFECYCLES).optional(),
  strategic: z.enum(["strategic", "proposed"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PartnerFilter = z.input<typeof listSchema>;

export async function listPartners(actor: SessionActor, filter: PartnerFilter = {}, ctx: RequestContext = {}): Promise<{ items: PartnerRow[]; total: number; page: number; pageSize: number }> {
  await authorize(db, actor, "partner.read", {}, ctx, { type: "organization" });
  const f = parse(listSchema, filter);
  const where = ["o.kind <> 'pertamina_nfr'"];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replaceAll("?", `$${params.length}`)); };
  // Merged records stay reachable by asking for them; the default list shows the survivors only.
  if (f.lifecycle) add("o.lifecycle = ?", f.lifecycle); else where.push("o.lifecycle <> 'merged'");
  if (f.kind) add("o.kind = ?", f.kind);
  if (f.search) add("o.name_key LIKE '%' || ? || '%'", organizationNameKey(f.search).replace(/[%_]/g, ""));
  if (f.strategic) add("EXISTS (SELECT 1 FROM brand b WHERE b.organization_id = o.id AND b.status = 'active' AND b.strategic = ?)", f.strategic);
  const [{ n }] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM organization o WHERE ${where.join(" AND ")}`, params);
  const rows = await db.query<Raw>(`${ROW} WHERE ${where.join(" AND ")} ORDER BY o.name, o.id LIMIT ${f.pageSize} OFFSET ${(f.page - 1) * f.pageSize}`, params);
  return { items: rows.map(toRow), total: n, page: f.page, pageSize: f.pageSize };
}

/** Look-alike organisations of the same kind. Exact normalised-name matches first. */
export async function findCandidates(q: Db, name: string, kind: PartnerKind, exceptId: string | null = null): Promise<Candidate[]> {
  const key = organizationNameKey(name);
  if (key.length < 2) return [];
  const rows = await q.query<Raw>(
    `SELECT id, name, kind, lifecycle, verification, (name_key = $1) AS exact FROM organization
     WHERE kind = $2 AND lifecycle <> 'merged' AND ($3::uuid IS NULL OR id <> $3)
       AND (name_key = $1 OR name_key LIKE '%' || $1 || '%' OR ($1 LIKE '%' || name_key || '%' AND char_length(name_key) >= 4))
     ORDER BY (name_key = $1) DESC, name LIMIT 10`,
    [key.replace(/[%_]/g, ""), kind, exceptId],
  );
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, kind: r.kind as PartnerKind, lifecycle: r.lifecycle as Lifecycle, verification: r.verification as string, exact: r.exact as boolean }));
}

const prospectSchema = z.object({
  name: nameSchema,
  kind: z.enum(PARTNER_KINDS, { error: "validation.required" }),
  note: optionalNote,
  /** Set after the candidates were shown and the Officer decided this is a different company. */
  confirmDistinct: z.coerce.boolean().default(false),
});
export type ProspectResult = { created: true; id: string } | { created: false; candidates: Candidate[] };

/**
 * Manual partner creation. When look-alikes exist they are returned instead of creating anything;
 * the Officer then either opens one of them or repeats the request with `confirmDistinct`.
 */
export async function createProspect(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<ProspectResult> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "organization" });
  const v = parse(prospectSchema, input);
  return transaction(async (tx) => {
    const candidates = await findCandidates(tx, v.name, v.kind);
    if (candidates.length > 0 && !v.confirmDistinct) return { created: false, candidates };
    const id = await insertProspect(tx, { name: v.name, kind: v.kind, note: v.note, origin: "nfr_manual", isSynthetic: false, createdBy: actor.accountId });
    await recordAudit(tx, { action: "partner.create", objectType: "organization", objectId: id, actor: who(actor), organizationId: id, outcome: "success", requestId: ctx.requestId,
      metadata: { origin: "nfr_manual", candidatesShown: candidates.length, confirmDistinct: v.confirmDistinct } });
    return { created: true, id };
  });
}

async function insertProspect(tx: Db, p: { name: string; kind: PartnerKind; note: string | null; origin: "nfr_manual" | "import"; isSynthetic: boolean; createdBy: string | null }): Promise<string> {
  const [row] = await tx.query<{ id: string }>(
    `INSERT INTO organization (name, name_key, kind, lifecycle, origin, note, is_synthetic, created_by)
     VALUES ($1, $2, $3, 'prospect', $4, $5, $6, $7) RETURNING id`,
    [p.name, organizationNameKey(p.name), p.kind, p.origin, p.note, p.isSynthetic, p.createdBy],
  );
  return row.id;
}

export type PartnerDetail = PartnerRow & {
  note: string | null; mergedInto: { id: string; name: string } | null;
  sources: { source: string; externalKey: string; batch: string | null }[];
  merges: { id: string; role: "survivor" | "merged"; other: { id: string; name: string }; status: string; reason: string; mergedAt: Date; mergedBy: string | null; revertedAt: Date | null; revertReason: string | null; moved: Record<string, unknown> }[];
  candidates: Candidate[];
};

export async function getPartner(actor: SessionActor, id: unknown, ctx: RequestContext = {}): Promise<PartnerDetail> {
  await authorize(db, actor, "partner.read", {}, ctx, { type: "organization" });
  const partnerId = parse(uuid, id);
  const [r] = await db.query<Raw>(`${ROW} WHERE o.id = $1 AND o.kind <> 'pertamina_nfr'`, [partnerId]);
  if (!r) throw new AppError("not_found");
  const [extra] = await db.query<{ note: string | null; merged_into: string | null; merged_name: string | null }>(
    "SELECT o.note, o.merged_into, s.name AS merged_name FROM organization o LEFT JOIN organization s ON s.id = o.merged_into WHERE o.id = $1", [partnerId]);
  const sources = await db.query<{ source: string; external_key: string; batch: string | null }>(
    `SELECT c.source, c.external_key, b.source || ' ' || b.version_label AS batch FROM identity_crosswalk c LEFT JOIN source_batch b ON b.id = c.first_batch
     WHERE c.object_type = 'partner' AND c.object_id = $1 ORDER BY c.source, c.external_key`, [partnerId]);
  const merges = await db.query<Raw>(
    `SELECT m.*, a.name AS merged_by_name, s.name AS survivor_name, g.name AS merged_name FROM entity_merge m
     JOIN organization s ON s.id = m.survivor_id JOIN organization g ON g.id = m.merged_id LEFT JOIN account a ON a.id = m.merged_by
     WHERE m.object_type = 'organization' AND (m.survivor_id = $1 OR m.merged_id = $1) ORDER BY m.merged_at DESC`, [partnerId]);
  const row = toRow(r);
  return {
    ...row, note: extra.note, mergedInto: extra.merged_into ? { id: extra.merged_into, name: extra.merged_name ?? "" } : null,
    sources: sources.map((s) => ({ source: s.source, externalKey: s.external_key, batch: s.batch })),
    merges: merges.map((m) => {
      const survivor = m.survivor_id === partnerId;
      return {
        id: m.id as string, role: survivor ? "survivor" as const : "merged" as const,
        other: survivor ? { id: m.merged_id as string, name: m.merged_name as string } : { id: m.survivor_id as string, name: m.survivor_name as string },
        status: m.status as string, reason: m.reason as string, mergedAt: m.merged_at as Date, mergedBy: (m.merged_by_name as string) ?? null,
        revertedAt: (m.reverted_at as Date) ?? null, revertReason: (m.revert_reason as string) ?? null, moved: (m.moved as Record<string, unknown>) ?? {},
      };
    }),
    candidates: row.lifecycle === "merged" ? [] : await findCandidates(db, row.name, row.kind, partnerId),
  };
}

const lifecycleSchema = z.object({ lifecycle: z.enum(["registered", "active", "inactive"], { error: "validation.required" }), reason: reasonText });

/**
 * Partner lifecycle set by an Officer. "prospect" ends only when the company's own account is
 * accepted, and "merged" only through a merge, so neither can be chosen here.
 */
export async function setPartnerLifecycle(actor: SessionActor, id: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "organization" });
  const partnerId = parse(uuid, id);
  const v = parse(lifecycleSchema, input);
  await transaction(async (tx) => {
    const [o] = await tx.query<{ lifecycle: Lifecycle; kind: string; members: number }>(
      "SELECT lifecycle, kind, (SELECT count(*)::int FROM membership m WHERE m.organization_id = o.id AND m.ends_at IS NULL) AS members FROM organization o WHERE id = $1 FOR UPDATE", [partnerId]);
    if (!o || o.kind === "pertamina_nfr") throw new AppError("not_found");
    if (o.lifecycle === "merged") throw new AppError("merge_state", { detail: "merged" });
    // A company nobody has signed in for cannot be called registered.
    if (v.lifecycle === "registered" && o.members === 0) throw new AppError("invalid_input", { fieldErrors: { lifecycle: "validation.lifecycle_registered" } });
    if (o.lifecycle === v.lifecycle) return;
    await tx.query("UPDATE organization SET lifecycle = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [partnerId, v.lifecycle]);
    await recordChanges(tx, [{ objectType: "organization", objectId: partnerId, field: "lifecycle", oldValue: o.lifecycle, newValue: v.lifecycle, kind: "update", actor: who(actor), reason: v.reason, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "partner.lifecycle", objectType: "organization", objectId: partnerId, actor: who(actor), organizationId: partnerId, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { from: o.lifecycle, to: v.lifecycle } });
  });
}

// ---------------------------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------------------------

export const PARTNER_IMPORT_SOURCE = "partner-upload";
export const PARTNER_IMPORT_COLUMNS = ["name", "kind", "brand", "category", "external_id", "note"] as const;
const MAX_IMPORT_ROWS = 2000;

const importSchema = z.object({
  versionLabel: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(60, "validation.too_long").regex(/^[\w .:-]+$/, "validation.invalid"),
  csv: z.string({ error: "validation.required" }).min(1, "validation.required").max(1_000_000, "validation.too_long"),
  isSynthetic: z.coerce.boolean().default(false),
});

export type PartnerImportReport = {
  batchId: string; source: string; versionLabel: string; repeated: boolean;
  rows: { total: number; created: number; matched: number; duplicate: number; quarantined: number };
  /** Rows that look like a company already on record: nothing was created for them. */
  candidates: { rowNo: number; name: string; existing: { id: string; name: string; lifecycle: string } }[];
  quarantined: { rowNo: number; reason: string }[];
};

const KIND_WORDS: Record<string, PartnerKind> = { "": "corporate_tenant", tenant: "corporate_tenant", corporate_tenant: "corporate_tenant", penyewa: "corporate_tenant", dealer: "dealer" };

/**
 * Bulk import of prospects from CSV (columns: name, kind, brand, category, external_id, note).
 *
 * Every row ends in one outcome. A row whose company is already on record, by source key or by
 * normalised name, is `matched` and shown as a candidate; it does not create a second prospect
 * (AC-023). The same file under the same version label is a no-op; changed content under a used
 * label is refused.
 */
export async function importPartners(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<PartnerImportReport> {
  await authorize(db, actor, "import.run", {}, ctx, { type: "source_batch" });
  const v = parse(importSchema, input);
  const rows = parseCsv(v.csv, [...PARTNER_IMPORT_COLUMNS]);
  if (rows.length === 0 || rows.length > MAX_IMPORT_ROWS) throw new AppError("invalid_input", { fieldErrors: { csv: "validation.csv_rows" } });
  const header = Object.keys(rows[0]);
  if (!header.includes("name")) throw new AppError("invalid_input", { fieldErrors: { csv: "validation.csv_columns" } });
  const table = { header, rows };
  const contentHash = crypto.createHash("sha256").update(v.csv).digest("hex");
  const staged = await stageBatch({
    source: PARTNER_IMPORT_SOURCE, versionLabel: v.versionLabel, role: "partner", isSynthetic: v.isSynthetic, effectiveDate: new Date().toISOString().slice(0, 10), contentHash,
    manifest: { files: [{ name: "upload.csv", sha256: contentHash, bytes: Buffer.byteLength(v.csv), rows: table.rows.length }], columns: table.header, usage: "prospect list uploaded by an NFR Officer" },
    rows: table.rows.map((r) => ({ objectType: "partner" as const, externalKey: (r.external_id ?? "").trim() || null, parentKey: null, raw: r })),
  }, who(actor));
  if (!staged.staged && staged.status === "processed") return { ...(await partnerImportReport(db, staged.batchId)), repeated: true };

  await transaction(async (tx) => {
    const [batch] = await tx.query<{ status: string }>("SELECT status FROM source_batch WHERE id = $1 FOR UPDATE", [staged.batchId]);
    if (batch.status === "processed") return;
    const rows = await tx.query<{ id: string; row_no: number; external_key: string | null; raw: Record<string, string> }>(
      "SELECT id, row_no, external_key, raw FROM source_row WHERE batch_id = $1 AND object_type = 'partner' ORDER BY row_no", [staged.batchId]);
    const seen = new Map<string, string>();
    const outcome = (id: string, o: string, reason: string | null, duplicateOf: string | null = null) =>
      tx.query("UPDATE source_row SET outcome = $2, outcome_reason = $3, duplicate_of = $4 WHERE id = $1", [id, o, reason, duplicateOf]);
    const link = (rowId: string, orgId: string, effect: string) =>
      tx.query("INSERT INTO entity_link (source_row_id, object_type, object_id, effect) VALUES ($1, 'partner', $2, $3)", [rowId, orgId, effect]);
    for (const r of rows) {
      const name = (r.raw.name ?? "").trim();
      const kind = KIND_WORDS[(r.raw.kind ?? "").trim().toLowerCase()];
      const brand = (r.raw.brand ?? "").trim();
      const category = (r.raw.category ?? "").trim();
      const key = organizationNameKey(name);
      if (name.length < 2 || name.length > 120 || key.length < 2) { await outcome(r.id, "quarantined", "name_missing"); continue; }
      if (!kind) { await outcome(r.id, "quarantined", "kind_unknown"); continue; }
      if (brand && (brand.length < 2 || brand.length > 80)) { await outcome(r.id, "quarantined", "brand_invalid"); continue; }
      if (brand && !(BUSINESS_TYPES as readonly string[]).includes(category)) { await outcome(r.id, "quarantined", "category_unknown"); continue; }
      const fileKey = `${kind}:${key}`;
      const twin = seen.get(fileKey);
      if (twin) { await outcome(r.id, "duplicate", "same_name_in_file", twin); continue; }
      seen.set(fileKey, r.id);
      // 1. The source's own key, when it has one. 2. The normalised name. Either way: a candidate, not a new prospect.
      const [known] = r.external_key
        ? await tx.query<{ object_id: string }>("SELECT object_id FROM identity_crosswalk WHERE source = $1 AND object_type = 'partner' AND external_key = $2", [PARTNER_IMPORT_SOURCE, r.external_key])
        : [];
      const [sameName] = known ? [] : await tx.query<{ id: string }>(
        "SELECT id FROM organization WHERE name_key = $1 AND kind = $2 AND lifecycle <> 'merged' ORDER BY created_at LIMIT 1", [key, kind]);
      const existing = known?.object_id ?? sameName?.id;
      if (existing) {
        await outcome(r.id, "matched", known ? "known_source_key" : "same_name_on_record");
        await link(r.id, existing, "matched");
        continue;
      }
      const id = await insertProspect(tx, { name, kind, note: (r.raw.note ?? "").trim() || null, origin: "import", isSynthetic: v.isSynthetic, createdBy: actor.accountId });
      await tx.query("INSERT INTO identity_crosswalk (source, object_type, external_key, object_id, first_batch) VALUES ($1, 'partner', $2, $3, $4)",
        [PARTNER_IMPORT_SOURCE, r.external_key ?? `name:${fileKey}`, id, staged.batchId]);
      if (brand) {
        const [b] = await tx.query<{ id: string }>(
          "INSERT INTO brand (organization_id, name, name_key, category, is_synthetic, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
          [id, brand, organizationNameKey(brand), category, v.isSynthetic, actor.accountId]);
        await recordChanges(tx, [{ objectType: "brand", objectId: b.id, field: "name", oldValue: null, newValue: brand, kind: "import", actor: who(actor), reason: `${PARTNER_IMPORT_SOURCE} ${v.versionLabel}`, requestId: ctx.requestId }]);
      }
      await outcome(r.id, "linked", null);
      await link(r.id, id, "created");
    }
    const [{ n: pending }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM source_row WHERE batch_id = $1 AND outcome = 'pending'", [staged.batchId]);
    if (pending > 0) throw new Error(`${pending} partner rows without outcome`);
    const report = await partnerImportReport(tx, staged.batchId);
    await tx.query("UPDATE source_batch SET status = 'processed', processed_at = now(), report = $2 WHERE id = $1", [staged.batchId, JSON.stringify({ kind: "partner", rows: report.rows })]);
    await recordAudit(tx, { action: "import.run", objectType: "source_batch", objectId: staged.batchId, actor: who(actor), outcome: "success", requestId: ctx.requestId, metadata: { source: PARTNER_IMPORT_SOURCE, version: v.versionLabel, ...report.rows } });
  });
  return { ...(await partnerImportReport(db, staged.batchId)), repeated: false };
}

/** The report of one partner import, for the NFR roles that may read partner data. */
export async function getPartnerImportReport(actor: SessionActor, batchId: unknown, ctx: RequestContext = {}): Promise<Omit<PartnerImportReport, "repeated">> {
  await authorize(db, actor, "partner.read", {}, ctx, { type: "source_batch" });
  return partnerImportReport(db, parse(uuid, batchId));
}

export async function partnerImportReport(q: Db, batchId: string): Promise<Omit<PartnerImportReport, "repeated">> {
  const [batch] = await q.query<{ source: string; version_label: string }>("SELECT source, version_label FROM source_batch WHERE id = $1 AND role = 'partner'", [batchId]);
  if (!batch) throw new AppError("not_found");
  const counts = await q.query<{ outcome: string; n: number }>("SELECT outcome, count(*)::int AS n FROM source_row WHERE batch_id = $1 GROUP BY outcome", [batchId]);
  const n = (o: string) => counts.find((c) => c.outcome === o)?.n ?? 0;
  const candidates = await q.query<{ row_no: number; name: string; id: string; existing: string; lifecycle: string }>(
    `SELECT r.row_no, r.raw->>'name' AS name, o.id, o.name AS existing, o.lifecycle FROM source_row r JOIN entity_link l ON l.source_row_id = r.id JOIN organization o ON o.id = l.object_id
     WHERE r.batch_id = $1 AND r.outcome = 'matched' ORDER BY r.row_no LIMIT 200`, [batchId]);
  const quarantined = await q.query<{ row_no: number; outcome_reason: string }>("SELECT row_no, outcome_reason FROM source_row WHERE batch_id = $1 AND outcome = 'quarantined' ORDER BY row_no LIMIT 200", [batchId]);
  return {
    batchId, source: batch.source, versionLabel: batch.version_label,
    rows: { total: counts.reduce((s, c) => s + c.n, 0), created: n("linked"), matched: n("matched"), duplicate: n("duplicate"), quarantined: n("quarantined") },
    candidates: candidates.map((c) => ({ rowNo: c.row_no, name: c.name, existing: { id: c.id, name: c.existing, lifecycle: c.lifecycle } })),
    quarantined: quarantined.map((r) => ({ rowNo: r.row_no, reason: r.outcome_reason })),
  };
}

// ---------------------------------------------------------------------------------------------
// Merge and revert
// ---------------------------------------------------------------------------------------------

export type MergeImpact = {
  survivor: { id: string; name: string; lifecycle: string }; merged: { id: string; name: string; lifecycle: string };
  brands: { id: string; name: string; conflict: boolean }[]; formats: number; briefs: number; sourceKeys: number;
  /** Reasons the merge cannot go ahead. Empty when it can. */
  blockers: string[];
};

async function impactOf(q: Db, survivorId: string, mergedId: string, lock = false): Promise<MergeImpact> {
  if (survivorId === mergedId) throw new AppError("merge_invalid", { detail: "same_record" });
  const orgs = await q.query<{ id: string; name: string; kind: string; lifecycle: string; members: number; open: number }>(
    `SELECT o.id, o.name, o.kind, o.lifecycle,
        (SELECT count(*)::int FROM membership m WHERE m.organization_id = o.id AND m.ends_at IS NULL) AS members,
        (SELECT count(*)::int FROM claim c WHERE c.organization_id = o.id AND c.status = 'submitted') AS open
     FROM organization o WHERE o.id = ANY($1::uuid[]) ORDER BY o.id ${lock ? "FOR UPDATE" : ""}`, [[survivorId, mergedId]]);
  const s = orgs.find((o) => o.id === survivorId);
  const m = orgs.find((o) => o.id === mergedId);
  if (!s || !m || s.kind === "pertamina_nfr" || m.kind === "pertamina_nfr") throw new AppError("not_found");
  const blockers: string[] = [];
  if (s.kind !== m.kind) blockers.push("different_kind");
  if (s.lifecycle === "merged" || m.lifecycle === "merged") blockers.push("already_merged");
  // Accounts, the official PIC and mandates belong to people. A merge never moves them.
  if (m.members > 0) blockers.push("has_members");
  if (m.open > 0) blockers.push("has_pending_claims");
  const brands = await q.query<{ id: string; name: string; conflict: boolean }>(
    `SELECT b.id, b.name, EXISTS (SELECT 1 FROM brand x WHERE x.organization_id = $1 AND x.status = 'active' AND x.name_key = b.name_key) AS conflict
     FROM brand b WHERE b.organization_id = $2 AND b.status = 'active' ORDER BY b.name`, [survivorId, mergedId]);
  const [c] = await q.query<{ formats: number; briefs: number; keys: number }>(
    `SELECT (SELECT count(*)::int FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE b.organization_id = $1 AND f.status = 'active') AS formats,
            (SELECT count(*)::int FROM brief r JOIN business_format f ON f.id = r.format_id JOIN brand b ON b.id = f.brand_id WHERE b.organization_id = $1) AS briefs,
            (SELECT count(*)::int FROM identity_crosswalk x WHERE x.object_type = 'partner' AND x.object_id = $1) AS keys`, [mergedId]);
  return { survivor: { id: s.id, name: s.name, lifecycle: s.lifecycle }, merged: { id: m.id, name: m.name, lifecycle: m.lifecycle }, brands, formats: c.formats, briefs: c.briefs, sourceKeys: c.keys, blockers };
}

/** What a merge would move. Shown to the Officer before the decision. */
export async function previewMerge(actor: SessionActor, survivorId: unknown, mergedId: unknown, ctx: RequestContext = {}): Promise<MergeImpact> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "organization" });
  return impactOf(db, parse(uuid, survivorId), parse(uuid, mergedId));
}

const mergeSchema = z.object({ survivorId: uuid, mergedId: uuid, reason: reasonText });

/**
 * Merges `mergedId` into `survivorId`. Brands and source keys move to the survivor and are listed
 * in `entity_merge.moved`. A brand whose name the survivor already uses stays where it is and is
 * listed as kept, so nothing is overwritten. The merged record stays, marked `merged`.
 */
export async function mergePartners(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ mergeId: string }> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "organization" });
  const v = parse(mergeSchema, input);
  return transaction(async (tx) => {
    const impact = await impactOf(tx, v.survivorId, v.mergedId, true);
    if (impact.blockers.length > 0) throw new AppError("merge_invalid", { detail: impact.blockers.join(",") });
    const movable = impact.brands.filter((b) => !b.conflict).map((b) => b.id);
    await tx.query("UPDATE brand SET organization_id = $1, updated_at = now(), row_version = row_version + 1 WHERE id = ANY($2::uuid[])", [v.survivorId, movable]);
    const keys = await tx.query<{ source: string; external_key: string }>(
      "UPDATE identity_crosswalk SET object_id = $1 WHERE object_type = 'partner' AND object_id = $2 RETURNING source, external_key", [v.survivorId, v.mergedId]);
    const moved = { brands: movable, brandsKept: impact.brands.filter((b) => b.conflict).map((b) => b.id), sourceKeys: keys.map((k) => ({ source: k.source, externalKey: k.external_key })), previousLifecycle: impact.merged.lifecycle };
    await tx.query("UPDATE organization SET lifecycle = 'merged', merged_into = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [v.mergedId, v.survivorId]);
    const [m] = await tx.query<{ id: string }>(
      "INSERT INTO entity_merge (object_type, survivor_id, merged_id, moved, reason, merged_by) VALUES ('organization', $1, $2, $3, $4, $5) RETURNING id",
      [v.survivorId, v.mergedId, JSON.stringify(moved), v.reason, actor.accountId]);
    await recordChanges(tx, [
      { objectType: "organization", objectId: v.mergedId, field: "lifecycle", oldValue: impact.merged.lifecycle, newValue: "merged", kind: "merge", actor: who(actor), reason: v.reason, requestId: ctx.requestId },
      ...movable.map((id) => ({ objectType: "brand", objectId: id, field: "organization_id", oldValue: v.mergedId, newValue: v.survivorId, kind: "merge" as const, actor: who(actor), reason: v.reason, requestId: ctx.requestId })),
    ]);
    await recordAudit(tx, { action: "partner.merge", objectType: "organization", objectId: v.survivorId, actor: who(actor), organizationId: v.survivorId, outcome: "success", reason: v.reason, requestId: ctx.requestId,
      metadata: { mergeId: m.id, mergedId: v.mergedId, brands: movable.length, brandsKept: moved.brandsKept.length, sourceKeys: keys.length } });
    return { mergeId: m.id };
  });
}

export type RevertImpact = { mergeId: string; survivor: { id: string; name: string }; merged: { id: string; name: string }; brandsReturning: { id: string; name: string; changedSince: boolean }[]; sourceKeysReturning: number; blockers: string[] };

async function revertImpactOf(q: Db, mergeId: string, lock = false): Promise<RevertImpact & { moved: { brands: string[]; sourceKeys: { source: string; externalKey: string }[]; previousLifecycle: string }; mergedAt: Date }> {
  const [m] = await q.query<Raw>(
    `SELECT m.*, s.name AS survivor_name, s.lifecycle AS survivor_lifecycle, g.name AS merged_name FROM entity_merge m
     JOIN organization s ON s.id = m.survivor_id JOIN organization g ON g.id = m.merged_id WHERE m.id = $1 AND m.object_type = 'organization' ${lock ? "FOR UPDATE OF m" : ""}`, [mergeId]);
  if (!m) throw new AppError("not_found");
  const moved = m.moved as { brands?: string[]; sourceKeys?: { source: string; externalKey: string }[]; previousLifecycle?: string };
  const blockers: string[] = [];
  if (m.status !== "merged") blockers.push("already_reverted");
  // The survivor was itself merged later: undo that merge first, so relations return in order.
  if (m.survivor_lifecycle === "merged") blockers.push("survivor_merged");
  const brands = await q.query<{ id: string; name: string; organization_id: string; changed: boolean; clash: boolean }>(
    `SELECT b.id, b.name, b.organization_id, (b.updated_at > $3::timestamptz + interval '1 second') AS changed,
        EXISTS (SELECT 1 FROM brand x WHERE x.organization_id = $2 AND x.status = 'active' AND x.name_key = b.name_key AND x.id <> b.id) AND b.status = 'active' AS clash
     FROM brand b WHERE b.id = ANY($1::uuid[]) ORDER BY b.name`, [moved.brands ?? [], m.merged_id, m.merged_at]);
  if (brands.some((b) => b.clash)) blockers.push("brand_name_taken");
  return {
    mergeId, survivor: { id: m.survivor_id as string, name: m.survivor_name as string }, merged: { id: m.merged_id as string, name: m.merged_name as string },
    brandsReturning: brands.filter((b) => b.organization_id === m.survivor_id).map((b) => ({ id: b.id, name: b.name, changedSince: b.changed })),
    sourceKeysReturning: (moved.sourceKeys ?? []).length, blockers,
    moved: { brands: moved.brands ?? [], sourceKeys: moved.sourceKeys ?? [], previousLifecycle: moved.previousLifecycle ?? "prospect" }, mergedAt: m.merged_at as Date,
  };
}

/** What undoing a merge would return to the merged record. The reviewer reads this before deciding. */
export async function previewRevert(actor: SessionActor, mergeId: unknown, ctx: RequestContext = {}): Promise<RevertImpact> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "entity_merge" });
  const { moved: _moved, mergedAt: _at, ...impact } = await revertImpactOf(db, parse(uuid, mergeId));
  return impact;
}

const revertSchema = z.object({ reason: reasonText, impactReviewed: z.coerce.boolean().refine((x) => x === true, "validation.impact_reviewed") });

/**
 * Undoes a merge: exactly the brands and source keys the merge moved go back, the merged record
 * gets its earlier lifecycle. Whatever was created on the survivor afterwards stays with the survivor.
 */
export async function revertMerge(actor: SessionActor, mergeId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "partner.manage", {}, ctx, { type: "entity_merge" });
  const id = parse(uuid, mergeId);
  const v = parse(revertSchema, input);
  await transaction(async (tx) => {
    const impact = await revertImpactOf(tx, id, true);
    if (impact.blockers.includes("already_reverted") || impact.blockers.includes("survivor_merged")) throw new AppError("merge_state", { detail: impact.blockers.join(",") });
    if (impact.blockers.length > 0) throw new AppError("merge_invalid", { detail: impact.blockers.join(",") });
    const back = impact.brandsReturning.map((b) => b.id);
    await tx.query("UPDATE brand SET organization_id = $1, updated_at = now(), row_version = row_version + 1 WHERE id = ANY($2::uuid[]) AND organization_id = $3", [impact.merged.id, back, impact.survivor.id]);
    for (const k of impact.moved.sourceKeys) {
      await tx.query("UPDATE identity_crosswalk SET object_id = $1 WHERE source = $2 AND object_type = 'partner' AND external_key = $3 AND object_id = $4", [impact.merged.id, k.source, k.externalKey, impact.survivor.id]);
    }
    await tx.query("UPDATE organization SET lifecycle = $2, merged_into = NULL, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [impact.merged.id, impact.moved.previousLifecycle]);
    await tx.query("UPDATE entity_merge SET status = 'reverted', reverted_by = $2, reverted_at = now(), revert_reason = $3 WHERE id = $1", [id, actor.accountId, v.reason]);
    await recordChanges(tx, [
      { objectType: "organization", objectId: impact.merged.id, field: "lifecycle", oldValue: "merged", newValue: impact.moved.previousLifecycle, kind: "revert", actor: who(actor), reason: v.reason, requestId: ctx.requestId },
      ...back.map((b) => ({ objectType: "brand", objectId: b, field: "organization_id", oldValue: impact.survivor.id, newValue: impact.merged.id, kind: "revert" as const, actor: who(actor), reason: v.reason, requestId: ctx.requestId })),
    ]);
    await recordAudit(tx, { action: "partner.merge_revert", objectType: "organization", objectId: impact.merged.id, actor: who(actor), organizationId: impact.merged.id, outcome: "success", reason: v.reason, requestId: ctx.requestId,
      metadata: { mergeId: id, survivorId: impact.survivor.id, brands: back.length, sourceKeys: impact.moved.sourceKeys.length } });
  });
}
