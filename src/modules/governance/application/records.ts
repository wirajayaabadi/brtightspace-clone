/**
 * Change history and attribute evidence. Written in the same transaction as the change they describe.
 *
 * History answers "what changed, when did it take effect, when was it written down, by whom, why".
 * Evidence answers "who asserts which value for this attribute, and which assertion is the reference".
 */
import type { Db } from "../../../shared/db.ts";
import type { ValueKind } from "../domain/issues.ts";

type Who = { accountId: string; role: string } | null;
export type ChangeKind = "create" | "update" | "correction" | "import" | "merge" | "revert";

export type Change = {
  objectType: string; objectId: string; field: string; oldValue: unknown; newValue: unknown; kind: ChangeKind;
  /** When the new value holds in the real world. Defaults to today. */
  effectiveDate?: string | null; actor: Who; reason?: string | null; requestId?: string | null;
};

const today = (): string => new Date().toISOString().slice(0, 10);

export async function recordChanges(db: Db, changes: Change[]): Promise<void> {
  for (const c of changes) {
    await db.query(
      `INSERT INTO change_history (object_type, object_id, field, old_value, new_value, change_kind, effective_date, actor_account, actor_role, reason, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11)`,
      [c.objectType, c.objectId, c.field, JSON.stringify(c.oldValue ?? null), JSON.stringify(c.newValue ?? null), c.kind, c.effectiveDate ?? today(),
        c.actor?.accountId ?? null, c.actor?.role ?? null, c.reason ?? null, c.requestId ?? null],
    );
  }
}

export type Evidence = {
  objectType: string; objectId: string; field: string; value: unknown; valueKind: ValueKind; verification: "unverified" | "verified";
  sourceKind: "import" | "dealer" | "nfr" | "tenant" | "system"; sourceLabel: string; note?: string | null;
  effectiveDate?: string | null; actor: Who; issueId?: string | null;
  /** Makes this assertion the source of truth for the attribute, with the reason for choosing it. */
  reference?: { reason: string } | null;
};

export async function recordEvidence(db: Db, e: Evidence): Promise<string> {
  if (e.reference) {
    await db.query("UPDATE attribute_evidence SET is_reference = false WHERE object_type = $1 AND object_id = $2 AND field = $3 AND is_reference", [e.objectType, e.objectId, e.field]);
  }
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO attribute_evidence (object_type, object_id, field, value, value_kind, verification, source_kind, source_label, note, effective_date, recorded_by,
                                     is_reference, reference_reason, decided_by, decided_at, issue_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::date, $11, $12, $13, $14, CASE WHEN $12 THEN now() END, $15) RETURNING id`,
    [e.objectType, e.objectId, e.field, JSON.stringify(e.value ?? null), e.valueKind, e.verification, e.sourceKind, e.sourceLabel, e.note ?? null, e.effectiveDate ?? today(),
      e.actor?.accountId ?? null, !!e.reference, e.reference?.reason ?? null, e.reference ? e.actor?.accountId ?? null : null, e.issueId ?? null],
  );
  return row.id;
}

export type HistoryEntry = {
  id: string; field: string; oldValue: unknown; newValue: unknown; kind: ChangeKind; effectiveDate: string; recordedAt: Date;
  actorName: string | null; actorRole: string | null; reason: string | null;
};

export async function listHistory(db: Db, objectType: string, objectId: string, limit = 50): Promise<HistoryEntry[]> {
  const rows = await db.query<{ id: string; field: string; old_value: unknown; new_value: unknown; change_kind: ChangeKind; effective_date: string; recorded_at: Date; actor_name: string | null; actor_role: string | null; reason: string | null }>(
    `SELECT h.id, h.field, h.old_value, h.new_value, h.change_kind, to_char(h.effective_date, 'YYYY-MM-DD') AS effective_date, h.recorded_at, a.name AS actor_name, h.actor_role, h.reason
     FROM change_history h LEFT JOIN account a ON a.id = h.actor_account
     WHERE h.object_type = $1 AND h.object_id = $2 ORDER BY h.recorded_at DESC, h.id LIMIT $3`, [objectType, objectId, limit]);
  return rows.map((r) => ({ id: r.id, field: r.field, oldValue: r.old_value, newValue: r.new_value, kind: r.change_kind, effectiveDate: r.effective_date, recordedAt: r.recorded_at, actorName: r.actor_name, actorRole: r.actor_role, reason: r.reason }));
}

export type EvidenceEntry = {
  id: string; field: string; value: unknown; valueKind: ValueKind; verification: "unverified" | "verified"; sourceKind: string; sourceLabel: string;
  note: string | null; effectiveDate: string; recordedAt: Date; recordedBy: string | null; isReference: boolean; referenceReason: string | null;
};

export async function listEvidence(db: Db, objectType: string, objectId: string): Promise<EvidenceEntry[]> {
  const rows = await db.query<{ id: string; field: string; value: unknown; value_kind: ValueKind; verification: "unverified" | "verified"; source_kind: string; source_label: string; note: string | null; effective_date: string; recorded_at: Date; recorded_by: string | null; is_reference: boolean; reference_reason: string | null }>(
    `SELECT e.id, e.field, e.value, e.value_kind, e.verification, e.source_kind, e.source_label, e.note, to_char(e.effective_date, 'YYYY-MM-DD') AS effective_date, e.recorded_at,
            a.name AS recorded_by, e.is_reference, e.reference_reason
     FROM attribute_evidence e LEFT JOIN account a ON a.id = e.recorded_by
     WHERE e.object_type = $1 AND e.object_id = $2 ORDER BY e.field, e.recorded_at DESC`, [objectType, objectId]);
  return rows.map((r) => ({ id: r.id, field: r.field, value: r.value, valueKind: r.value_kind, verification: r.verification, sourceKind: r.source_kind, sourceLabel: r.source_label, note: r.note, effectiveDate: r.effective_date, recordedAt: r.recorded_at, recordedBy: r.recorded_by, isReference: r.is_reference, referenceReason: r.reference_reason }));
}
