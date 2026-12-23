// PRP-01..03, MAT-09, ADM-04, GEO-09 and the document part of G08: a proposal for several locations,
// the recipient's view without anything internal, one sending per version, the answer per location,
// revision, review flags when the basis changes, and the private PDF.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as governance from "../../src/modules/governance/index.ts";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { pdfText } from "../../src/shared/pdf.ts";
import { actorOf, auditCount, closePool, db, rejectsWith, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const admin = () => actorOf("admin.uji@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const tenant2 = () => actorOf("tenant02@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const fieldError = async (promise, field, message, code = "invalid_input") => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};
const failsWith = async (promise, code, part) => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}: ${e?.message}`);
    if (part) assert.ok(String(e.message).includes(part), `${e.message} should name ${part}`);
    return true;
  });
};
const PERIOD = { start: "2027-04-01", end: "2030-04-01" };
const notified = (accountId, key) => n("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = $2", [accountId, key]);
const status = async (id) => (await one("SELECT status FROM opportunity WHERE id = $1", [id])).status;
// Words that exist only on NFR's side of a proposal. None of them may reach the recipient in any form.
const SECRET = { assessment: "PENILAIAN-INTERNAL-7731", fee: "FEE-RAHASIA-4482", notes: "CATATAN-NFR-9015", item: "CATATAN-UNIT-INTERNAL-2267" };
const leaks = (text) => Object.values(SECRET).filter((word) => text.includes(word));
// Text of a PDF as one line: table cells wrap, so words of one cell may sit on several lines.
const flat = (bytes) => pdfText(bytes).replace(/\s+/g, " ");

const S = { unit: {} };
async function makeUnit(code, tariff) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, S.s1.id, { spaceCode: code, label: `Unit uji ${code}`, sizeM2: 12, electricityW: 2200, position: "inside" });
  await inventory.publishTariff(d1, unitId, { period: "year", ...tariff });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M4: tersedia" });
  inventory.touchCatalog();
  return unitId;
}
async function opportunityOf(units) {
  const o = await officer();
  const made = await pipeline.promote(o, { brief: S.briefId, units, ...PERIOD, owner: o.accountId, action: "Susun proposal lokasi untuk PIC tenant" });
  return made.id;
}
const confirm = async (opportunityId, units) => { for (const u of units) await pipeline.decideUnit(await dealer1(), opportunityId, u, { decision: "confirm" }); };

before(async () => {
  S.s1 = await station("S1");
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
  S.unit.final = await makeUnit("PR-FINAL", { mode: "fixed", amount: 30_000_000 });
  S.unit.indicative = await makeUnit("PR-INDIKATIF", { mode: "negotiable", amount: 42_000_000 });
  S.unit.other = await makeUnit("PR-LAIN", { mode: "fixed", amount: 24_000_000 });
  S.unit.held = await makeUnit("PR-TAHAN", { mode: "fixed", amount: 27_000_000 });
  const t1 = await tenant1();
  S.org = t1.organizationId;
  const format = await partner.createFormat(t1, BRAND.uji, { name: "Kios Proposal Uji" });
  S.formatId = format.id;
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Proposal (uji M4)", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, draft.id);
  S.briefId = draft.id;
  // Each side promotes from its own evaluation: the Officer's proposals rest on NFR's run.
  for (const actor of [t1, await officer()]) await intelligence.runMatching(actor, { brief: S.briefId, mode: "official", units: Object.values(S.unit) });
  S.oppTwo = await opportunityOf([S.unit.final, S.unit.indicative]);
  S.oppOne = await opportunityOf([S.unit.other]);
  S.oppHeld = await opportunityOf([S.unit.held]);
});

test("AC-071: one proposal for several locations shows a final tariff and an indicative tariff as different things", async () => {
  const o = await officer();
  await rejectsWith(pipeline.createProposal(await tenant1(), { opportunities: [S.oppTwo], recipient: S.org }), "forbidden");
  await rejectsWith(pipeline.createProposal(await dealer1(), { opportunities: [S.oppTwo], recipient: S.org }), "forbidden");
  await rejectsWith(pipeline.createProposal(await admin(), { opportunities: [S.oppTwo], recipient: S.org }), "forbidden");
  await fieldError(pipeline.createProposal(o, { opportunities: [S.oppTwo], recipient: (await tenant2()).organizationId }), "recipient", "validation.recipient_mismatch");
  await fieldError(pipeline.createProposal(o, { opportunities: [], recipient: S.org }), "opportunities", "validation.required");
  await fieldError(pipeline.createProposal(o, { opportunities: [crypto.randomUUID()], recipient: S.org }), "opportunities", "validation.opportunity_unknown");

  const made = await pipeline.createProposal(o, { opportunities: [S.oppTwo, S.oppOne], recipient: S.org });
  S.id = made.id;
  assert.equal(made.version, 1);
  const p = await pipeline.getProposal(o, made.id);
  assert.equal(p.status, "draft");
  assert.equal(p.view.locations.length, 3);
  const rent = Object.fromEntries(p.view.locations.map((l) => [l.unit.code, [l.rent.annual, l.rent.kind]]));
  assert.deepEqual(rent, { "PR-FINAL": [30_000_000, "final"], "PR-INDIKATIF": [42_000_000, "indicative"], "PR-LAIN": [24_000_000, "final"] });
  // Each location keeps the unit version, the tariff and the brief version the offer was made from.
  const basis = await db.query("SELECT i.unit_version, i.tariff_id, i.tariff_mode, i.brief_version, u.row_version, t.id AS tariff_now FROM proposal_item i JOIN unit u ON u.id = i.unit_id JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL WHERE i.proposal_id = $1", [made.id]);
  for (const b of basis) assert.deepEqual([b.unit_version, b.tariff_id, b.brief_version], [b.row_version, b.tariff_now, 1]);
  // The document says which is which, in words.
  const text = flat((await pipeline.previewPdf(o, made.id)).bytes);
  assert.match(text, /Rp 30\.000\.000 per tahun \(tarif final dari dealer\)/);
  assert.match(text, /Rp 42\.000\.000 per tahun \(indikatif, belum final\)/);
  assert.match(text, /DRAF, belum dikirim/);
  assert.match(text, /DATA SIMULASI/);
  // A draft is NFR's working paper: the recipient does not see it yet, and creating it moved nothing.
  await rejectsWith(pipeline.getProposal(await tenant1(), made.id), "not_found");
  assert.equal((await pipeline.listProposals(await tenant1())).length, 0);
  assert.deepEqual([await status(S.oppTwo), await status(S.oppOne)], ["qualified", "qualified"]);
});

test("AC-072: the recipient's preview and the sent document carry nothing internal, and sending twice sends once", async () => {
  const o = await officer(), t1 = await tenant1();
  const draft = await pipeline.getProposal(o, S.id);
  await pipeline.updateProposal(o, S.id, {
    content: { partnerOverview: "Brand Uji mengoperasikan kios minuman siap saji.", businessOpportunity: "Tiga unit di SPBU simulasi S1 cocok dengan kebutuhan luas minimum.", commercialTerms: "Masa sewa mengikuti periode komersial yang dibahas.", supportingEvidence: "Hasil evaluasi kecocokan resmi atas brief versi 1.", validUntil: "2027-01-31" },
    internal: { assessment: SECRET.assessment, confidentialFee: SECRET.fee, notes: SECRET.notes },
    items: draft.items.map((i) => ({ id: i.id, note: `Catatan untuk penerima ${i.unitCode}`, internalNote: `${SECRET.item} ${i.unitCode}` })),
  }, {}, draft.rowVersion);
  await rejectsWith(pipeline.updateProposal(o, S.id, { title: "Judul basi" }, {}, draft.rowVersion), "version_mismatch");

  // NFR sees its own notes next to the preview; the preview itself has none of them.
  const mine = await pipeline.getProposal(o, S.id);
  assert.equal(mine.internal.confidentialFee, SECRET.fee);
  assert.ok(mine.items.every((i) => i.internalNote.startsWith(SECRET.item)));
  assert.deepEqual(leaks(JSON.stringify(mine.view)), []);
  assert.deepEqual(leaks(flat((await pipeline.previewPdf(o, S.id)).bytes).replace(/ /g, "")), []);
  assert.match(JSON.stringify(mine.view), /Catatan untuk penerima PR-FINAL/);

  // Not before the dealer confirmed its units.
  assert.ok(mine.blockers.includes("dealer_confirmation_pending") && !mine.can.send);
  await failsWith(pipeline.sendProposal(o, S.id), "unit_not_confirmed", "dealer_confirmation_pending");
  await confirm(S.oppTwo, [S.unit.final, S.unit.indicative]);
  await confirm(S.oppOne, [S.unit.other]);
  assert.deepEqual((await pipeline.getProposal(o, S.id)).blockers, []);
  await rejectsWith(pipeline.sendProposal(t1, S.id), "forbidden");

  const before = { notes: await notified(t1.accountId, "notification.proposal_received"), files: await n("SELECT count(*) AS n FROM file_object"), opportunities: await n("SELECT count(*) AS n FROM opportunity") };
  const sent = await pipeline.sendProposal(o, S.id);
  assert.deepEqual([sent.state, sent.repeated], ["sent", false]);
  assert.deepEqual([await status(S.oppTwo), await status(S.oppOne)], ["proposed", "proposed"]);
  // The same version again: the same answer, and nothing happens twice.
  const again = await pipeline.sendProposal(o, S.id);
  assert.deepEqual([again.state, again.repeated, again.sentAt.getTime()], ["sent", true, sent.sentAt.getTime()]);
  assert.equal(await notified(t1.accountId, "notification.proposal_received"), before.notes + 1);
  assert.equal(await n("SELECT count(*) AS n FROM file_object"), before.files + 1);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity"), before.opportunities);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE kind = 'proposal_sent' AND opportunity_id = ANY($1::uuid[])", [[S.oppTwo, S.oppOne]]), 2);
  assert.equal(await auditCount("proposal.send"), 1);
  await rejectsWith(pipeline.updateProposal(o, S.id, { title: "Mengubah yang sudah terkirim" }), "proposal_state");

  // What was stored for the recipient: a frozen view with its digest, and nothing internal in it.
  const row = await one("SELECT snapshot, snapshot_digest, pdf_file, sent_by FROM proposal WHERE id = $1", [S.id]);
  assert.deepEqual(leaks(JSON.stringify(row.snapshot)), []);
  assert.equal(row.snapshot_digest, crypto.createHash("sha256").update(pipeline.canonical(row.snapshot)).digest("hex"));
  assert.equal(row.sent_by, o.accountId);
  S.pdf = row.pdf_file;

  // The recipient reads the sent version: the offer, its own answers, and no internal field at all.
  const theirs = await pipeline.getProposal(t1, S.id);
  assert.deepEqual([theirs.status, theirs.frozen, theirs.content, theirs.internal, theirs.needsReview], ["sent", true, null, null, false]);
  assert.ok(theirs.items.every((i) => i.internalNote === null && i.flags.length === 0 && i.mayRespond));
  assert.deepEqual(leaks(JSON.stringify(theirs)), []);
  assert.equal((await pipeline.listProposals(t1)).length, 1);
  const pdf = await pipeline.readFile(t1, S.pdf);
  assert.equal(pdf.file.mediaType, "application/pdf");
  const text = flat(pdf.bytes);
  assert.deepEqual(leaks(text.replace(/ /g, "")), []);
  assert.deepEqual(leaks(pdf.bytes.toString("latin1")), []);
  assert.match(text, /Catatan untuk penerima PR-FINAL/);
  assert.match(text, /bukan persetujuan, reservasi atau kontrak/);
  assert.doesNotMatch(text, /DRAF, belum dikirim/);
  // The audit trail of the sending names the version and the digest, never the content.
  const audit = await one("SELECT metadata FROM audit_event WHERE action = 'proposal.send' AND object_id = $1", [S.id]);
  assert.deepEqual(leaks(JSON.stringify(audit.metadata)), []);
  // Nobody else: another tenant, the dealer of the station and the administrator are told it does not exist.
  for (const outsider of [await tenant2(), await dealer1(), await admin()]) await rejectsWith(pipeline.getProposal(outsider, S.id), "not_found");
});

test("G08: the document has no address that works by itself; the right is decided at every read and every decision is logged", async () => {
  const t1 = await tenant1(), o = await officer();
  const access = await pipeline.fileAccess(t1, S.pdf);
  // The address is the application's own route. It carries no key, token or signature.
  assert.equal(access.downloadPath, `/api/v1/files/${S.pdf}/content`);
  assert.equal((await pipeline.readFile(o, S.pdf)).file.id, S.pdf);
  for (const outsider of [await tenant2(), await dealer1(), await admin()]) {
    await rejectsWith(pipeline.fileAccess(outsider, S.pdf), "not_found");
    await rejectsWith(pipeline.readFile(outsider, S.pdf), "not_found");
  }
  const log = await db.query("SELECT account_role, outcome, count(*)::int AS n FROM file_access WHERE file_id = $1 GROUP BY 1, 2 ORDER BY 1, 2", [S.pdf]);
  assert.deepEqual(log.map((r) => [r.account_role, r.outcome, r.n]), [["admin", "denied", 2], ["dealer", "denied", 2], ["officer", "granted", 1], ["tenant", "denied", 2], ["tenant", "granted", 2]]);
  assert.ok((await pipeline.fileHistory(o, S.pdf)).length >= 9);
  // The content on disk is what was stored: a changed file is not handed out.
  const stored = await one("SELECT sha256, size_bytes FROM file_object WHERE id = $1", [S.pdf]);
  const bytes = (await pipeline.readFile(o, S.pdf)).bytes;
  assert.deepEqual([crypto.createHash("sha256").update(bytes).digest("hex"), bytes.length], [stored.sha256, Number(stored.size_bytes)]);
});

test("AC-073: rejecting one location keeps the answer and the history of the others through a revision", async () => {
  const o = await officer(), t1 = await tenant1();
  const respond = (actor, proposal, input) => pipeline.respondProposal(actor, proposal, input);
  await rejectsWith(respond(await tenant2(), S.id, { opportunity: S.oppTwo, decision: "accept" }), "not_found");
  await rejectsWith(respond(o, S.id, { opportunity: S.oppTwo, decision: "accept" }), "forbidden");
  await fieldError(respond(t1, S.id, { opportunity: S.oppTwo, unit: S.unit.indicative, decision: "reject", reason: "" }), "reason", "validation.reason");

  const rejected = await respond(t1, S.id, { opportunity: S.oppTwo, unit: S.unit.indicative, decision: "reject", reason: "Tarif indikatif di atas anggaran sewa kami" });
  // One location is closed. The opportunity lives on with the other one.
  assert.deepEqual([rejected.answered, rejected.state], [1, "proposed"]);
  assert.equal((await one("SELECT state FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [S.oppTwo, S.unit.indicative])).state, "rejected");
  await respond(t1, S.id, { opportunity: S.oppTwo, unit: S.unit.final, decision: "revise", reason: "Mohon periode mulai mundur satu bulan" });
  assert.equal(await status(S.oppTwo), "proposed");
  await failsWith(respond(t1, S.id, { opportunity: S.oppTwo, unit: S.unit.final, decision: "accept" }), "proposal_state", "already_answered");
  assert.equal(await notified(o.accountId, "notification.proposal_response"), 2);

  const sentView = await pipeline.getProposal(t1, S.id);
  assert.deepEqual(Object.fromEntries(sentView.view.locations.map((l) => [l.unit.code, l.response])), { "PR-FINAL": "revision_requested", "PR-INDIKATIF": "rejected", "PR-LAIN": "pending" });

  // The revision is a new version. The first one stays as it was sent.
  const v2 = await pipeline.reviseProposal(o, S.id);
  S.v2 = v2.id;
  assert.equal(v2.version, 2);
  await failsWith(pipeline.reviseProposal(o, S.id), "proposal_state", "draft_exists");
  const draft = await pipeline.getProposal(o, v2.id);
  const item = Object.fromEntries(draft.items.map((i) => [i.unitCode, i]));
  assert.deepEqual([item["PR-INDIKATIF"].response, item["PR-INDIKATIF"].carried, item["PR-INDIKATIF"].responseReason], ["rejected", true, "Tarif indikatif di atas anggaran sewa kami"]);
  assert.deepEqual([item["PR-FINAL"].response, item["PR-FINAL"].carried, item["PR-LAIN"].response], ["pending", false, "pending"]);
  assert.equal(draft.internal.confidentialFee, SECRET.fee);
  // A carried answer is history: it cannot be taken out of the record.
  await failsWith(pipeline.removeProposalItem(o, item["PR-INDIKATIF"].id), "proposal_state", "carried_response");
  await rejectsWith(pipeline.getProposal(t1, v2.id), "not_found");
  assert.deepEqual((await pipeline.getProposal(t1, S.id)).versions.map((v) => v.version), [1]);

  await pipeline.updateProposal(o, v2.id, { content: { commercialTerms: "Revisi: periode mulai dapat dibahas mundur satu bulan." } });
  const sent = await pipeline.sendProposal(o, v2.id);
  assert.equal(sent.repeated, false);
  assert.deepEqual((await db.query("SELECT version_no, status FROM proposal WHERE series_id = $1 ORDER BY version_no", [draft.seriesId])).map((r) => [r.version_no, r.status]), [[1, "superseded"], [2, "sent"]]);
  // The replaced version is still readable as history, and can no longer be answered.
  const old = await pipeline.getProposal(t1, S.id);
  assert.deepEqual([old.status, old.can.respond, old.versions.map((v) => v.version)], ["superseded", false, [2, 1]]);
  assert.doesNotMatch(JSON.stringify(old.view), /Revisi: periode mulai/);
  await failsWith(respond(t1, S.id, { opportunity: S.oppOne, decision: "accept" }), "proposal_state", "superseded");
  assert.deepEqual(leaks(JSON.stringify(await pipeline.getProposal(t1, v2.id))), []);

  // Accepting opens the discussion and nothing more: no reservation, no hold, no contract.
  const allocations = await n("SELECT count(*) AS n FROM allocation");
  const accepted = await respond(t1, v2.id, { opportunity: S.oppTwo, unit: S.unit.final, decision: "accept" });
  assert.deepEqual([accepted.state, await status(S.oppTwo)], ["negotiating", "negotiating"]);
  assert.equal(await n("SELECT count(*) AS n FROM allocation"), allocations);
  const timeline = (await pipeline.getOpportunity(t1, S.oppTwo)).timeline.map((e) => e.kind);
  for (const kind of ["proposal_sent", "proposal_response"]) assert.ok(timeline.includes(kind), `${kind} is on the timeline`);
});

test("AC-052: a new tariff marks the proposal for review, and the version that was sent can still be explained", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const basis = await one("SELECT tariff_id, listed_rent::float8 AS rent, unit_version FROM proposal_item WHERE proposal_id = $1 AND unit_id = $2", [S.v2, S.unit.other]);
  assert.equal((await pipeline.getProposal(o, S.v2)).needsReview, false);
  await inventory.publishTariff(d1, S.unit.other, { mode: "fixed", amount: 36_000_000, period: "year" });
  inventory.touchCatalog();

  const flagged = await pipeline.getProposal(o, S.v2);
  assert.equal(flagged.needsReview, true);
  assert.deepEqual(flagged.items.find((i) => i.unitCode === "PR-LAIN").flags, ["tariff_changed"]);
  assert.equal((await pipeline.listProposals(o)).find((p) => p.id === S.v2).needsReview, true);
  // The sent version still says what was offered, and from which tariff and unit version.
  const sent = flagged.view.locations.find((l) => l.unit.code === "PR-LAIN");
  assert.deepEqual([sent.rent.annual, sent.rent.kind], [24_000_000, "final"]);
  const kept = await one("SELECT tariff_id, listed_rent::float8 AS rent, unit_version FROM proposal_item WHERE proposal_id = $1 AND unit_id = $2", [S.v2, S.unit.other]);
  assert.deepEqual(kept, basis);
  assert.equal((await one("SELECT annual_amount::float8 AS a FROM tariff WHERE id = $1", [basis.tariff_id])).a, 24_000_000);
  // The recipient is not shown NFR's review marks.
  const theirs = await pipeline.getProposal(t1, S.v2);
  assert.ok(theirs.needsReview === false && theirs.items.every((i) => i.flags.length === 0));

  // The next version takes the tariff of this moment for the locations still open.
  const v3 = await pipeline.reviseProposal(o, S.v2);
  S.v3 = v3.id;
  const draft = await pipeline.getProposal(o, v3.id);
  assert.deepEqual(draft.items.find((i) => i.unitCode === "PR-LAIN").rent, { annual: 36_000_000, kind: "final" });
  assert.deepEqual([draft.needsReview, draft.blockers], [false, []]);
  // A change made while the draft waits is caught before sending, and cleared by looking at the offer again.
  await inventory.publishTariff(d1, S.unit.other, { mode: "negotiable", amount: 33_000_000, period: "year" });
  inventory.touchCatalog();
  assert.deepEqual((await pipeline.getProposal(o, v3.id)).blockers, ["needs_refresh"]);
  await failsWith(pipeline.sendProposal(o, v3.id), "proposal_state", "needs_refresh");
  const refreshed = await pipeline.refreshProposal(o, v3.id);
  assert.deepEqual(refreshed.flags, []);
  assert.deepEqual((await pipeline.getProposal(o, v3.id)).items.find((i) => i.unitCode === "PR-LAIN").rent, { annual: 33_000_000, kind: "indicative" });
});

test("AC-094: a unit under review holds the proposal; closing the issue asks for the proposal to be looked at again", async () => {
  const o = await officer();
  await confirm(S.oppHeld, [S.unit.held]);
  const made = await pipeline.createProposal(o, { opportunities: [S.oppHeld], recipient: S.org, title: "Proposal unit yang ditahan" });
  assert.deepEqual((await pipeline.getProposal(o, made.id)).blockers, []);
  // A blocking data issue is opened about the unit (the kind the reconciliation raises).
  const issue = await one(
    `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, summary, blocks, opened_by) VALUES ('manual', 'high', 'unit', $1, $2, '{"note": "Uji M4: konflik unit"}', ARRAY['allocation', 'availability'], $3) RETURNING id`, [S.unit.held, S.s1.id, o.accountId]);
  await db.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, 'unit', $2)", [issue.id, S.unit.held]);
  await governance.syncHolds(db);
  const held = await pipeline.getProposal(o, made.id);
  assert.deepEqual([held.blockers, held.can.send, held.needsReview], [["unit_under_review"], false, true]);
  await failsWith(pipeline.sendProposal(o, made.id), "proposal_state", "unit_under_review");
  // Looking at the offer again does not clear what is wrong with the unit itself.
  assert.deepEqual((await pipeline.refreshProposal(o, made.id)).flags, ["unit_under_review"]);
  assert.equal((await pipeline.listProposals(o)).find((p) => p.id === made.id).needsReview, true);

  await governance.resolveIssue(o, issue.id, { resolution: "corrected", reason: "Uji M4: data unit sudah diperbaiki oleh dealer" });
  assert.equal((await one("SELECT reconciliation_hold AS h FROM unit WHERE id = $1", [S.unit.held])).h, false);
  // The hold is gone, and the proposal now waits for a person to review it: it is not sent by itself.
  const after = await pipeline.getProposal(o, made.id);
  assert.deepEqual([after.items[0].flags.includes("issue_resolved"), after.blockers, after.needsReview], [true, ["needs_refresh"], true]);
  await failsWith(pipeline.sendProposal(o, made.id), "proposal_state", "needs_refresh");
  assert.deepEqual((await pipeline.refreshProposal(o, made.id)).flags, []);
  assert.equal((await pipeline.sendProposal(o, made.id)).state, "sent");
  S.heldProposal = made.id;
});

test("AC-042: only layers allowed at this moment go out with the proposal", async () => {
  const o = await officer();
  // A draft saved with layers that are not for recipients: they are dropped when the view is built.
  await pipeline.updateProposal(o, S.v3, { content: { layers: ["location_map", "population", "tenant_mix", "tariff_history", "matching_internal"] } });
  const p = await pipeline.getProposal(o, S.v3);
  assert.deepEqual([p.view.layers, p.view.droppedLayers], [["location_map", "population"], ["tenant_mix", "tariff_history", "matching_internal"]]);
  const open = p.view.locations.filter((l) => l.response !== "rejected");
  assert.ok(open.every((l) => l.station.lat !== null && (l.analysis === null || (l.analysis.poi === null && l.analysis.competition === null))));
  // Without the map layer the coordinates stay home; without any analysis layer no reading goes out.
  await pipeline.updateProposal(o, S.v3, { content: { layers: [] } });
  const bare = await pipeline.getProposal(o, S.v3);
  assert.ok(bare.view.locations.every((l) => l.station.lat === null && l.station.lng === null && l.analysis === null));
  assert.doesNotMatch(flat((await pipeline.previewPdf(o, S.v3)).bytes), /Peta lokasi|Perkiraan penduduk|Persaingan kategori/);
  assert.deepEqual(pipeline.permittedLayers(["poi", "portfolio_assessment", "anything"]), { allowed: ["poi"], dropped: ["portfolio_assessment", "anything"] });
});

test("G03, G08: a changed brief stops the draft, and a withdrawn version closes to its recipient, document included", async () => {
  const o = await officer(), t1 = await tenant1();
  // Withdrawal of the version sent in the hold test.
  const file = (await one("SELECT pdf_file FROM proposal WHERE id = $1", [S.heldProposal])).pdf_file;
  assert.equal((await pipeline.readFile(t1, file)).file.id, file);
  await fieldError(pipeline.withdrawProposal(o, S.heldProposal, { reason: "" }), "reason", "validation.reason");
  await rejectsWith(pipeline.withdrawProposal(t1, S.heldProposal, { reason: "Tenant tidak boleh menarik" }), "forbidden");
  assert.equal((await pipeline.withdrawProposal(o, S.heldProposal, { reason: "Salah kirim, unit akan ditawarkan ulang" })).state, "withdrawn");
  await rejectsWith(pipeline.getProposal(t1, S.heldProposal), "not_found");
  await rejectsWith(pipeline.readFile(t1, file), "not_found");
  await rejectsWith(pipeline.fileAccess(t1, file), "not_found");
  assert.equal((await pipeline.listProposals(t1)).some((p) => p.id === S.heldProposal), false);
  await failsWith(pipeline.respondProposal(t1, S.heldProposal, { opportunity: S.oppHeld, decision: "accept" }), "proposal_state", "withdrawn");
  // NFR keeps the record and the document.
  assert.equal((await pipeline.getProposal(o, S.heldProposal)).status, "withdrawn");
  assert.equal((await pipeline.readFile(o, file)).file.id, file);
  assert.equal(await n("SELECT count(*) AS n FROM file_access WHERE file_id = $1 AND account_role = 'tenant' AND outcome = 'denied'", [file]), 2);
  assert.equal(await notified(t1.accountId, "notification.proposal_withdrawn"), 1);

  // The tenant confirms a new version of the brief: offers made from the old one must be reviewed, not sent.
  const next = await partner.saveBriefDraft(t1, S.formatId, { title: "Kebutuhan Kios Proposal (uji M4), versi 2", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 8 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, next.id);
  const stale = await pipeline.getProposal(o, S.v3);
  assert.ok(stale.blockers.includes("brief_changed"), JSON.stringify(stale.blockers));
  await failsWith(pipeline.sendProposal(o, S.v3), "proposal_state", "brief_changed");
  assert.ok((await pipeline.refreshProposal(o, S.v3)).flags.includes("brief_changed"));
});
