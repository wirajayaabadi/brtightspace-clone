// A proposal for a company that has no account yet (DEC-429).
// An Officer records what the company conveyed outside the application: its needs, and its answer to
// a proposal. Both are marked as recorded by NFR. Approving a rent and holding a space stay with the
// company's own account, and once the company has one, nothing more is recorded on its behalf.
// Run: npm run test:integration -- tests/integration/24-on-behalf.test.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { actorOf, auditCount, closePool, db, newVerifiedAccount, PASSWORD, platform, rejectsWith, station } from "./helpers.mjs";
import { dealer1, failsWith, fieldError, makeUnit, manager, n, officer, one, smallMarketGroup, statusOf, tenant1, terms } from "./m5-helpers.mjs";
import { P, shift, TODAY } from "./m6-helpers.mjs";

after(closePool);
const S = {};
const SOURCE = { conveyedBy: "Rina Wijaya, Head of Expansion", conveyedOn: TODAY, evidence: "Email dari Rina Wijaya tanggal hari ini, subjek: kebutuhan lokasi kios (sintetis)." };
const ANSWER = { ...SOURCE, channel: "email", evidence: "Email balasan Rina Wijaya atas proposal lokasi, subjek: tanggapan proposal (sintetis)." };

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["a", "b", "c"]) S[key] = await makeUnit(S.s1.id, `R3-${key.toUpperCase()}`, 48_000_000);
});

test("the needs of a company without an account are put in force by an Officer, with their source, and marked as recorded by NFR", async () => {
  const o = await officer();
  const created = await partner.createProspect(o, { name: "PT Rasa Baru Nusantara (simulasi)", kind: "corporate_tenant", note: "Uji: brand baru, belum punya gerai di SPBU." });
  assert.equal(created.created, true);
  S.org = created.id;
  const { id: brandId } = await partner.createBrand(o, S.org, { name: "Rasa Baru", category: "food_beverage" });
  // Test only: the company and its brand are synthetic fixtures, and are labelled as what they are.
  await db.query("UPDATE organization SET is_synthetic = true, origin = 'fixture' WHERE id = $1", [S.org]);
  await db.query("UPDATE brand SET is_synthetic = true WHERE id = $1", [brandId]);
  S.format = (await partner.createFormat(o, brandId, { name: "Kios Rasa Baru" })).id;
  S.brief = (await partner.saveBriefDraft(o, S.format, { title: "Kebutuhan Kios Rasa Baru", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] })).id;

  // A draft is nothing yet: no matching and no opportunity rests on it, and an Officer cannot confirm it as the company.
  await rejectsWith(partner.confirmBrief(o, S.brief), "forbidden");
  await rejectsWith(pipeline.promote(o, { brief: S.brief, units: [S.a], ...P, owner: o.accountId, action: "Uji: belum boleh" }), "brief_not_confirmed");
  const before = await partner.getFormatBriefs(o, S.format);
  assert.deepEqual([before.organization.hasAccount, before.can.record, before.can.confirm, before.confirmed], [false, true, false, null]);

  // Only an Officer records, and only with who said it, when, and what backs it.
  for (const other of [await manager(), await tenant1(), await dealer1()]) await rejectsWith(partner.recordBrief(other, S.brief, SOURCE), "forbidden");
  await fieldError(partner.recordBrief(o, S.brief, { ...SOURCE, evidence: "email" }), "evidence", "validation.evidence");
  await fieldError(partner.recordBrief(o, S.brief, { ...SOURCE, conveyedBy: "" }), "conveyedBy", "validation.required");
  await fieldError(partner.recordBrief(o, S.brief, { ...SOURCE, conveyedOn: shift(1) }), "conveyedOn", "validation.date_not_future");
  assert.equal((await one("SELECT status FROM brief WHERE id = $1", [S.brief])).status, "draft");

  const audits = await auditCount("brief.record");
  assert.deepEqual(await partner.recordBrief(o, S.brief, SOURCE), { versionNo: 1 });
  const row = await one("SELECT status, basis, confirmed_by, recorded_by, conveyed_by, to_char(conveyed_on, 'YYYY-MM-DD') AS conveyed_on, evidence FROM brief WHERE id = $1", [S.brief]);
  assert.deepEqual([row.status, row.basis, row.confirmed_by, row.recorded_by, row.conveyed_by, row.conveyed_on, row.evidence], ["confirmed", "recorded_by_nfr", null, o.accountId, SOURCE.conveyedBy, TODAY, SOURCE.evidence]);
  assert.equal(await auditCount("brief.record"), audits + 1);
  // The audit trail says a record was made, not what the company said.
  const [audit] = await db.query("SELECT metadata FROM audit_event WHERE action = 'brief.record' AND outcome = 'success' AND object_id = $1", [S.brief]);
  assert.ok(!JSON.stringify(audit.metadata).includes("Rina") && !JSON.stringify(audit.metadata).includes("Email"));
  const view = await partner.getFormatBriefs(o, S.format);
  assert.deepEqual([view.confirmed.basis, view.confirmed.recorded.evidence, view.confirmed.confirmedBy, view.draft], ["recorded_by_nfr", SOURCE.evidence, null, null]);
  // A second time there is no draft to record.
  await failsWith(partner.recordBrief(o, S.brief, SOURCE), "brief_state", "confirmed");
});

test("for a company that has an account nothing is recorded on its behalf: its own PIC confirms", async () => {
  const [o, t1] = [await officer(), await tenant1()];
  const [format] = await db.query("SELECT f.id FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE b.organization_id = $1 AND f.status = 'active' ORDER BY f.created_at LIMIT 1", [t1.organizationId]);
  const [existing] = await db.query("SELECT id FROM brief WHERE format_id = $1 AND status = 'draft'", [format.id]);
  const draft = existing?.id ?? (await partner.saveBriefDraft(o, format.id, { title: "Draf Officer untuk tenant berakun (uji)", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "preference" }] })).id;
  const denied = await auditCount("brief.record", "denied");
  await rejectsWith(partner.recordBrief(o, draft, SOURCE), "forbidden");
  assert.equal(await auditCount("brief.record", "denied"), denied + 1);
  const [why] = await db.query("SELECT reason FROM audit_event WHERE action = 'brief.record' AND outcome = 'denied' AND object_id = $1 ORDER BY recorded_at DESC LIMIT 1", [draft]);
  assert.equal(why.reason, "company_has_account");
  assert.equal((await one("SELECT status FROM brief WHERE id = $1", [draft])).status, "draft");
  assert.equal((await partner.getFormatBriefs(o, format.id)).can.record, false);
});

test("matching, the opportunity and the proposal work on the recorded needs; the PDF is NFR's to hand over", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  await intelligence.runMatching(o, { brief: S.brief, mode: "official", units: [S.a, S.b, S.c] });
  S.opp = (await pipeline.promote(o, { brief: S.brief, units: [S.a, S.b], ...P, owner: o.accountId, action: "Uji: tawarkan dua lokasi kepada Rasa Baru", leadSource: "nfr_outbound" })).id;
  S.opp2 = (await pipeline.promote(o, { brief: S.brief, units: [S.c], ...P, owner: o.accountId, action: "Uji: lokasi ketiga" })).id;
  assert.equal((await one("SELECT lead_source FROM opportunity WHERE id = $1", [S.opp])).lead_source, "nfr_outbound");
  for (const [opp, unit] of [[S.opp, S.a], [S.opp, S.b], [S.opp2, S.c]]) await pipeline.decideUnit(d1, opp, unit, { decision: "confirm" });
  const view = await pipeline.getOpportunity(o, S.opp);
  assert.deepEqual([view.tenantWithoutAccount, view.brief.current], [true, true]);
  // The dealer reads the case through its own station and is told nothing about the tenant's accounts.
  assert.equal((await pipeline.getOpportunity(d1, S.opp)).tenantWithoutAccount, false);

  S.p = (await pipeline.createProposal(o, { opportunities: [S.opp], recipient: S.org })).id;
  S.p2 = (await pipeline.createProposal(o, { opportunities: [S.opp2], recipient: S.org })).id;
  const draft = await pipeline.getProposal(o, S.p);
  assert.deepEqual([draft.recipient.hasAccount, draft.can.send, draft.can.record], [false, true, false]);
  const notes = await n("SELECT count(*) AS n FROM notification WHERE message_key = 'notification.proposal_received'");
  for (const p of [S.p, S.p2]) assert.equal((await pipeline.sendProposal(o, p)).state, "sent");
  // Nobody is told inside the application: there is nobody to tell.
  assert.equal(await n("SELECT count(*) AS n FROM notification WHERE message_key = 'notification.proposal_received'"), notes);
  assert.deepEqual([await statusOf(S.opp), await statusOf(S.opp2)], ["proposed", "proposed"]);
  const pdf = await pipeline.previewPdf(o, S.p);
  assert.ok(pdf.bytes.subarray(0, 5).toString("latin1") === "%PDF-" && !pdf.filename.includes("draft"));
  const sent = await pipeline.getProposal(o, S.p);
  assert.deepEqual([sent.can.record, sent.can.respond, sent.items.map((i) => [i.mayRecord, i.mayRespond])], [true, false, [[true, false], [true, false]]]);
});

test("the company's answer is recorded by an Officer with who gave it, when, how and what backs it; nobody else, and never without a source", async () => {
  const [o, m, t1, d1] = [await officer(), await manager(), await tenant1(), await dealer1()];
  // The ordinary answer stays what it was: the recipient's own PIC. An Officer cannot use it, and another company sees nothing.
  await rejectsWith(pipeline.respondProposal(o, S.p, { opportunity: S.opp, unit: S.a, decision: "accept" }), "forbidden");
  await rejectsWith(pipeline.respondProposal(t1, S.p, { opportunity: S.opp, unit: S.a, decision: "accept" }), "not_found");
  const accept = { opportunity: S.opp, unit: S.a, decision: "accept", ...ANSWER };
  for (const other of [m, t1, d1]) await rejectsWith(pipeline.recordProposalResponse(other, S.p, accept), "forbidden");
  await fieldError(pipeline.recordProposalResponse(o, S.p, { ...accept, evidence: "ok" }), "evidence", "validation.evidence");
  await fieldError(pipeline.recordProposalResponse(o, S.p, { ...accept, channel: "rumor" }), "channel", "validation.required");
  await fieldError(pipeline.recordProposalResponse(o, S.p, { ...accept, conveyedOn: shift(1) }), "conveyedOn", "validation.date_not_future");
  await fieldError(pipeline.recordProposalResponse(o, S.p, { ...accept, conveyedOn: shift(-1) }), "conveyedOn", "validation.answer_before_sending");
  await fieldError(pipeline.recordProposalResponse(o, S.p, { ...accept, decision: "reject" }), "reason", "validation.reason");
  assert.equal(await n("SELECT count(*) AS n FROM proposal_item WHERE proposal_id = $1 AND response <> 'pending'", [S.p]), 0);
  assert.equal(await statusOf(S.opp), "proposed");

  const audits = await auditCount("proposal.record_response");
  assert.deepEqual(await pipeline.recordProposalResponse(o, S.p, accept), { state: "negotiating", answered: 1 });
  const a = await one("SELECT response, response_basis, responded_by, response_conveyed_by, to_char(response_conveyed_on, 'YYYY-MM-DD') AS day, response_channel, response_evidence FROM proposal_item WHERE proposal_id = $1 AND unit_id = $2", [S.p, S.a]);
  assert.deepEqual([a.response, a.response_basis, a.responded_by, a.response_conveyed_by, a.day, a.response_channel, a.response_evidence], ["accepted", "recorded_by_nfr", o.accountId, ANSWER.conveyedBy, TODAY, "email", ANSWER.evidence]);
  // Rejecting one location on the company's word closes that location only.
  assert.deepEqual(await pipeline.recordProposalResponse(o, S.p, { opportunity: S.opp, unit: S.b, decision: "reject", reason: "Uji: ukuran tidak cocok menurut perusahaan.", ...ANSWER, channel: "meeting" }), { state: "negotiating", answered: 1 });
  assert.equal((await one("SELECT state FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [S.opp, S.b])).state, "rejected");
  await failsWith(pipeline.recordProposalResponse(o, S.p, accept), "proposal_state", "already_answered");
  assert.equal(await auditCount("proposal.record_response"), audits + 2);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'proposal.respond' AND outcome = 'success' AND object_id = $1", [S.p]), 0);

  const view = await pipeline.getProposal(o, S.p);
  const [ia, ib] = [view.items.find((i) => i.unitId === S.a), view.items.find((i) => i.unitId === S.b)];
  assert.deepEqual([ia.recorded, ia.mayRecord], [{ conveyedBy: ANSWER.conveyedBy, conveyedOn: TODAY, channel: "email", evidence: ANSWER.evidence }, false]);
  assert.deepEqual([ib.response, ib.recorded.channel], ["rejected", "meeting"]);
  // The history of the case says the answer was recorded by NFR.
  const timeline = (await pipeline.getOpportunity(o, S.opp)).timeline.filter((e) => e.kind === "proposal_response");
  assert.ok(timeline.length >= 2 && timeline.every((e) => e.payload.recordedByNfr === true));
});

test("a recorded acceptance commits nothing: the rent, the hold and the contract wait for the company's own account", async () => {
  const [o, m, d1] = [await officer(), await manager(), await dealer1()];
  // The dealer may already write down its offer. Nobody can approve it for the company.
  S.offer = await pipeline.openOffer(d1, S.opp, terms({ [S.a]: 50_000_000 }));
  for (const nfr of [o, m]) await rejectsWith(pipeline.decideOfferVersion(nfr, S.offer.versionId, { decision: "approve" }), "forbidden");
  await assert.rejects(pipeline.createReservation(o, S.opp), (e) => typeof e.code === "string" && e.code !== "internal");
  assert.equal(await statusOf(S.opp), "negotiating");
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.a]), 0);
  assert.equal(await n("SELECT count(*) AS n FROM contract WHERE opportunity_id = $1", [S.opp]), 0);
});

test("once the company has an account it speaks for itself: it sees what was recorded, confirms its needs, answers and approves", async () => {
  const o = await officer();
  // The company finds itself during onboarding and asks to join; the Officer accepts. Its first account becomes the PIC.
  const { email, actor: fresh } = await newVerifiedAccount("tenant", "rasabaru");
  await platform.saveOrganizationStep(fresh, { mode: "existing", organizationId: S.org, evidenceNote: "Uji: surat penunjukan dari direksi PT Rasa Baru Nusantara (sintetis)." });
  await platform.saveProfileStep(fresh, { businessType: "food_beverage", scale: "umkm", contactPhone: "+62 21 5550 0888", primaryBrand: "Rasa Baru" });
  await platform.completeOnboarding(fresh);
  const claim = await one("SELECT id FROM claim WHERE organization_id = $1 AND status = 'submitted'", [S.org]);
  await platform.reviewClaim(o, claim.id, { decision: "accept", reason: "Uji: surat penunjukan sesuai." });
  const pic = await actorOf(email, PASSWORD);
  assert.deepEqual([pic.organizationId, pic.isPic, (await one("SELECT lifecycle FROM organization WHERE id = $1", [S.org])).lifecycle], [S.org, true, "registered"]);

  // NFR no longer records for it: not an answer, not a new statement of needs.
  const pending = { opportunity: S.opp2, unit: S.c, decision: "accept", ...ANSWER };
  await rejectsWith(pipeline.recordProposalResponse(o, S.p2, pending), "forbidden");
  const again = await partner.saveBriefDraft(o, S.format, { title: "Kebutuhan Kios Rasa Baru, perubahan", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 8 }, kind: "mandatory" }] });
  await rejectsWith(partner.recordBrief(o, again.id, SOURCE), "forbidden");
  assert.deepEqual([(await pipeline.getProposal(o, S.p2)).can.record, (await pipeline.getOpportunity(o, S.opp)).tenantWithoutAccount, (await partner.getFormatBriefs(o, S.format)).can.record], [false, false, false]);
  await partner.revokeBrief(o, again.id, { reason: "Uji: draf perubahan dibuang." });

  // The company reads the proposals that were sent before it had an account, with the answers marked as recorded by NFR.
  const mine = await pipeline.getProposal(pic, S.p);
  const ia = mine.items.find((i) => i.unitId === S.a);
  assert.deepEqual([mine.content, ia.response, ia.recorded], [null, "accepted", { conveyedBy: ANSWER.conveyedBy, conveyedOn: TODAY, channel: "email", evidence: null }]);
  // It answers the open one itself, and that answer is its own.
  assert.deepEqual(await pipeline.respondProposal(pic, S.p2, { opportunity: S.opp2, unit: S.c, decision: "accept" }), { state: "negotiating", answered: 1 });
  assert.equal((await one("SELECT response_basis FROM proposal_item WHERE proposal_id = $1 AND unit_id = $2", [S.p2, S.c])).response_basis, "recipient");

  // Its needs as NFR recorded them are still in force, marked. The PIC makes them the company's own, as they stand.
  const briefs = await partner.getFormatBriefs(pic, S.format);
  assert.deepEqual([briefs.confirmed.basis, briefs.can.confirmRecorded, briefs.confirmed.versionNo], ["recorded_by_nfr", true, 1]);
  assert.deepEqual(await partner.confirmBrief(pic, S.brief), { versionNo: 1 });
  const row = await one("SELECT status, basis, confirmed_by, recorded_by, version_no FROM brief WHERE id = $1", [S.brief]);
  assert.deepEqual([row.status, row.basis, row.confirmed_by, row.recorded_by, row.version_no], ["confirmed", "tenant", pic.accountId, o.accountId, 1]);
  const after = await partner.getFormatBriefs(pic, S.format);
  assert.deepEqual([after.confirmed.basis, after.can.confirmRecorded, after.confirmed.recorded !== null], ["tenant", false, true]);
  // Same version: nothing built on it is disturbed.
  assert.equal((await pipeline.getOpportunity(o, S.opp)).brief.current, true);
  assert.deepEqual((await pipeline.getProposal(o, S.p)).items.flatMap((i) => i.flags), []);

  // Now the commitment can be made, by the company: it approves the dealer's offer and holds the space.
  const decided = await pipeline.decideOfferVersion(pic, S.offer.versionId, { decision: "approve" });
  assert.equal(decided.opportunityState, "selected");
  assert.ok((await pipeline.createReservation(pic, S.opp)).id);
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.a]), 1);
});

test("a revised version carries a recorded answer with its source", async () => {
  const o = await officer();
  const next = await pipeline.reviseProposal(o, S.p);
  const rows = await db.query("SELECT unit_id, response, carried, response_basis, response_conveyed_by, response_channel FROM proposal_item WHERE proposal_id = $1 ORDER BY position", [next.id]);
  assert.deepEqual(rows.map((r) => [r.unit_id, r.response, r.carried, r.response_basis, r.response_conveyed_by, r.response_channel]),
    [[S.a, "accepted", true, "recorded_by_nfr", ANSWER.conveyedBy, "email"], [S.b, "rejected", true, "recorded_by_nfr", ANSWER.conveyedBy, "meeting"]]);
});
