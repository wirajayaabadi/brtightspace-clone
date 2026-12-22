// MSG-01, MSG-02: a conversation opened from an opportunity is seen by its participants only, each
// of whom must still be a party of the opportunity; a message is words and changes no status;
// read status, participants, attachments, closing.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { actorOf, auditCount, closePool, db, rejectsWith, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const admin = () => actorOf("admin.uji@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const tenant2 = () => actorOf("tenant02@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const dealer2 = () => actorOf("dealer02@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const fieldError = async (promise, field, message, code = "invalid_input") => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};
const notified = (accountId, key) => n("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = $2", [accountId, key]);
const S = {};

before(async () => {
  const s1 = await station("S1");
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
  const d1 = await dealer1(), t1 = await tenant1(), o = await officer();
  const { unitId } = await inventory.createUnit(d1, s1.id, { spaceCode: "MSG-A", label: "Unit uji percakapan", sizeM2: 12, electricityW: 2200, position: "inside" });
  await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: 30_000_000, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M4: tersedia" });
  inventory.touchCatalog();
  S.unit = unitId;
  const format = await partner.createFormat(t1, BRAND.uji, { name: "Kios Percakapan Uji" });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Percakapan (uji M4)", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, draft.id);
  await intelligence.runMatching(t1, { brief: draft.id, mode: "official", units: [unitId] });
  S.opp = (await pipeline.promote(o, { brief: draft.id, units: [unitId], start: "2027-05-01", end: "2030-05-01", owner: o.accountId, action: "Buka percakapan dengan dealer dan tenant" })).id;
});

test("AC-074: a thread opened from an opportunity appears only to its participants", async () => {
  const d1 = await dealer1(), t1 = await tenant1(), o = await officer();
  // Who can be invited: parties of this opportunity, never the caller itself, never an outsider.
  const eligible = await pipeline.listEligibleParticipants(d1, S.opp);
  assert.ok(eligible.some((p) => p.id === t1.accountId && p.party === "tenant") && eligible.some((p) => p.id === o.accountId && p.party === "nfr"));
  const strangers = [d1.accountId, (await tenant2()).accountId, (await dealer2()).accountId, (await admin()).accountId];
  assert.ok(!eligible.some((p) => strangers.includes(p.id)));
  await rejectsWith(pipeline.listEligibleParticipants(await tenant2(), S.opp), "not_found");
  await fieldError(pipeline.openThread(d1, { opportunity: S.opp, participants: [(await tenant2()).accountId] }), "participants", "validation.participant");
  await fieldError(pipeline.openThread(d1, { opportunity: S.opp, participants: [(await dealer2()).accountId] }), "participants", "validation.participant");
  await fieldError(pipeline.openThread(d1, { opportunity: S.opp, participants: [d1.accountId] }), "participants", "validation.required");
  await rejectsWith(pipeline.openThread(await tenant2(), { opportunity: S.opp, participants: [t1.accountId] }), "not_found");
  await rejectsWith(pipeline.openThread(await dealer2(), { opportunity: S.opp, participants: [t1.accountId] }), "not_found");
  await rejectsWith(pipeline.openThread(await admin(), { opportunity: S.opp, participants: [t1.accountId] }), "forbidden");

  // The dealer and the tenant talk directly. NFR is not in the thread unless somebody adds it.
  const thread = await pipeline.openThread(d1, { opportunity: S.opp, participants: [t1.accountId], subject: "Akses listrik unit MSG-A", body: "Daya 2200 W tersedia, panel ada di sisi timur." });
  S.thread = thread.id;
  assert.equal(await notified(t1.accountId, "notification.thread_opened"), 1);
  const mine = await pipeline.listThreads(t1);
  assert.deepEqual(mine.map((t) => [t.id, t.unread, t.participants, t.lastAuthor]), [[thread.id, 1, 2, d1.name]]);
  assert.deepEqual((await pipeline.getThread(t1, thread.id)).messages.map((m) => [m.body, m.mine, m.unread]), [["Daya 2200 W tersedia, panel ada di sisi timur.", false, true]]);

  // Everybody else: an empty inbox and "not found", also for NFR, which is a party of the opportunity but not of this thread.
  for (const outsider of [await tenant2(), await dealer2(), o, await manager()]) {
    assert.deepEqual(await pipeline.listThreads(outsider), []);
    await rejectsWith(pipeline.getThread(outsider, thread.id), "not_found");
    await rejectsWith(pipeline.postMessage(outsider, thread.id, { body: "Saya ikut membaca" }), "not_found");
    await rejectsWith(pipeline.markRead(outsider, thread.id), "not_found");
  }
  await rejectsWith(pipeline.listThreads(await admin()), "forbidden");
  await rejectsWith(pipeline.getThread(await admin(), thread.id), "not_found");
  assert.ok(await auditCount("thread.read", "denied") >= 9);
  assert.equal(await n("SELECT count(*) AS n FROM message WHERE thread_id = $1", [thread.id]), 1);
  // On the timeline NFR sees that a conversation exists, not what was said; the parties see no such entry.
  const event = await one("SELECT audience, payload FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'thread_opened'", [S.opp]);
  assert.deepEqual([event.audience, Object.keys(event.payload).sort()], ["internal", ["participants", "thread"]]);
  assert.ok(!(await pipeline.getOpportunity(t1, S.opp)).timeline.some((e) => e.kind === "thread_opened"));
});

test("MSG-01: read status follows each participant, and long threads are read in pages", async () => {
  const d1 = await dealer1(), t1 = await tenant1();
  assert.equal(await pipeline.unreadCount(t1), 1);
  assert.equal(await pipeline.unreadCount(d1), 0);
  // Reading does not mark; marking does.
  await pipeline.getThread(t1, S.thread);
  assert.equal(await pipeline.unreadCount(t1), 1);
  await pipeline.markRead(t1, S.thread);
  assert.equal(await pipeline.unreadCount(t1), 0);
  for (const body of ["Terima kasih, kapan bisa survei?", "Kami usul hari Selasa pagi.", "Mohon konfirmasi jam 09.00."]) await pipeline.postMessage(t1, S.thread, { body });
  assert.equal(await pipeline.unreadCount(d1), 3);
  assert.equal(await notified(d1.accountId, "notification.message_new"), 3);
  // The notice says that a message arrived, never what it says.
  const notice = await one("SELECT params, link FROM notification WHERE account_id = $1 AND message_key = 'notification.message_new' LIMIT 1", [d1.accountId]);
  assert.deepEqual([notice.params, notice.link], [{}, `/dashboard/inbox/${S.thread}`]);
  await fieldError(pipeline.postMessage(t1, S.thread, { body: "   " }), "body", "validation.required");
  await fieldError(pipeline.postMessage(t1, S.thread, { body: "x".repeat(4001) }), "body", "validation.too_long");

  const first = await pipeline.getThread(d1, S.thread, { limit: 2 });
  assert.deepEqual([first.messages.length, first.nextCursor !== null], [2, true]);
  const rest = await pipeline.getThread(d1, S.thread, { limit: 2, cursor: first.nextCursor });
  assert.deepEqual([rest.messages.map((m) => m.body), rest.nextCursor], [["Kami usul hari Selasa pagi.", "Mohon konfirmasi jam 09.00."], null]);
  await pipeline.markRead(d1, S.thread);
  assert.equal(await pipeline.unreadCount(d1), 0);
  assert.ok((await pipeline.getThread(d1, S.thread)).participants.every((p) => p.lastReadAt !== null && p.active && p.stillParty));
});

test("AC-075: a message that says 'agreed' moves no status, makes no hold and approves nothing", async () => {
  const d1 = await dealer1(), t1 = await tenant1();
  const state = async () => ({
    opportunity: await one("SELECT status, row_version, closed_at FROM opportunity WHERE id = $1", [S.opp]),
    unit: await one("SELECT state, dealer_state FROM opportunity_unit WHERE opportunity_id = $1", [S.opp]),
    events: await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1", [S.opp]),
    allocations: await n("SELECT count(*) AS n FROM allocation"),
    proposals: await n("SELECT count(*) AS n FROM proposal"),
    availability: (await one("SELECT availability, row_version FROM unit WHERE id = $1", [S.unit])),
  });
  const before = await state();
  await pipeline.postMessage(t1, S.thread, { body: "Kami SETUJU dengan penawaran ini. Deal, silakan lanjut kontrak dan tahan unitnya." });
  await pipeline.postMessage(d1, S.thread, { body: "Setuju, unit kami konfirmasi dan kami anggap sudah disepakati." });
  assert.deepEqual(await state(), before);
  // The dealer's word in a message is not the dealer's confirmation of the unit: that is its own recorded act.
  assert.equal(before.unit.dealer_state, "pending");
  await pipeline.decideUnit(d1, S.opp, S.unit, { decision: "confirm" });
  assert.equal((await one("SELECT dealer_state FROM opportunity_unit WHERE opportunity_id = $1", [S.opp])).dealer_state, "confirmed");
});

test("MSG-01: participants are managed by the opener or NFR, and losing the standing in the opportunity closes the thread to that person", async () => {
  const d1 = await dealer1(), t1 = await tenant1(), o = await officer(), m = await manager();
  // The tenant did not open the thread and is not NFR: it cannot invite.
  await rejectsWith(pipeline.addParticipant(t1, S.thread, { account: o.accountId }), "forbidden");
  await fieldError(pipeline.addParticipant(d1, S.thread, { account: (await tenant2()).accountId }), "account", "validation.participant");
  // Two people: nobody can be taken out, and nobody can leave.
  await assert.rejects(pipeline.removeParticipant(d1, S.thread, { account: t1.accountId }), (e) => e.code === "thread_state");
  await pipeline.addParticipant(d1, S.thread, { account: o.accountId });
  // The invited Officer reads the history and sees it as unread.
  const view = await pipeline.getThread(o, S.thread);
  assert.deepEqual([view.messages.length, view.participants.length, view.can.manage], [6, 3, true]);
  assert.equal(await pipeline.unreadCount(o), 6);
  assert.deepEqual(await pipeline.listThreads(m), []);
  await pipeline.postMessage(o, S.thread, { body: "NFR mencatat jadwal survei Selasa 09.00." });
  // Removed: the thread and its history are closed to that account again.
  await pipeline.removeParticipant(d1, S.thread, { account: o.accountId });
  await rejectsWith(pipeline.getThread(o, S.thread), "not_found");
  assert.deepEqual(await pipeline.listThreads(o), []);
  assert.equal((await pipeline.getThread(d1, S.thread)).participants.find((p) => p.id === o.accountId).active, false);

  // The dealer's mandate ends: it is still listed as a participant, and it no longer opens the thread.
  const mandate = await one("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND md.revoked_at IS NULL", [d1.accountId]);
  await db.query("UPDATE mandate SET ends_at = starts_at + interval '1 millisecond' WHERE id = $1", [mandate.id]);
  try {
    await rejectsWith(pipeline.getThread(d1, S.thread), "not_found");
    await rejectsWith(pipeline.postMessage(d1, S.thread, { body: "Masih bisa menulis?" }), "not_found");
    assert.deepEqual(await pipeline.listThreads(d1), []);
    const seen = (await pipeline.getThread(t1, S.thread)).participants.find((p) => p.id === d1.accountId);
    assert.deepEqual([seen.active, seen.stillParty], [true, false]);
  } finally {
    await db.query("UPDATE mandate SET ends_at = NULL WHERE id = $1", [mandate.id]);
  }
  assert.equal((await pipeline.getThread(d1, S.thread)).id, S.thread);
});

test("MSG-01, G08: an attachment is read by the participants of its thread only, and the content must be what it claims", async () => {
  const d1 = await dealer1(), t1 = await tenant1(), o = await officer();
  const text = Buffer.from("Denah unit MSG-A: 3 m x 4 m, pintu di sisi utara.\n", "utf8");
  await assert.rejects(pipeline.registerFile(t1, { name: "program.exe", mediaType: "application/x-msdownload", size: 10, purpose: "message_attachment" }), (e) => e.code === "file_rejected" && e.fieldErrors.mediaType === "validation.file_type");
  await assert.rejects(pipeline.registerFile(t1, { name: "besar.pdf", mediaType: "application/pdf", size: pipeline.FILE_MAX_BYTES + 1, purpose: "message_attachment" }), (e) => e.code === "file_rejected" && e.fieldErrors.size === "validation.file_size");
  await rejectsWith(pipeline.registerFile(await admin(), { name: "a.txt", mediaType: "text/plain", size: 1, purpose: "message_attachment" }), "forbidden");
  // Declared a PNG, sent text: refused, and nothing becomes readable.
  const fake = await pipeline.registerFile(t1, { name: "denah.png", mediaType: "image/png", size: text.length, purpose: "message_attachment" });
  await assert.rejects(pipeline.receiveContent(t1, fake.id, text), (e) => e.code === "file_rejected" && e.message === "content_mismatch");
  await assert.rejects(pipeline.completeFile(t1, fake.id), (e) => e.code === "file_state");

  const file = await pipeline.registerFile(t1, { name: "denah-unit.txt", mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
  assert.equal(file.uploadPath, `/api/v1/files/${file.id}/content`);
  // Somebody else cannot fill in or confirm the announced file.
  await rejectsWith(pipeline.receiveContent(d1, file.id, text), "not_found");
  await assert.rejects(pipeline.receiveContent(t1, file.id, Buffer.concat([text, text])), (e) => e.code === "file_rejected" && e.message === "size_mismatch");
  await pipeline.receiveContent(t1, file.id, text);
  // Not attachable before it is confirmed, and by nobody but its owner.
  await assert.rejects(pipeline.postMessage(t1, S.thread, { body: "Denah terlampir", file: file.id }), (e) => e.code === "file_state");
  assert.equal((await pipeline.completeFile(t1, file.id)).state, "ready");
  await fieldError(pipeline.postMessage(d1, S.thread, { body: "Melampirkan berkas orang lain", file: file.id }), "file", "validation.file_unknown");
  const count = await n("SELECT count(*) AS n FROM message WHERE thread_id = $1", [S.thread]);
  await pipeline.postMessage(t1, S.thread, { body: "Denah terlampir", file: file.id });
  // A refused attachment left no half message behind.
  assert.equal(await n("SELECT count(*) AS n FROM message WHERE thread_id = $1", [S.thread]), count + 1);
  await assert.rejects(pipeline.postMessage(t1, S.thread, { body: "Lampiran yang sama lagi", file: file.id }), (e) => e.code === "file_state");

  const shown = (await pipeline.getThread(d1, S.thread)).messages.at(-1);
  assert.deepEqual([shown.body, shown.file.name, shown.file.size], ["Denah terlampir", "denah-unit.txt", text.length]);
  assert.ok((await pipeline.readFile(d1, file.id)).bytes.equals(text));
  assert.ok((await pipeline.readFile(t1, file.id)).bytes.equals(text));
  // Not a participant now: the Officer was removed, the others never were.
  for (const outsider of [o, await tenant2(), await dealer2(), await admin()]) await rejectsWith(pipeline.readFile(outsider, file.id), "not_found");
  assert.equal(await n("SELECT count(*) AS n FROM file_access WHERE file_id = $1 AND outcome = 'denied'", [file.id]), 4);
});

test("MSG-02: a closed thread takes no new message and keeps its history for its participants", async () => {
  const d1 = await dealer1(), t1 = await tenant1();
  await rejectsWith(pipeline.closeThread(t1, S.thread), "forbidden");
  await pipeline.closeThread(d1, S.thread);
  await assert.rejects(pipeline.postMessage(t1, S.thread, { body: "Masih terbuka?" }), (e) => e.code === "thread_state");
  await assert.rejects(pipeline.addParticipant(d1, S.thread, { account: (await officer()).accountId }), (e) => e.code === "thread_state");
  const view = await pipeline.getThread(t1, S.thread);
  assert.deepEqual([view.closed, view.can.post, view.messages.length], [true, false, 8]);
  assert.equal((await pipeline.listThreads(t1))[0].closed, true);
  // The same opportunity can carry another thread, with other people.
  const second = await pipeline.openThread(await officer(), { opportunity: S.opp, participants: [t1.accountId], body: "Thread NFR dengan tenant." });
  assert.deepEqual((await pipeline.listThreads(t1, { opportunityId: S.opp })).map((t) => t.id).sort(), [S.thread, second.id].sort());
  assert.deepEqual(await pipeline.listThreads(d1), [(await pipeline.listThreads(d1))[0]].filter((t) => t.id === S.thread));
});
