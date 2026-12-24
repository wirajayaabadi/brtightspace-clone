/**
 * Brands, business formats and strategic partner review (PRT-02, PRT-03).
 *
 * One company holds several brands, one brand several formats (business rules 3 and 4). A tenant's
 * PIC manages the brands of its own organisation; an Officer keeps those of a prospect until the
 * company signs in. Strategic classification is proposed by an Officer and decided by a Manager.
 * A rejection keeps its reason and removes nothing.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { note as noteText, parse, reason as reasonText, uuid, z } from "../../../shared/validation.ts";
import { recordChanges } from "../../governance/index.ts";
import { authorize, BUSINESS_TYPES, type BusinessType, notify, notifyRole, organizationNameKey, type RequestContext, type SessionActor } from "../../platform/index.ts";

export type FormatView = { id: string; name: string; description: string | null; status: "active" | "archived"; brief: { confirmedVersion: number | null; confirmedAt: Date | null; /** Who put the version in force; `recorded_by_nfr` until the company's PIC confirms it (DEC-429). */ basis: "tenant" | "recorded_by_nfr" | null; hasDraft: boolean; draftBy: string | null }; version: number };
export type BrandView = {
  id: string; organizationId: string; organizationName: string; name: string; category: BusinessType; description: string | null;
  strategic: "none" | "proposed" | "strategic"; status: "active" | "archived"; isSynthetic: boolean; formats: FormatView[]; version: number;
};
export type ReviewView = {
  id: string; brand: { id: string; name: string; category: string }; organization: { id: string; name: string }; status: "proposed" | "approved" | "rejected" | "withdrawn";
  reason: string; proposedBy: string | null; proposedById: string; decidedBy: string | null; decidedAt: Date | null; decisionReason: string | null; createdAt: Date; version: number;
};

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const nameSchema = z.string({ error: "validation.brand_name" }).trim().min(2, "validation.brand_name").max(80, "validation.brand_name");
const description = z.string().trim().max(500, "validation.too_long").optional().transform((v) => (v ? v : null));
const brandSchema = z.object({ name: nameSchema, category: z.enum(BUSINESS_TYPES, { error: "validation.required" }), description });
const formatSchema = z.object({ name: nameSchema, description });

type Owner = { id: string; kind: string; lifecycle: string };
/** Locks nothing; returns who owns the brand tree so the policy can decide. */
async function ownerOf(q: Db, organizationId: string): Promise<Owner> {
  const [o] = await q.query<Owner>("SELECT id, kind, lifecycle FROM organization WHERE id = $1", [organizationId]);
  if (!o || o.kind !== "corporate_tenant") throw new AppError("not_found");
  if (o.lifecycle === "merged") throw new AppError("merge_state", { detail: "merged" });
  return o;
}
const target = (o: Owner) => ({ organizationId: o.id, prospect: o.lifecycle === "prospect" });

type Raw = Record<string, unknown>;

/**
 * Read check for one object reached by its identifier. The denial is audited as usual, but the
 * caller is told "not found": an identifier tried from outside reveals nothing about other companies.
 */
export async function authorizeRead(actor: SessionActor, organizationId: string, ctx: RequestContext, object: { type: string; id: string }): Promise<void> {
  try {
    await authorize(db, actor, "brief.read", { organizationId }, ctx, object);
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
}

/** Brand tree of one organisation. Readers: its own members and NFR. */
export async function listBrands(actor: SessionActor, organizationId: unknown, ctx: RequestContext = {}, options: { includeArchived?: boolean } = {}): Promise<BrandView[]> {
  const orgId = parse(uuid, organizationId);
  await authorize(db, actor, "brief.read", { organizationId: orgId }, ctx, { type: "organization", id: orgId });
  return loadBrands(db, "b.organization_id = $1", [orgId], options.includeArchived ?? false);
}

export async function getBrand(actor: SessionActor, brandId: unknown, ctx: RequestContext = {}): Promise<BrandView> {
  const id = parse(uuid, brandId);
  const [b] = await loadBrands(db, "b.id = $1", [id], true);
  // Same answer for "does not exist" and "belongs to someone else": the caller learns nothing about other companies.
  if (!b) throw new AppError("not_found");
  await authorizeRead(actor, b.organizationId, ctx, { type: "brand", id });
  return b;
}

async function loadBrands(q: Db, where: string, params: unknown[], includeArchived: boolean): Promise<BrandView[]> {
  const brands = await q.query<Raw>(
    `SELECT b.*, o.name AS organization_name FROM brand b JOIN organization o ON o.id = b.organization_id
     WHERE ${where} ${includeArchived ? "" : "AND b.status = 'active'"} ORDER BY (b.status = 'active') DESC, b.name, b.id`, params);
  if (brands.length === 0) return [];
  const formats = await q.query<Raw>(
    `SELECT f.*, c.version_no AS confirmed_version, c.confirmed_at, c.basis AS confirmed_basis, d.id AS draft_id, d.authored_role AS draft_by
     FROM business_format f
     LEFT JOIN brief c ON c.format_id = f.id AND c.status = 'confirmed'
     LEFT JOIN brief d ON d.format_id = f.id AND d.status = 'draft'
     WHERE f.brand_id = ANY($1::uuid[]) ${includeArchived ? "" : "AND f.status = 'active'"} ORDER BY (f.status = 'active') DESC, f.name, f.id`, [brands.map((b) => b.id)]);
  return brands.map((b) => ({
    id: b.id as string, organizationId: b.organization_id as string, organizationName: b.organization_name as string, name: b.name as string, category: b.category as BusinessType,
    description: (b.description as string) ?? null, strategic: b.strategic as BrandView["strategic"], status: b.status as BrandView["status"], isSynthetic: b.is_synthetic as boolean, version: b.row_version as number,
    formats: formats.filter((f) => f.brand_id === b.id).map((f) => ({
      id: f.id as string, name: f.name as string, description: (f.description as string) ?? null, status: f.status as FormatView["status"], version: f.row_version as number,
      brief: { confirmedVersion: (f.confirmed_version as number) ?? null, confirmedAt: (f.confirmed_at as Date) ?? null, basis: (f.confirmed_basis as "tenant" | "recorded_by_nfr") ?? null, hasDraft: !!f.draft_id, draftBy: (f.draft_by as string) ?? null },
    })),
  }));
}

export async function createBrand(actor: SessionActor, organizationId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const orgId = parse(uuid, organizationId);
  const owner = await ownerOf(db, orgId);
  await authorize(db, actor, "brand.manage", target(owner), ctx, { type: "organization", id: orgId });
  const v = parse(brandSchema, input);
  return transaction(async (tx) => {
    try {
      const [b] = await tx.query<{ id: string }>(
        "INSERT INTO brand (organization_id, name, name_key, category, description, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        [orgId, v.name, organizationNameKey(v.name), v.category, v.description, actor.accountId]);
      await recordAudit(tx, { action: "brand.create", objectType: "brand", objectId: b.id, actor: who(actor), organizationId: orgId, outcome: "success", requestId: ctx.requestId, metadata: { category: v.category } });
      return { id: b.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("name_taken", { fieldErrors: { name: "validation.name_in_use" } });
      throw e;
    }
  });
}

async function lockBrand(tx: Db, brandId: string): Promise<{ brand: Raw; owner: Owner }> {
  const [brand] = await tx.query<Raw>("SELECT * FROM brand WHERE id = $1 FOR UPDATE", [brandId]);
  if (!brand) throw new AppError("not_found");
  return { brand, owner: await ownerOf(tx, brand.organization_id as string) };
}

/**
 * Changing a brand's category changes which NFR category weights apply to it later (M3). It does
 * not touch the weights themselves, nor any brief.
 */
export async function updateBrand(actor: SessionActor, brandId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<void> {
  const id = parse(uuid, brandId);
  const v = parse(brandSchema, input);
  await transaction(async (tx) => {
    const { brand, owner } = await lockBrand(tx, id);
    await authorize(tx, actor, "brand.manage", target(owner), ctx, { type: "brand", id });
    if (brand.status !== "active") throw new AppError("conflict", { detail: "archived" });
    if (expectedVersion !== undefined && expectedVersion !== brand.row_version) throw new AppError("version_mismatch");
    const changes = ([["name", brand.name, v.name], ["category", brand.category, v.category], ["description", brand.description ?? null, v.description]] as const).filter(([, a, b]) => a !== b);
    if (changes.length === 0) return;
    try {
      await tx.query("UPDATE brand SET name = $2, name_key = $3, category = $4, description = $5, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
        [id, v.name, organizationNameKey(v.name), v.category, v.description]);
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("name_taken", { fieldErrors: { name: "validation.name_in_use" } });
      throw e;
    }
    await recordChanges(tx, changes.map(([field, oldValue, newValue]) => ({ objectType: "brand", objectId: id, field, oldValue, newValue, kind: "update" as const, actor: who(actor), requestId: ctx.requestId })));
    await recordAudit(tx, { action: "brand.update", objectType: "brand", objectId: id, actor: who(actor), organizationId: owner.id, outcome: "success", requestId: ctx.requestId, metadata: { fields: changes.map((c) => c[0]).join(",") } });
  });
}

/** Archiving hides a brand from pickers. Its formats, briefs and review history stay. */
export async function archiveBrand(actor: SessionActor, brandId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, brandId);
  const v = parse(z.object({ reason: reasonText }), input);
  await transaction(async (tx) => {
    const { brand, owner } = await lockBrand(tx, id);
    await authorize(tx, actor, "brand.manage", target(owner), ctx, { type: "brand", id });
    if (brand.status !== "active") return;
    const [open] = await tx.query("SELECT 1 FROM partner_review WHERE brand_id = $1 AND status = 'proposed'", [id]);
    if (open) throw new AppError("review_open");
    await tx.query("UPDATE brand SET status = 'archived', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await recordChanges(tx, [{ objectType: "brand", objectId: id, field: "status", oldValue: "active", newValue: "archived", kind: "update", actor: who(actor), reason: v.reason, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "brand.archive", objectType: "brand", objectId: id, actor: who(actor), organizationId: owner.id, outcome: "success", reason: v.reason, requestId: ctx.requestId });
  });
}

export async function createFormat(actor: SessionActor, brandId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, brandId);
  const v = parse(formatSchema, input);
  return transaction(async (tx) => {
    const { brand, owner } = await lockBrand(tx, id);
    await authorize(tx, actor, "brand.manage", target(owner), ctx, { type: "brand", id });
    if (brand.status !== "active") throw new AppError("conflict", { detail: "archived" });
    try {
      const [f] = await tx.query<{ id: string }>("INSERT INTO business_format (brand_id, name, name_key, description, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
        [id, v.name, organizationNameKey(v.name), v.description, actor.accountId]);
      await recordAudit(tx, { action: "format.create", objectType: "business_format", objectId: f.id, actor: who(actor), organizationId: owner.id, outcome: "success", requestId: ctx.requestId, metadata: { brandId: id } });
      return { id: f.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("name_taken", { fieldErrors: { name: "validation.name_in_use" } });
      throw e;
    }
  });
}

export async function updateFormat(actor: SessionActor, formatId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, formatId);
  const v = parse(formatSchema.extend({ archive: z.coerce.boolean().default(false) }), input);
  await transaction(async (tx) => {
    const [f] = await tx.query<Raw>("SELECT * FROM business_format WHERE id = $1 FOR UPDATE", [id]);
    if (!f) throw new AppError("not_found");
    const { owner } = await lockBrand(tx, f.brand_id as string);
    await authorize(tx, actor, "brand.manage", target(owner), ctx, { type: "business_format", id });
    if (f.status !== "active") throw new AppError("conflict", { detail: "archived" });
    try {
      await tx.query("UPDATE business_format SET name = $2, name_key = $3, description = $4, status = $5, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
        [id, v.name, organizationNameKey(v.name), v.description, v.archive ? "archived" : "active"]);
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("name_taken", { fieldErrors: { name: "validation.name_in_use" } });
      throw e;
    }
    await recordAudit(tx, { action: v.archive ? "format.archive" : "format.update", objectType: "business_format", objectId: id, actor: who(actor), organizationId: owner.id, outcome: "success", requestId: ctx.requestId });
  });
}

// ---------------------------------------------------------------------------------------------
// Strategic partner review
// ---------------------------------------------------------------------------------------------

const REVIEW = `SELECT r.*, b.name AS brand_name, b.category, o.id AS organization_id, o.name AS organization_name, p.name AS proposed_by_name, d.name AS decided_by_name
  FROM partner_review r JOIN brand b ON b.id = r.brand_id JOIN organization o ON o.id = b.organization_id
  LEFT JOIN account p ON p.id = r.proposed_by LEFT JOIN account d ON d.id = r.decided_by`;
const toReview = (r: Raw): ReviewView => ({
  id: r.id as string, brand: { id: r.brand_id as string, name: r.brand_name as string, category: r.category as string }, organization: { id: r.organization_id as string, name: r.organization_name as string },
  status: r.status as ReviewView["status"], reason: r.reason as string, proposedBy: (r.proposed_by_name as string) ?? null, proposedById: r.proposed_by as string,
  decidedBy: (r.decided_by_name as string) ?? null, decidedAt: (r.decided_at as Date) ?? null, decisionReason: (r.decision_reason as string) ?? null, createdAt: r.created_at as Date, version: r.row_version as number,
});

export async function listReviews(actor: SessionActor, filter: { status?: string; brandId?: string } = {}, ctx: RequestContext = {}): Promise<ReviewView[]> {
  await authorize(db, actor, "partner.read", {}, ctx, { type: "partner_review" });
  const f = parse(z.object({ status: z.enum(["proposed", "approved", "rejected", "withdrawn", "all"]).default("proposed"), brandId: uuid.optional() }), filter);
  const rows = await db.query<Raw>(`${REVIEW} WHERE ($1 = 'all' OR r.status = $1) AND ($2::uuid IS NULL OR r.brand_id = $2) ORDER BY r.created_at DESC LIMIT 200`, [f.status, f.brandId ?? null]);
  return rows.map(toReview);
}

export async function proposeStrategic(actor: SessionActor, brandId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  await authorize(db, actor, "brand.review.propose", {}, ctx, { type: "brand" });
  const id = parse(uuid, brandId);
  const v = parse(z.object({ reason: noteText }), input);
  return transaction(async (tx) => {
    const { brand, owner } = await lockBrand(tx, id);
    if (brand.status !== "active") throw new AppError("conflict", { detail: "archived" });
    if (brand.strategic === "strategic") throw new AppError("conflict", { detail: "already_strategic" });
    const [open] = await tx.query("SELECT 1 FROM partner_review WHERE brand_id = $1 AND status = 'proposed'", [id]);
    if (open) throw new AppError("review_open");
    const [r] = await tx.query<{ id: string }>("INSERT INTO partner_review (brand_id, reason, proposed_by) VALUES ($1, $2, $3) RETURNING id", [id, v.reason, actor.accountId]);
    await tx.query("UPDATE brand SET strategic = 'proposed', updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await notifyRole(tx, "manager", "notification.strategic_proposed", { brand: brand.name as string }, `/dashboard/partners/reviews`);
    await recordAudit(tx, { action: "brand.review.propose", objectType: "partner_review", objectId: r.id, actor: who(actor), organizationId: owner.id, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { brandId: id } });
    return { id: r.id };
  });
}

const decisionSchema = z.object({ decision: z.enum(["approve", "reject"], { error: "validation.required" }), reason: reasonText });

/**
 * Manager decision. Approval marks the brand strategic. Rejection returns it to "none" and keeps
 * the proposal with both reasons; brands, formats, briefs and source links are not touched (AC-025).
 */
export async function decideStrategic(actor: SessionActor, reviewId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<void> {
  const id = parse(uuid, reviewId);
  const v = parse(decisionSchema, input);
  await transaction(async (tx) => {
    const [r] = await tx.query<Raw>("SELECT * FROM partner_review WHERE id = $1 FOR UPDATE", [id]);
    if (!r) throw new AppError("not_found");
    await authorize(tx, actor, "brand.review.decide", { accountId: r.proposed_by as string }, ctx, { type: "partner_review", id });
    if (r.status !== "proposed") throw new AppError("claim_decided");
    if (expectedVersion !== undefined && expectedVersion !== r.row_version) throw new AppError("version_mismatch");
    const { brand, owner } = await lockBrand(tx, r.brand_id as string);
    const approved = v.decision === "approve";
    await tx.query("UPDATE partner_review SET status = $2, decided_by = $3, decided_at = now(), decision_reason = $4, row_version = row_version + 1 WHERE id = $1",
      [id, approved ? "approved" : "rejected", actor.accountId, v.reason]);
    await tx.query("UPDATE brand SET strategic = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [brand.id, approved ? "strategic" : "none"]);
    await recordChanges(tx, [{ objectType: "brand", objectId: brand.id as string, field: "strategic", oldValue: "proposed", newValue: approved ? "strategic" : "none", kind: "update", actor: who(actor), reason: v.reason, requestId: ctx.requestId }]);
    await notify(tx, r.proposed_by as string, approved ? "notification.strategic_approved" : "notification.strategic_rejected", { brand: brand.name as string }, `/dashboard/partners/${owner.id}`);
    await recordAudit(tx, { action: "brand.review.decide", objectType: "partner_review", objectId: id, actor: who(actor), organizationId: owner.id, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { brandId: brand.id as string, decision: v.decision } });
  });
}
