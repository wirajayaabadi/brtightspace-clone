/**
 * Authentication use cases: registration, activation, login, logout, sessions, recovery.
 * Every state change and its audit event are written in one transaction.
 */
import crypto from "node:crypto";
import { recordAudit } from "../../../shared/audit.ts";
import { config } from "../../../shared/config.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { email, locale, parse, personName, z } from "../../../shared/validation.ts";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "../domain/password.ts";
import { type AccountState, isExternal, type OrganizationKind, type Role, SELF_REGISTER_ROLES } from "../domain/roles.ts";
import { digest, isTokenShaped, newToken } from "../domain/tokens.ts";
import { issueLink, type LinkKind, queueMail, type RequestContext, revokeSessions, type SessionActor } from "./support.ts";

const passwordField = z.string({ error: "validation.password_required" }).min(1, "validation.password_required").max(200, "validation.password_too_long");

function assertPassword(password: string, identity: { email?: string }): void {
  const problem = checkPasswordPolicy(password, identity);
  if (problem) throw new AppError("weak_password", { fieldErrors: { password: `validation.password_${problem}` } });
}

// ------------------------------------------------------------------ registration

const registrationSchema = z.object({
  role: z.string({ error: "validation.role" }),
  name: personName,
  email,
  password: passwordField,
  locale: locale.default("id"),
});

/**
 * Self-registration for Corporate Tenant and Dealer Owner only (BR-004). The role is checked on
 * the server: a request for an internal role is refused and audited, whatever the browser sent.
 */
export async function register(input: unknown, ctx: RequestContext = {}): Promise<{ accountId: string; state: AccountState }> {
  const data = parse(registrationSchema, input);
  if (!(SELF_REGISTER_ROLES as readonly string[]).includes(data.role)) {
    await recordAudit(db, { action: "account.register", objectType: "account", outcome: "denied", reason: "role_not_self_registrable", metadata: { role: data.role.slice(0, 20) }, requestId: ctx.requestId });
    throw new AppError("role_not_allowed", { fieldErrors: { role: "validation.role" } });
  }
  assertPassword(data.password, { email: data.email });
  const role = data.role as Role;
  return transaction(async (tx) => {
    let accountId: string;
    try {
      [{ id: accountId }] = await tx.query<{ id: string }>(
        `INSERT INTO account (email, name, role, state, password_hash, locale) VALUES ($1, $2, $3, 'pending_verification', $4, $5) RETURNING id`,
        [data.email, data.name, role, hashPassword(data.password), data.locale],
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("email_taken", { fieldErrors: { email: "validation.email_taken" } });
      throw e;
    }
    await tx.query("INSERT INTO onboarding (account_id) VALUES ($1)", [accountId]);
    const link = await issueLink(tx, { accountId, kind: "verify_email", ttlMinutes: config().authLinkTtlMinutes });
    await queueMail(tx, { kind: "verify_email", to: data.email, locale: data.locale, name: data.name, link: link.url });
    await recordAudit(tx, { action: "account.register", objectType: "account", objectId: accountId, actor: { accountId, role }, metadata: { role }, requestId: ctx.requestId });
    return { accountId, state: "pending_verification" as const };
  });
}

/** Sends a fresh verification link. The answer is the same whether or not the address is known. */
export async function resendVerification(input: unknown, ctx: RequestContext = {}): Promise<{ accepted: true }> {
  const data = parse(z.object({ email }), input);
  await transaction(async (tx) => {
    const [account] = await tx.query<{ id: string; name: string; locale: string; role: Role }>("SELECT id, name, locale, role FROM account WHERE email = $1 AND state = 'pending_verification'", [data.email]);
    if (!account) return;
    const link = await issueLink(tx, { accountId: account.id, kind: "verify_email", ttlMinutes: config().authLinkTtlMinutes });
    await queueMail(tx, { kind: "verify_email", to: data.email, locale: account.locale, name: account.name, link: link.url });
    await recordAudit(tx, { action: "account.resend_verification", objectType: "account", objectId: account.id, actor: { accountId: account.id, role: account.role }, requestId: ctx.requestId });
  });
  return { accepted: true };
}

// ------------------------------------------------------------------ one-time links

type LinkRow = { id: string; kind: LinkKind; account_id: string; subject_ref: string | null; email: string; name: string; role: Role; state: AccountState; locale: string };

async function findUsableLink(q: Db, token: unknown, kinds: LinkKind[], lock: boolean): Promise<LinkRow> {
  if (!isTokenShaped(token)) throw new AppError("link_invalid");
  const [row] = await q.query<LinkRow>(
    `SELECT l.id, l.kind, l.account_id, l.subject_ref, a.email::text AS email, a.name, a.role, a.state, a.locale
     FROM auth_link l JOIN account a ON a.id = l.account_id
     WHERE l.token_digest = $1 AND l.kind = ANY($2) AND l.consumed_at IS NULL AND l.expires_at > now() AND a.state <> 'deactivated'
     ${lock ? "FOR UPDATE OF l, a" : ""}`,
    [digest(token), kinds],
  );
  if (!row) throw new AppError("link_invalid");
  return row;
}

const maskEmail = (address: string): string => address.replace(/^(.).*(@.*)$/, "$1***$2");

/** What the activation page needs to render, without consuming the link. */
export async function inspectLink(token: unknown): Promise<{ kind: LinkKind; needsPassword: boolean; emailHint: string; role: Role; needsName: boolean }> {
  const link = await findUsableLink(db, token, ["verify_email", "invitation", "pic_transfer"], false);
  return { kind: link.kind, needsPassword: link.state === "invited", emailHint: maskEmail(link.email), role: link.role, needsName: link.state === "invited" };
}

const activationSchema = z.object({ token: z.string(), password: passwordField.optional(), name: personName.optional() });

/**
 * Consumes a verification, invitation or PIC-transfer link (one use only, NFR-09).
 * An invitation is bound to the invited address: it activates that account and no other, and it
 * is refused while a different account is signed in (BR-004).
 */
export async function activate(input: unknown, signedInAccountId: string | null = null, ctx: RequestContext = {}): Promise<{ state: AccountState; kind: LinkKind; role: Role }> {
  const data = parse(activationSchema, input);
  return transaction(async (tx) => {
    const link = await findUsableLink(tx, data.token, ["verify_email", "invitation", "pic_transfer"], true);
    const actor = { accountId: link.account_id, role: link.role };
    if (link.kind !== "verify_email" && signedInAccountId && signedInAccountId !== link.account_id) {
      await recordAudit(tx, { action: "account.activate", objectType: "account", objectId: link.account_id, outcome: "denied", reason: "link_bound_to_other_email", metadata: { kind: link.kind }, requestId: ctx.requestId });
      // Committed on purpose: the denial must stay in the audit trail.
      return { denied: true as const };
    }
    if (link.state === "invited") {
      if (!data.password) throw new AppError("invalid_input", { fieldErrors: { password: "validation.password_required" } });
      assertPassword(data.password, { email: link.email });
      await tx.query(
        `UPDATE account SET state = 'active', password_hash = $2, name = COALESCE($3, name), email_verified_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1`,
        [link.account_id, hashPassword(data.password), data.name ?? null],
      );
    } else if (link.state === "pending_verification") {
      await tx.query("UPDATE account SET state = 'active', email_verified_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [link.account_id]);
    }
    if (link.kind === "pic_transfer") {
      const updated = await tx.query("UPDATE pic_transfer SET status = 'accepted', accepted_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1 AND status = 'requested' RETURNING organization_id", [link.subject_ref]);
      if (!updated.length) throw new AppError("link_invalid");
      await recordAudit(tx, { action: "pic_transfer.accept", objectType: "pic_transfer", objectId: link.subject_ref, actor, organizationId: updated[0].organization_id as string, requestId: ctx.requestId });
    }
    await tx.query("UPDATE auth_link SET consumed_at = now() WHERE id = $1", [link.id]);
    await recordAudit(tx, { action: "account.activate", objectType: "account", objectId: link.account_id, actor, metadata: { kind: link.kind }, requestId: ctx.requestId });
    return { denied: false as const, state: "active" as const, kind: link.kind, role: link.role };
  }).then((r) => {
    if (r.denied) throw new AppError("invitation_mismatch");
    return { state: r.state, kind: r.kind, role: r.role };
  });
}

// ------------------------------------------------------------------ login and sessions

const THROTTLE_LIMIT = 5;
const THROTTLE_WINDOW_MINUTES = 5;
const throttleKey = (address: string): string => crypto.createHash("sha256").update(`login:${address}`).digest("hex");

async function throttled(q: Db, key: string): Promise<boolean> {
  const [row] = await q.query("SELECT 1 FROM login_throttle WHERE subject_digest = $1 AND failures >= $2 AND window_start > now() - make_interval(mins => $3)", [key, THROTTLE_LIMIT, THROTTLE_WINDOW_MINUTES]);
  return !!row;
}

async function recordFailure(q: Db, key: string): Promise<void> {
  await q.query(
    `INSERT INTO login_throttle (subject_digest, failures, window_start) VALUES ($1, 1, now())
     ON CONFLICT (subject_digest) DO UPDATE SET
       failures = CASE WHEN login_throttle.window_start > now() - make_interval(mins => $2) THEN login_throttle.failures + 1 ELSE 1 END,
       window_start = CASE WHEN login_throttle.window_start > now() - make_interval(mins => $2) THEN login_throttle.window_start ELSE now() END`,
    [key, THROTTLE_WINDOW_MINUTES],
  );
}

const loginSchema = z.object({ email, password: passwordField });

/**
 * Checks email and password and opens a new session (a fresh token on every login).
 * The failure message is the same for an unknown address and a wrong password.
 */
export async function login(input: unknown, ctx: RequestContext = {}): Promise<{ token: string; accountId: string; role: Role; expiresAt: Date }> {
  const data = parse(loginSchema, input);
  const key = throttleKey(data.email);
  if (await throttled(db, key)) throw new AppError("rate_limited");
  const [account] = await db.query<{ id: string; role: Role; state: AccountState; password_hash: string | null }>("SELECT id, role, state, password_hash FROM account WHERE email = $1", [data.email]);
  const passwordOk = verifyPassword(data.password, account?.password_hash);
  if (!account || !passwordOk) {
    await recordFailure(db, key);
    await recordAudit(db, { action: "auth.login", objectType: "account", objectId: account?.id ?? null, outcome: "failed", reason: "invalid_credentials", requestId: ctx.requestId });
    throw new AppError("invalid_credentials");
  }
  if (account.state !== "active") {
    await recordAudit(db, { action: "auth.login", objectType: "account", objectId: account.id, actor: { accountId: account.id, role: account.role }, outcome: "denied", reason: account.state, requestId: ctx.requestId });
    throw new AppError("account_inactive", { detail: account.state });
  }
  const token = newToken();
  return transaction(async (tx) => {
    const [session] = await tx.query<{ id: string; expires_at: Date }>(
      "INSERT INTO session (account_id, token_digest, user_agent, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4)) RETURNING id, expires_at",
      [account.id, digest(token), ctx.userAgent?.slice(0, 300) ?? null, config().sessionTtlHours],
    );
    await tx.query("DELETE FROM login_throttle WHERE subject_digest = $1", [key]);
    await recordAudit(tx, { action: "auth.login", objectType: "session", objectId: session.id, actor: { accountId: account.id, role: account.role }, requestId: ctx.requestId });
    return { token, accountId: account.id, role: account.role, expiresAt: session.expires_at };
  });
}

export async function logout(token: unknown, ctx: RequestContext = {}): Promise<void> {
  if (!isTokenShaped(token)) return;
  const [row] = await db.query<{ id: string; account_id: string; role: Role }>(
    `UPDATE session s SET revoked_at = now(), revoke_reason = 'logout' FROM account a
     WHERE s.token_digest = $1 AND s.revoked_at IS NULL AND a.id = s.account_id RETURNING s.id, s.account_id, a.role`,
    [digest(token)],
  );
  if (row) await recordAudit(db, { action: "auth.logout", objectType: "session", objectId: row.id, actor: { accountId: row.account_id, role: row.role }, requestId: ctx.requestId });
}

type SessionRow = {
  session_id: string; account_id: string; name: string; email: string; role: Role; state: AccountState; locale: "id" | "en"; stale: boolean;
  membership_id: string | null; is_pic: boolean | null; organization_id: string | null; organization_name: string | null;
  organization_kind: OrganizationKind | null; organization_verification: "unverified" | "verified" | null;
  onboarding_completed: boolean | null; onboarding_step: string | null;
};

/**
 * Resolves a session token to the signed-in actor, or null. Role, organisation and PIC status are
 * always loaded from the database, never trusted from the browser. A revoked or expired session,
 * or a deactivated account, resolves to null.
 */
export async function resolveSession(token: unknown): Promise<SessionActor | null> {
  if (!isTokenShaped(token)) return null;
  const [r] = await db.query<SessionRow>(
    `SELECT s.id AS session_id, a.id AS account_id, a.name, a.email::text AS email, a.role, a.state, a.locale,
            s.last_seen_at < now() - interval '5 minutes' AS stale,
            m.id AS membership_id, m.is_pic, o.id AS organization_id, o.name AS organization_name, o.kind AS organization_kind,
            o.verification AS organization_verification, ob.completed_at IS NOT NULL AS onboarding_completed, ob.current_step AS onboarding_step
     FROM session s
     JOIN account a ON a.id = s.account_id
     LEFT JOIN membership m ON m.account_id = a.id AND m.ends_at IS NULL
     LEFT JOIN organization o ON o.id = m.organization_id
     LEFT JOIN onboarding ob ON ob.account_id = a.id
     WHERE s.token_digest = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND a.state = 'active'`,
    [digest(token)],
  );
  if (!r) return null;
  if (r.stale) await db.query("UPDATE session SET last_seen_at = now() WHERE id = $1", [r.session_id]);
  return {
    sessionId: r.session_id, accountId: r.account_id, name: r.name, email: r.email, role: r.role, state: r.state, locale: r.locale,
    membershipId: r.membership_id, isPic: r.is_pic === true, organizationId: r.organization_id, organizationName: r.organization_name,
    organizationKind: r.organization_kind, organizationVerification: r.organization_verification,
    // Internal roles have no wizard: their basic profile is complete once the invitation is activated.
    onboardingCompleted: isExternal(r.role) ? r.onboarding_completed === true : true,
    onboardingStep: isExternal(r.role) ? r.onboarding_step : null,
  };
}

export type SessionInfo = { id: string; createdAt: Date; lastSeenAt: Date; expiresAt: Date; userAgent: string | null; current: boolean };

export async function listSessions(actor: SessionActor): Promise<SessionInfo[]> {
  const rows = await db.query<{ id: string; created_at: Date; last_seen_at: Date; expires_at: Date; user_agent: string | null }>(
    "SELECT id, created_at, last_seen_at, expires_at, user_agent FROM session WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC",
    [actor.accountId],
  );
  return rows.map((s) => ({ id: s.id, createdAt: s.created_at, lastSeenAt: s.last_seen_at, expiresAt: s.expires_at, userAgent: s.user_agent, current: s.id === actor.sessionId }));
}

/** Ends one of the actor's own sessions. A session id of another account is simply not found. */
export async function revokeOwnSession(actor: SessionActor, sessionId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(z.string().uuid("validation.invalid"), sessionId);
  const rows = await db.query("UPDATE session SET revoked_at = now(), revoke_reason = 'revoked_by_owner' WHERE id = $1 AND account_id = $2 AND revoked_at IS NULL RETURNING id", [id, actor.accountId]);
  if (!rows.length) throw new AppError("not_found");
  await recordAudit(db, { action: "session.revoke", objectType: "session", objectId: id, actor, requestId: ctx.requestId });
}

export async function revokeOtherSessions(actor: SessionActor, ctx: RequestContext = {}): Promise<number> {
  const count = await revokeSessions(db, actor.accountId, "revoked_by_owner", actor.sessionId);
  await recordAudit(db, { action: "session.revoke_others", objectType: "account", objectId: actor.accountId, actor, metadata: { count }, requestId: ctx.requestId });
  return count;
}

// ------------------------------------------------------------------ recovery and password

/**
 * Starts password recovery. Always answers "accepted" so the response never reveals whether the
 * address is registered. A link is issued only for an active account.
 */
export async function requestRecovery(input: unknown, ctx: RequestContext = {}): Promise<{ accepted: true }> {
  const data = parse(z.object({ email }), input);
  await transaction(async (tx) => {
    const [account] = await tx.query<{ id: string; name: string; locale: string; role: Role }>("SELECT id, name, locale, role FROM account WHERE email = $1 AND state = 'active'", [data.email]);
    if (!account) return;
    const link = await issueLink(tx, { accountId: account.id, kind: "password_reset", ttlMinutes: config().authLinkTtlMinutes });
    await queueMail(tx, { kind: "password_reset", to: data.email, locale: account.locale, name: account.name, link: link.url });
    await recordAudit(tx, { action: "auth.recovery_request", objectType: "account", objectId: account.id, actor: { accountId: account.id, role: account.role }, requestId: ctx.requestId });
  });
  return { accepted: true };
}

/** Sets a new password from a reset link. The link works once; every open session is ended (BR-006). */
export async function resetPassword(input: unknown, ctx: RequestContext = {}): Promise<{ state: "password_reset" }> {
  const data = parse(z.object({ token: z.string(), password: passwordField }), input);
  return transaction(async (tx) => {
    const link = await findUsableLink(tx, data.token, ["password_reset"], true);
    if (link.state !== "active") throw new AppError("link_invalid");
    assertPassword(data.password, { email: link.email });
    await tx.query("UPDATE account SET password_hash = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [link.account_id, hashPassword(data.password)]);
    await tx.query("UPDATE auth_link SET consumed_at = now() WHERE account_id = $1 AND kind = 'password_reset' AND consumed_at IS NULL", [link.account_id]);
    const ended = await revokeSessions(tx, link.account_id, "password_reset");
    await queueMail(tx, { kind: "password_changed", to: link.email, locale: link.locale, name: link.name });
    await recordAudit(tx, { action: "auth.password_reset", objectType: "account", objectId: link.account_id, actor: { accountId: link.account_id, role: link.role }, metadata: { sessionsEnded: ended }, requestId: ctx.requestId });
    return { state: "password_reset" as const };
  });
}

/** Changes the password of the signed-in account. Other sessions are ended, the current one stays. */
export async function changePassword(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const data = parse(z.object({ currentPassword: passwordField, newPassword: passwordField }), input);
  await transaction(async (tx) => {
    const [row] = await tx.query<{ password_hash: string }>("SELECT password_hash FROM account WHERE id = $1 FOR UPDATE", [actor.accountId]);
    if (!verifyPassword(data.currentPassword, row?.password_hash)) throw new AppError("wrong_password", { fieldErrors: { currentPassword: "validation.password_wrong" } });
    const problem = checkPasswordPolicy(data.newPassword, { email: actor.email });
    if (problem) throw new AppError("weak_password", { fieldErrors: { newPassword: `validation.password_${problem}` } });
    await tx.query("UPDATE account SET password_hash = $2, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [actor.accountId, hashPassword(data.newPassword)]);
    const ended = await revokeSessions(tx, actor.accountId, "password_changed", actor.sessionId);
    await queueMail(tx, { kind: "password_changed", to: actor.email, locale: actor.locale, name: actor.name });
    await recordAudit(tx, { action: "auth.password_change", objectType: "account", objectId: actor.accountId, actor, metadata: { sessionsEnded: ended }, requestId: ctx.requestId });
  });
}

/** Name and language of the signed-in account. */
export async function updateAccountProfile(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ version: number }> {
  const data = parse(z.object({ name: personName, locale }), input);
  const [row] = await db.query<{ row_version: number }>("UPDATE account SET name = $2, locale = $3, updated_at = now(), row_version = row_version + 1 WHERE id = $1 RETURNING row_version", [actor.accountId, data.name, data.locale]);
  await recordAudit(db, { action: "account.profile_update", objectType: "account", objectId: actor.accountId, actor, requestId: ctx.requestId });
  return { version: row.row_version };
}

export async function setAccountLocale(accountId: string, value: "id" | "en"): Promise<void> {
  await db.query("UPDATE account SET locale = $2, updated_at = now() WHERE id = $1 AND locale <> $2", [accountId, value]);
}
