/**
 * Data quality issues: the reconciliation workspace (DGV-04, DGV-05).
 *
 * An issue is opened by the import pipeline, by a rule of the system, or by a person. Only an NFR
 * Officer closes one, always with a decision and a reason. Closing never deletes anything: a unit
 * found to be a duplicate is retired, and both the raw rows and the history stay.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, reason as reasonText, uuid, z } from "../../../shared/validation.ts";
import { authorize, authorizeStation, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { ISSUE_DEFAULTS, ISSUE_KINDS, type IssueBlock, type IssueKind, type IssueRisk, type IssueStatus, RESOLUTIONS, type Resolution } from "../domain/issues.ts";
import { syncHolds } from "./pipeline.ts";
import { recordChanges, recordEvidence } from "./records.ts";

export type IssueView = {
  id: string; kind: IssueKind; risk: IssueRisk; status: IssueStatus; objectType: string; objectId: string | null;
  station: { id: string; number: string; name: string } | null; summary: Record<string, unknown>; blocks: IssueBlock[];
  source: string | null; subjects: number; createdAt: Date; resolution: string | null; resolutionReason: string | null;
  resolvedAt: Date | null; resolvedBy: string | null; version: number;
};

const SELECT = `SELECT i.id, i.kind, i.risk, i.status, i.object_type, i.object_id, i.summary, i.blocks, i.created_at, i.resolution, i.resolution_reason, i.resolved_at,
    i.row_version, s.id AS station_id, s.number AS station_number, s.name AS station_name, b.source || ' ' || b.version_label AS source, a.name AS resolved_by,
    (SELECT count(*)::int FROM data_issue_subject x WHERE x.issue_id = i.id) AS subjects
  FROM data_issue i LEFT JOIN station s ON s.id = i.station_id LEFT JOIN source_batch b ON b.id = i.source_batch_id LEFT JOIN account a ON a.id = i.resolved_by`;

type Raw = Record<string, unknown>;
const toView = (r: Raw): IssueView => ({
  id: r.id as string, kind: r.kind as IssueKind, risk: r.risk as IssueRisk, status: r.status as IssueStatus, objectType: r.object_type as string, objectId: (r.object_id as string) ?? null,
  station: r.station_id ? { id: r.station_id as string, number: r.station_number as string, name: r.station_name as string } : null,
  summary: (r.summary as Record<string, unknown>) ?? {}, blocks: (r.blocks as IssueBlock[]) ?? [], source: (r.source as string) ?? null, subjects: r.subjects as number,
  createdAt: r.created_at as Date, resolution: (r.resolution as string) ?? null, resolutionReason: (r.resolution_reason as string) ?? null,
  resolvedAt: (r.resolved_at as Date) ?? null, resolvedBy: (r.resolved_by as string) ?? null, version: r.row_version as number,
});

const filterSchema = z.object({
  status: z.enum(["open", "resolved", "dismissed", "all"]).default("open"),
  kind: z.enum(ISSUE_KINDS).optional(),
  risk: z.enum(["high", "medium", "low"]).optional(),
  stationId: uuid.optional(),
  search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type IssueFilter = z.input<typeof filterSchema>;
export type IssuePage = { items: IssueView[]; total: number; page: number; pageSize: number };

/** NFR sees every issue. A dealer sees the issues of a station it holds a mandate for, and must name that station. */
export async function listIssues(actor: SessionActor, filter: IssueFilter = {}, ctx: RequestContext = {}): Promise<IssuePage> {
  const f = parse(filterSchema, filter);
  if (actor.role === "dealer") {
    if (!f.stationId) throw new AppError("forbidden", { detail: "station_required" });
    await authorizeStation(db, actor, "issue.read", f.stationId, ctx);
  } else await authorize(db, actor, "issue.read", {}, ctx, { type: "data_issue" });
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replace("?", `$${params.length}`)); };
  if (f.status !== "all") add("i.status = ?", f.status);
  if (f.kind) add("i.kind = ?", f.kind);
  if (f.risk) add("i.risk = ?", f.risk);
  if (f.stationId) add("(i.station_id = ? OR EXISTS (SELECT 1 FROM data_issue_subject x WHERE x.issue_id = i.id AND x.object_type = 'station' AND x.object_id = $" + (params.length + 1) + "))", f.stationId);
  if (f.search) add("(s.number ILIKE '%' || ? || '%' OR s.name ILIKE '%' || $" + (params.length + 1) + " || '%' OR i.summary::text ILIKE '%' || $" + (params.length + 1) + " || '%')", f.search.replace(/[%_]/g, ""));
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM data_issue i LEFT JOIN station s ON s.id = i.station_id ${clause}`, params))[0].n);
  const rows = await db.query<Raw>(
    `${SELECT} ${clause} ORDER BY (i.status = 'open') DESC, CASE i.risk WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, i.created_at, i.id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, f.pageSize, (f.page - 1) * f.pageSize]);
  return { items: rows.map(toView), total, page: f.page, pageSize: f.pageSize };
}

export type IssueSubject = {
  objectType: string; objectId: string; label: string; detail: Record<string, unknown>;
  /** The raw rows this object came from: source, version, row number and the raw values. */
  sources: { source: string; version: string; rowNo: number; outcome: string; raw: unknown }[];
};
export type IssueDetail = IssueView & { subjectList: IssueSubject[] };

async function loadIssue(q: Db, id: string): Promise<IssueView | null> {
  const [row] = await q.query<Raw>(`${SELECT} WHERE i.id = $1`, [id]);
  return row ? toView(row) : null;
}

async function authorizeIssue(actor: SessionActor, issue: IssueView, action: "issue.read" | "issue.resolve", ctx: RequestContext): Promise<void> {
  if (actor.role === "dealer" && action === "issue.read" && issue.station) await authorizeStation(db, actor, action, issue.station.id, ctx);
  else await authorize(db, actor, action, {}, ctx, { type: "data_issue", id: issue.id });
}

export async function getIssue(actor: SessionActor, issueId: unknown, ctx: RequestContext = {}): Promise<IssueDetail> {
  const issue = await loadIssue(db, parse(uuid, issueId));
  if (!issue) throw new AppError("not_found");
  await authorizeIssue(actor, issue, "issue.read", ctx);
  const subjects = await db.query<{ object_type: string; object_id: string }>("SELECT object_type, object_id FROM data_issue_subject WHERE issue_id = $1 ORDER BY object_type, object_id", [issue.id]);
  const unitIds = subjects.filter((s) => s.object_type === "unit").map((s) => s.object_id);
  const stationIds = subjects.filter((s) => s.object_type === "station").map((s) => s.object_id);
  const units = new Map((await db.query<Raw>(
    `SELECT u.id, u.space_code, u.label, u.size_m2::float8 AS size_m2, u.occupancy_state, u.occupant_label, u.availability, u.lifecycle, u.origin, u.verification,
            t.amount::float8 AS tariff_amount, t.period AS tariff_period
     FROM unit u LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL WHERE u.id = ANY($1::uuid[])`, [unitIds])).map((r) => [r.id as string, r]));
  const stations = new Map((await db.query<Raw>("SELECT id, number, name, address, city, latitude, longitude, coordinate_state, network_status FROM station WHERE id = ANY($1::uuid[])", [stationIds])).map((r) => [r.id as string, r]));
  const sources = new Map<string, IssueSubject["sources"]>();
  for (const r of await db.query<{ object_id: string; source: string; version_label: string; row_no: number; outcome: string; raw: unknown }>(
    `SELECT l.object_id, b.source, b.version_label, r.row_no, r.outcome, r.raw FROM entity_link l JOIN source_row r ON r.id = l.source_row_id JOIN source_batch b ON b.id = r.batch_id
     WHERE l.object_id = ANY($1::uuid[]) AND r.object_type IN ('station', 'unit') ORDER BY b.created_at, r.row_no`, [[...unitIds, ...stationIds]])) {
    const list = sources.get(r.object_id) ?? [];
    list.push({ source: r.source, version: r.version_label, rowNo: r.row_no, outcome: r.outcome, raw: r.raw });
    sources.set(r.object_id, list);
  }
  const subjectList: IssueSubject[] = subjects.map((s) => {
    const detail = (s.object_type === "unit" ? units.get(s.object_id) : stations.get(s.object_id)) ?? {};
    const label = s.object_type === "unit" ? String(detail.space_code ?? s.object_id) : `SPBU ${String(detail.number ?? "")} · ${String(detail.name ?? "")}`;
    return { objectType: s.object_type, objectId: s.object_id, label, detail, sources: sources.get(s.object_id) ?? [] };
  });
  return { ...issue, subjectList };
}

const resolveSchema = z.object({
  resolution: z.enum(RESOLUTIONS, { error: "validation.required" }),
  reason: reasonText,
  /** For a duplicate: the units that are the same physical space as another one and leave the catalogue. */
  retireUnitIds: z.array(uuid).max(50).default([]),
});

/** Decisions that make sense per kind. Anything else is refused. */
export const ALLOWED_RESOLUTIONS: Record<IssueKind, readonly Resolution[]> = {
  duplicate_code: ["kept_separate", "retired", "corrected"],
  duplicate_station_number: ["kept_separate", "corrected"],
  shared_coordinates: ["accepted_as_is", "corrected"],
  coordinate_missing: ["corrected", "accepted_as_is"],
  coordinate_suspect: ["corrected", "accepted_as_is"],
  extreme_value: ["corrected", "accepted_as_is"],
  source_only: ["accepted_as_is", "retired", "corrected"],
  value_conflict: ["corrected", "accepted_as_is"],
  material_change_review: ["corrected", "dismissed"],
  occupancy_after_expiry: ["corrected", "accepted_as_is"],
  possible_duplicate_partner: ["merged", "kept_separate"],
  merge_review: ["merged", "kept_separate"],
  manual: ["corrected", "accepted_as_is", "dismissed"],
};

/**
 * Closes an issue. Officer only. The decision, the reason and the acting account are kept on the
 * issue and in the audit trail; holds that depended on the issue are lifted in the same transaction.
 */
export async function resolveIssue(actor: SessionActor, issueId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: IssueStatus; retired: number }> {
  const id = parse(uuid, issueId);
  const data = parse(resolveSchema, input);
  await authorize(db, actor, "issue.resolve", {}, ctx, { type: "data_issue", id });
  return transaction(async (tx) => {
    const [issue] = await tx.query<{ id: string; kind: IssueKind; status: IssueStatus; row_version: number; station_id: string | null }>("SELECT id, kind, status, row_version, station_id FROM data_issue WHERE id = $1 FOR UPDATE", [id]);
    if (!issue) throw new AppError("not_found");
    if (expectedVersion !== undefined && expectedVersion !== issue.row_version) throw new AppError("version_mismatch");
    if (issue.status !== "open") throw new AppError("issue_closed");
    if (!ALLOWED_RESOLUTIONS[issue.kind].includes(data.resolution)) throw new AppError("invalid_input", { fieldErrors: { resolution: "validation.resolution" } });
    const who = { accountId: actor.accountId, role: actor.role };
    let retired = 0;
    const subjectUnits = (await tx.query<{ object_id: string }>("SELECT object_id FROM data_issue_subject WHERE issue_id = $1 AND object_type = 'unit'", [id])).map((r) => r.object_id);

    if (data.resolution === "retired") {
      if (data.retireUnitIds.length === 0 || data.retireUnitIds.some((u) => !subjectUnits.includes(u))) throw new AppError("invalid_input", { fieldErrors: { retireUnitIds: "validation.retire_units" } });
      // A duplicate group keeps at least one unit: the space itself does not disappear.
      if (issue.kind === "duplicate_code" && data.retireUnitIds.length >= subjectUnits.length) throw new AppError("invalid_input", { fieldErrors: { retireUnitIds: "validation.retire_units" } });
      const [busy] = await tx.query("SELECT 1 FROM allocation WHERE active AND unit_id = ANY($1::uuid[]) LIMIT 1", [data.retireUnitIds]);
      if (busy) throw new AppError("unit_committed");
      const rows = await tx.query<{ id: string }>("UPDATE unit SET lifecycle = 'retired', availability = 'not_offered', updated_at = now(), row_version = row_version + 1 WHERE id = ANY($1::uuid[]) AND lifecycle = 'active' RETURNING id", [data.retireUnitIds]);
      retired = rows.length;
      await recordChanges(tx, rows.map((r) => ({ objectType: "unit", objectId: r.id, field: "lifecycle", oldValue: "active", newValue: "retired", kind: "correction" as const, actor: who, reason: data.reason, requestId: ctx.requestId })));
    }
    if (data.resolution === "corrected" && issue.kind === "duplicate_code") {
      // "Corrected" is accepted only when the codes really differ now.
      const [still] = await tx.query("SELECT 1 FROM unit WHERE id = ANY($1::uuid[]) AND lifecycle = 'active' GROUP BY station_id, space_code HAVING count(*) > 1 LIMIT 1", [subjectUnits]);
      if (still) throw new AppError("issue_not_corrected");
    }
    if (data.resolution === "corrected" && (issue.kind === "coordinate_missing" || issue.kind === "coordinate_suspect") && issue.station_id) {
      const [st] = await tx.query<{ coordinate_state: string }>("SELECT coordinate_state FROM station WHERE id = $1", [issue.station_id]);
      if (st?.coordinate_state !== "ok") throw new AppError("issue_not_corrected");
    }
    if (issue.kind === "material_change_review" && data.resolution === "corrected") await applyProposedSize(tx, id, who, data.reason, ctx);
    const status: IssueStatus = data.resolution === "dismissed" ? "dismissed" : "resolved";
    await tx.query(
      "UPDATE data_issue SET status = $2, resolution = $3, resolution_reason = $4, resolved_by = $5, resolved_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1",
      [id, status, data.resolution, data.reason, actor.accountId]);
    await syncHolds(tx);
    await recordAudit(tx, { action: "issue.resolve", objectType: "data_issue", objectId: id, actor: who, reason: data.reason, metadata: { kind: issue.kind, resolution: data.resolution, retired }, requestId: ctx.requestId });
    return { state: status, retired };
  });
}

/**
 * A size correction that waited for review because the unit was committed (BR-018) takes effect
 * when the Officer accepts it. Until then the old figure stayed in force; "dismissed" keeps it.
 */
async function applyProposedSize(tx: Db, issueId: string, who: { accountId: string; role: string }, reason: string, ctx: RequestContext): Promise<void> {
  const [issue] = await tx.query<{ object_id: string; summary: { field?: string; proposed?: unknown } }>("SELECT object_id, summary FROM data_issue WHERE id = $1", [issueId]);
  const proposed = Number(issue?.summary?.proposed);
  if (!issue || issue.summary.field !== "size_m2" || !Number.isFinite(proposed) || proposed <= 0) throw new AppError("issue_not_corrected");
  const [unit] = await tx.query<{ size_m2: string | null }>("SELECT size_m2 FROM unit WHERE id = $1 FOR UPDATE", [issue.object_id]);
  if (!unit) throw new AppError("not_found");
  await tx.query("UPDATE unit SET size_m2 = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [issue.object_id, proposed]);
  // The unit's own single cell follows; a designed cell map is not touched here.
  await tx.query(
    `UPDATE cell c SET size_m2 = $2 WHERE c.id = (SELECT uc.cell_id FROM unit_cell uc WHERE uc.unit_id = $1 AND uc.valid_to IS NULL LIMIT 1)
       AND (SELECT count(*) FROM unit_cell uc WHERE uc.unit_id = $1 AND uc.valid_to IS NULL) = 1
       AND (SELECT count(*) FROM unit_cell o WHERE o.cell_id = c.id AND o.valid_to IS NULL) = 1
       AND (SELECT count(*) FROM cell s WHERE s.area_id = c.area_id) = 1`, [issue.object_id, proposed]);
  await recordChanges(tx, [{ objectType: "unit", objectId: issue.object_id, field: "size_m2", oldValue: unit.size_m2 === null ? null : Number(unit.size_m2), newValue: proposed, kind: "correction", actor: who, reason, requestId: ctx.requestId }]);
  await recordEvidence(tx, { objectType: "unit", objectId: issue.object_id, field: "size_m2", value: proposed, valueKind: "reported", verification: "verified", sourceKind: "nfr", sourceLabel: "NFR review", note: reason, actor: who, issueId, reference: { reason } });
}

const manualSchema = z.object({
  stationId: uuid,
  unitId: uuid.optional(),
  note: z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(1000, "validation.note"),
});

/** A person reports a data problem on a station or one of its units. Officer, or the dealer holding the mandate. */
export async function reportIssue(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ issueId: string }> {
  const data = parse(manualSchema, input);
  await authorizeStation(db, actor, "unit.manage", data.stationId, ctx);
  return transaction(async (tx) => {
    if (data.unitId) {
      const [unit] = await tx.query("SELECT 1 FROM unit WHERE id = $1 AND station_id = $2", [data.unitId, data.stationId]);
      if (!unit) throw new AppError("not_found");
    }
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, summary, blocks, opened_by)
       VALUES ('manual', $1, $2, $3, $4, $5, '{}', $6) RETURNING id`,
      [ISSUE_DEFAULTS.manual.risk, data.unitId ? "unit" : "station", data.unitId ?? data.stationId, data.stationId, JSON.stringify({ note: data.note, reportedBy: actor.role }), actor.accountId]);
    await tx.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, $2, $3)", [row.id, data.unitId ? "unit" : "station", data.unitId ?? data.stationId]);
    await recordAudit(tx, { action: "issue.report", objectType: "data_issue", objectId: row.id, actor: { accountId: actor.accountId, role: actor.role }, requestId: ctx.requestId });
    return { issueId: row.id };
  });
}

export type QualitySummary = {
  issues: { kind: IssueKind; risk: IssueRisk; open: number; closed: number }[];
  stations: { total: number; verified: number; withoutCoordinates: number; networkUnconfirmed: number };
  units: { total: number; active: number; verified: number; onHold: number; withoutTariff: number; withoutSize: number; withoutElectricity: number; availabilityUnverified: number };
  batches: { id: string; source: string; version: string; role: string; status: string; rows: number; processedAt: Date | null; isSynthetic: boolean }[];
};

/** Counts for the governance overview. Each figure is a count of records, never a score. */
export async function getQualitySummary(actor: SessionActor, ctx: RequestContext = {}): Promise<QualitySummary> {
  await authorize(db, actor, "import.read", {}, ctx, { type: "quality_summary" });
  const issues = (await db.query<{ kind: IssueKind; risk: IssueRisk; open: number; closed: number }>(
    `SELECT kind, min(risk) AS risk, count(*) FILTER (WHERE status = 'open')::int AS open, count(*) FILTER (WHERE status <> 'open')::int AS closed
     FROM data_issue GROUP BY kind ORDER BY count(*) FILTER (WHERE status = 'open') DESC, kind`));
  const [stations] = await db.query<QualitySummary["stations"]>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE verification = 'verified')::int AS verified,
            count(*) FILTER (WHERE coordinate_state <> 'ok')::int AS "withoutCoordinates", count(*) FILTER (WHERE network_status = 'unconfirmed')::int AS "networkUnconfirmed" FROM station`);
  const [units] = await db.query<QualitySummary["units"]>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE lifecycle = 'active')::int AS active, count(*) FILTER (WHERE verification = 'verified')::int AS verified,
            count(*) FILTER (WHERE reconciliation_hold)::int AS "onHold",
            count(*) FILTER (WHERE lifecycle = 'active' AND NOT EXISTS (SELECT 1 FROM tariff t WHERE t.unit_id = unit.id AND t.effective_to IS NULL))::int AS "withoutTariff",
            count(*) FILTER (WHERE lifecycle = 'active' AND size_m2 IS NULL)::int AS "withoutSize",
            count(*) FILTER (WHERE lifecycle = 'active' AND electricity_w IS NULL)::int AS "withoutElectricity",
            count(*) FILTER (WHERE lifecycle = 'active' AND NOT availability_verified)::int AS "availabilityUnverified" FROM unit`);
  const batches = (await db.query<Raw>(
    `SELECT b.id, b.source, b.version_label, b.role, b.status, b.processed_at, b.is_synthetic, (SELECT count(*)::int FROM source_row r WHERE r.batch_id = b.id) AS rows
     FROM source_batch b ORDER BY b.created_at DESC LIMIT 50`)).map((r) => ({ id: r.id as string, source: r.source as string, version: r.version_label as string, role: r.role as string, status: r.status as string, rows: r.rows as number, processedAt: (r.processed_at as Date) ?? null, isSynthetic: r.is_synthetic as boolean }));
  return { issues, stations, units, batches };
}

export type BatchDetail = { id: string; source: string; version: string; role: string; status: string; manifest: Record<string, unknown>; report: Record<string, unknown> | null; createdAt: Date; processedAt: Date | null; rollbackReason: string | null };
export type TraceRow = { id: string; objectType: string; rowNo: number; externalKey: string | null; outcome: string; reason: string | null; notes: string[]; raw: unknown; linkedTo: { objectType: string; objectId: string; effect: string } | null };

export async function getBatch(actor: SessionActor, batchId: unknown, ctx: RequestContext = {}): Promise<BatchDetail> {
  await authorize(db, actor, "import.read", {}, ctx, { type: "source_batch" });
  const [r] = await db.query<Raw>("SELECT id, source, version_label, role, status, manifest, report, created_at, processed_at, rollback_reason FROM source_batch WHERE id = $1", [parse(uuid, batchId)]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, source: r.source as string, version: r.version_label as string, role: r.role as string, status: r.status as string, manifest: r.manifest as Record<string, unknown>, report: (r.report as Record<string, unknown>) ?? null, createdAt: r.created_at as Date, processedAt: (r.processed_at as Date) ?? null, rollbackReason: (r.rollback_reason as string) ?? null };
}

const traceSchema = z.object({
  outcome: z.enum(["linked", "duplicate", "quarantined", "matched", "unmatched", "pending", "noted"]).default("quarantined"),
  objectType: z.enum(["station", "unit", "surrounding", "city", "brand_logo", "partner"]).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** Rows of a batch by outcome, each with its raw content and what it was linked to. "noted" lists rows a standardisation rule touched. */
export async function traceBatchRows(actor: SessionActor, batchId: unknown, filter: z.input<typeof traceSchema> = {}, ctx: RequestContext = {}): Promise<{ items: TraceRow[]; total: number; page: number; pageSize: number }> {
  await authorize(db, actor, "import.read", {}, ctx, { type: "source_batch" });
  const id = parse(uuid, batchId);
  const f = parse(traceSchema, filter);
  const where = ["r.batch_id = $1", f.outcome === "noted" ? "r.notes <> '[]'::jsonb" : "r.outcome = $2"];
  const params: unknown[] = f.outcome === "noted" ? [id] : [id, f.outcome];
  if (f.objectType) { params.push(f.objectType); where.push(`r.object_type = $${params.length}`); }
  const total = Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM source_row r WHERE ${where.join(" AND ")}`, params))[0].n);
  const rows = await db.query<Raw>(
    `SELECT r.id, r.object_type, r.row_no, r.external_key, r.outcome, r.outcome_reason, r.notes, r.raw, l.object_type AS link_type, l.object_id AS link_id, l.effect
     FROM source_row r LEFT JOIN entity_link l ON l.source_row_id = r.id WHERE ${where.join(" AND ")} ORDER BY r.object_type, r.row_no LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, f.pageSize, (f.page - 1) * f.pageSize]);
  return {
    total, page: f.page, pageSize: f.pageSize,
    items: rows.map((r) => ({ id: r.id as string, objectType: r.object_type as string, rowNo: r.row_no as number, externalKey: (r.external_key as string) ?? null, outcome: r.outcome as string, reason: (r.outcome_reason as string) ?? null, notes: (r.notes as string[]) ?? [], raw: r.raw, linkedTo: r.link_id ? { objectType: r.link_type as string, objectId: r.link_id as string, effect: r.effect as string } : null })),
  };
}
