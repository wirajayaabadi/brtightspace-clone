// AUTH-01, AUTH-03, ORG-01, ADM-01: registration, verification, invitation, login, sessions, recovery, deactivation.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { actorOf, auditCount, closePool, db, freshEmail, mailCount, mailToken, PASSWORD, platform, rejectsWith, signIn } from "./helpers.mjs";

after(closePool);

test("registration: tenant registers, must verify email before login, link works once", async () => {
  const email = freshEmail("reg");
  const { state } = await platform.register({ role: "tenant", name: "Uji Registrasi", email: email.toUpperCase(), password: PASSWORD, locale: "en" });
  assert.equal(state, "pending_verification");
  await rejectsWith(platform.login({ email, password: PASSWORD }), "account_inactive");
  const token = await mailToken(email, "verify_email");
  assert.deepEqual(await platform.inspectLink(token).then((l) => [l.kind, l.needsPassword]), ["verify_email", false]);
  assert.equal((await platform.activate({ token })).state, "active");
  await rejectsWith(platform.activate({ token }), "link_invalid");
  const { actor } = await signIn(email, PASSWORD);
  assert.deepEqual([actor.role, actor.locale, actor.onboardingCompleted, actor.organizationId], ["tenant", "en", false, null]);
});

test("registration: internal roles are refused on the server and the attempt is audited (AC-004)", async () => {
  const before = await auditCount("account.register", "denied");
  for (const role of ["manager", "officer", "admin", "superuser"]) await rejectsWith(platform.register({ role, name: "Uji Internal", email: freshEmail("int"), password: PASSWORD }), "role_not_allowed");
  assert.equal(await auditCount("account.register", "denied"), before + 4);
});

test("registration: one email one account, case-insensitive; weak passwords refused", async () => {
  const email = freshEmail("dup");
  await platform.register({ role: "dealer", name: "Uji Ganda", email, password: PASSWORD });
  await rejectsWith(platform.register({ role: "tenant", name: "Uji Ganda", email: email.toUpperCase(), password: PASSWORD }), "email_taken");
  await rejectsWith(platform.register({ role: "tenant", name: "Uji Lemah", email: freshEmail("weak"), password: "pendek1" }), "weak_password");
  await rejectsWith(platform.register({ role: "tenant", name: "Uji Lemah", email: freshEmail("weak"), password: "tanpaangkasamasekali" }), "weak_password");
  await rejectsWith(platform.register({ role: "tenant", name: "U", email: "bukan-email", password: PASSWORD }), "invalid_input");
});

test("invitation: only admin invites; link is bound to the invited account (AC-004)", async () => {
  const admin = await actorOf("admin.uji@brightspace.test");
  const manager = await actorOf("manager.uji@brightspace.test");
  const email = freshEmail("officer");
  await rejectsWith(platform.inviteAccount(manager, { email, role: "officer" }), "forbidden");
  const invited = await platform.inviteAccount(admin, { email, role: "officer", name: "Officer Undangan" });
  await rejectsWith(platform.login({ email, password: PASSWORD }), "invalid_credentials");
  const token = await mailToken(email, "invitation");
  assert.equal((await platform.inspectLink(token)).needsPassword, true);
  // Someone signed in with a different account tries to claim the invitation: refused, link stays valid for its owner.
  await rejectsWith(platform.activate({ token, password: PASSWORD }, manager.accountId), "invitation_mismatch");
  await rejectsWith(platform.activate({ token }), "invalid_input");
  const result = await platform.activate({ token, password: PASSWORD });
  assert.deepEqual([result.state, result.role], ["active", "officer"]);
  await rejectsWith(platform.activate({ token, password: PASSWORD }), "link_invalid");
  const actor = await actorOf(email, PASSWORD);
  assert.deepEqual([actor.accountId, actor.role, actor.onboardingCompleted], [invited.accountId, "officer", true]);
});

test("invitation: resending closes the previous link; expired link is refused", async () => {
  const admin = await actorOf("admin.uji@brightspace.test");
  const email = freshEmail("resend");
  const { accountId } = await platform.inviteAccount(admin, { email, role: "manager" });
  const first = await mailToken(email, "invitation");
  await platform.resendInvitation(admin, accountId);
  const second = await mailToken(email, "invitation");
  assert.notEqual(first, second);
  await rejectsWith(platform.activate({ token: first, password: PASSWORD }), "link_invalid");
  await db.query("UPDATE auth_link SET expires_at = now() - interval '1 minute' WHERE account_id = $1 AND consumed_at IS NULL", [accountId]);
  await rejectsWith(platform.activate({ token: second, password: PASSWORD }), "link_invalid");
});

test("login: generic failure, throttle after five failures, token stored only as digest", async () => {
  const email = freshEmail("login");
  await platform.register({ role: "tenant", name: "Uji Login", email, password: PASSWORD });
  await platform.activate({ token: await mailToken(email, "verify_email") });
  await rejectsWith(platform.login({ email: freshEmail("nobody"), password: PASSWORD }), "invalid_credentials");
  for (let i = 0; i < 5; i++) await rejectsWith(platform.login({ email, password: "Salah-Salah-2026" }), "invalid_credentials");
  await rejectsWith(platform.login({ email, password: PASSWORD }), "rate_limited");
  await db.query("DELETE FROM login_throttle");
  const { token, actor } = await signIn(email, PASSWORD);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM session WHERE token_digest = $1", [token]))[0].n, 0);
  await platform.logout(token);
  assert.equal(await platform.resolveSession(token), null);
  assert.equal(actor.email, email);
});

test("sessions: expiry, listing, revoking one's own session only", async () => {
  const email = freshEmail("sess");
  await platform.register({ role: "tenant", name: "Uji Sesi", email, password: PASSWORD });
  await platform.activate({ token: await mailToken(email, "verify_email") });
  const a = await signIn(email, PASSWORD);
  const b = await signIn(email, PASSWORD);
  const other = await actorOf("tenant02@brightspace.test");
  assert.equal((await platform.listSessions(a.actor)).length, 2);
  await rejectsWith(platform.revokeOwnSession(other, b.actor.sessionId), "not_found");
  await platform.revokeOwnSession(a.actor, b.actor.sessionId);
  assert.equal(await platform.resolveSession(b.token), null);
  await db.query("UPDATE session SET expires_at = now() - interval '1 second' WHERE id = $1", [a.actor.sessionId]);
  assert.equal(await platform.resolveSession(a.token), null);
  assert.equal(await platform.resolveSession("x".repeat(64)), null);
});

test("recovery: answer never reveals the address; reset link works once and ends sessions (AC-006)", async () => {
  const email = freshEmail("reset");
  await platform.register({ role: "dealer", name: "Uji Reset", email, password: PASSWORD });
  await platform.activate({ token: await mailToken(email, "verify_email") });
  const open = await signIn(email, PASSWORD);
  const unknown = freshEmail("unknown");
  assert.deepEqual(await platform.requestRecovery({ email: unknown }), { accepted: true });
  assert.equal(await mailCount(unknown, "password_reset"), 0);
  assert.deepEqual(await platform.requestRecovery({ email }), { accepted: true });
  const first = await mailToken(email, "password_reset");
  await platform.requestRecovery({ email });
  const second = await mailToken(email, "password_reset");
  await rejectsWith(platform.resetPassword({ token: first, password: "Baru-Sekali-2026x" }), "link_invalid");
  await rejectsWith(platform.resetPassword({ token: second, password: "lemah" }), "weak_password");
  await platform.resetPassword({ token: second, password: "Baru-Sekali-2026x" });
  await rejectsWith(platform.resetPassword({ token: second, password: "Baru-Lagi-2026xx" }), "link_invalid");
  assert.equal(await platform.resolveSession(open.token), null, "open session ended by reset");
  await rejectsWith(platform.login({ email, password: PASSWORD }), "invalid_credentials");
  const fresh = await signIn(email, "Baru-Sekali-2026x");
  await rejectsWith(platform.changePassword(fresh.actor, { currentPassword: "bukan-ini-1234", newPassword: "Ganti-Lagi-2026x" }), "wrong_password");
  const second2 = await signIn(email, "Baru-Sekali-2026x");
  await platform.changePassword(fresh.actor, { currentPassword: "Baru-Sekali-2026x", newPassword: "Ganti-Lagi-2026x" });
  assert.ok(await platform.resolveSession(fresh.token), "current session kept");
  assert.equal(await platform.resolveSession(second2.token), null, "other session ended");
});

test("deactivation: ends sessions at once, blocks login; reactivation restores; admin guards (AC-006)", async () => {
  const admin = await actorOf("admin.uji@brightspace.test");
  const email = freshEmail("deact");
  await platform.register({ role: "dealer", name: "Uji Nonaktif", email, password: PASSWORD });
  await platform.activate({ token: await mailToken(email, "verify_email") });
  const user = await signIn(email, PASSWORD);
  await rejectsWith(platform.setAccountStatus(user.actor, admin.accountId, { active: false, reason: "coba-coba saja" }), "forbidden");
  await rejectsWith(platform.setAccountStatus(admin, admin.accountId, { active: false, reason: "nonaktifkan diri" }), "self_action");
  await rejectsWith(platform.setAccountStatus(admin, user.actor.accountId, { active: false, reason: "x" }), "invalid_input");
  assert.equal((await platform.setAccountStatus(admin, user.actor.accountId, { active: false, reason: "Uji penonaktifan akun" })).state, "deactivated");
  assert.equal(await platform.resolveSession(user.token), null);
  await rejectsWith(platform.login({ email, password: PASSWORD }), "account_inactive");
  await platform.requestRecovery({ email });
  assert.equal(await mailCount(email, "password_reset"), 0, "no reset link for a deactivated account");
  assert.equal((await platform.setAccountStatus(admin, user.actor.accountId, { active: true, reason: "Uji pengaktifan kembali" })).state, "active");
  assert.ok((await signIn(email, PASSWORD)).actor);
  await rejectsWith(platform.setAccountStatus(admin, user.actor.accountId, { active: true, reason: "sudah aktif kok" }), "conflict");
});

test("administrator has technical rights only (AC-091, policy level)", async () => {
  const admin = await actorOf("admin.uji@brightspace.test");
  for (const action of platform.BUSINESS_ACTIONS) assert.equal(platform.can(admin, action, { organizationId: "x", mandateActive: true }), false, action);
  await rejectsWith(platform.listClaimsForReview(admin), "forbidden");
  await rejectsWith(platform.listTransfersForReview(admin), "forbidden");
  assert.ok((await platform.listAccounts(admin)).length >= 7);
  const events = await platform.listAuditEvents(admin);
  assert.ok(events.length > 0 && events.every((e) => /^(account|auth|session)\./.test(e.action)), "admin sees technical events only");
});
