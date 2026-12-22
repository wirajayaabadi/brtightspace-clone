/** Minimal audit trail. Written in the same transaction as the change it describes. */
import type { Db } from "./db.ts";

export type AuditEvent = {
  action: string;
  objectType: string;
  objectId?: string | null;
  actor?: { accountId: string; role: string } | null;
  organizationId?: string | null;
  outcome?: "success" | "denied" | "failed";
  reason?: string | null;
  /** Small, non-private facts only. Never passwords, tokens or financial input. */
  metadata?: Record<string, string | number | boolean | null>;
  requestId?: string | null;
};

export async function recordAudit(db: Db, e: AuditEvent): Promise<void> {
  await db.query(
    `INSERT INTO audit_event (request_id, actor_account, actor_role, action, object_type, object_id, organization_id, outcome, reason, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [e.requestId ?? null, e.actor?.accountId ?? null, e.actor?.role ?? null, e.action, e.objectType, e.objectId ?? null,
      e.organizationId ?? null, e.outcome ?? "success", e.reason ?? null, JSON.stringify(e.metadata ?? {})],
  );
}
