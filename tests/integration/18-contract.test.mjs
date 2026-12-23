// CTR-01 to CTR-04 (M5-4), G06 and G08: the contract from draft to end. The document made from the
// template and the agreed version, approvals per document version (AC-081), the signature that turns
// the hold into the contractual allocation in one commit, a signature without a valid allocation
// (AC-082), renewal on the adjacent period (AC-083), an end on an occupied space (AC-084), the
// private documents of a contract, and the rollback of a signature that fails half way.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { pdfText } from "../../src/shared/pdf.ts";
import { closePool, db, platform, rejectsWith, station } from "./helpers.mjs";
import {
  admin, agreedCase, approveAll, approvedContract, briefFor, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, notified, officer, one, pdfBytes, reservedCase, sign, smallMarketGroup, statusOf,
  tenant1, tenant2, uploadFile, verifiedTenant,
} from "./m5-helpers.mjs";

after(closePool);
const iso = (d) => d.toISOString().slice(0, 10);
const now = new Date();
const TODAY = iso(now);
const shift = (days) => iso(new Date(now.getTime() + days * 86_400_000));
const year = (offset) => `${now.getUTCFullYear() + offset}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
// A period that has already started, so that a signed contract can become active today.
const P = { start: year(0), end: year(2) };
const RENT = 60_000_000;
const S = { unit: {}, opp: {}, c: {} };
const ledger = (ref) => db.query("SELECT id, kind, commitment_kind, active, hold_expires_at, release_reason, to_char(lower(span), 'YYYY-MM-DD') AS d_from, to_char(upper(span), 'YYYY-MM-DD') AS d_to FROM allocation WHERE commitment_ref = $1 ORDER BY id", [ref]);
const activeOn = (unitId) => db.query("SELECT kind, commitment_kind, commitment_ref, to_char(lower(span), 'YYYY-MM-DD') AS d_from, to_char(upper(span), 'YYYY-MM-DD') AS d_to FROM allocation WHERE active AND unit_id = $1 ORDER BY span", [unitId]);
const doubleBooked = () => n("SELECT count(*) AS n FROM allocation a JOIN allocation b ON a.cell_id = b.cell_id AND a.id < b.id AND a.span && b.span WHERE a.active AND b.active");
const contractRow = (id) => one("SELECT * FROM contract WHERE id = $1", [id]);
const text = async (actor, fileId) => pdfText((await pipeline.readFile(actor, fileId)).bytes).replace(/\s+/g, " ");
const events = async (id) => (await db.query("SELECT kind FROM contract_event WHERE contract_id = $1 ORDER BY id", [id])).map((e) => e.kind);
/**
 * What recording a signature answers: the four facts of the outcome, and the signed copy as a
 * document of its own (id and version), which must be the row on record for that contract.
 */
const signatureOutcome = async (contractId, result) => {
  const { documentId, documentVersion, ...outcome } = result;
  const doc = await one("SELECT contract_id, kind, version_no FROM contract_document WHERE id = $1", [documentId]);
  assert.deepEqual([doc.contract_id, doc.kind, doc.version_no], [contractId, "signed", documentVersion]);
  return outcome;
};
/** Test only: moves the end of a hold into the past, as if its time had run out. */
const lapse = async (reservationId) => {
  await db.query("UPDATE reservation SET hold_expires_at = now() - interval '1 second' WHERE id = $1", [reservationId]);
  await db.query("UPDATE allocation SET hold_expires_at = now() - interval '1 second' WHERE commitment_kind = 'reservation' AND commitment_ref = $1", [reservationId]);
};

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["main", "miss", "ren", "end", "exp", "void", "wd", "close", "roll", "none"]) S.unit[key] = await makeUnit(S.s1.id, `CT-${key.toUpperCase()}`);
  S.t1 = await tenant1();
  S.tB = (await verifiedTenant("PT Uji Kontrak Beta")).actor;
  const all = Object.values(S.unit);
  S.brief1 = (await briefFor(S.t1, BRAND.uji, "Kios Kontrak Uji", all)).briefId;
  S.briefB = (await briefFor(S.tB, (await one("SELECT id FROM brand WHERE organization_id = $1", [S.tB.organizationId])).id, "Gerai Kontrak Beta", all)).briefId;
  S.opp.none = await agreedCase(S.t1, S.brief1, { [S.unit.none]: RENT }, P);
  S.opp.main = await reservedCase(S.t1, S.brief1, { [S.unit.main]: RENT }, P);
  S.opp.miss = await reservedCase(S.t1, S.brief1, { [S.unit.miss]: RENT }, P);
  S.opp.missB = await agreedCase(S.tB, S.briefB, { [S.unit.miss]: 64_000_000 }, P);
  S.opp.ren = await reservedCase(S.t1, S.brief1, { [S.unit.ren]: RENT }, { start: year(0), end: year(1) });
  S.opp.renB = await agreedCase(S.tB, S.briefB, { [S.unit.ren]: RENT }, { start: year(1), end: year(3) });
  for (const key of ["end", "exp", "void", "wd", "close", "roll"]) S.opp[key] = await reservedCase(S.t1, S.brief1, { [S.unit[key]]: RENT }, P);
});

test("AC-081, BR-081: the document carries the terms of the agreed version; a changed document goes back to review with no approval", async () => {
  const o = await officer(), m = await manager(), d1 = await dealer1();
  // No hold, no contract: the document is written for a space that is actually kept for these parties.
  await failsWith(pipeline.draftContract(o, S.opp.none.id), "contract_state", "needs_reservation");
  // An Officer or a Manager drafts. The parties and the administrator do not.
  for (const actor of [S.t1, d1, await admin()]) await rejectsWith(pipeline.draftContract(actor, S.opp.main.id), "forbidden");
  const draft = await pipeline.draftContract(o, S.opp.main.id, { clauses: "Jam operasional mengikuti jam buka SPBU." });
  S.c.main = draft;
  assert.match(draft.number, /^BM-\d{4}-\d{6}$/);
  await failsWith(pipeline.draftContract(o, S.opp.main.id), "contract_state", "contract_exists");

  const view = await pipeline.getContract(o, draft.id);
  assert.deepEqual([view.status, view.allocationState, view.annualRent, view.from, view.to, view.basis.kind, view.basis.versionNo], ["draft", "none", RENT, P.start, P.end, "offer", 1]);
  assert.deepEqual(view.units.map((u) => [u.code, u.annualRent]), [["CT-MAIN", RENT]]);
  assert.deepEqual([view.template.key, view.template.label, view.documents.map((d) => [d.versionNo, d.kind, d.source, d.state])], ["lease_standard", "demo", [[1, "draft", "template", "current"]]]);
  assert.deepEqual(view.milestones, { opportunityWon: null, contractSigned: null, contractActive: null, outletOperational: null, revenueRealized: "not_recorded" });
  // The text is made from the template and the final version: parties, object, period, rent, and where the numbers come from.
  const v1 = await text(o, view.documents[0].fileId);
  for (const part of [draft.number, S.t1.organizationName, d1.organizationName, `SPBU ${S.s1.number}`, "CT-MAIN", "Rp 60.000.000 per tahun", P.start, P.end, "tahunan di muka", "penawaran yang disepakati versi 1", "Jam operasional mengikuti jam buka SPBU.", "Susunan pasal contoh (demo)"]) {
    assert.ok(v1.includes(part), `the document names "${part}"`);
  }
  assert.equal(v1.includes("{{"), false, "no field is left unfilled");
  // The terms are what was agreed. They are not edited, by anybody, by any path.
  await assert.rejects(db.query("UPDATE contract SET annual_rent = 1 WHERE id = $1", [draft.id]), (e) => e.constraint === "contract_terms_fixed");
  await assert.rejects(db.query("UPDATE contract_unit SET annual_rent = 1 WHERE contract_id = $1", [draft.id]), (e) => e.constraint === "contract_terms_fixed");

  // Nothing is approved before the draft is sent for review.
  await failsWith(pipeline.decideContract(S.t1, draft.id, { document: draft.documentId, decision: "approve" }), "contract_state", "draft");
  await rejectsWith(pipeline.submitContract(S.t1, draft.id), "forbidden");
  const toManager = await notified(m.accountId, "notification.contract_review");
  assert.deepEqual(await pipeline.submitContract(o, draft.id), { status: "in_review" });
  assert.equal(await notified(m.accountId, "notification.contract_review"), toManager + 1);

  // Unauthorized approval: an Officer prepares and never approves; people outside the contract do not see it.
  const denied = await n("SELECT count(*) AS n FROM audit_event WHERE action = 'contract.approve' AND outcome = 'denied'");
  await rejectsWith(pipeline.decideContract(o, draft.id, { document: draft.documentId, decision: "approve" }), "forbidden");
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'contract.approve' AND outcome = 'denied'"), denied + 1);
  for (const outsider of [await admin(), await tenant2(), await dealer2(), S.tB]) {
    await rejectsWith(pipeline.decideContract(outsider, draft.id, { document: draft.documentId, decision: "approve" }), "not_found");
    await rejectsWith(pipeline.getContract(outsider, draft.id), "not_found");
  }
  assert.equal(await n("SELECT count(*) AS n FROM contract_approval WHERE contract_id = $1", [draft.id]), 0);

  assert.deepEqual(await pipeline.decideContract(S.t1, draft.id, { document: draft.documentId, decision: "approve" }), { status: "in_review", side: "tenant", missing: ["dealer", "nfr"] });
  assert.deepEqual((await pipeline.decideContract(d1, draft.id, { document: draft.documentId, decision: "approve" })).missing, ["nfr"]);
  // Saying it twice changes nothing.
  await pipeline.decideContract(d1, draft.id, { document: draft.documentId, decision: "approve" });
  assert.equal(await n("SELECT count(*) AS n FROM contract_approval WHERE contract_id = $1", [draft.id]), 2);
  assert.ok((await one("SELECT mandate_id FROM contract_approval WHERE contract_id = $1 AND side = 'dealer'", [draft.id])).mandate_id);
  // Two of three is not approved: nothing can be signed.
  await rejectsWith(sign(draft.id, draft.documentId, TODAY), "contract_not_approved");

  // The document changes: a new version, back to review, approved by nobody.
  await fieldError(pipeline.reviseContract(o, draft.id, { clauses: "Penyewa menanggung biaya listrik sesuai meteran." }), "note", "validation.reason");
  const toTenant = await notified(S.t1.accountId, "notification.contract_revised");
  const v2 = await pipeline.reviseContract(o, draft.id, { clauses: "Penyewa menanggung biaya listrik sesuai meteran.", note: "Menambah ketentuan biaya listrik atas permintaan dealer." });
  assert.deepEqual([v2.versionNo, v2.status, await notified(S.t1.accountId, "notification.contract_revised")], [2, "in_review", toTenant + 1]);
  const after = await pipeline.getContract(S.t1, draft.id);
  assert.deepEqual([after.missingApprovals, after.can.decide, after.documents.map((d) => [d.versionNo, d.state])], [["tenant", "dealer", "nfr"], true, [[2, "current"], [1, "superseded"]]]);
  assert.deepEqual(after.approvals.map((a) => [a.documentVersion, a.side, a.current]).sort(), [[1, "dealer", false], [1, "tenant", false]]);
  // An approval of the replaced version is refused, through the application and in the database.
  await failsWith(pipeline.decideContract(m, draft.id, { document: draft.documentId, decision: "approve" }), "contract_state", "document_changed");
  await assert.rejects(db.query("INSERT INTO contract_approval (contract_id, document_id, side, actor_account, actor_role, decision) VALUES ($1, $2, 'nfr', $3, 'manager', 'approve')", [draft.id, draft.documentId, m.accountId]), (e) => e.constraint === "contract_approval_current");
  assert.ok((await text(S.t1, after.documents[0].fileId)).includes("Penyewa menanggung biaya listrik sesuai meteran."));
  // The rent in the new version is still the agreed one.
  assert.ok((await text(S.t1, after.documents[0].fileId)).includes("Rp 60.000.000 per tahun"));

  // The Manager sends version 2 back with a reason: it is a draft again.
  await fieldError(pipeline.decideContract(m, draft.id, { document: v2.documentId, decision: "return" }), "reason", "validation.reason");
  assert.deepEqual((await pipeline.decideContract(m, draft.id, { document: v2.documentId, decision: "return", reason: "Pasal listrik perlu menyebut batas daya." })).status, "draft");
  // Four eyes: the Manager who writes a version does not approve it for NFR.
  const v3 = await pipeline.reviseContract(m, draft.id, { clauses: "Penyewa menanggung biaya listrik sesuai meteran, daya paling tinggi 2.200 W." });
  await pipeline.submitContract(m, draft.id);
  await rejectsWith(pipeline.decideContract(m, draft.id, { document: v3.documentId, decision: "approve" }), "self_review");
  const v4 = await pipeline.reviseContract(o, draft.id, { clauses: "Penyewa menanggung biaya listrik sesuai meteran, daya paling tinggi 2.200 W.", note: "Versi yang sama, ditulis ulang oleh Officer agar Manager dapat menyetujui." });
  const done = await approveAll(S.t1, draft.id, v4.documentId);
  assert.deepEqual([done.status, done.missing], ["approved", []]);
  S.c.main.documentId = v4.documentId;
  assert.deepEqual(await events(draft.id), ["drafted", "submitted", "approved", "approved", "revised", "returned", "revised", "submitted", "revised", "approved", "approved", "approved", "fully_approved"]);
  // An approved document that changes is no longer approved.
  const v5 = await pipeline.reviseContract(o, draft.id, { clauses: "Penyewa menanggung biaya listrik sesuai meteran, daya paling tinggi 2.200 W. Jam operasional 06.00 sampai 22.00.", note: "Menambah jam operasional." });
  assert.equal(v5.status, "in_review");
  await rejectsWith(sign(draft.id, v5.documentId, TODAY), "contract_not_approved");
  await approveAll(S.t1, draft.id, v5.documentId);
  S.c.main.documentId = v5.documentId;
});

test("G06: the signature turns the hold into the contractual allocation in one commit; Won, Signed, Active and Operational are separate facts", async () => {
  const o = await officer(), d1 = await dealer1();
  const { id, documentId } = S.c.main;
  const hold = await ledger(S.opp.main.reservationId);
  assert.deepEqual(hold.map((r) => [r.kind, r.commitment_kind, r.active]), [["hold", "reservation", true]]);
  // Only NFR records a signature, of the version that was approved, with a signed copy uploaded for that purpose.
  const file = await uploadFile(o, "contract_signed", "kontrak-bertanda-tangan.pdf", "application/pdf", pdfBytes("salinan bertanda tangan sintetis"));
  for (const actor of [S.t1, d1, await admin()]) await rejectsWith(pipeline.recordSignature(actor, id, { document: documentId, signedOn: TODAY, file }), "forbidden");
  const first = (await pipeline.getContract(o, id)).documents.find((d) => d.versionNo === 1);
  await failsWith(pipeline.recordSignature(o, id, { document: first.id, signedOn: TODAY, file }), "contract_state", "document_changed");
  await fieldError(pipeline.recordSignature(o, id, { document: documentId, signedOn: shift(2), file }), "signedOn", "validation.date_not_future");
  const evidence = await uploadFile(o, "opportunity_evidence", "bukan-salinan.pdf", "application/pdf", pdfBytes("lampiran lain"));
  await rejectsWith(pipeline.recordSignature(o, id, { document: documentId, signedOn: TODAY, file: evidence }), "file_state");
  assert.deepEqual([(await contractRow(id)).status, await statusOf(S.opp.main.id)], ["approved", "reserved"]);

  const signed = await pipeline.recordSignature(o, id, { document: documentId, signedOn: TODAY, file });
  assert.deepEqual(await signatureOutcome(id, signed), { status: "signed", allocation: "secured", problem: null, opportunityState: "won" });
  // The same ledger rows, changed in place: at no moment were the cells free.
  const rows = await ledger(id);
  assert.deepEqual(rows.map((r) => [r.id, r.kind, r.commitment_kind, r.active, r.hold_expires_at, r.d_from, r.d_to]), hold.map((r) => [r.id, "contract", "contract", true, null, P.start, P.end]));
  assert.equal((await ledger(S.opp.main.reservationId)).length, 0);
  const reservation = await one("SELECT status, contract_id, end_reason FROM reservation WHERE id = $1", [S.opp.main.reservationId]);
  assert.deepEqual([reservation.status, reservation.contract_id, reservation.end_reason], ["converted", id, "contract_signed"]);
  assert.equal(await doubleBooked(), 0);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'contract_signed' AND to_state = 'won'", [S.opp.main.id]), 1);
  // A second recording finds a signed contract.
  await rejectsWith(sign(id, documentId, TODAY), "contract_not_approved");

  // Signed is not Active, and Active is not Operational.
  let view = await pipeline.getContract(S.t1, id);
  assert.deepEqual([view.status, view.allocationState, view.signedOn], ["signed", "secured", TODAY]);
  assert.ok(view.milestones.opportunityWon && view.milestones.contractSigned);
  assert.deepEqual([view.milestones.contractActive, view.milestones.outletOperational, view.milestones.revenueRealized], [null, null, "not_recorded"]);
  assert.deepEqual(view.documents.map((d) => [d.versionNo, d.kind, d.state])[0], [6, "signed", "current"]);
  for (const actor of [S.t1, d1]) await rejectsWith(pipeline.activateContract(actor, id), "forbidden");
  await failsWith(pipeline.recordOutletOpening(o, id, { openedOn: TODAY }), "contract_state", "signed");
  assert.deepEqual(await pipeline.activateContract(o, id), { status: "active" });
  view = await pipeline.getContract(d1, id);
  assert.ok(view.milestones.contractActive);
  assert.equal(view.milestones.outletOperational, null);
  await fieldError(pipeline.recordOutletOpening(o, id, { openedOn: shift(3) }), "openedOn", "validation.date_not_future");
  await fieldError(pipeline.recordOutletOpening(o, id, { openedOn: shift(-400) }), "openedOn", "validation.date_before_period");
  assert.deepEqual(await pipeline.recordOutletOpening(o, id, { openedOn: TODAY, note: "Gerai dibuka, dicek Officer di lokasi." }), { operationalOn: TODAY });
  await failsWith(pipeline.recordOutletOpening(o, id, { openedOn: TODAY }), "contract_state", "already_recorded");
  assert.equal((await pipeline.getContract(o, id)).milestones.outletOperational, TODAY);

  // After signature the agreement is no longer taken back and the document no longer changes.
  await rejectsWith(pipeline.withdrawOffer(S.t1, S.opp.main.offerId, { basedOn: S.opp.main.versionId, reason: "Mencoba mundur setelah kontrak ditandatangani." }), "opportunity_state");
  await failsWith(pipeline.reviseContract(o, id, { clauses: "Perubahan setelah tanda tangan.", note: "Tidak boleh terjadi." }), "contract_state", "active");
  await failsWith(pipeline.cancelContract(o, id, { reason: "Mencoba membatalkan kontrak aktif." }), "contract_state", "active");
});

test("AC-082, BR-082: a signature without a valid allocation is recorded, commits nothing, holds activation and is escalated", async () => {
  const o = await officer(), m = await manager();
  const c = await approvedContract(S.t1, S.opp.miss.id);
  // The hold runs out before the signature and another party takes the space.
  await lapse(S.opp.miss.reservationId);
  const other = await pipeline.createReservation(S.tB, S.opp.missB.id);
  const [toManager, toTenant] = [await notified(m.accountId, "notification.contract_escalated"), await notified(S.t1.accountId, "notification.contract_escalated")];
  const signed = await sign(c.id, c.documentId, TODAY);
  assert.deepEqual(await signatureOutcome(c.id, signed), { status: "signed", allocation: "missing", problem: "allocation_conflict", opportunityState: "selected" });
  // The signature is on record. Nothing was committed, nobody was double booked, and the case is not Won.
  assert.deepEqual([(await ledger(c.id)).length, await doubleBooked(), await statusOf(S.opp.miss.id)], [0, 0, "selected"]);
  assert.deepEqual((await activeOn(S.unit.miss)).map((r) => [r.kind, r.commitment_ref]), [["hold", other.id]]);
  const row = await contractRow(c.id);
  assert.deepEqual([row.status, row.allocation_state, row.allocation_problem, row.escalated_at !== null, row.signed_at !== null], ["signed", "missing", "allocation_conflict", true, true]);
  assert.deepEqual([await notified(m.accountId, "notification.contract_escalated"), await notified(S.t1.accountId, "notification.contract_escalated")], [toManager + 1, toTenant + 1]);
  assert.deepEqual((await events(c.id)).slice(-3), ["signed", "allocation_missing", "escalated"]);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'contract_escalated'", [S.opp.miss.id]), 1);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'contract.allocation' AND object_id = $1 AND outcome = 'failed'", [c.id]), 1);

  // Contract activation failure: asked for, refused, recorded. Escalated once, not at every attempt.
  await rejectsWith(pipeline.activateContract(o, c.id), "allocation_missing");
  await rejectsWith(pipeline.activateContract(o, c.id), "allocation_missing");
  assert.deepEqual([(await contractRow(c.id)).status, (await events(c.id)).filter((k) => k === "activation_refused").length, (await events(c.id)).filter((k) => k === "escalated").length], ["signed", 2, 1]);
  assert.equal(await notified(m.accountId, "notification.contract_escalated"), toManager + 1);
  const view = await pipeline.getContract(S.t1, c.id);
  assert.deepEqual([view.status, view.allocationState, view.escalated, view.milestones.opportunityWon, view.milestones.contractActive, view.can.activate], ["signed", "missing", true, null, null, false]);
  // A signed contract binds: the case is not closed and the agreement not taken back around it.
  await failsWith(pipeline.transitionOpportunity(o, S.opp.miss.id, { target: "cancelled", reason: "Uji M5: mencoba menutup kasus berkontrak.", reasonCode: pipeline.REASONS.cancelled[0] }), "contract_state", "binding_contract");
  await failsWith(pipeline.withdrawOffer(S.t1, S.opp.miss.offerId, { basedOn: S.opp.miss.versionId, reason: "Mencoba mundur dari kontrak yang sudah ditandatangani." }), "contract_state", "binding_contract");
  // While the space is taken the allocation cannot be made good.
  await rejectsWith(pipeline.secureAllocation(o, c.id), "allocation_missing");
  await rejectsWith(pipeline.secureAllocation(S.t1, c.id), "forbidden");

  // The other party lets go. Now the space is committed, the case is Won, and the contract can become active.
  await pipeline.releaseReservation(S.tB, other.id, { reason: "Uji M5: pihak lain melepas ruang." });
  assert.deepEqual(await pipeline.secureAllocation(o, c.id), { allocation: "secured", opportunityState: "won" });
  assert.deepEqual((await ledger(c.id)).map((r) => [r.kind, r.commitment_kind, r.active, r.d_from, r.d_to]), [["contract", "contract", true, P.start, P.end]]);
  assert.deepEqual(await pipeline.activateContract(o, c.id), { status: "active" });
  await rejectsWith(pipeline.createReservation(S.tB, S.opp.missB.id), "allocation_conflict");
  assert.equal((await pipeline.getReservationPanel(S.tB, S.opp.missB.id)).conflicts[0].kind, "contract");
  assert.equal(await doubleBooked(), 0);
  // Tampering check: an active contract whose ledger rows vanished cannot exist; the database refuses an active contract without a secured allocation.
  await assert.rejects(db.query("UPDATE contract SET allocation_state = 'missing' WHERE id = $1", [c.id]), (e) => e.code === "23514");
});

test("AC-083, BR-083, adjacent contract periods: a renewal is a new contract for the next period; the first contract keeps its rent", async () => {
  const o = await officer(), d1 = await dealer1();
  const first = await approvedContract(S.t1, S.opp.ren.id);
  assert.equal((await sign(first.id, first.documentId, TODAY)).allocation, "secured");
  await pipeline.activateContract(o, first.id);
  const before = await contractRow(first.id);

  for (const actor of [S.t1, d1, await admin()]) await rejectsWith(pipeline.renewContract(actor, first.id, { end: year(2), units: [{ unit: S.unit.ren, annualRent: 66_000_000 }] }), "forbidden");
  await fieldError(pipeline.renewContract(o, first.id, { end: year(1), units: [{ unit: S.unit.ren, annualRent: 66_000_000 }] }), "end", "validation.period_order");
  await fieldError(pipeline.renewContract(o, first.id, { end: year(2), units: [{ unit: S.unit.main, annualRent: 66_000_000 }] }), "units", "validation.unit_unknown");
  const renewal = await pipeline.renewContract(o, first.id, { end: year(2), units: [{ unit: S.unit.ren, annualRent: 66_000_000 }], clauses: "Perpanjangan satu tahun dengan penyesuaian sewa." });
  await failsWith(pipeline.renewContract(o, first.id, { end: year(2), units: [{ unit: S.unit.ren, annualRent: 70_000_000 }] }), "contract_state", "renewal_exists");

  // The renewal starts on the day the first contract ends and names it. It has its own rent.
  const view = await pipeline.getContract(o, renewal.id);
  assert.deepEqual([view.status, view.from, view.to, view.annualRent, view.basis.kind, view.basis.predecessor.number, view.renewalOf], ["draft", year(1), year(2), 66_000_000, "renewal", before.number, before.number]);
  const doc = await text(o, view.documents[0].fileId);
  for (const part of ["Rp 66.000.000 per tahun", `perpanjangan kontrak ${before.number}`, year(1), year(2)]) assert.ok(doc.includes(part), `the renewal document names "${part}"`);
  // The first contract is as it was: same rent, same period, same status, and its own document still says 60 million.
  const untouched = await contractRow(first.id);
  assert.deepEqual([untouched.annual_rent, untouched.period_to.getTime(), untouched.status, untouched.row_version], [String(RENT), before.period_to.getTime(), "active", before.row_version]);
  const firstView = await pipeline.getContract(S.t1, first.id);
  assert.deepEqual([firstView.annualRent, firstView.renewal.number, firstView.can.renew], [RENT, view.number, false]);
  assert.ok((await text(S.t1, firstView.documents.find((d) => d.kind === "draft").fileId)).includes("Rp 60.000.000 per tahun"));
  assert.ok((await events(first.id)).includes("renewal_drafted"));
  await assert.rejects(db.query("UPDATE contract SET annual_rent = 66000000 WHERE id = $1", [first.id]), (e) => e.constraint === "contract_terms_fixed");

  // A renewal binds nobody until it is approved by all three and signed.
  assert.equal((await activeOn(S.unit.ren)).length, 1);
  await pipeline.submitContract(o, renewal.id);
  await approveAll(S.t1, renewal.id, renewal.documentId);
  const signed = await sign(renewal.id, renewal.documentId, TODAY);
  assert.deepEqual(await signatureOutcome(renewal.id, signed), { status: "signed", allocation: "secured", problem: null, opportunityState: "won" });
  // Adjacent contract periods: [start, end) of the first and [end, ...) of the renewal sit side by side on the same cell.
  assert.deepEqual((await activeOn(S.unit.ren)).map((r) => [r.kind, r.commitment_ref, r.d_from, r.d_to]), [["contract", first.id, year(0), year(1)], ["contract", renewal.id, year(1), year(2)]]);
  assert.equal(await doubleBooked(), 0);
  // The opportunity was won once. A renewal does not win it again, and it is not active before its period starts.
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND to_state = 'won'", [S.opp.ren.id]), 1);
  await failsWith(pipeline.activateContract(o, renewal.id), "contract_state", "not_yet_effective");
  // Another party that agreed on the following years is refused for the renewed year.
  await failsWith(pipeline.createReservation(S.tB, S.opp.renB.id), "allocation_conflict", "contract");
});

test("AC-084, BR-084, expiration and termination: a contract that ends on an occupied space does not make the unit available", async () => {
  const o = await officer(), m = await manager(), d1 = await dealer1();
  // Termination by a Manager, effective today, on a space that is still occupied.
  const c = await approvedContract(S.t1, S.opp.end.id);
  await sign(c.id, c.documentId, TODAY);
  await pipeline.activateContract(o, c.id);
  await inventory.recordOccupancy(d1, S.unit.end, { state: "occupied", occupantLabel: "Gerai uji", note: "Uji M5: tenant masih menempati ruang." });
  for (const actor of [o, S.t1, d1]) await rejectsWith(pipeline.endContract(actor, c.id, { endsOn: TODAY, reason: "Bukan Manager." }), "forbidden");
  await fieldError(pipeline.endContract(m, c.id, { endsOn: shift(-3), reason: "Tanggal mundur." }), "endsOn", "validation.date_past");
  await fieldError(pipeline.endContract(m, c.id, { endsOn: year(3), reason: "Melewati periode." }), "endsOn", "validation.date_after_period");
  await fieldError(pipeline.endContract(m, c.id, { endsOn: TODAY, reason: "x" }), "reason", "validation.reason");
  const ended = await pipeline.endContract(m, c.id, { endsOn: TODAY, reason: "Tenant menghentikan usaha; diakhiri atas kesepakatan para pihak." });
  assert.deepEqual(ended, { status: "terminated", endsOn: TODAY, spaceReleased: true, verificationTasks: 1 });
  // The ledger says the space was committed until today, and no longer blocks.
  assert.deepEqual((await ledger(c.id)).map((r) => [r.active, r.release_reason, r.d_from, r.d_to]), [[false, "terminated", P.start, TODAY]]);
  // The unit is not available: it waits for a physical check, and nothing is committed on it meanwhile.
  const unit = await one("SELECT availability, availability_verified, reconciliation_hold FROM unit WHERE id = $1", [S.unit.end]);
  assert.deepEqual([unit.availability, unit.availability_verified, unit.reconciliation_hold], ["needs_confirmation", false, true]);
  assert.equal(await n("SELECT count(*) AS n FROM data_issue WHERE kind = 'occupancy_after_expiry' AND object_id = $1", [S.unit.end]), 1);
  const row = await contractRow(c.id);
  assert.deepEqual([row.status, row.allocation_state, row.end_reason !== null, row.ended_by], ["terminated", "ended", true, m.accountId]);
  await failsWith(pipeline.endContract(m, c.id, { endsOn: TODAY, reason: "Mengakhiri untuk kedua kalinya." }), "contract_state", "terminated");

  // Expiration: the period of another contract runs out while its space is occupied.
  const e = await approvedContract(S.t1, S.opp.exp.id);
  await sign(e.id, e.documentId, TODAY);
  await pipeline.activateContract(o, e.id);
  await inventory.recordOccupancy(d1, S.unit.exp, { state: "occupied", occupantLabel: "Gerai uji", note: "Uji M5: tenant masih menempati ruang." });
  // Nothing is due yet. (The first run also closes the ended fixture commitments of the seed.)
  assert.equal((await pipeline.runContractClock()).expired, 0);
  assert.deepEqual(await pipeline.runContractClock(), { expired: 0, escalated: 0, verificationTasks: 0 });
  // Test only: the calendar moves on. The agreed period and its ledger rows are moved into the past as one, so that it ended today.
  const days = Math.round((Date.parse(P.end) - Date.parse(TODAY)) / 86_400_000);
  await db.query("ALTER TABLE contract DISABLE TRIGGER contract_terms_guard");
  await db.query("UPDATE contract SET period_from = period_from - $2::int, period_to = period_to - $2::int WHERE id = $1", [e.id, days]);
  await db.query("ALTER TABLE contract ENABLE TRIGGER contract_terms_guard");
  await db.query("UPDATE allocation SET span = daterange(lower(span) - $2::int, upper(span) - $2::int, '[)') WHERE commitment_ref = $1", [e.id, days]);
  const clock = await pipeline.runContractClock();
  assert.deepEqual([clock.expired, clock.verificationTasks], [1, 1]);
  const expired = await contractRow(e.id);
  assert.deepEqual([expired.status, expired.allocation_state, expired.end_reason], ["expired", "ended", "period_over"]);
  assert.deepEqual((await ledger(e.id)).map((r) => [r.active, r.release_reason]), [[false, "expired"]]);
  assert.equal((await one("SELECT availability FROM unit WHERE id = $1", [S.unit.exp])).availability, "needs_confirmation");
  // The check is idempotent.
  assert.deepEqual(await pipeline.runContractClock(), { expired: 0, escalated: 0, verificationTasks: 0 });
  assert.deepEqual((await events(e.id)).slice(-1), ["expired"]);
  await failsWith(pipeline.renewContract(o, e.id, { end: year(3), units: [{ unit: S.unit.exp, annualRent: RENT }] }), "contract_state", "expired");

  // A termination with a later date keeps the space committed until that day.
  const later = shift(30);
  const main = await pipeline.endContract(m, S.c.main.id, { endsOn: later, reason: "Diakhiri lebih awal atas kesepakatan para pihak." });
  assert.deepEqual([main.spaceReleased, main.verificationTasks], [false, 0]);
  assert.deepEqual((await ledger(S.c.main.id)).map((r) => [r.active, r.d_from, r.d_to]), [[true, P.start, later]]);
  assert.equal((await contractRow(S.c.main.id)).allocation_state, "secured");
});

test("G08: a contract document is read by its parties only, the right is decided at every request, and every read is on record", async () => {
  const o = await officer(), m = await manager(), d1 = await dealer1();
  const view = await pipeline.getContract(o, S.c.main.id);
  const current = view.documents.find((d) => d.versionNo === 5), old = view.documents.find((d) => d.versionNo === 1), signedCopy = view.documents.find((d) => d.kind === "signed");
  // Document versioning: every version is its own file with its own digest.
  assert.deepEqual(view.documents.map((d) => d.versionNo), [6, 5, 4, 3, 2, 1]);
  // A different text is a different file; the same text written again (versions 3 and 4) has the same digest.
  const digest = Object.fromEntries(view.documents.map((d) => [d.versionNo, d.sha256]));
  assert.equal(new Set([digest[1], digest[2], digest[4], digest[5], digest[6]]).size, 5);
  assert.equal(digest[3], digest[4]);
  for (const d of view.documents) assert.equal((await one("SELECT sha256, object_type, object_id FROM file_object WHERE id = $1", [d.fileId])).sha256, d.sha256);
  const stored = await one("SELECT purpose, object_type, object_id, organization_id FROM file_object WHERE id = $1", [signedCopy.fileId]);
  assert.deepEqual([stored.purpose, stored.object_type, stored.object_id], ["contract_signed", "contract", S.c.main.id]);

  // Authorization per document: the parties of this contract, and nobody else.
  for (const reader of [o, m, S.t1, d1]) for (const d of [current, signedCopy]) assert.equal((await pipeline.readFile(reader, d.fileId)).file.id, d.fileId);
  for (const outsider of [await admin(), await tenant2(), S.tB, await dealer2()]) {
    for (const d of [current, old, signedCopy]) {
      await rejectsWith(pipeline.readFile(outsider, d.fileId), "not_found");
      await rejectsWith(pipeline.fileAccess(outsider, d.fileId), "not_found");
    }
  }
  // Every read and every refusal is kept per file, for NFR. The parties do not read that record.
  const history = await pipeline.fileHistory(o, signedCopy.fileId);
  assert.ok(history.filter((h) => h.outcome === "granted").length >= 4 && history.filter((h) => h.outcome === "denied").length >= 8);
  assert.ok(history.some((h) => h.outcome === "denied" && h.role === "admin" && h.reason === "no_right"));
  for (const reader of [S.t1, d1]) await rejectsWith(pipeline.fileHistory(reader, signedCopy.fileId), "not_found");

  // Access revocation by the end of a right: the address the dealer kept stops working with its mandate.
  const kept = await pipeline.fileAccess(d1, current.fileId);
  assert.equal(kept.downloadPath, `/api/v1/files/${current.fileId}/content`);
  const mandate = await one("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND md.station_id = $2 AND md.revoked_at IS NULL", [d1.accountId, S.s1.id]);
  await platform.revokeMandate(o, mandate.id, { reason: "Uji M5: mandat dicabut, akses dokumen harus berhenti." });
  try {
    for (const d of [current, signedCopy]) await rejectsWith(pipeline.readFile(d1, d.fileId), "not_found");
    await rejectsWith(pipeline.getContract(d1, S.c.main.id), "not_found");
    assert.equal((await pipeline.listContracts(d1).catch((e) => e.code)), "forbidden");
    // The tenant's right does not depend on the dealer's mandate.
    assert.equal((await pipeline.readFile(S.t1, current.fileId)).file.id, current.fileId);
  } finally {
    const { claimId } = await platform.submitStationClaim(d1, { stationId: S.s1.id, evidenceNote: "Uji M5: mandat dipulihkan setelah uji pencabutan." });
    await platform.reviewClaim(o, claimId, { decision: "accept", reason: "Uji M5: mandat dipulihkan." });
  }
  // The present mandate holder reads again: the right follows the mandate, not the person's history.
  assert.equal((await pipeline.readFile(await dealer1(), current.fileId)).file.id, current.fileId);

  // Access revocation by NFR: a version taken back can no longer be opened by the parties.
  await rejectsWith(pipeline.withdrawContractDocument(S.t1, old.id, { reason: "Bukan NFR." }), "forbidden");
  await failsWith(pipeline.withdrawContractDocument(o, signedCopy.id, { reason: "Salinan bertanda tangan adalah bukti." }), "contract_state", "signed_copy");
  await failsWith(pipeline.withdrawContractDocument(o, current.id, { reason: "Versi yang disetujui dan ditandatangani." }), "contract_state", "document_in_use");
  assert.deepEqual(await pipeline.withdrawContractDocument(o, old.id, { reason: "Versi awal memuat ketentuan yang keliru." }), { state: "withdrawn" });
  for (const reader of [S.t1, await dealer1()]) await rejectsWith(pipeline.readFile(reader, old.fileId), "not_found");
  assert.equal((await pipeline.readFile(o, old.fileId)).file.id, old.fileId);
  const forTenant = (await pipeline.getContract(S.t1, S.c.main.id)).documents.find((d) => d.versionNo === 1);
  assert.deepEqual([forTenant.state, forTenant.fileId, forTenant.withdrawnReason], ["withdrawn", null, "Versi awal memuat ketentuan yang keliru."]);
  await failsWith(pipeline.withdrawContractDocument(o, old.id, { reason: "Menarik untuk kedua kalinya." }), "contract_state", "withdrawn");

  // File validation: who may upload a contract document, in which kind, and that the content is what it says.
  for (const actor of [S.t1, d1, await admin()]) await rejectsWith(pipeline.registerFile(actor, { name: "kontrak.pdf", mediaType: "application/pdf", size: 20, purpose: "contract_signed" }), "forbidden");
  await rejectsWith(pipeline.registerFile(o, { name: "kontrak.txt", mediaType: "text/plain", size: 20, purpose: "contract_signed" }), "file_rejected");
  await rejectsWith(pipeline.registerFile(o, { name: "kontrak.png", mediaType: "image/png", size: 20, purpose: "contract_document" }), "file_rejected");
  await rejectsWith(pipeline.registerFile(o, { name: "kontrak.exe", mediaType: "application/x-msdownload", size: 20, purpose: "contract_signed" }), "file_rejected");
  await rejectsWith(pipeline.registerFile(o, { name: "../kontrak.pdf", mediaType: "application/pdf", size: 20, purpose: "contract_signed" }), "invalid_input");
  await rejectsWith(pipeline.registerFile(o, { name: "besar.pdf", mediaType: "application/pdf", size: pipeline.FILE_MAX_BYTES + 1, purpose: "contract_signed" }), "file_rejected");
  const fake = Buffer.from("MZ ini bukan PDF, hanya diberi nama PDF");
  const pending = await pipeline.registerFile(o, { name: "palsu.pdf", mediaType: "application/pdf", size: fake.length, purpose: "contract_signed" });
  await failsWith(pipeline.receiveContent(o, pending.id, fake), "file_rejected", "content_mismatch");
  await failsWith(pipeline.receiveContent(o, pending.id, pdfBytes("ukuran lain")), "file_rejected", "size_mismatch");
  await rejectsWith(pipeline.completeFile(o, pending.id), "file_state");

  // A revised document may be an uploaded PDF: it is a version like any other, and only this contract's parties read it.
  const draft = await pipeline.draftContract(o, S.opp.void.id);
  const upload = await uploadFile(o, "contract_document", "kontrak-revisi-legal.pdf", "application/pdf", pdfBytes("naskah revisi dari fungsi legal (sintetis)"));
  // Until it is attached to a contract, an upload is read by the person who uploaded it and by nobody else.
  for (const reader of [m, S.t1, d1]) await rejectsWith(pipeline.readFile(reader, upload), "not_found");
  const revised = await pipeline.reviseContract(o, draft.id, { file: upload });
  const docs = (await pipeline.getContract(S.t1, draft.id)).documents;
  assert.deepEqual(docs.map((d) => [d.versionNo, d.source, d.state]), [[2, "upload", "current"], [1, "template", "superseded"]]);
  assert.equal((await pipeline.readFile(S.t1, docs[0].fileId)).bytes.toString("latin1").includes("naskah revisi dari fungsi legal"), true);
  await rejectsWith(pipeline.reviseContract(o, draft.id, { file: upload }), "file_state");
  // The current version of a draft may be taken back; the draft then has no document and cannot be sent for review.
  await pipeline.withdrawContractDocument(o, revised.documentId, { reason: "Berkas yang diunggah keliru." });
  await failsWith(pipeline.submitContract(o, draft.id), "contract_state", "no_document");
  S.c.void = draft;
});

test("cancellation: a contract in the making ends with its own cancellation, with the agreement, or with the case", async () => {
  const o = await officer();
  // Cancelled by NFR with a reason. The hold and the agreement stay; a new draft can follow.
  await rejectsWith(pipeline.cancelContract(S.t1, S.c.void.id, { reason: "Bukan NFR." }), "forbidden");
  await fieldError(pipeline.cancelContract(o, S.c.void.id, { reason: "x" }), "reason", "validation.reason");
  assert.deepEqual(await pipeline.cancelContract(o, S.c.void.id, { reason: "Draft dibuat dari templat yang keliru." }), { status: "cancelled" });
  assert.deepEqual([await statusOf(S.opp.void.id), (await pipeline.getReservationPanel(o, S.opp.void.id)).current?.status], ["reserved", "held"]);
  await failsWith(pipeline.cancelContract(o, S.c.void.id, { reason: "Membatalkan untuk kedua kalinya." }), "contract_state", "cancelled");
  const again = await pipeline.draftContract(o, S.opp.void.id);
  assert.notEqual(again.number, S.c.void.number);

  // The tenant steps back from the agreement while the contract is under review: contract, hold and agreement end together.
  const wd = await pipeline.draftContract(o, S.opp.wd.id);
  await pipeline.submitContract(o, wd.id);
  await pipeline.decideContract(S.t1, wd.id, { document: wd.documentId, decision: "approve" });
  await pipeline.withdrawOffer(S.t1, S.opp.wd.offerId, { basedOn: S.opp.wd.versionId, reason: "Kantor pusat menunda pembukaan gerai." });
  const cancelled = await contractRow(wd.id);
  assert.deepEqual([cancelled.status, cancelled.end_reason, await statusOf(S.opp.wd.id), (await activeOn(S.unit.wd)).length], ["cancelled", "agreement_withdrawn", "negotiating", 0]);
  await failsWith(pipeline.decideContract(await dealer1(), wd.id, { document: wd.documentId, decision: "approve" }), "contract_state", "cancelled");
  await rejectsWith(sign(wd.id, wd.documentId, TODAY), "contract_not_approved");

  // The case is cancelled with an approved, unsigned contract: nothing of it can be signed afterwards.
  const closed = await approvedContract(S.t1, S.opp.close.id);
  await pipeline.transitionOpportunity(o, S.opp.close.id, { target: "cancelled", reason: "Uji M5: rencana dibatalkan.", reasonCode: pipeline.REASONS.cancelled[0] });
  assert.deepEqual([(await contractRow(closed.id)).status, (await contractRow(closed.id)).end_reason, (await activeOn(S.unit.close)).length], ["cancelled", "opportunity_cancelled", 0]);
  await rejectsWith(sign(closed.id, closed.documentId, TODAY), "contract_not_approved");
  assert.equal(await n("SELECT count(*) AS n FROM contract WHERE status IN ('signed', 'active') AND opportunity_id = ANY($1::uuid[])", [[S.opp.void.id, S.opp.wd.id, S.opp.close.id]]), 0);
});

test("transaction rollback: a signature that fails half way records nothing, and the hold is still a hold", async () => {
  const o = await officer();
  const c = await approvedContract(S.t1, S.opp.roll.id);
  const before = { ledger: await ledger(S.opp.roll.reservationId), documents: await n("SELECT count(*) AS n FROM contract_document WHERE contract_id = $1", [c.id]), events: await events(c.id) };
  const file = await uploadFile(o, "contract_signed", "kontrak-bertanda-tangan.pdf", "application/pdf", pdfBytes("salinan bertanda tangan sintetis untuk uji rollback"));
  // Test only: a fault late in the transaction, after the signed copy, the status and the ledger rows were written.
  await db.query(`CREATE FUNCTION uji_gagal_konversi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'gangguan buatan untuk uji rollback'; END $$`);
  await db.query("CREATE TRIGGER uji_gagal_konversi BEFORE UPDATE OF status ON reservation FOR EACH ROW WHEN (NEW.status = 'converted') EXECUTE FUNCTION uji_gagal_konversi()");
  try {
    await assert.rejects(pipeline.recordSignature(o, c.id, { document: c.documentId, signedOn: TODAY, file }), /gangguan buatan/);
  } finally {
    await db.query("DROP TRIGGER uji_gagal_konversi ON reservation");
    await db.query("DROP FUNCTION uji_gagal_konversi()");
  }
  // Nothing of the failed attempt is left: not the signature, not the document, not the allocation, not Won.
  const row = await contractRow(c.id);
  assert.deepEqual([row.status, row.signed_at, row.signed_document_id, row.allocation_state], ["approved", null, null, "none"]);
  assert.deepEqual(await ledger(S.opp.roll.reservationId), before.ledger);
  assert.deepEqual([(await ledger(c.id)).length, await n("SELECT count(*) AS n FROM contract_document WHERE contract_id = $1", [c.id]), await events(c.id)], [0, before.documents, before.events]);
  assert.deepEqual([await statusOf(S.opp.roll.id), (await one("SELECT status FROM reservation WHERE id = $1", [S.opp.roll.reservationId])).status], ["reserved", "held"]);
  const unattached = await one("SELECT object_type, object_id, state FROM file_object WHERE id = $1", [file]);
  assert.deepEqual([unattached.object_type, unattached.object_id, unattached.state], [null, null, "ready"]);
  // The same request succeeds once the fault is gone, with the same file.
  assert.deepEqual(await signatureOutcome(c.id, await pipeline.recordSignature(o, c.id, { document: c.documentId, signedOn: TODAY, file })), { status: "signed", allocation: "secured", problem: null, opportunityState: "won" });
  assert.equal(await doubleBooked(), 0);
});
