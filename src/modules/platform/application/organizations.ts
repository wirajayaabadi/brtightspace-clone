/**
 * Organisation, onboarding and business profile use cases (AUTH-02, ORG-01, ORG-04, ORG-05).
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, transaction, type Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, z } from "../../../shared/validation.ts";
import { containsLevel3, isOnboardingStep, level1Schema, level2Schema, type OnboardingStep, organizationNameKey, organizationStepSchema, profileCompletion } from "../domain/profile.ts";
import { isExternal, organizationKindFor, type OrganizationKind } from "../domain/roles.ts";
import { authorize, notifyRole, type RequestContext, type SessionActor } from "./support.ts";

/** Safe projection of an organisation: what a non-member may see while looking for a claim candidate. */
export type OrganizationCandidate = { id: string; name: string; kind: OrganizationKind; verification: "unverified" | "verified" };

/**
 * Finds organisations by name for claim candidates. Returns the safe projection only.
 * A similar name never opens the organisation's data (BR-010): access follows an accepted claim.
 */
export async function searchOrganizations(actor: SessionActor, search: unknown, limit = 10, ctx: RequestContext = {}): Promise<OrganizationCandidate[]> {
  await authorize(db, actor, "organization.search", {}, ctx);
  const term = parse(z.string().trim().min(2, "validation.search").max(120, "validation.search"), search);
  const key = organizationNameKey(term);
  if (key.length < 2) return [];
  const kind = isExternal(actor.role) ? organizationKindFor(actor.role) : null;
  return db.query<OrganizationCandidate>(
    `SELECT id, name, kind, verification FROM organization
     WHERE name_key LIKE '%' || $1 || '%' AND kind <> 'pertamina_nfr' AND ($2::text IS NULL OR kind = $2) AND lifecycle <> 'merged'
     ORDER BY (name_key = $1) DESC, name LIMIT $3`,
    [key.replace(/[%_]/g, ""), kind, Math.min(Math.max(limit, 1), 100)],
  );
}

/** Safe projection of one organisation, for the review step of a membership claim. */
export async function getOrganizationCandidate(actor: SessionActor, id: unknown, ctx: RequestContext = {}): Promise<OrganizationCandidate | null> {
  await authorize(db, actor, "organization.search", {}, ctx);
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.query<OrganizationCandidate>("SELECT id, name, kind, verification FROM organization WHERE id = $1 AND kind <> 'pertamina_nfr'", [id]);
  return row ?? null;
}

export type OnboardingState = { step: OnboardingStep; completed: boolean; draft: Record<string, unknown>; stepNumber: number; totalSteps: number };

const stepsFor = (draft: Record<string, unknown>): OnboardingStep[] =>
  (draft.organization as { mode?: string } | undefined)?.mode === "existing" ? ["organization", "review"] : ["organization", "profile", "review"];

export async function getOnboarding(actor: SessionActor): Promise<OnboardingState> {
  const [row] = await db.query<{ current_step: string; draft: Record<string, unknown>; completed_at: Date | null }>("SELECT current_step, draft, completed_at FROM onboarding WHERE account_id = $1", [actor.accountId]);
  const draft = row?.draft ?? {};
  const steps = stepsFor(draft);
  const step = row && isOnboardingStep(row.current_step) && steps.includes(row.current_step) ? row.current_step : "organization";
  return { step, completed: !!row?.completed_at || !isExternal(actor.role), draft, stepNumber: steps.indexOf(step) + 1, totalSteps: steps.length };
}

async function saveDraft(q: Db, accountId: string, key: string, value: unknown, nextStep: OnboardingStep): Promise<void> {
  const rows = await q.query(
    `UPDATE onboarding SET draft = draft || jsonb_build_object($2::text, $3::jsonb), current_step = $4, updated_at = now()
     WHERE account_id = $1 AND completed_at IS NULL RETURNING account_id`,
    [accountId, key, JSON.stringify(value), nextStep],
  );
  if (!rows.length) throw new AppError("conflict", { detail: "onboarding_already_completed" });
}

function assertOnboarding(actor: SessionActor): void {
  if (!isExternal(actor.role)) throw new AppError("forbidden", { detail: "no_onboarding_for_role" });
}

/** Step 1. Saves the choice (new organisation or claim on an existing one) so the user can resume later. */
export async function saveOrganizationStep(actor: SessionActor, input: unknown): Promise<{ next: OnboardingStep; candidates: OrganizationCandidate[] }> {
  assertOnboarding(actor);
  const data = parse(organizationStepSchema, input);
  const kind = organizationKindFor(actor.role);
  let candidates: OrganizationCandidate[] = [];
  if (data.mode === "existing") {
    const [org] = await db.query("SELECT id FROM organization WHERE id = $1 AND kind = $2", [data.organizationId, kind]);
    if (!org) throw new AppError("not_found");
  } else {
    // Look-alikes are shown to the user and to the reviewer. They are never merged automatically.
    candidates = await db.query<OrganizationCandidate>("SELECT id, name, kind, verification FROM organization WHERE name_key = $1 AND kind = $2 LIMIT 5", [organizationNameKey(data.organizationName), kind]);
  }
  const next: OnboardingStep = data.mode === "existing" ? "review" : "profile";
  await saveDraft(db, actor.accountId, "organization", data, next);
  return { next, candidates };
}

/** Step 2. Level 1 profile, adapted to the role. Financial (Level 3) fields are refused. */
export async function saveProfileStep(actor: SessionActor, input: unknown): Promise<{ next: OnboardingStep }> {
  assertOnboarding(actor);
  if (typeof input === "object" && input !== null && containsLevel3(input as Record<string, unknown>)) throw new AppError("invalid_input", { fieldErrors: { _: "validation.level3_not_accepted" } });
  const data = parse(level1Schema(actor.role), input);
  await saveDraft(db, actor.accountId, "profile", data, "review");
  return { next: "review" };
}

export async function goToOnboardingStep(actor: SessionActor, step: unknown): Promise<void> {
  assertOnboarding(actor);
  if (!isOnboardingStep(step)) throw new AppError("invalid_input");
  const state = await getOnboarding(actor);
  if (state.completed) throw new AppError("conflict", { detail: "onboarding_already_completed" });
  if (step === "profile" && !state.draft.organization) throw new AppError("conflict");
  if (step === "review" && (!state.draft.organization || (stepsFor(state.draft).includes("profile") && !state.draft.profile))) throw new AppError("conflict");
  await db.query("UPDATE onboarding SET current_step = $2, updated_at = now() WHERE account_id = $1", [actor.accountId, step]);
}

/**
 * Final step. In one transaction: create the organisation with the actor as PIC and an identity
 * claim for review, or submit a membership claim on an existing organisation. A new organisation
 * starts Unverified (business rule 14). A membership claim gives no access until accepted.
 */
export async function completeOnboarding(actor: SessionActor, ctx: RequestContext = {}): Promise<{ organizationId: string | null; claimId: string }> {
  assertOnboarding(actor);
  return transaction(async (tx) => {
    const [row] = await tx.query<{ draft: Record<string, unknown>; completed_at: Date | null }>("SELECT draft, completed_at FROM onboarding WHERE account_id = $1 FOR UPDATE", [actor.accountId]);
    if (!row) throw new AppError("not_found");
    if (row.completed_at) throw new AppError("conflict", { detail: "onboarding_already_completed" });
    const organization = parse(organizationStepSchema, row.draft.organization);
    const kind = organizationKindFor(actor.role)!;
    let organizationId: string | null = null;
    let claimId: string;
    if (organization.mode === "new") {
      const profile = parse(level1Schema(actor.role), row.draft.profile);
      const key = organizationNameKey(organization.organizationName);
      const [{ n: lookalikes }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM organization WHERE name_key = $1 AND kind = $2", [key, kind]);
      [{ id: organizationId }] = await tx.query<{ id: string }>("INSERT INTO organization (name, name_key, kind, created_by) VALUES ($1, $2, $3, $4) RETURNING id", [organization.organizationName, key, kind, actor.accountId]);
      await tx.query("INSERT INTO membership (organization_id, account_id, is_pic) VALUES ($1, $2, true)", [organizationId, actor.accountId]);
      const { businessType, scale, ...rest } = profile;
      await tx.query("INSERT INTO business_profile (organization_id, business_type, scale, level1, updated_by) VALUES ($1, $2, $3, $4, $5)", [organizationId, businessType, scale, JSON.stringify(rest), actor.accountId]);
      [{ id: claimId }] = await tx.query<{ id: string }>(
        "INSERT INTO claim (kind, account_id, organization_id, evidence_note) VALUES ('organization_identity', $1, $2, $3) RETURNING id",
        [actor.accountId, organizationId, `[system] New organisation registered through onboarding. Existing look-alike names: ${lookalikes}.`],
      );
      await recordAudit(tx, { action: "organization.create", objectType: "organization", objectId: organizationId, actor, organizationId, metadata: { kind, lookalikes }, requestId: ctx.requestId });
    } else {
      [{ id: claimId }] = await tx.query<{ id: string }>(
        "INSERT INTO claim (kind, account_id, organization_id, evidence_note) VALUES ('organization_membership', $1, $2, $3) RETURNING id",
        [actor.accountId, organization.organizationId, organization.evidenceNote],
      );
    }
    await tx.query("UPDATE onboarding SET completed_at = now(), current_step = 'review', updated_at = now() WHERE account_id = $1", [actor.accountId]);
    await recordAudit(tx, { action: "claim.submit", objectType: "claim", objectId: claimId, actor, organizationId: organizationId ?? (organization.mode === "existing" ? organization.organizationId : null), metadata: { kind: organization.mode === "new" ? "organization_identity" : "organization_membership" }, requestId: ctx.requestId });
    await notifyRole(tx, "officer", "notification.claim_submitted", { name: actor.name }, "/dashboard/reviews");
    return { organizationId, claimId };
  });
}

export type OrganizationView = {
  id: string; name: string; kind: OrganizationKind; verification: "unverified" | "verified"; verifiedAt: Date | null; version: number;
  members: { accountId: string; name: string; email: string; isPic: boolean; since: Date }[];
  profile: { id: string; businessType: string; scale: string; level1: Record<string, unknown>; level2: Record<string, unknown>; version: number } | null;
  completion: { percent: number; level1Done: boolean; missingLevel2: string[] };
};

/** The actor's own organisation, with members and business profile. Other organisations are not readable here. */
export async function getMyOrganization(actor: SessionActor): Promise<OrganizationView | null> {
  if (!actor.organizationId) return null;
  const [org] = await db.query<{ id: string; name: string; kind: OrganizationKind; verification: "unverified" | "verified"; verified_at: Date | null; row_version: number }>("SELECT id, name, kind, verification, verified_at, row_version FROM organization WHERE id = $1", [actor.organizationId]);
  if (!org) return null;
  const members = await db.query<{ account_id: string; name: string; email: string; is_pic: boolean; starts_at: Date }>(
    "SELECT a.id AS account_id, a.name, a.email::text AS email, m.is_pic, m.starts_at FROM membership m JOIN account a ON a.id = m.account_id WHERE m.organization_id = $1 AND m.ends_at IS NULL ORDER BY m.is_pic DESC, m.starts_at",
    [org.id],
  );
  const [p] = await db.query<{ id: string; business_type: string; scale: string; level1: Record<string, unknown>; level2: Record<string, unknown>; version: number }>("SELECT id, business_type, scale, level1, level2, version FROM business_profile WHERE organization_id = $1", [org.id]);
  const level1 = p ? { businessType: p.business_type, scale: p.scale, ...p.level1 } : {};
  return {
    id: org.id, name: org.name, kind: org.kind, verification: org.verification, verifiedAt: org.verified_at, version: org.row_version,
    members: members.map((m) => ({ accountId: m.account_id, name: m.name, email: m.email, isPic: m.is_pic, since: m.starts_at })),
    profile: p ? { id: p.id, businessType: p.business_type, scale: p.scale, level1: p.level1, level2: p.level2, version: p.version } : null,
    completion: profileCompletion(actor.role, level1, p?.level2 ?? {}),
  };
}

/**
 * Updates the business profile. Only the PIC of the organisation may do this. Level 1 and
 * Level 2 are validated separately; Level 3 fields are refused instead of being stored (BR-011).
 */
export async function updateBusinessProfile(actor: SessionActor, input: { level1?: unknown; level2?: unknown }, ctx: RequestContext = {}): Promise<{ profileId: string; version: number }> {
  await authorize(db, actor, "organization.profile.update", { organizationId: actor.organizationId }, ctx, { type: "business_profile" });
  for (const part of [input.level1, input.level2]) {
    if (typeof part === "object" && part !== null && containsLevel3(part as Record<string, unknown>)) throw new AppError("invalid_input", { fieldErrors: { _: "validation.level3_not_accepted" } });
  }
  const level1 = input.level1 === undefined ? undefined : parse(level1Schema(actor.role), input.level1);
  const level2 = input.level2 === undefined ? undefined : parse(level2Schema(actor.role), input.level2);
  return transaction(async (tx) => {
    const [current] = await tx.query<{ id: string }>("SELECT id FROM business_profile WHERE organization_id = $1 FOR UPDATE", [actor.organizationId]);
    if (!current && !level1) throw new AppError("conflict", { detail: "level1_required_first" });
    let row: { id: string; version: number };
    if (!current) {
      const { businessType, scale, ...rest } = level1!;
      [row] = await tx.query<{ id: string; version: number }>(
        "INSERT INTO business_profile (organization_id, business_type, scale, level1, level2, updated_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, version",
        [actor.organizationId, businessType, scale, JSON.stringify(rest), JSON.stringify(level2 ?? {}), actor.accountId],
      );
    } else {
      const { businessType, scale, ...rest } = level1 ?? { businessType: undefined, scale: undefined };
      [row] = await tx.query<{ id: string; version: number }>(
        `UPDATE business_profile SET business_type = COALESCE($2, business_type), scale = COALESCE($3, scale),
           level1 = COALESCE($4::jsonb, level1), level2 = COALESCE($5::jsonb, level2), version = version + 1, updated_by = $6, updated_at = now()
         WHERE id = $1 RETURNING id, version`,
        [current.id, businessType ?? null, scale ?? null, level1 ? JSON.stringify(rest) : null, level2 ? JSON.stringify(level2) : null, actor.accountId],
      );
    }
    await recordAudit(tx, { action: "organization.profile_update", objectType: "business_profile", objectId: row.id, actor, organizationId: actor.organizationId, metadata: { version: row.version, level1: !!level1, level2: !!level2 }, requestId: ctx.requestId });
    return { profileId: row.id, version: row.version };
  });
}
