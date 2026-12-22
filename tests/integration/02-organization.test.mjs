// AUTH-02, ORG-01..05, ADM-02: onboarding, organisation isolation, claims, mandates (G02), PIC transfer (G01).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { transaction } from "../../src/shared/db.ts";
import { actorOf, closePool, db, freshEmail, mailToken, newOrganizationPic, newVerifiedAccount, PASSWORD, platform, rejectsWith, signIn, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");

test("onboarding: progress is saved and resumed at the last step (AC-005)", async () => {
  const { email, actor } = await newVerifiedAccount("tenant", "onb");
  assert.deepEqual([actor.onboardingCompleted, actor.onboardingStep], [false, "organization"]);
  await rejectsWith(platform.saveOrganizationStep(actor, { mode: "new", organizationName: "x" }), "invalid_input");
  assert.equal((await platform.saveOrganizationStep(actor, { mode: "new", organizationName: "PT Onboarding Sintetis" })).next, "profile");
  // Signs in again later: same step, same draft.
  const again = await actorOf(email, PASSWORD);
  const state = await platform.getOnboarding(again);
  assert.deepEqual([state.step, state.completed, state.stepNumber, state.totalSteps, state.draft.organization.organizationName], ["profile", false, 2, 3, "PT Onboarding Sintetis"]);
  await rejectsWith(platform.completeOnboarding(again), "invalid_input");
  // Level 3 (financial) input is refused in the profile, not silently stored (AC-011).
  await rejectsWith(platform.saveProfileStep(again, { businessType: "food_beverage", scale: "umkm", contactPhone: "+62 21 5550 0111", primaryBrand: "Brand", capex: 100 }), "invalid_input");
  await rejectsWith(platform.saveProfileStep(again, { businessType: "bukan-kategori", scale: "umkm", contactPhone: "123", primaryBrand: "" }), "invalid_input");
  await platform.saveProfileStep(again, { businessType: "food_beverage", scale: "umkm", contactPhone: "+62 21 5550 0111", primaryBrand: "Brand Onboarding" });
  const done = await platform.completeOnboarding(again);
  await rejectsWith(platform.completeOnboarding(again), "conflict");
  const pic = await actorOf(email, PASSWORD);
  assert.deepEqual([pic.onboardingCompleted, pic.isPic, pic.organizationId, pic.organizationVerification], [true, true, done.organizationId, "unverified"]);
  const org = await platform.getMyOrganization(pic);
  assert.deepEqual([org.completion.level1Done, org.completion.percent, org.profile.level1.primaryBrand], [true, 70, "Brand Onboarding"]);
  // Verification is progressive: an officer accepts the identity claim.
  const claim = (await platform.listClaimsForReview(await officer())).find((c) => c.id === done.claimId);
  assert.equal(claim.kind, "organization_identity");
  await platform.reviewClaim(await officer(), claim.id, { decision: "accept", reason: "Dokumen sintetis sesuai." });
  assert.equal((await actorOf(email, PASSWORD)).organizationVerification, "verified");
});

test("profile: PIC only; Level 2 validated apart from Level 1; Level 3 never stored (AC-011)", async () => {
  const pic = await actorOf("tenant01@brightspace.test");
  const v1 = await platform.updateBusinessProfile(pic, { level2: { outletCount: "12", targetCities: "Jakarta Selatan" } });
  const org = await platform.getMyOrganization(pic);
  assert.deepEqual([org.profile.level2.outletCount, org.completion.percent, org.completion.missingLevel2], [12, 85, ["preferredFormats", "website"]]);
  await rejectsWith(platform.updateBusinessProfile(pic, { level2: { outletCount: 3, npv: 11.91 } }), "invalid_input");
  await rejectsWith(platform.updateBusinessProfile(pic, { level2: { outletCount: -1 } }), "invalid_input");
  const v2 = await platform.updateBusinessProfile(pic, { level1: { businessType: "food_beverage", scale: "national", contactPhone: "+62 21 5550 0101", primaryBrand: "Brand Uji" } });
  assert.equal(v2.version, v1.version + 1);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM business_profile WHERE level1::text ~ 'npv|capex' OR level2::text ~ 'npv|capex'"))[0].n, 0);
});

test("organisation claim: a similar name opens nothing until the claim is accepted (AC-010)", async () => {
  const pic = await actorOf("tenant01@brightspace.test");
  const { email, actor } = await newVerifiedAccount("tenant", "join");
  const candidates = await platform.searchOrganizations(actor, "brand uji satu");
  assert.equal(candidates.length, 1);
  assert.deepEqual(Object.keys(candidates[0]).sort(), ["id", "kind", "name", "verification"], "safe projection only");
  assert.equal((await platform.searchOrganizations(actor, "dealer uji")).length, 0, "a tenant sees tenant companies only");
  assert.equal((await platform.searchOrganizations(actor, "NFR Pertamina")).length, 0);
  const step = await platform.saveOrganizationStep(actor, { mode: "existing", organizationId: candidates[0].id, evidenceNote: "Saya staf pengembangan bisnis perusahaan ini (sintetis)." });
  assert.equal(step.next, "review");
  const { claimId, organizationId } = await platform.completeOnboarding(actor);
  assert.equal(organizationId, null);
  const waiting = await actorOf(email, PASSWORD);
  assert.deepEqual([waiting.organizationId, waiting.onboardingCompleted], [null, true]);
  assert.equal(await platform.getMyOrganization(waiting), null);
  await rejectsWith(platform.updateBusinessProfile(waiting, { level2: { outletCount: 1 } }), "forbidden");
  await platform.reviewClaim(await officer(), claimId, { decision: "accept", reason: "Dikonfirmasi PIC perusahaan." });
  const member = await actorOf(email, PASSWORD);
  assert.deepEqual([member.organizationId, member.isPic], [pic.organizationId, false], "joins as member, the existing PIC stays PIC");
  await rejectsWith(platform.updateBusinessProfile(member, { level2: { outletCount: 1 } }), "forbidden");
  await rejectsWith(platform.reviewClaim(await officer(), claimId, { decision: "reject", reason: "Sudah diputuskan." }), "claim_decided");
});

test("isolation: one account cannot read or change another organisation's objects (NFR-03, AC-007)", async () => {
  const t1 = await actorOf("tenant01@brightspace.test");
  const t2 = await actorOf("tenant02@brightspace.test");
  const d2 = await actorOf("dealer02@brightspace.test");
  assert.notEqual((await platform.getMyOrganization(t1)).id, (await platform.getMyOrganization(t2)).id);
  // Every policy decision about organisation A is "deny" for an actor of organisation B.
  for (const action of ["organization.profile.update", "pic_transfer.request", "mandate.relinquish", "bid.submit", "financial_input.read"]) {
    assert.equal(platform.can(t2, action, { organizationId: t1.organizationId }), false, action);
  }
  await rejectsWith(platform.requestPicTransfer(t2, t1.organizationId, { successorEmail: freshEmail("x"), evidenceNote: "Mencoba mengambil alih organisasi lain." }), "forbidden");
  const s2 = await station("S2");
  const { claimId } = await platform.submitStationClaim(d2, { stationId: s2.id, evidenceNote: "Klaim sintetis untuk uji isolasi." });
  await rejectsWith(platform.withdrawClaim(t1, claimId), "not_found");
  await rejectsWith(platform.reviewClaim(t1, claimId, { decision: "accept", reason: "Bukan reviewer." }), "forbidden");
  await rejectsWith(platform.listClaimsForReview(d2), "forbidden");
  await rejectsWith(platform.listAccounts(t1), "forbidden");
  await rejectsWith(platform.listAuditEvents(t1), "forbidden");
  await rejectsWith(platform.submitStationClaim(t1, { stationId: s2.id, evidenceNote: "Tenant bukan dealer SPBU." }), "forbidden");
  await platform.withdrawClaim(d2, claimId);
  // A second email of the same person is a separate account and inherits nothing (AC-007).
  const d1 = await actorOf("dealer01@brightspace.test");
  const second = await newOrganizationPic("tenant", "PT Email Kedua Sintetis");
  const s1 = await station("S1");
  assert.equal(await platform.hasActiveMandate(db, d1.membershipId, s1.id), true);
  assert.equal(await platform.hasActiveMandate(db, second.actor.membershipId, s1.id), false);
  assert.equal((await platform.listMandates(second.actor)).length, 0);
  const note = (await db.query("SELECT id FROM notification WHERE account_id = $1 LIMIT 1", [d2.accountId]))[0] ?? (await db.query("INSERT INTO notification (account_id, message_key) VALUES ($1, 'notification.claim_accepted') RETURNING id", [d2.accountId]))[0];
  await rejectsWith(platform.markNotificationsRead(t1, note.id), "not_found");
});

test("station claims: two claims on one station, one mandate, re-checked at commit (AC-009, G02)", async () => {
  const a = await newOrganizationPic("dealer", "Dealer Klaim A Sintetis");
  const b = await newOrganizationPic("dealer", "Dealer Klaim B Sintetis");
  const s2 = await station("S2");
  const stationsBefore = (await db.query("SELECT count(*)::int AS n FROM station"))[0].n;
  const ca = await platform.submitStationClaim(a.actor, { stationId: s2.id, evidenceNote: "Kami pengelola SPBU Simulasi S2 (sintetis)." });
  const cb = await platform.submitStationClaim(b.actor, { stationId: s2.id, evidenceNote: "Kami juga mengaku pengelola S2 (sintetis)." });
  await rejectsWith(platform.submitStationClaim(a.actor, { stationId: s2.id, evidenceNote: "Mengirim klaim yang sama dua kali." }), "claim_open");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM station"))[0].n, stationsBefore, "no second station object");
  const queue = (await platform.listClaimsForReview(await officer())).filter((c) => c.station?.id === s2.id);
  assert.deepEqual([queue.length, queue[0].competingClaims, queue[0].station.number], [2, 1, s2.number]);
  // A claim grants nothing by itself.
  assert.equal(await platform.hasActiveMandate(db, a.actor.membershipId, s2.id), false);
  assert.equal(platform.can(a.actor, "station.manage", { mandateActive: false }), false);
  await rejectsWith(platform.reviewClaim(await officer(), ca.claimId, { decision: "accept", reason: "Versi basi." }, {}, 99), "version_mismatch");
  await rejectsWith(platform.reviewClaim(await officer(), ca.claimId, { decision: "accept", reason: "Tanggal lampau.", validUntil: "2020-01-01" }), "invalid_input");
  const accepted = await platform.reviewClaim(await officer(), ca.claimId, { decision: "accept", reason: "Bukti kewenangan sintetis sesuai.", validUntil: "2099-12-31" });
  assert.ok(accepted.mandateId);
  await rejectsWith(platform.reviewClaim(await manager(), cb.claimId, { decision: "accept", reason: "Mencoba mandat kedua." }), "mandate_exists");
  await platform.reviewClaim(await manager(), cb.claimId, { decision: "reject", reason: "Mandat sudah dipegang pihak lain." });
  assert.equal(platform.can(a.actor, "station.manage", { mandateActive: await platform.hasActiveMandate(db, a.actor.membershipId, s2.id) }), true);
  await transaction((tx) => platform.assertMandate(tx, a.actor, s2.id));
  await rejectsWith(transaction((tx) => platform.assertMandate(tx, b.actor, s2.id)), "mandate_invalid");
  // Expiry and revocation both end the right, checked again at commit time.
  await db.query("UPDATE mandate SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' WHERE id = $1", [accepted.mandateId]);
  await rejectsWith(transaction((tx) => platform.assertMandate(tx, a.actor, s2.id)), "mandate_invalid");
  assert.equal((await platform.listMandates(a.actor))[0].status, "expired");
  await db.query("UPDATE mandate SET ends_at = NULL WHERE id = $1", [accepted.mandateId]);
  await rejectsWith(platform.revokeMandate(b.actor, accepted.mandateId, { reason: "Bukan mandat saya." }), "not_found");
  await platform.revokeMandate(await officer(), accepted.mandateId, { reason: "Uji pencabutan mandat." });
  await rejectsWith(transaction((tx) => platform.assertMandate(tx, a.actor, s2.id)), "mandate_invalid");
  await rejectsWith(platform.revokeMandate(await officer(), accepted.mandateId, { reason: "Sudah dicabut." }), "conflict");
  // After revocation the station can be mandated again through a new claim.
  const again = await platform.submitStationClaim(b.actor, { stationId: s2.id, evidenceNote: "Klaim ulang setelah mandat lama dicabut." });
  assert.ok((await platform.reviewClaim(await officer(), again.claimId, { decision: "accept", reason: "Mandat baru setelah pencabutan." })).mandateId);
});

test("station claims: duplicated station number must be reconciled first (G21); self review is impossible", async () => {
  const dealer = await newOrganizationPic("dealer", "Dealer Nomor Ganda Sintetis");
  const [dup] = await db.query("SELECT id FROM station WHERE number_conflict LIMIT 1");
  const { claimId } = await platform.submitStationClaim(dealer.actor, { stationId: dup.id, evidenceNote: "Klaim pada SPBU bernomor ganda." });
  await rejectsWith(platform.reviewClaim(await officer(), claimId, { decision: "accept", reason: "Mencoba menerima." }), "station_conflict");
  assert.equal(platform.can(await officer(), "claim.review", { accountId: (await officer()).accountId }), false);
  await assert.rejects(db.query("UPDATE claim SET status = 'accepted', decided_by = account_id, decided_at = now() WHERE id = $1", [claimId]), /claim_check|violates check/);
  await platform.reviewClaim(await officer(), claimId, { decision: "reject", reason: "Perlu rekonsiliasi nomor lebih dulu." });
});

test("PIC transfer: one-time invitation, acceptance, atomic switch, old PIC loses authority (AC-008, G01)", async () => {
  const old = await newOrganizationPic("tenant", "PT Transfer PIC Sintetis");
  const orgId = old.actor.organizationId;
  const successorEmail = freshEmail("penerus");
  await rejectsWith(platform.requestPicTransfer(old.actor, orgId, { successorEmail: old.email, evidenceNote: "Menunjuk diri sendiri." }), "successor_invalid");
  await rejectsWith(platform.requestPicTransfer(old.actor, orgId, { successorEmail: "dealer01@brightspace.test", evidenceNote: "Penerus bukan akun tenant." }), "successor_invalid");
  await rejectsWith(platform.requestPicTransfer(old.actor, orgId, { successorEmail: "tenant02@brightspace.test", evidenceNote: "Penerus PIC perusahaan lain." }), "successor_invalid");
  const { transferId } = await platform.requestPicTransfer(old.actor, orgId, { successorEmail, evidenceNote: "Surat penunjukan PIC baru nomor 001 (sintetis)." });
  await rejectsWith(platform.requestPicTransfer(old.actor, orgId, { successorEmail: freshEmail("lain"), evidenceNote: "Permohonan kedua saat yang pertama terbuka." }), "transfer_open");

  // Reviewer view: parties and the stated basis only (AC-092).
  const view = (await platform.listTransfersForReview(await manager())).find((t) => t.id === transferId);
  assert.deepEqual(Object.keys(view).sort(), ["acceptedAt", "createdAt", "currentPic", "decidedAt", "decisionReason", "evidenceNote", "id", "organization", "status", "successor", "version"]);
  assert.deepEqual(Object.keys(view.organization).sort(), ["id", "kind", "name", "verification"]);
  await rejectsWith(platform.listTransfersForReview(await officer()), "forbidden");
  await rejectsWith(platform.decidePicTransfer(await officer(), transferId, { reason: "Officer tidak berwenang." }), "forbidden");
  // No approval without the successor's acceptance.
  await rejectsWith(platform.decidePicTransfer(await manager(), transferId, { reason: "Belum diterima penerus." }), "transfer_state");

  const token = await mailToken(successorEmail, "pic_transfer");
  await rejectsWith(platform.activate({ token, password: PASSWORD }, old.actor.accountId), "invitation_mismatch");
  assert.equal((await platform.activate({ token, password: PASSWORD, name: "Penerus PIC Sintetis" })).kind, "pic_transfer");
  await rejectsWith(platform.activate({ token, password: PASSWORD }), "link_invalid");
  const waiting = await signIn(successorEmail, PASSWORD);
  assert.deepEqual([waiting.actor.organizationId, waiting.actor.isPic], [null, false], "no access before approval");

  const oldProfileAudit = (await db.query("SELECT actor_account FROM audit_event WHERE action = 'organization.create' AND organization_id = $1", [orgId]))[0];
  assert.equal((await platform.decidePicTransfer(await manager(), transferId, { reason: "Surat penunjukan sintetis sah." })).state, "approved");
  await rejectsWith(platform.decidePicTransfer(await manager(), transferId, { reason: "Menyetujui dua kali." }), "transfer_state");

  // Old session is dead. A new login of the old PIC has no organisation and no rights.
  assert.equal(await platform.resolveSession(old.token), null);
  const former = await actorOf(old.email, PASSWORD);
  assert.deepEqual([former.organizationId, former.isPic], [null, false]);
  await rejectsWith(platform.updateBusinessProfile(former, { level2: { outletCount: 9 } }), "forbidden");
  await rejectsWith(platform.requestPicTransfer(former, orgId, { successorEmail: freshEmail("balik"), evidenceNote: "PIC lama mencoba mengambil kembali." }), "forbidden");
  // The successor is now the only PIC and can act.
  const pic = await actorOf(successorEmail, PASSWORD);
  assert.deepEqual([pic.organizationId, pic.isPic, pic.name], [orgId, true, "Penerus PIC Sintetis"]);
  await platform.updateBusinessProfile(pic, { level2: { outletCount: 9 } });
  assert.equal((await db.query("SELECT count(*)::int AS n FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL", [orgId]))[0].n, 1);
  // History stays attached to the former PIC.
  assert.equal((await db.query("SELECT actor_account FROM audit_event WHERE action = 'organization.create' AND organization_id = $1", [orgId]))[0].actor_account, oldProfileAudit.actor_account);
  assert.equal(oldProfileAudit.actor_account, old.actor.accountId);
  const approval = (await db.query("SELECT metadata FROM audit_event WHERE action = 'pic_transfer.approve' AND object_id = $1", [transferId]))[0].metadata;
  assert.deepEqual([approval.previousPic, approval.newPic], [old.actor.accountId, pic.accountId]);
  // The database itself refuses a second active PIC.
  await assert.rejects(db.query("INSERT INTO membership (organization_id, account_id, is_pic) VALUES ($1, $2, true)", [orgId, (await manager()).accountId]), /membership_one_active/);
});

test("PIC transfer: cancel and reject close the invitation and leave the PIC unchanged", async () => {
  const t = await newOrganizationPic("tenant", "PT Batal Transfer Sintetis");
  const email = freshEmail("batal");
  const first = await platform.requestPicTransfer(t.actor, t.actor.organizationId, { successorEmail: email, evidenceNote: "Permohonan yang akan dibatalkan." });
  const token = await mailToken(email, "pic_transfer");
  await platform.cancelPicTransfer(t.actor, first.transferId);
  await rejectsWith(platform.activate({ token, password: PASSWORD }), "link_invalid");
  const second = await platform.requestPicTransfer(t.actor, t.actor.organizationId, { successorEmail: email, evidenceNote: "Permohonan kedua yang akan ditolak." });
  assert.equal((await platform.decidePicTransfer(await manager(), second.transferId, { decision: "reject", reason: "Bukti kewenangan tidak cukup." })).state, "rejected");
  await rejectsWith(platform.activate({ token: await mailToken(email, "pic_transfer"), password: PASSWORD }), "link_invalid");
  assert.equal((await actorOf(t.email, PASSWORD)).isPic, true, "PIC unchanged after cancel and reject");
  assert.equal((await platform.listOrganizationTransfers(t.actor)).length, 2);
});

test("mandate: it ends with its membership and may be relinquished by the holder; read models stay in scope (G02)", async () => {
  const d = await newOrganizationPic("dealer", "Dealer Mandat Sintetis");
  const other = await newOrganizationPic("dealer", "Dealer Lain Sintetis");
  const s3 = await station("S3");
  const claim = await platform.submitStationClaim(d.actor, { stationId: s3.id, evidenceNote: "Kami pengelola SPBU Simulasi S3 (sintetis)." });
  const { mandateId } = await platform.reviewClaim(await officer(), claim.claimId, { decision: "accept", reason: "Bukti kewenangan sintetis sesuai." });
  assert.equal(await platform.hasActiveMandate(db, d.actor.membershipId, s3.id), true);
  assert.equal((await platform.getOverview(d.actor)).activeMandates, 1);
  assert.equal((await platform.getOverview(other.actor)).activeMandates, 0, "another organisation does not count this mandate");
  assert.deepEqual(await platform.listMandates(other.actor), []);

  // The membership ends (as a PIC transfer or an exit would do): the mandate stops at once, without being touched.
  await db.query("UPDATE membership SET ends_at = now(), end_reason = 'integration_test' WHERE id = $1", [d.actor.membershipId]);
  assert.equal(await platform.hasActiveMandate(db, d.actor.membershipId, s3.id), false);
  await rejectsWith(transaction((tx) => platform.assertMandate(tx, d.actor, s3.id)), "mandate_invalid");
  assert.equal((await db.query("SELECT ends_at, revoked_at FROM mandate WHERE id = $1", [mandateId]))[0].revoked_at, null);
  await db.query("UPDATE membership SET ends_at = NULL, end_reason = NULL WHERE id = $1", [d.actor.membershipId]);
  assert.equal(await platform.hasActiveMandate(db, d.actor.membershipId, s3.id), true);

  // Relinquish: the holder's PIC ends the mandate with a reason; another dealer cannot.
  await rejectsWith(platform.revokeMandate(other.actor, mandateId, { reason: "Bukan mandat saya." }), "not_found");
  await rejectsWith(platform.revokeMandate(d.actor, mandateId, { reason: "x" }), "invalid_input");
  await platform.revokeMandate(d.actor, mandateId, { reason: "Kerja sama pengelolaan berakhir." });
  assert.equal((await platform.listMandates(d.actor))[0].status, "revoked");
  assert.equal(await platform.hasActiveMandate(db, d.actor.membershipId, s3.id), false);
  const [audit] = await db.query("SELECT action, reason FROM audit_event WHERE object_id = $1 AND action LIKE 'mandate.%' ORDER BY recorded_at DESC LIMIT 1", [mandateId]);
  assert.deepEqual([audit.action, audit.reason], ["mandate.relinquish", "Kerja sama pengelolaan berakhir."]);

  // The claim candidate projection carries no more than name, kind and verification.
  const candidate = await platform.getOrganizationCandidate(other.actor, d.actor.organizationId);
  assert.deepEqual(Object.keys(candidate).sort(), ["id", "kind", "name", "verification"]);
  assert.equal(await platform.getOrganizationCandidate(other.actor, "not-a-uuid"), null);
  await rejectsWith(platform.getOrganizationCandidate(await actorOf("admin.uji@brightspace.test"), d.actor.organizationId), "forbidden");
});
