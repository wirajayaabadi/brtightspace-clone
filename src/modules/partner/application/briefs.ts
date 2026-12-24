/**
 * Briefs: the explicit needs of one business format (PRT-04, PRT-05).
 *
 * Lifecycle of a version: draft -> confirmed -> superseded (a newer version was confirmed) or
 * revoked (the tenant withdrew it). An Officer may write a draft from what a tenant conveyed; only
 * the tenant's PIC confirms or revokes. Matching (M3) may read a confirmed version and nothing else.
 *
 * A company nobody has signed in for cannot confirm anything. For such a company an Officer may put
 * a draft in force as "recorded by NFR", with who conveyed the needs, when, and what backs it
 * (DEC-429). The version stays marked so until the company's own PIC confirms it. Once the company
 * has an account, nothing more is recorded on its behalf.
 *
 * A brief belongs to one format. Saving it touches no other format, no brand and no category
 * weight. Requirements come from this input only: nothing is copied from where the brand operates.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, reason as reasonText, uuid, z } from "../../../shared/validation.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { authorizeRead } from "./brands.ts";
import { briefCompleteness, CRITERION_KEYS, type Criterion, isCriterion, isPrivateCriterion, type Operator, requirementProblem, type RequirementKind, type RequirementValue } from "../domain/requirements.ts";

export type RequirementView = {
  criterion: Criterion; operator: Operator; kind: RequirementKind; note: string | null;
  /** Null when the reader may not see a private value. `isPrivate` tells why. */
  value: RequirementValue | null; isPrivate: boolean;
};
export type BriefView = {
  id: string; versionNo: number; status: "draft" | "confirmed" | "revoked" | "superseded"; title: string;
  conveyedBy: string | null; conveyedOn: string | null; scopeNote: string | null; authoredBy: string | null; authoredRole: string;
  confirmedBy: string | null; confirmedAt: Date | null; revokedAt: Date | null; revokeReason: string | null; updatedAt: Date; version: number;
  /** Who put the version in force: the company's PIC, or an Officer recording what a company without an account conveyed. */
  basis: "tenant" | "recorded_by_nfr";
  /** The record made on the company's behalf, kept also after the company confirmed the version itself. */
  recorded: { by: string | null; at: Date; evidence: string } | null;
  requirements: RequirementView[]; completeness: { stated: Criterion[]; missing: Criterion[] };
};
export type FormatBriefs = {
  format: { id: string; name: string; status: string }; brand: { id: string; name: string; category: string };
  /** `hasAccount`: somebody of the company is a member right now. */
  organization: { id: string; name: string; lifecycle: string; hasAccount: boolean };
  confirmed: BriefView | null; draft: BriefView | null; history: BriefView[];
  /** `record`: an Officer may put the draft in force on behalf of a company without an account. `confirmRecorded`: the PIC may confirm the version NFR recorded. */
  can: { draft: boolean; confirm: boolean; enterPrivate: boolean; record: boolean; confirmRecorded: boolean };
};

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
type Raw = Record<string, unknown>;
type Scope = { formatId: string; formatName: string; formatStatus: string; brandId: string; brandName: string; category: string; organizationId: string; organizationName: string; lifecycle: string };

async function scopeOf(q: Db, formatId: string, lock = false): Promise<Scope> {
  const [r] = await q.query<Raw>(
    `SELECT f.id, f.name, f.status, b.id AS brand_id, b.name AS brand_name, b.category, o.id AS organization_id, o.name AS organization_name, o.lifecycle
     FROM business_format f JOIN brand b ON b.id = f.brand_id JOIN organization o ON o.id = b.organization_id WHERE f.id = $1 ${lock ? "FOR UPDATE OF f" : ""}`, [formatId]);
  if (!r) throw new AppError("not_found");
  return { formatId: r.id as string, formatName: r.name as string, formatStatus: r.status as string, brandId: r.brand_id as string, brandName: r.brand_name as string, category: r.category as string,
    organizationId: r.organization_id as string, organizationName: r.organization_name as string, lifecycle: r.lifecycle as string };
}

/** Is any account a member of the organisation right now? A company without one cannot speak for itself in the application. */
export async function hasAccount(q: Db, organizationId: string): Promise<boolean> {
  return (await q.query<{ yes: boolean }>("SELECT EXISTS (SELECT 1 FROM membership WHERE organization_id = $1 AND ends_at IS NULL) AS yes", [organizationId]))[0].yes;
}

/** Private values are for the tenant's own organisation. NFR sees that a ceiling exists, not its amount. */
const readsPrivate = (actor: SessionActor, organizationId: string): boolean => actor.role === "tenant" && actor.organizationId === organizationId;

async function loadBriefs(q: Db, where: string, params: unknown[], mayReadPrivate: boolean): Promise<BriefView[]> {
  const briefs = await q.query<Raw>(
    `SELECT r.*, to_char(r.conveyed_on, 'YYYY-MM-DD') AS conveyed_day, a.name AS authored_by_name, c.name AS confirmed_by_name, n.name AS recorded_by_name
     FROM brief r LEFT JOIN account a ON a.id = r.authored_by LEFT JOIN account c ON c.id = r.confirmed_by LEFT JOIN account n ON n.id = r.recorded_by WHERE ${where} ORDER BY r.version_no DESC`, params);
  if (briefs.length === 0) return [];
  const reqs = await q.query<Raw>("SELECT * FROM requirement WHERE brief_id = ANY($1::uuid[]) ORDER BY position, criterion", [briefs.map((b) => b.id)]);
  return briefs.map((b) => {
    const own = reqs.filter((r) => r.brief_id === b.id && isCriterion(r.criterion));
    return {
      id: b.id as string, versionNo: b.version_no as number, status: b.status as BriefView["status"], title: b.title as string,
      conveyedBy: (b.conveyed_by as string) ?? null, conveyedOn: (b.conveyed_day as string) ?? null, scopeNote: (b.scope_note as string) ?? null,
      authoredBy: (b.authored_by_name as string) ?? null, authoredRole: b.authored_role as string, confirmedBy: (b.confirmed_by_name as string) ?? null,
      confirmedAt: (b.confirmed_at as Date) ?? null, revokedAt: (b.revoked_at as Date) ?? null, revokeReason: (b.revoke_reason as string) ?? null,
      updatedAt: b.updated_at as Date, version: b.row_version as number, basis: b.basis as BriefView["basis"],
      recorded: b.recorded_at ? { by: (b.recorded_by_name as string) ?? null, at: b.recorded_at as Date, evidence: b.evidence as string } : null,
      requirements: own.map((r) => {
        const criterion = r.criterion as Criterion;
        const isPrivate = isPrivateCriterion(criterion);
        return { criterion, operator: r.operator as Operator, kind: r.kind as RequirementKind, note: (r.note as string) ?? null, isPrivate, value: isPrivate && !mayReadPrivate ? null : (r.value as RequirementValue) };
      }),
      completeness: briefCompleteness(own.map((r) => ({ criterion: r.criterion as string }))),
    };
  });
}

export async function getFormatBriefs(actor: SessionActor, formatId: unknown, ctx: RequestContext = {}): Promise<FormatBriefs> {
  const id = parse(uuid, formatId);
  const s = await scopeOf(db, id);
  await authorizeRead(actor, s.organizationId, ctx, { type: "business_format", id });
  const all = await loadBriefs(db, "r.format_id = $1", [id], readsPrivate(actor, s.organizationId));
  const isPic = actor.role === "tenant" && actor.organizationId === s.organizationId && actor.isPic;
  const represented = await hasAccount(db, s.organizationId);
  const confirmed = all.find((b) => b.status === "confirmed") ?? null;
  return {
    format: { id: s.formatId, name: s.formatName, status: s.formatStatus }, brand: { id: s.brandId, name: s.brandName, category: s.category },
    organization: { id: s.organizationId, name: s.organizationName, lifecycle: s.lifecycle, hasAccount: represented },
    confirmed, draft: all.find((b) => b.status === "draft") ?? null,
    history: all.filter((b) => b.status === "superseded" || b.status === "revoked"),
    can: { draft: isPic || actor.role === "officer", confirm: isPic, enterPrivate: isPic, record: actor.role === "officer" && !represented && s.lifecycle !== "merged", confirmRecorded: isPic && confirmed?.basis === "recorded_by_nfr" },
  };
}

const text = (max: number) => z.string().trim().max(max, "validation.too_long").optional().transform((v) => (v ? v : null));
const draftSchema = z.object({
  title: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  conveyedBy: text(120),
  conveyedOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date")]).optional().transform((v) => (v ? v : null)),
  scopeNote: text(1000),
  requirements: z.array(z.object({
    criterion: z.string(), operator: z.string(), kind: z.string(), note: z.string().trim().max(300, "validation.too_long").nullish().transform((v) => (v ? v : null)),
    value: z.object({ value: z.union([z.number(), z.string()]).optional(), min: z.number().optional(), max: z.number().optional(), values: z.array(z.string()).optional() }),
  })).max(CRITERION_KEYS.length, "validation.invalid"),
});
export type DraftInput = z.input<typeof draftSchema>;

/**
 * Creates or replaces the draft of a format. The confirmed version, if any, stays in force until
 * the new draft is confirmed. An Officer can neither enter nor change a private requirement; one
 * the tenant already wrote into the draft is carried over untouched.
 */
export async function saveBriefDraft(actor: SessionActor, formatId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; versionNo: number }> {
  const id = parse(uuid, formatId);
  const v = parse(draftSchema, input);
  return transaction(async (tx) => {
    const s = await scopeOf(tx, id, true);
    await authorize(tx, actor, "brief.draft", { organizationId: s.organizationId }, ctx, { type: "business_format", id });
    if (s.formatStatus !== "active" || s.lifecycle === "merged") throw new AppError("brief_state", { detail: "format_archived" });
    const mayPrivate = readsPrivate(actor, s.organizationId);
    const fieldErrors: Record<string, string> = {};
    const seen = new Set<string>();
    for (const r of v.requirements) {
      const problem = seen.has(r.criterion) ? "validation.invalid" : requirementProblem(r);
      seen.add(r.criterion);
      if (problem) fieldErrors[r.criterion] = problem;
      else if (isPrivateCriterion(r.criterion as Criterion) && !mayPrivate) fieldErrors[r.criterion] = "validation.private_criterion";
    }
    if (v.conveyedOn && v.conveyedOn > new Date().toISOString().slice(0, 10)) fieldErrors.conveyedOn = "validation.date_future";
    if (Object.keys(fieldErrors).length > 0) throw new AppError("invalid_input", { fieldErrors });

    const [draft] = await tx.query<{ id: string; version_no: number }>("SELECT id, version_no FROM brief WHERE format_id = $1 AND status = 'draft' FOR UPDATE", [id]);
    let briefId: string;
    let versionNo: number;
    let kept: Raw[] = [];
    if (draft) {
      briefId = draft.id; versionNo = draft.version_no;
      if (!mayPrivate) kept = (await tx.query<Raw>("SELECT * FROM requirement WHERE brief_id = $1", [briefId])).filter((r) => isCriterion(r.criterion) && isPrivateCriterion(r.criterion));
      await tx.query("UPDATE brief SET title = $2, conveyed_by = $3, conveyed_on = $4::date, scope_note = $5, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
        [briefId, v.title, v.conveyedBy, v.conveyedOn, v.scopeNote]);
      await tx.query("DELETE FROM requirement WHERE brief_id = $1", [briefId]);
    } else {
      const [{ n }] = await tx.query<{ n: number }>("SELECT coalesce(max(version_no), 0)::int + 1 AS n FROM brief WHERE format_id = $1", [id]);
      versionNo = n;
      const [b] = await tx.query<{ id: string }>(
        "INSERT INTO brief (format_id, version_no, title, conveyed_by, conveyed_on, scope_note, authored_by, authored_role) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8) RETURNING id",
        [id, n, v.title, v.conveyedBy, v.conveyedOn, v.scopeNote, actor.accountId, actor.role]);
      briefId = b.id;
    }
    const rows = [...v.requirements.map((r) => ({ criterion: r.criterion, operator: r.operator, value: r.value as unknown, kind: r.kind, note: r.note })),
      ...kept.map((r) => ({ criterion: r.criterion as string, operator: r.operator as string, value: r.value, kind: r.kind as string, note: (r.note as string) ?? null }))];
    let position = 0;
    for (const r of rows) {
      await tx.query("INSERT INTO requirement (brief_id, criterion, operator, value, kind, note, position) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [briefId, r.criterion, r.operator, JSON.stringify(r.value), r.kind, r.note, position++]);
    }
    // An Officer's draft waits for the tenant: tell the PIC, without the content.
    if (actor.role === "officer") {
      const [pic] = await tx.query<{ account_id: string }>("SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [s.organizationId]);
      if (pic && !draft) await notify(tx, pic.account_id, "notification.brief_draft", { format: s.formatName, brand: s.brandName }, `/dashboard/brands/formats/${id}`);
    }
    // The audit trail records which criteria were stated, never their values.
    await recordAudit(tx, { action: "brief.draft", objectType: "brief", objectId: briefId, actor: who(actor), organizationId: s.organizationId, outcome: "success", requestId: ctx.requestId,
      metadata: { formatId: id, versionNo, criteria: rows.map((r) => r.criterion).join(",") } });
    return { id: briefId, versionNo };
  });
}

async function lockBrief(tx: Db, briefId: string): Promise<{ brief: Raw; scope: Scope }> {
  const [brief] = await tx.query<Raw>("SELECT * FROM brief WHERE id = $1 FOR UPDATE", [briefId]);
  if (!brief) throw new AppError("not_found");
  return { brief, scope: await scopeOf(tx, brief.format_id as string, true) };
}

/**
 * The tenant's PIC confirms a draft. From here on this version is the one matching may use; the
 * previously confirmed version is kept as superseded.
 */
export async function confirmBrief(actor: SessionActor, briefId: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ versionNo: number }> {
  const id = parse(uuid, briefId);
  return transaction(async (tx) => {
    const { brief, scope } = await lockBrief(tx, id);
    await authorize(tx, actor, "brief.confirm", { organizationId: scope.organizationId }, ctx, { type: "brief", id });
    // The version in force that NFR recorded before the company had an account: the PIC makes it the company's own
    // statement as it stands. Same version, so nothing that was built on it changes.
    if (brief.status === "confirmed" && brief.basis === "recorded_by_nfr") {
      if (expectedVersion !== undefined && expectedVersion !== brief.row_version) throw new AppError("version_mismatch");
      await tx.query("UPDATE brief SET basis = 'tenant', confirmed_by = $2, confirmed_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId]);
      await recordAudit(tx, { action: "brief.confirm", objectType: "brief", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId,
        metadata: { formatId: scope.formatId, versionNo: brief.version_no as number, authoredRole: brief.authored_role as string, was: "recorded_by_nfr" } });
      return { versionNo: brief.version_no as number };
    }
    if (brief.status !== "draft") throw new AppError("brief_state", { detail: brief.status as string });
    if (expectedVersion !== undefined && expectedVersion !== brief.row_version) throw new AppError("version_mismatch");
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM requirement WHERE brief_id = $1", [id]);
    if (n === 0) throw new AppError("brief_incomplete", { detail: "no_requirements" });
    await tx.query("UPDATE brief SET status = 'superseded', updated_at = now(), row_version = row_version + 1 WHERE format_id = $1 AND status = 'confirmed'", [scope.formatId]);
    // Who stated the needs and when: the confirming PIC, today, unless the draft already says so.
    await tx.query(
      `UPDATE brief SET status = 'confirmed', confirmed_by = $2, confirmed_at = now(), conveyed_by = coalesce(conveyed_by, $3), conveyed_on = coalesce(conveyed_on, current_date),
              updated_at = now(), row_version = row_version + 1 WHERE id = $1`, [id, actor.accountId, actor.name]);
    if (brief.authored_by !== actor.accountId) await notify(tx, brief.authored_by as string, "notification.brief_confirmed", { format: scope.formatName, brand: scope.brandName }, `/dashboard/partners/${scope.organizationId}`);
    await recordAudit(tx, { action: "brief.confirm", objectType: "brief", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId,
      metadata: { formatId: scope.formatId, versionNo: brief.version_no as number, authoredRole: brief.authored_role as string } });
    return { versionNo: brief.version_no as number };
  });
}

const sourceSchema = z.object({
  conveyedBy: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  conveyedOn: z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date"),
  evidence: z.string({ error: "validation.evidence" }).trim().min(10, "validation.evidence").max(1000, "validation.too_long"),
});

/**
 * An Officer puts a draft in force for a company nobody has signed in for (DEC-429): the needs as the
 * company conveyed them to NFR, with who said it, when, and what backs it. The version is marked as
 * recorded by NFR. It is refused as soon as the company has an account: from then on only its PIC confirms.
 */
export async function recordBrief(actor: SessionActor, briefId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ versionNo: number }> {
  const id = parse(uuid, briefId);
  const v = parse(sourceSchema, input);
  if (v.conveyedOn > new Date().toISOString().slice(0, 10)) throw new AppError("invalid_input", { fieldErrors: { conveyedOn: "validation.date_not_future" } });
  // Decided outside the transaction, so that a denial stays in the audit trail.
  const [peek] = await db.query<{ organization_id: string }>("SELECT b.organization_id FROM brief r JOIN business_format f ON f.id = r.format_id JOIN brand b ON b.id = f.brand_id WHERE r.id = $1", [id]);
  if (!peek) throw new AppError("not_found");
  await authorize(db, actor, "brief.record", { organizationId: peek.organization_id, noAccount: !(await hasAccount(db, peek.organization_id)) }, ctx, { type: "brief", id });
  return transaction(async (tx) => {
    const { brief, scope } = await lockBrief(tx, id);
    // The organisation row is locked and looked at again: an account accepted for the company in the meantime is seen.
    await tx.query("SELECT id FROM organization WHERE id = $1 FOR UPDATE", [scope.organizationId]);
    if (await hasAccount(tx, scope.organizationId)) throw new AppError("forbidden", { detail: "company_has_account" });
    if (scope.formatStatus !== "active" || scope.lifecycle === "merged") throw new AppError("brief_state", { detail: "format_archived" });
    if (brief.status !== "draft") throw new AppError("brief_state", { detail: brief.status as string });
    if (expectedVersion !== undefined && expectedVersion !== brief.row_version) throw new AppError("version_mismatch");
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM requirement WHERE brief_id = $1", [id]);
    if (n === 0) throw new AppError("brief_incomplete", { detail: "no_requirements" });
    await tx.query("UPDATE brief SET status = 'superseded', updated_at = now(), row_version = row_version + 1 WHERE format_id = $1 AND status = 'confirmed'", [scope.formatId]);
    await tx.query(
      `UPDATE brief SET status = 'confirmed', basis = 'recorded_by_nfr', confirmed_at = now(), recorded_by = $2, recorded_at = now(), conveyed_by = $3, conveyed_on = $4::date, evidence = $5,
              updated_at = now(), row_version = row_version + 1 WHERE id = $1`, [id, actor.accountId, v.conveyedBy, v.conveyedOn, v.evidence]);
    // The audit trail says that a record was made on the company's behalf and on which day it was conveyed, not what was said.
    await recordAudit(tx, { action: "brief.record", objectType: "brief", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId,
      metadata: { formatId: scope.formatId, versionNo: brief.version_no as number, basis: "recorded_by_nfr", conveyedOn: v.conveyedOn } });
    return { versionNo: brief.version_no as number };
  });
}

/**
 * The tenant's PIC withdraws a confirmed version (G03). The format then has no brief in force
 * until another one is confirmed; the revoked version stays readable with its reason.
 * A draft is discarded with the same call.
 */
export async function revokeBrief(actor: SessionActor, briefId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, briefId);
  const v = parse(z.object({ reason: reasonText }), input);
  await transaction(async (tx) => {
    const { brief, scope } = await lockBrief(tx, id);
    const draft = brief.status === "draft";
    // A draft may be dropped by whoever may write it; a confirmed version only by the tenant's PIC.
    await authorize(tx, actor, draft ? "brief.draft" : "brief.confirm", { organizationId: scope.organizationId }, ctx, { type: "brief", id });
    if (brief.status !== "draft" && brief.status !== "confirmed") throw new AppError("brief_state", { detail: brief.status as string });
    await tx.query("UPDATE brief SET status = 'revoked', revoked_by = $2, revoked_at = now(), revoke_reason = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId, v.reason]);
    await recordAudit(tx, { action: draft ? "brief.discard" : "brief.revoke", objectType: "brief", objectId: id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", reason: v.reason, requestId: ctx.requestId,
      metadata: { formatId: scope.formatId, versionNo: brief.version_no as number } });
  });
}

export type ConfirmedBrief = { briefId: string; formatId: string; versionNo: number; confirmedAt: Date; requirements: { criterion: Criterion; operator: Operator; kind: RequirementKind; value: RequirementValue }[] };

/**
 * The only door matching (M3) may use: the confirmed version of a format, or null. Drafts, revoked
 * and superseded versions are never returned. Internal read: the caller authorizes its own action.
 */
export async function getConfirmedBrief(q: Db, formatId: string): Promise<ConfirmedBrief | null> {
  const [b] = await q.query<{ id: string; version_no: number; confirmed_at: Date }>("SELECT id, version_no, confirmed_at FROM brief WHERE format_id = $1 AND status = 'confirmed'", [formatId]);
  if (!b) return null;
  const reqs = await q.query<Raw>("SELECT criterion, operator, kind, value FROM requirement WHERE brief_id = $1 ORDER BY position", [b.id]);
  return { briefId: b.id, formatId, versionNo: b.version_no, confirmedAt: b.confirmed_at,
    requirements: reqs.filter((r) => isCriterion(r.criterion)).map((r) => ({ criterion: r.criterion as Criterion, operator: r.operator as Operator, kind: r.kind as RequirementKind, value: r.value as RequirementValue })) };
}
