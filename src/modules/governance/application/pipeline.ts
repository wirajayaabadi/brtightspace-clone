/**
 * Non-destructive import pipeline.
 *
 *   manifest → raw staging → standardisation → duplicate detection → identity crosswalk
 *   → quarantine → canonical data → issues → report
 *
 * Rules:
 *   - A raw row is stored once and never rewritten. Every row ends with exactly one outcome.
 *   - Identity comes from the source identifier through the crosswalk. A business code (station
 *     number, space code) never decides identity and never joins a contract to a unit.
 *   - The same source version is imported once; running it again changes nothing.
 *   - A value changed by a person is not overwritten by a later import: the difference becomes an issue.
 *   - Each stage runs in one transaction: a failure leaves no half-processed batch.
 */
import crypto from "node:crypto";
import { type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { recordAudit } from "../../../shared/audit.ts";
import { ISSUE_DEFAULTS, type IssueKind } from "../domain/issues.ts";
import { annualAmount, EXTREME_LIMITS, extremeFindings, standardizeStation, standardizeUnit, type StationValue, type UnitValue } from "../domain/standardize.ts";
import type { SourceBundle, StagedRow } from "./source-files.ts";

type Actor = { accountId: string; role: string } | null;
type Json = Record<string, unknown>;
type BatchRow = { id: string; source: string; version_label: string; role: "primary" | "reference" | "partner"; content_hash: string; status: string; manifest: Json; report: Json | null; is_synthetic: boolean };
type StagedSource = { id: string; row_no: number; external_key: string | null; parent_key: string | null; raw: unknown; raw_hash: string };
type Outcome = { id: string; outcome: string; reason: string | null; duplicate_of: string | null; notes: string[] };
type Link = { source_row_id: string; object_type: string; object_id: string; effect: string };

const CHUNK = 4000;
const chunks = <T,>(list: T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};
const count = async (q: Db, sql: string, params: unknown[] = []): Promise<number> => Number((await q.query<{ n: string | number }>(sql, params))[0]?.n ?? 0);

/* ------------------------------------------------------------------ stage */

export type StageResult = { batchId: string; staged: boolean; status: string; rows: number };

/**
 * Registers the source version and copies its rows to raw staging.
 * The same version with the same content is a no-op. The same version with different content is
 * refused: a corrected file must come in under a new version label.
 */
export async function stageBatch(bundle: SourceBundle, actor: Actor = null): Promise<StageResult> {
  return transaction(async (tx) => {
    const [existing] = await tx.query<BatchRow>("SELECT * FROM source_batch WHERE source = $1 AND version_label = $2 FOR UPDATE", [bundle.source, bundle.versionLabel]);
    if (existing) {
      if (existing.content_hash !== bundle.contentHash) throw new AppError("batch_changed", { detail: `${bundle.source} ${bundle.versionLabel}` });
      if (existing.status === "rolled_back") {
        // Same content brought in again after a rollback: the raw rows are still there, only the outcomes restart.
        await tx.query("DELETE FROM entity_link WHERE source_row_id IN (SELECT id FROM source_row WHERE batch_id = $1)", [existing.id]);
        await tx.query("UPDATE source_row SET outcome = 'pending', outcome_reason = NULL, duplicate_of = NULL, notes = '[]'::jsonb WHERE batch_id = $1", [existing.id]);
        await tx.query("UPDATE source_batch SET status = 'staged', report = NULL, processed_at = NULL WHERE id = $1", [existing.id]);
        return { batchId: existing.id, staged: true, status: "staged", rows: await count(tx, "SELECT count(*) AS n FROM source_row WHERE batch_id = $1", [existing.id]) };
      }
      return { batchId: existing.id, staged: false, status: existing.status, rows: await count(tx, "SELECT count(*) AS n FROM source_row WHERE batch_id = $1", [existing.id]) };
    }
    const [batch] = await tx.query<{ id: string }>(
      `INSERT INTO source_batch (source, version_label, role, content_hash, manifest, imported_by, is_synthetic)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [bundle.source, bundle.versionLabel, bundle.role, bundle.contentHash, JSON.stringify({ ...bundle.manifest, effectiveDate: bundle.effectiveDate }), actor?.accountId ?? null, bundle.isSynthetic],
    );
    const numbered = new Map<string, number>();
    const prepared = bundle.rows.map((r: StagedRow) => {
      const n = (numbered.get(r.objectType) ?? 0) + 1;
      numbered.set(r.objectType, n);
      return { object_type: r.objectType, row_no: n, external_key: r.externalKey, parent_key: r.parentKey, raw: r.raw ?? null };
    });
    for (const part of chunks(prepared)) {
      await tx.query(
        `INSERT INTO source_row (batch_id, object_type, row_no, external_key, parent_key, raw, raw_hash)
         SELECT $1, t.object_type, t.row_no, t.external_key, t.parent_key, coalesce(t.raw, 'null'::jsonb), encode(sha256(convert_to(coalesce(t.raw, 'null'::jsonb)::text, 'UTF8')), 'hex')
         FROM jsonb_to_recordset($2::jsonb) AS t(object_type text, row_no int, external_key text, parent_key text, raw jsonb)`,
        [batch.id, JSON.stringify(part)],
      );
    }
    await recordAudit(tx, { action: "import.stage", objectType: "source_batch", objectId: batch.id, actor, metadata: { source: bundle.source, version: bundle.versionLabel, rows: prepared.length } });
    return { batchId: batch.id, staged: true, status: "staged", rows: prepared.length };
  });
}

/* ------------------------------------------------------------- canonical */

type FieldType = "text" | "float8" | "numeric" | "boolean" | "text[]" | "uuid";
type Field = { column: string; type: FieldType };
const q = (column: string) => `"${column}"`;
const recordType = (f: Field) => `${q(f.column)} ${f.type === "text[]" ? "jsonb" : f.type}`;
const fromRecord = (f: Field) => (f.type === "text[]" ? `ARRAY(SELECT jsonb_array_elements_text(t.${q(f.column)}))` : `t.${q(f.column)}`);
const readBack = (f: Field) => (f.type === "numeric" ? `${q(f.column)}::float8 AS ${q(f.column)}` : q(f.column));

const STATION_FIELDS: Field[] = [
  { column: "number", type: "text" }, { column: "name", type: "text" }, { column: "city", type: "text" }, { column: "latitude", type: "float8" },
  { column: "longitude", type: "float8" }, { column: "address", type: "text" }, { column: "city_key", type: "text" }, { column: "facilities", type: "text[]" },
  { column: "has_tour_360", type: "boolean" }, { column: "photos", type: "text[]" }, { column: "coordinate_state", type: "text" }, { column: "ownership_inferred", type: "text" },
];
const UNIT_FIELDS: Field[] = [
  { column: "station_id", type: "uuid" }, { column: "space_code", type: "text" }, { column: "description", type: "text" }, { column: "size_m2", type: "numeric" },
  { column: "electricity_w", type: "numeric" }, { column: "height_m", type: "numeric" }, { column: "length_m", type: "numeric" }, { column: "width_m", type: "numeric" },
  { column: "floor", type: "text" }, { column: "position", type: "text" }, { column: "photos", type: "text[]" }, { column: "rent_period", type: "text" },
  { column: "occupancy_state", type: "text" }, { column: "occupant_label", type: "text" }, { column: "occupant_logo", type: "text" }, { column: "availability", type: "text" },
];

const stationRecord = (v: StationValue): Json => ({
  number: v.number, name: v.name, city: v.city, latitude: v.latitude, longitude: v.longitude, address: v.address, city_key: v.cityKey, facilities: v.facilities,
  has_tour_360: v.hasTour360, photos: v.photos, coordinate_state: v.coordinateState, ownership_inferred: v.ownershipInferred,
});
const unitRecord = (v: UnitValue, stationId: string): Json => ({
  station_id: stationId, space_code: v.code, description: v.description, size_m2: v.sizeM2, electricity_w: v.electricityW, height_m: v.heightM, length_m: v.lengthM,
  width_m: v.widthM, floor: v.floor, position: v.position, photos: v.photos, rent_period: v.rentPeriod, occupancy_state: v.occupancy,
  occupant_label: v.occupantLabel, occupant_logo: v.occupantLogo, availability: v.availability,
});

const same = (a: unknown, b: unknown): boolean => {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b);
  if (typeof a === "number" || typeof b === "number") return Math.abs(Number(a) - Number(b)) < 1e-9;
  return a === b;
};

type Existing = { id: string; rowId: string; record: Json };
type Conflict = { objectType: string; objectId: string; field: string; current: unknown; imported: unknown; rowId: string };

/**
 * Brings existing canonical objects in line with the new source values.
 * A field that a person has changed keeps its value; the imported value is returned as a conflict.
 */
async function applyToExisting(tx: Db, objectType: "station" | "unit", table: string, fields: Field[], existing: Existing[], batch: BatchRow, effectiveDate: string): Promise<{ effects: Map<string, "updated" | "unchanged">; conflicts: Conflict[] }> {
  const effects = new Map<string, "updated" | "unchanged">();
  const conflicts: Conflict[] = [];
  if (existing.length === 0) return { effects, conflicts };
  const ids = existing.map((e) => e.id);
  const current = new Map((await tx.query<Json & { id: string }>(`SELECT id, ${fields.map(readBack).join(", ")} FROM ${table} WHERE id = ANY($1::uuid[])`, [ids])).map((r) => [r.id, r]));
  const guarded = new Set((await tx.query<{ object_id: string; field: string }>(
    "SELECT DISTINCT object_id, field FROM change_history WHERE object_type = $1 AND object_id = ANY($2::uuid[]) AND change_kind IN ('update', 'correction')", [objectType, ids],
  )).map((r) => `${r.object_id}:${r.field}`));

  const updates: Json[] = [];
  const history: Json[] = [];
  for (const e of existing) {
    const now = current.get(e.id);
    if (!now) continue;
    const merged: Json = { id: e.id };
    let changed = false;
    for (const f of fields) {
      const next = e.record[f.column];
      if (same(now[f.column], next)) { merged[f.column] = now[f.column]; continue; }
      if (guarded.has(`${e.id}:${f.column}`)) {
        merged[f.column] = now[f.column];
        conflicts.push({ objectType, objectId: e.id, field: f.column, current: now[f.column], imported: next, rowId: e.rowId });
        continue;
      }
      merged[f.column] = next;
      changed = true;
      history.push({ object_id: e.id, field: f.column, old_value: now[f.column] ?? null, new_value: next ?? null });
    }
    effects.set(e.id, changed ? "updated" : "unchanged");
    if (changed) updates.push(merged);
  }
  for (const part of chunks(updates)) {
    await tx.query(
      `UPDATE ${table} x SET ${fields.map((f) => `${q(f.column)} = ${fromRecord(f)}`).join(", ")}, updated_at = now(), row_version = x.row_version + 1
       FROM jsonb_to_recordset($1::jsonb) AS t(id uuid, ${fields.map(recordType).join(", ")}) WHERE x.id = t.id`,
      [JSON.stringify(part)],
    );
  }
  for (const part of chunks(history)) {
    await tx.query(
      `INSERT INTO change_history (object_type, object_id, field, old_value, new_value, change_kind, effective_date, reason)
       SELECT $1, t.object_id, t.field, t.old_value, t.new_value, 'import', $2::date, $3
       FROM jsonb_to_recordset($4::jsonb) AS t(object_id uuid, field text, old_value jsonb, new_value jsonb)`,
      [objectType, effectiveDate, `batch:${batch.id}`, JSON.stringify(part)],
    );
  }
  return { effects, conflicts };
}

async function insertCanonical(tx: Db, table: string, fields: Field[], rows: Json[], extraColumns: string, extraValues: string, params: unknown[]): Promise<void> {
  for (const part of chunks(rows)) {
    await tx.query(
      `INSERT INTO ${table} (id, ${fields.map((f) => q(f.column)).join(", ")}${extraColumns})
       SELECT t.id, ${fields.map(fromRecord).join(", ")}${extraValues}
       FROM jsonb_to_recordset($1::jsonb) AS t(id uuid, source_key text, ${fields.map(recordType).join(", ")})`,
      [JSON.stringify(part), ...params],
    );
  }
}

async function saveOutcomes(tx: Db, outcomes: Outcome[], links: Link[]): Promise<void> {
  for (const part of chunks(outcomes)) {
    await tx.query(
      `UPDATE source_row r SET outcome = t.outcome, outcome_reason = t.reason, duplicate_of = t.duplicate_of, notes = t.notes
       FROM jsonb_to_recordset($1::jsonb) AS t(id uuid, outcome text, reason text, duplicate_of uuid, notes jsonb) WHERE r.id = t.id`,
      [JSON.stringify(part)],
    );
  }
  for (const part of chunks(links)) {
    await tx.query(
      `INSERT INTO entity_link (source_row_id, object_type, object_id, effect)
       SELECT t.source_row_id, t.object_type, t.object_id, t.effect FROM jsonb_to_recordset($1::jsonb) AS t(source_row_id uuid, object_type text, object_id uuid, effect text)`,
      [JSON.stringify(part)],
    );
  }
}

const staged = (tx: Db, batchId: string, objectType: string) =>
  tx.query<StagedSource>("SELECT id, row_no, external_key, parent_key, raw, raw_hash FROM source_row WHERE batch_id = $1 AND object_type = $2 ORDER BY row_no", [batchId, objectType]);

const crosswalk = async (tx: Db, source: string, objectType: string): Promise<Map<string, string>> =>
  new Map((await tx.query<{ external_key: string; object_id: string }>("SELECT external_key, object_id FROM identity_crosswalk WHERE source = $1 AND object_type = $2", [source, objectType])).map((r) => [r.external_key, r.object_id]));

async function extendCrosswalk(tx: Db, source: string, objectType: string, batchId: string, entries: { external_key: string; object_id: string }[]): Promise<void> {
  for (const part of chunks(entries)) {
    await tx.query(
      `INSERT INTO identity_crosswalk (source, object_type, external_key, object_id, first_batch)
       SELECT $1, $2, t.external_key, t.object_id, $3 FROM jsonb_to_recordset($4::jsonb) AS t(external_key text, object_id uuid)`,
      [source, objectType, batchId, JSON.stringify(part)],
    );
  }
}

/** Opens issues in bulk. An issue that already exists for the same group keeps its state: a decision already taken is not reopened. */
type NewIssue = { kind: IssueKind; object_type: string; object_id: string | null; station_id: string | null; group_key: string; summary: Json; subjects: { object_type: string; object_id: string; source_row_id?: string | null }[] };
async function openIssues(tx: Db, batchId: string | null, issues: NewIssue[]): Promise<number> {
  let opened = 0;
  for (const part of chunks(issues, 1000)) {
    const rows = part.map((i) => ({ ...i, risk: ISSUE_DEFAULTS[i.kind].risk, blocks: ISSUE_DEFAULTS[i.kind].blocks }));
    const created = await tx.query<{ id: string; kind: string; group_key: string }>(
      `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, group_key, source_batch_id, summary, blocks)
       SELECT t.kind, t.risk, t.object_type, t.object_id, t.station_id, t.group_key, $2, t.summary, ARRAY(SELECT jsonb_array_elements_text(t.blocks))
       FROM jsonb_to_recordset($1::jsonb) AS t(kind text, risk text, object_type text, object_id uuid, station_id uuid, group_key text, summary jsonb, blocks jsonb)
       ON CONFLICT (kind, group_key) WHERE group_key IS NOT NULL DO NOTHING
       RETURNING id, kind, group_key`,
      [JSON.stringify(rows), batchId],
    );
    opened += created.length;
    // Subjects are attached to every issue of the group that is still open, new or old.
    const open = new Map((await tx.query<{ id: string; kind: string; group_key: string }>(
      "SELECT id, kind, group_key FROM data_issue WHERE status = 'open' AND (kind, group_key) IN (SELECT t.kind, t.group_key FROM jsonb_to_recordset($1::jsonb) AS t(kind text, group_key text))",
      [JSON.stringify(part.map((i) => ({ kind: i.kind, group_key: i.group_key })))],
    )).map((r) => [`${r.kind}|${r.group_key}`, r.id]));
    const subjects = part.flatMap((i) => {
      const issueId = open.get(`${i.kind}|${i.group_key}`);
      return issueId ? i.subjects.map((s) => ({ issue_id: issueId, object_type: s.object_type, object_id: s.object_id, source_row_id: s.source_row_id ?? null })) : [];
    });
    for (const sub of chunks(subjects)) {
      await tx.query(
        `INSERT INTO data_issue_subject (issue_id, object_type, object_id, source_row_id)
         SELECT t.issue_id, t.object_type, t.object_id, t.source_row_id FROM jsonb_to_recordset($1::jsonb) AS t(issue_id uuid, object_type text, object_id uuid, source_row_id uuid)
         ON CONFLICT DO NOTHING`,
        [JSON.stringify(sub)],
      );
    }
  }
  return opened;
}

type Tally = { created: number; updated: number; unchanged: number };
type PrimaryResult = { effects: { station: Tally; unit: Tally }; notes: Record<string, number>; conflicts: number; issuesOpened: Record<string, number> };

async function processPrimary(tx: Db, batch: BatchRow): Promise<PrimaryResult> {
  const effectiveDate = String(batch.manifest.effectiveDate);
  const label = `${batch.source} ${batch.version_label}`;
  const legacyBatch = `${batch.source}-${batch.version_label}`;
  const notes: Record<string, number> = {};
  const note = (list: string[]) => { for (const n of list) notes[n] = (notes[n] ?? 0) + 1; };
  const outcomes: Outcome[] = [];
  const links: Link[] = [];
  const conflicts: Conflict[] = [];
  const issues: NewIssue[] = [];
  let t0 = Date.now();
  const lap = (what: string) => { if (process.env.PIPELINE_TIMING) console.error(`[pipeline] ${what}: ${Date.now() - t0} ms`); t0 = Date.now(); };

  /* Stations */
  const stationIds = await crosswalk(tx, batch.source, "station");
  const stationTally: Tally = { created: 0, updated: 0, unchanged: 0 };
  {
    const seen = new Map<string, { rowId: string; hash: string; objectId: string }>();
    const create: Json[] = [];
    const existing: Existing[] = [];
    const added: { external_key: string; object_id: string }[] = [];
    for (const row of await staged(tx, batch.id, "station")) {
      const std = standardizeStation(row.raw);
      if (!std.ok) { outcomes.push({ id: row.id, outcome: "quarantined", reason: std.reason, duplicate_of: null, notes: [] }); continue; }
      const first = seen.get(std.value.key);
      if (first) {
        if (first.hash === row.raw_hash) {
          outcomes.push({ id: row.id, outcome: "duplicate", reason: "identical_row", duplicate_of: first.rowId, notes: std.notes });
          links.push({ source_row_id: row.id, object_type: "station", object_id: first.objectId, effect: "duplicate" });
        } else outcomes.push({ id: row.id, outcome: "quarantined", reason: "conflicting_duplicate_key", duplicate_of: first.rowId, notes: std.notes });
        continue;
      }
      note(std.notes);
      const known = stationIds.get(std.value.key);
      const objectId = known ?? crypto.randomUUID();
      seen.set(std.value.key, { rowId: row.id, hash: row.raw_hash, objectId });
      if (known) existing.push({ id: objectId, rowId: row.id, record: stationRecord(std.value) });
      else {
        create.push({ id: objectId, source_key: std.value.key, ...stationRecord(std.value) });
        added.push({ external_key: std.value.key, object_id: objectId });
        stationIds.set(std.value.key, objectId);
        links.push({ source_row_id: row.id, object_type: "station", object_id: objectId, effect: "created" });
      }
      outcomes.push({ id: row.id, outcome: "linked", reason: null, duplicate_of: null, notes: std.notes });
    }
    await insertCanonical(tx, "station", STATION_FIELDS, create, ", source_batch, source_key, origin, is_synthetic", ", $2, t.source_key, 'import', $3", [legacyBatch, batch.is_synthetic]);
    await extendCrosswalk(tx, batch.source, "station", batch.id, added);
    const applied = await applyToExisting(tx, "station", "station", STATION_FIELDS, existing, batch, effectiveDate);
    for (const e of existing) links.push({ source_row_id: e.rowId, object_type: "station", object_id: e.id, effect: applied.effects.get(e.id) ?? "unchanged" });
    conflicts.push(...applied.conflicts);
    stationTally.created = create.length;
    for (const effect of applied.effects.values()) stationTally[effect] += 1;
  }

  lap("stations");
  /* Units */
  const unitIds = await crosswalk(tx, batch.source, "unit");
  const unitTally: Tally = { created: 0, updated: 0, unchanged: 0 };
  const touchedUnits: { id: string; value: UnitValue; rowId: string; isNew: boolean }[] = [];
  {
    const seen = new Map<string, { rowId: string; hash: string; objectId: string }>();
    const create: Json[] = [];
    const existing: Existing[] = [];
    const added: { external_key: string; object_id: string }[] = [];
    for (const row of await staged(tx, batch.id, "unit")) {
      const std = standardizeUnit(row.raw);
      if (!std.ok) { outcomes.push({ id: row.id, outcome: "quarantined", reason: std.reason, duplicate_of: null, notes: [] }); continue; }
      const first = seen.get(std.value.key);
      if (first) {
        if (first.hash === row.raw_hash) {
          outcomes.push({ id: row.id, outcome: "duplicate", reason: "identical_row", duplicate_of: first.rowId, notes: std.notes });
          links.push({ source_row_id: row.id, object_type: "unit", object_id: first.objectId, effect: "duplicate" });
        } else outcomes.push({ id: row.id, outcome: "quarantined", reason: "conflicting_duplicate_key", duplicate_of: first.rowId, notes: std.notes });
        continue;
      }
      const stationId = stationIds.get(std.value.stationKey);
      if (!stationId) { outcomes.push({ id: row.id, outcome: "quarantined", reason: "station_not_in_source", duplicate_of: null, notes: std.notes }); continue; }
      note(std.notes);
      const known = unitIds.get(std.value.key);
      const objectId = known ?? crypto.randomUUID();
      seen.set(std.value.key, { rowId: row.id, hash: row.raw_hash, objectId });
      if (known) existing.push({ id: objectId, rowId: row.id, record: unitRecord(std.value, stationId) });
      else {
        create.push({ id: objectId, source_key: std.value.key, ...unitRecord(std.value, stationId) });
        added.push({ external_key: std.value.key, object_id: objectId });
        links.push({ source_row_id: row.id, object_type: "unit", object_id: objectId, effect: "created" });
      }
      touchedUnits.push({ id: objectId, value: std.value, rowId: row.id, isNew: !known });
      outcomes.push({ id: row.id, outcome: "linked", reason: null, duplicate_of: null, notes: std.notes });
      const extreme = extremeFindings(std.value);
      if (extreme.length > 0) {
        issues.push({ kind: "extreme_value", object_type: "unit", object_id: objectId, station_id: stationId, group_key: objectId, summary: { code: std.value.code, fields: extreme.join(", ") }, subjects: [{ object_type: "unit", object_id: objectId, source_row_id: row.id }] });
      }
    }
    await insertCanonical(tx, "unit", UNIT_FIELDS, create, ", origin, is_synthetic", ", 'import', $2", [batch.is_synthetic]);
    lap("unit rows");
    await extendCrosswalk(tx, batch.source, "unit", batch.id, added);
    const applied = await applyToExisting(tx, "unit", "unit", UNIT_FIELDS, existing, batch, effectiveDate);
    for (const e of existing) links.push({ source_row_id: e.rowId, object_type: "unit", object_id: e.id, effect: applied.effects.get(e.id) ?? "unchanged" });
    conflicts.push(...applied.conflicts);
    unitTally.created = create.length;
    for (const effect of applied.effects.values()) unitTally[effect] += 1;

    // Tariff as listed by the source. The listing does not say whether the price is fixed or negotiable: mode "listed".
    const newTariffs = touchedUnits.filter((u) => u.isNew && u.value.tariff).map((u) => ({ unit_id: u.id, amount: u.value.tariff!.amount, period: u.value.tariff!.period }));
    const insertTariffs = async (rows: Json[]) => {
      for (const part of chunks(rows)) {
        await tx.query(
          `INSERT INTO tariff (unit_id, mode, amount, period, value_kind, verification, source_kind, source_label, effective_from)
           SELECT t.unit_id, 'listed', t.amount, t.period, 'reported', 'unverified', 'import', $2, $3::date
           FROM jsonb_to_recordset($1::jsonb) AS t(unit_id uuid, amount bigint, period text)`,
          [JSON.stringify(part), label, effectiveDate],
        );
      }
    };
    await insertTariffs(newTariffs);
    lap("tariffs");
    // Units known from an earlier version: an imported tariff is replaced, a tariff set by a person is kept.
    const old = touchedUnits.filter((u) => !u.isNew);
    if (old.length > 0) {
      const current = new Map((await tx.query<{ id: string; unit_id: string; amount: string | null; period: string | null; source_kind: string }>(
        "SELECT id, unit_id, amount, period, source_kind FROM tariff WHERE effective_to IS NULL AND unit_id = ANY($1::uuid[])", [old.map((u) => u.id)],
      )).map((t) => [t.unit_id, t]));
      const close: string[] = [];
      const replace: Json[] = [];
      for (const u of old) {
        const now = current.get(u.id);
        const next = u.value.tariff;
        const equal = now ? !!next && Number(now.amount) === next.amount && now.period === next.period : !next;
        if (equal) continue;
        if (now && now.source_kind !== "import") {
          if (next) conflicts.push({ objectType: "unit", objectId: u.id, field: "tariff", current: { amount: Number(now.amount), period: now.period }, imported: next, rowId: u.rowId });
          continue;
        }
        if (now) close.push(now.id);
        if (next) replace.push({ unit_id: u.id, amount: next.amount, period: next.period });
      }
      if (close.length > 0) await tx.query("UPDATE tariff SET effective_to = GREATEST(effective_from, $2::date) WHERE id = ANY($1::uuid[])", [close, effectiveDate]);
      await insertTariffs(replace);
    }
    // Occupancy observation for new units and for units whose reported state changed.
    const observe = async (list: typeof touchedUnits, guard: string) => {
      for (const part of chunks(list.map((u) => ({ unit_id: u.id, state: u.value.occupancy, occupant_label: u.value.occupantLabel })))) {
        await tx.query(
          `INSERT INTO occupancy (unit_id, state, occupant_label, observed_on, value_kind, verification, source_kind, source_label)
           SELECT t.unit_id, t.state, t.occupant_label, $2::date, 'reported', 'unverified', 'import', $3
           FROM jsonb_to_recordset($1::jsonb) AS t(unit_id uuid, state text, occupant_label text)${guard}`,
          [JSON.stringify(part), effectiveDate, label],
        );
      }
    };
    await observe(touchedUnits.filter((u) => u.isNew), "");
    await observe(touchedUnits.filter((u) => !u.isNew && applied.effects.get(u.id) === "updated"),
      " WHERE NOT EXISTS (SELECT 1 FROM occupancy o WHERE o.unit_id = t.unit_id AND o.observed_on = $2::date AND o.source_kind = 'import' AND o.state = t.state)");
  }

  lap("units, tariffs, occupancy");
  /* Display-only reference data of the marketplace: surroundings, cities, legacy brand logos. */
  {
    const rows = await staged(tx, batch.id, "surrounding");
    const keep: Json[] = [];
    for (const row of rows) {
      const stationId = row.parent_key ? stationIds.get(row.parent_key) : undefined;
      const raw = (row.raw ?? {}) as Json;
      const name = typeof raw.nama === "string" ? raw.nama.trim() : "";
      if (!stationId) { outcomes.push({ id: row.id, outcome: "quarantined", reason: "station_not_in_source", duplicate_of: null, notes: [] }); continue; }
      if (!name) { outcomes.push({ id: row.id, outcome: "quarantined", reason: "missing_name", duplicate_of: null, notes: [] }); continue; }
      const position = Number(String(row.external_key).split("#").pop());
      keep.push({ station_id: stationId, position, name, note: typeof raw.keterangan === "string" ? raw.keterangan : null, category: typeof raw.kategori === "string" && raw.kategori ? raw.kategori : "other", distance_km: typeof raw.jarak === "number" ? raw.jarak : null });
      outcomes.push({ id: row.id, outcome: "linked", reason: null, duplicate_of: null, notes: [] });
      links.push({ source_row_id: row.id, object_type: "station", object_id: stationId, effect: "matched" });
    }
    if (rows.length > 0) {
      const stations = [...new Set(keep.map((k) => k.station_id as string))];
      await tx.query("DELETE FROM station_surrounding WHERE station_id = ANY($1::uuid[])", [stations]);
      for (const part of chunks(keep)) {
        await tx.query(
          `INSERT INTO station_surrounding (station_id, position, name, note, category, distance_km)
           SELECT t.station_id, t.position, t.name, t.note, t.category, t.distance_km
           FROM jsonb_to_recordset($1::jsonb) AS t(station_id uuid, position int, name text, note text, category text, distance_km float8)
           ON CONFLICT (station_id, position) DO NOTHING`,
          [JSON.stringify(part)],
        );
      }
    }
    for (const row of await staged(tx, batch.id, "city")) {
      const raw = (row.raw ?? {}) as Json;
      if (!row.external_key || typeof raw.nama !== "string" || !raw.nama.trim()) { outcomes.push({ id: row.id, outcome: "quarantined", reason: "missing_identifier", duplicate_of: null, notes: [] }); continue; }
      await tx.query("INSERT INTO city (key, name) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name WHERE city.name <> EXCLUDED.name", [row.external_key, raw.nama.trim()]);
      outcomes.push({ id: row.id, outcome: "linked", reason: "reference_list", duplicate_of: null, notes: [] });
    }
    for (const row of await staged(tx, batch.id, "brand_logo")) {
      const raw = (row.raw ?? {}) as Json;
      if (!row.external_key || typeof raw.logo !== "string") { outcomes.push({ id: row.id, outcome: "quarantined", reason: "missing_identifier", duplicate_of: null, notes: [] }); continue; }
      await tx.query(
        `INSERT INTO marketplace_brand_logo (name, logo, units, position) VALUES ($1, $2, $3, $4)
         ON CONFLICT (name) DO UPDATE SET logo = EXCLUDED.logo, units = EXCLUDED.units, position = EXCLUDED.position
         WHERE (marketplace_brand_logo.logo, marketplace_brand_logo.units, marketplace_brand_logo.position) IS DISTINCT FROM (EXCLUDED.logo, EXCLUDED.units, EXCLUDED.position)`,
        [row.external_key, raw.logo, typeof raw.lahan === "number" ? raw.lahan : 0, row.row_no]);
      outcomes.push({ id: row.id, outcome: "linked", reason: "reference_list", duplicate_of: null, notes: [] });
    }
  }
  lap("reference lists");
  await saveOutcomes(tx, outcomes, links);
  lap("outcomes and links");

  /* Issues found by looking at the canonical data of this source. */
  const scope = "SELECT object_id FROM identity_crosswalk WHERE source = $1 AND object_type = 'station'";
  for (const g of await tx.query<{ station_id: string; number: string; space_code: string; ids: string[] }>(
    `SELECT u.station_id, s.number, u.space_code, array_agg(u.id ORDER BY u.id) AS ids FROM unit u JOIN station s ON s.id = u.station_id
     WHERE u.lifecycle = 'active' AND u.station_id IN (${scope}) GROUP BY u.station_id, s.number, u.space_code HAVING count(*) > 1`, [batch.source])) {
    issues.push({ kind: "duplicate_code", object_type: "station", object_id: g.station_id, station_id: g.station_id, group_key: `${g.station_id}|${g.space_code}`, summary: { code: g.space_code, station: g.number, units: g.ids.length }, subjects: g.ids.map((id) => ({ object_type: "unit", object_id: id })) });
  }
  for (const g of await tx.query<{ number: string; ids: string[] }>(
    `SELECT number, array_agg(id ORDER BY id) AS ids FROM station WHERE number <> '' AND id IN (${scope}) GROUP BY number HAVING count(*) > 1`, [batch.source])) {
    issues.push({ kind: "duplicate_station_number", object_type: "station_number", object_id: null, station_id: null, group_key: `${batch.source}|${g.number}`, summary: { number: g.number, stations: g.ids.length }, subjects: g.ids.map((id) => ({ object_type: "station", object_id: id })) });
  }
  for (const s of await tx.query<{ id: string; number: string; coordinate_state: string }>(`SELECT id, number, coordinate_state FROM station WHERE coordinate_state <> 'ok' AND id IN (${scope})`, [batch.source])) {
    issues.push({ kind: s.coordinate_state === "missing" ? "coordinate_missing" : "coordinate_suspect", object_type: "station", object_id: s.id, station_id: s.id, group_key: s.id, summary: { station: s.number }, subjects: [{ object_type: "station", object_id: s.id }] });
  }
  for (const g of await tx.query<{ latitude: number; longitude: number; ids: string[] }>(
    `SELECT latitude, longitude, array_agg(id ORDER BY id) AS ids FROM station WHERE coordinate_state = 'ok' AND id IN (${scope}) GROUP BY latitude, longitude HAVING count(*) > 1`, [batch.source])) {
    issues.push({ kind: "shared_coordinates", object_type: "coordinate", object_id: null, station_id: null, group_key: `${batch.source}|${g.latitude},${g.longitude}`, summary: { latitude: g.latitude, longitude: g.longitude, stations: g.ids.length }, subjects: g.ids.map((id) => ({ object_type: "station", object_id: id })) });
  }
  for (const c of conflicts) {
    issues.push({ kind: "value_conflict", object_type: c.objectType, object_id: c.objectId, station_id: null, group_key: `${c.objectType}:${c.objectId}:${c.field}:${batch.id}`, summary: { field: c.field, current: JSON.stringify(c.current ?? null), imported: JSON.stringify(c.imported ?? null) }, subjects: [{ object_type: c.objectType, object_id: c.objectId, source_row_id: c.rowId }] });
    await tx.query(
      `INSERT INTO attribute_evidence (object_type, object_id, field, value, value_kind, verification, source_kind, source_label, source_row_id, effective_date)
       VALUES ($1, $2, $3, $4, 'reported', 'unverified', 'import', $5, $6, $7::date)`,
      [c.objectType, c.objectId, c.field, JSON.stringify(c.imported ?? null), label, c.rowId, effectiveDate]);
  }
  const before = new Map((await tx.query<{ kind: string; n: string }>("SELECT kind, count(*) AS n FROM data_issue GROUP BY kind")).map((r) => [r.kind, Number(r.n)]));
  await openIssues(tx, batch.id, issues);
  const issuesOpened: Record<string, number> = {};
  for (const r of await tx.query<{ kind: string; n: string }>("SELECT kind, count(*) AS n FROM data_issue GROUP BY kind")) {
    const added = Number(r.n) - (before.get(r.kind) ?? 0);
    if (added > 0) issuesOpened[r.kind] = added;
  }
  lap("issues");
  await syncHolds(tx);
  lap("holds");
  return { effects: { station: stationTally, unit: unitTally }, notes, conflicts: conflicts.length, issuesOpened };
}

/**
 * Derived flags follow the open issues: a unit is held while a blocking issue about it is open,
 * a station number is in conflict while its duplicate-number issue is open.
 */
export async function syncHolds(tx: Db): Promise<void> {
  await tx.query(
    `WITH held AS (
       SELECT DISTINCT s.object_id FROM data_issue i JOIN data_issue_subject s ON s.issue_id = i.id
       WHERE i.status = 'open' AND i.blocks && ARRAY['allocation', 'availability'] AND s.object_type = 'unit')
     UPDATE unit u SET reconciliation_hold = (u.id IN (SELECT object_id FROM held))
     WHERE u.reconciliation_hold IS DISTINCT FROM (u.id IN (SELECT object_id FROM held))`);
  await tx.query(
    `WITH held AS (
       SELECT DISTINCT s.object_id FROM data_issue i JOIN data_issue_subject s ON s.issue_id = i.id
       WHERE i.status = 'open' AND i.kind = 'duplicate_station_number' AND s.object_type = 'station')
     UPDATE station st SET number_conflict = (st.id IN (SELECT object_id FROM held))
     WHERE st.number_conflict IS DISTINCT FROM (st.id IN (SELECT object_id FROM held))`);
}

/* ------------------------------------------------------------- reference */

type ReferenceResult = { against: string; station: Json; unit: Json; codeDiffers: number; issuesOpened: Record<string, number> };

/** Reconciles a reference source (identifiers only) with the canonical population. Nothing canonical changes. */
async function processReference(tx: Db, batch: BatchRow): Promise<ReferenceResult> {
  const against = String(batch.manifest.reconcileAgainst ?? "");
  if (!against) throw new AppError("invalid_input", { detail: "reference batch without reconcileAgainst" });
  const outcomes: Outcome[] = [];
  const links: Link[] = [];
  const issues: NewIssue[] = [];
  const summary: Record<string, Json> = {};
  let codeDiffers = 0;
  for (const objectType of ["station", "unit"] as const) {
    const known = await crosswalk(tx, against, objectType);
    const seen = new Map<string, string>();
    let matched = 0, unmatched = 0, duplicate = 0, quarantined = 0;
    const codes = objectType === "unit" ? new Map((await tx.query<{ id: string; space_code: string }>("SELECT id, space_code FROM unit WHERE id = ANY($1::uuid[])", [[...known.values()]])).map((r) => [r.id, r.space_code])) : null;
    for (const row of await staged(tx, batch.id, objectType)) {
      if (!row.external_key) { outcomes.push({ id: row.id, outcome: "quarantined", reason: "missing_identifier", duplicate_of: null, notes: [] }); quarantined++; continue; }
      const first = seen.get(row.external_key);
      if (first) { outcomes.push({ id: row.id, outcome: "duplicate", reason: "repeated_identifier", duplicate_of: first, notes: [] }); duplicate++; continue; }
      seen.set(row.external_key, row.id);
      const objectId = known.get(row.external_key);
      if (!objectId) { outcomes.push({ id: row.id, outcome: "unmatched", reason: "not_in_canonical_source", duplicate_of: null, notes: [] }); unmatched++; continue; }
      const rowNotes: string[] = [];
      if (codes) {
        const code = ((row.raw ?? {}) as Json).kode;
        if (typeof code === "string" && code.trim() !== "" && code.trim().replace(/\s+/g, " ") !== codes.get(objectId)) { rowNotes.push("code_differs"); codeDiffers++; }
      }
      outcomes.push({ id: row.id, outcome: "matched", reason: null, duplicate_of: null, notes: rowNotes });
      links.push({ source_row_id: row.id, object_type: objectType, object_id: objectId, effect: "matched" });
      matched++;
    }
    // Canonical objects the reference does not know. They stay, flagged for review; nothing is activated or removed automatically.
    const sourceOnly = [...known.entries()].filter(([key]) => !seen.has(key));
    const stationOf = objectType === "unit" ? new Map((await tx.query<{ id: string; station_id: string }>("SELECT id, station_id FROM unit WHERE id = ANY($1::uuid[])", [sourceOnly.map(([, id]) => id)])).map((r) => [r.id, r.station_id])) : null;
    for (const [key, objectId] of sourceOnly) {
      issues.push({ kind: "source_only", object_type: objectType, object_id: objectId, station_id: objectType === "station" ? objectId : stationOf?.get(objectId) ?? null, group_key: `${batch.source}|${objectType}|${objectId}`, summary: { source: against, reference: `${batch.source} ${batch.version_label}`, key }, subjects: [{ object_type: objectType, object_id: objectId }] });
    }
    summary[objectType] = { referenceRows: matched + unmatched + duplicate + quarantined, referenceUnique: seen.size, canonical: known.size, matched, referenceOnly: unmatched, sourceOnly: sourceOnly.length, duplicate, quarantined };
  }
  await saveOutcomes(tx, outcomes, links);
  const opened = await openIssues(tx, batch.id, issues);
  return { against, station: summary.station, unit: summary.unit, codeDiffers, issuesOpened: opened > 0 ? { source_only: opened } : {} };
}

/* --------------------------------------------------------------- process */

export type CanonicalCounts = { stations: number; units: number; tariffs: number; occupancyObservations: number; surroundings: number; cities: number; issuesOpen: number; crosswalk: number };

export async function canonicalCounts(q0: Db): Promise<CanonicalCounts> {
  const [r] = await q0.query<Record<keyof CanonicalCounts, string>>(
    `SELECT (SELECT count(*) FROM station) AS stations, (SELECT count(*) FROM unit) AS units, (SELECT count(*) FROM tariff WHERE effective_to IS NULL) AS tariffs,
            (SELECT count(*) FROM occupancy) AS "occupancyObservations", (SELECT count(*) FROM station_surrounding) AS surroundings, (SELECT count(*) FROM city) AS cities,
            (SELECT count(*) FROM data_issue WHERE status = 'open') AS "issuesOpen", (SELECT count(*) FROM identity_crosswalk) AS crosswalk`);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])) as CanonicalCounts;
}

/** The same measures taken twice: from the raw rows and from the canonical tables they produced. */
async function aggregates(tx: Db, batchId: string): Promise<{ source: Json; canonical: Json; equal: Record<string, boolean> }> {
  const number = (path: string) => `CASE WHEN jsonb_typeof(raw->'${path}') = 'number' THEN (raw->>'${path}')::numeric END`;
  const [source] = await tx.query<Json>(
    `WITH u AS (SELECT DISTINCT ON (external_key) raw FROM source_row WHERE batch_id = $1 AND object_type = 'unit' AND outcome = 'linked' ORDER BY external_key, row_no)
     SELECT count(*)::int AS units,
            count(*) FILTER (WHERE lower(raw->>'status') = 'tersewa')::int AS occupied,
            count(*) FILTER (WHERE lower(raw->>'status') = 'tersedia')::int AS vacant,
            count(*) FILTER (WHERE ${number("harga")} > 0)::int AS priced,
            coalesce(sum(${number("harga")}) FILTER (WHERE ${number("harga")} > 0), 0)::text AS "priceSum",
            coalesce(sum(${number("luas")}) FILTER (WHERE ${number("luas")} > 0), 0)::float8 AS "sizeSum",
            (SELECT count(DISTINCT external_key)::int FROM source_row WHERE batch_id = $1 AND object_type = 'station' AND outcome = 'linked') AS stations
     FROM u`, [batchId]);
  const linked = "SELECT l.object_id FROM entity_link l JOIN source_row r ON r.id = l.source_row_id WHERE r.batch_id = $1 AND r.object_type = 'unit' AND l.object_type = 'unit'";
  const [canonical] = await tx.query<Json>(
    `SELECT count(*)::int AS units,
            count(*) FILTER (WHERE occupancy_state = 'occupied')::int AS occupied,
            count(*) FILTER (WHERE occupancy_state = 'vacant')::int AS vacant,
            (SELECT count(*)::int FROM tariff t WHERE t.effective_to IS NULL AND t.unit_id IN (${linked})) AS priced,
            (SELECT coalesce(sum(t.amount), 0)::text FROM tariff t WHERE t.effective_to IS NULL AND t.unit_id IN (${linked})) AS "priceSum",
            coalesce(sum(size_m2), 0)::float8 AS "sizeSum",
            (SELECT count(DISTINCT l.object_id)::int FROM entity_link l JOIN source_row r ON r.id = l.source_row_id WHERE r.batch_id = $1 AND r.object_type = 'station' AND l.object_type = 'station') AS stations
     FROM unit WHERE id IN (${linked})`, [batchId]);
  const equal: Record<string, boolean> = {};
  for (const key of Object.keys(source)) equal[key] = typeof source[key] === "number" && typeof canonical[key] === "number" ? Math.abs((source[key] as number) - (canonical[key] as number)) < 0.01 : String(source[key]) === String(canonical[key]);
  return { source, canonical, equal };
}

export type BatchReport = {
  batchId: string; source: string; versionLabel: string; role: string; processedAt: string;
  rows: Record<string, Record<string, number>>;
  canonical: { before: CanonicalCounts; after: CanonicalCounts };
  effects?: PrimaryResult["effects"]; standardisation?: Record<string, number>; valueConflicts?: number;
  issuesOpened: Record<string, number>;
  aggregates?: { source: Json; canonical: Json; equal: Record<string, boolean> };
  reconciliation?: Omit<ReferenceResult, "issuesOpened">;
};

/** Processes a staged batch. A processed batch is left as it is and its stored report is returned. */
export async function processBatch(batchId: string, actor: Actor = null): Promise<BatchReport> {
  return transaction(async (tx) => {
    const [batch] = await tx.query<BatchRow>("SELECT * FROM source_batch WHERE id = $1 FOR UPDATE", [batchId]);
    if (!batch) throw new AppError("not_found");
    if (batch.status === "processed" && batch.report) return batch.report as unknown as BatchReport;
    if (batch.status !== "staged") throw new AppError("batch_state", { detail: batch.status });
    if (batch.role === "partner") throw new AppError("batch_state", { detail: "partner batches are processed by the partner module" });

    const before = await canonicalCounts(tx);
    const primary = batch.role === "primary" ? await processPrimary(tx, batch) : null;
    const reference = batch.role === "reference" ? await processReference(tx, batch) : null;

    const pending = await count(tx, "SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND outcome = 'pending'", [batchId]);
    if (pending > 0) throw new Error(`Import stopped: ${pending} rows have no outcome.`);
    const rows: BatchReport["rows"] = {};
    for (const r of await tx.query<{ object_type: string; outcome: string; n: string }>("SELECT object_type, outcome, count(*) AS n FROM source_row WHERE batch_id = $1 GROUP BY 1, 2", [batchId])) {
      (rows[r.object_type] ??= { total: 0 })[r.outcome] = Number(r.n);
      rows[r.object_type].total += Number(r.n);
    }
    const report: BatchReport = {
      batchId, source: batch.source, versionLabel: batch.version_label, role: batch.role, processedAt: new Date().toISOString(), rows,
      canonical: { before, after: await canonicalCounts(tx) },
      issuesOpened: primary?.issuesOpened ?? reference?.issuesOpened ?? {},
    };
    if (primary) {
      report.effects = primary.effects;
      report.standardisation = primary.notes;
      report.valueConflicts = primary.conflicts;
      report.aggregates = await aggregates(tx, batchId);
    }
    if (reference) report.reconciliation = { against: reference.against, station: reference.station, unit: reference.unit, codeDiffers: reference.codeDiffers };
    await tx.query("UPDATE source_batch SET status = 'processed', report = $2, processed_at = now() WHERE id = $1", [batchId, JSON.stringify(report)]);
    await recordAudit(tx, { action: "import.process", objectType: "source_batch", objectId: batchId, actor, metadata: { source: batch.source, version: batch.version_label, role: batch.role } });
    return report;
  });
}

/** Stage and process in one call. Safe to repeat. */
export async function importBundle(bundle: SourceBundle, actor: Actor = null): Promise<{ report: BatchReport; repeated: boolean }> {
  const stage = await stageBatch(bundle, actor);
  const report = await processBatch(stage.batchId, actor);
  return { report, repeated: !stage.staged && stage.status === "processed" };
}

/* -------------------------------------------------------------- rollback */

export type RollbackResult = { batchId: string; removed: { stations: number; units: number; issues: number } };

/**
 * Takes back what a batch created. Refused when something else has come to depend on it: a claim,
 * a mandate, an allocation, a change made by a person. Raw rows stay in staging for the record.
 */
export async function rollbackBatch(batchId: string, input: { reason: string }, actor: Actor = null): Promise<RollbackResult> {
  if (input.reason.trim().length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  return transaction(async (tx) => {
    const [batch] = await tx.query<BatchRow>("SELECT * FROM source_batch WHERE id = $1 FOR UPDATE", [batchId]);
    if (!batch) throw new AppError("not_found");
    if (batch.status !== "processed") throw new AppError("batch_state", { detail: batch.status });
    const created = (type: string) => `SELECT l.object_id FROM entity_link l JOIN source_row r ON r.id = l.source_row_id WHERE r.batch_id = $1 AND l.object_type = '${type}' AND l.effect = 'created'`;
    let stations = 0, units = 0;
    if (batch.role === "primary") {
      const blockers = await tx.query<{ what: string; n: string }>(
        `SELECT 'updated objects' AS what, count(*) AS n FROM entity_link l JOIN source_row r ON r.id = l.source_row_id WHERE r.batch_id = $1 AND l.effect = 'updated'
         UNION ALL SELECT 'claims', count(*) FROM claim WHERE station_id IN (${created("station")})
         UNION ALL SELECT 'mandates', count(*) FROM mandate WHERE station_id IN (${created("station")})
         UNION ALL SELECT 'entitlements', count(*) FROM entitlement WHERE station_id IN (${created("station")})
         UNION ALL SELECT 'areas', count(*) FROM area WHERE station_id IN (${created("station")})
         UNION ALL SELECT 'units from another origin', count(*) FROM unit WHERE station_id IN (${created("station")}) AND id NOT IN (${created("unit")})
         UNION ALL SELECT 'allocations', count(*) FROM allocation WHERE unit_id IN (${created("unit")})
         UNION ALL SELECT 'unit cells', count(*) FROM unit_cell WHERE unit_id IN (${created("unit")})
         UNION ALL SELECT 'shortlists', count(*) FROM shortlist_item WHERE unit_id IN (${created("unit")})
         UNION ALL SELECT 'tariffs set by a person', count(*) FROM tariff WHERE source_kind <> 'import' AND unit_id IN (${created("unit")})
         UNION ALL SELECT 'changes made by a person', count(*) FROM change_history WHERE change_kind <> 'import' AND (object_id IN (${created("unit")}) OR object_id IN (${created("station")}))
         UNION ALL SELECT 'issues already decided', count(*) FROM data_issue WHERE source_batch_id = $1 AND status <> 'open'
         UNION ALL SELECT 'issues raised by another batch', count(*) FROM data_issue i JOIN data_issue_subject s ON s.issue_id = i.id
                    WHERE i.source_batch_id IS DISTINCT FROM $1 AND (s.object_id IN (${created("unit")}) OR s.object_id IN (${created("station")}))
         UNION ALL SELECT 'links from another batch', count(*) FROM entity_link l JOIN source_row r ON r.id = l.source_row_id
                    WHERE r.batch_id <> $1 AND (l.object_id IN (${created("unit")}) OR l.object_id IN (${created("station")}))`, [batchId]);
      const blocking = blockers.filter((b) => Number(b.n) > 0);
      if (blocking.length > 0) throw new AppError("rollback_blocked", { detail: blocking.map((b) => `${b.what}: ${b.n}`).join("; ") });
      await tx.query("DELETE FROM data_issue WHERE source_batch_id = $1", [batchId]);
      units = (await tx.query(`DELETE FROM unit WHERE id IN (${created("unit")}) RETURNING id`, [batchId])).length;
      await tx.query(`DELETE FROM station_surrounding WHERE station_id IN (${created("station")})`, [batchId]);
      await tx.query("DELETE FROM identity_crosswalk WHERE first_batch = $1", [batchId]);
      stations = (await tx.query(`DELETE FROM station WHERE id IN (${created("station")}) RETURNING id`, [batchId])).length;
    }
    const issues = batch.role === "reference" ? (await tx.query("DELETE FROM data_issue WHERE source_batch_id = $1 AND status = 'open' RETURNING id", [batchId])).length : 0;
    await tx.query("DELETE FROM entity_link WHERE source_row_id IN (SELECT id FROM source_row WHERE batch_id = $1)", [batchId]);
    await tx.query("UPDATE source_row SET outcome = 'pending', outcome_reason = NULL, duplicate_of = NULL WHERE batch_id = $1", [batchId]);
    await tx.query("UPDATE source_batch SET status = 'rolled_back', rolled_back_at = now(), rolled_back_by = $2, rollback_reason = $3 WHERE id = $1", [batchId, actor?.accountId ?? null, input.reason.trim()]);
    await syncHolds(tx);
    await recordAudit(tx, { action: "import.rollback", objectType: "source_batch", objectId: batchId, actor, reason: input.reason.trim(), metadata: { stations, units, issues } });
    return { batchId, removed: { stations, units, issues } };
  });
}

export { annualAmount, EXTREME_LIMITS };
