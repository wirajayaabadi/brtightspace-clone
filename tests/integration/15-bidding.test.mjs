// NEG-02 .. NEG-05, G05 (M5-2): invitation-based bidding between tenant organisations of different
// companies. Sealed bids, the deadline by server time, who may select, the winner's acceptance and
// withdrawal, single bid, no valid bid, tie, replacement and cancellation (AC-077 .. AC-080).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { auditCount, closePool, db, platform, rejectsWith, station } from "./helpers.mjs";
import { admin, briefFor, caseOf, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, notified, officer, one, smallMarketGroup, statusOf, tenant1, tenant2, terms, verifiedTenant } from "./m5-helpers.mjs";

after(closePool);
const PERIOD = { start: "2027-06-01", end: "2030-06-01" };
const OTHER_PERIOD = { start: "2027-07-01", end: "2030-07-01" };
const CRITERIA = "Sewa per tahun tertinggi di antara bid yang sah. Penyelenggara dapat menutup tanpa pemenang.";
const S = { unit: {}, opp: {}, round: {} };
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const roundInput = (unit, extra = {}) => ({ station: S.s1.id, units: [unit], ...PERIOD, title: `Putaran uji ${Object.keys(S.unit).find((k) => S.unit[k] === unit)}`, paymentSchedule: "annual_upfront", selectionCriteria: CRITERIA, deadline: inHours(48), ...extra });
const bidOf = (unit, annualRent) => ({ units: [{ unit, annualRent }] });
const roundStatus = async (id) => one("SELECT status, outcome, recommended_version_id FROM bid_round WHERE id = $1", [id]);
const refusals = (id, reason) => n("SELECT count(*) AS n FROM bid_refusal WHERE round_id = $1 AND reason = $2", [id, reason]);
// Test only: the deadline is reached now. Every use case compares it with the clock of the database server.
const reachDeadline = (id) => db.query("UPDATE bid_round SET opens_at = now() - interval '1 hour', deadline = clock_timestamp() WHERE id = $1", [id]);
// Every run of eight or more digits in what a reader is shown, identifiers aside: that is where a rent would be.
const amountsIn = (view) => JSON.stringify(view).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "").match(/\d{8,}/g) ?? [];

/** A round on `key`, opened by `organiser`, with the opportunities of `who` (keys of S.opp[key]) invited. */
async function openedRound(organiser, key, who, extra = {}) {
  const { id } = await pipeline.createRound(organiser, roundInput(S.unit[key], extra));
  for (const w of who) await pipeline.inviteToRound(organiser, id, { opportunity: S.opp[key][w] });
  await pipeline.openRound(organiser, id);
  S.round[key] = id;
  return id;
}

before(async () => {
  S.s1 = await station("S1");
  S.s2 = await station("S2");
  await smallMarketGroup();
  for (const key of ["a", "b", "c", "d", "e", "f"]) S.unit[key] = await makeUnit(S.s1.id, `BD-${key.toUpperCase()}`, 48_000_000);
  const units = Object.values(S.unit);
  S.t1 = await tenant1();
  S.t2 = await tenant2();
  // Two more tenant organisations from different companies, each verified through the real claim review.
  S.B = await verifiedTenant("PT Peserta Bidding B (simulasi)");
  S.C = await verifiedTenant("PT Peserta Bidding C (simulasi)");
  S.tB = S.B.actor;
  S.tC = S.C.actor;
  S.brief = {
    t1: (await briefFor(S.t1, BRAND.uji, "Kios Bidding Uji", units)).briefId,
    tB: (await briefFor(S.tB, S.B.brandId, "Gerai Bidding B", units)).briefId,
    tC: (await briefFor(S.tC, S.C.brandId, "Gerai Bidding C", units)).briefId,
    t2: (await briefFor(S.t2, BRAND.dua, "Gerai Bidding Dua", [S.unit.a])).briefId,
  };
  const tenant = { t1: S.t1, tB: S.tB, tC: S.tC };
  const plan = { a: ["t1", "tB"], b: ["t1", "tB", "tC"], c: ["t1", "tB"], d: ["t1", "tB"], e: ["t1", "tB", "tC"], f: ["t1", "tB"] };
  for (const [key, who] of Object.entries(plan)) {
    S.opp[key] = {};
    // In round A the first participant's case is already Negotiating: a round may start from there as well.
    for (const w of who) S.opp[key][w] = await caseOf(tenant[w], S.brief[w], [S.unit[key]], PERIOD, key === "a" && w === "t1" ? "negotiating" : "confirmed");
  }
});

test("preparing a round: only the organiser's side, a station with a mandate on record, its own units and terms within the rules", async () => {
  const o = await officer(), d1 = await dealer1();
  const good = roundInput(S.unit.a);
  for (const outsider of [S.t1, await admin(), await dealer2()]) await rejectsWith(pipeline.createRound(outsider, good), "forbidden");
  // "Tahan publikasi bila mandat belum tercatat": NFR prepares nothing for a station nobody holds a mandate for.
  assert.equal(await n("SELECT count(*) AS n FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND md.revoked_at IS NULL AND mb.ends_at IS NULL", [S.s2.id]), 0);
  const [x] = await db.query("SELECT id FROM unit WHERE station_id = $1 LIMIT 1", [S.s2.id]);
  await rejectsWith(pipeline.createRound(o, { ...good, station: S.s2.id, units: [x.id] }), "forbidden");
  assert.equal(await auditCount("round.manage", "denied") >= 4, true);

  await fieldError(pipeline.createRound(d1, { ...good, units: [S.unit.a, x.id] }), "units", "validation.unit_unknown");
  await fieldError(pipeline.createRound(d1, { ...good, deadline: inHours(-1) }), "deadline", "validation.bid_deadline");
  await fieldError(pipeline.createRound(d1, { ...good, bidValidDays: 120 }), "bidValidDays", "validation.offer_validity");
  await fieldError(pipeline.createRound(d1, { ...good, start: "2030-01-01", end: "2029-01-01" }), "end", "validation.period_order");
  await rejectsWith(pipeline.createRound(d1, { ...good, selectionCriteria: "x" }), "invalid_input");
  await rejectsWith(pipeline.createRound(d1, { ...good, tieBreak: "undian" }), "invalid_input");

  const { id } = await pipeline.createRound(o, { ...good, minAnnualRent: 50_000_000 });
  S.round.a = id;
  const draft = await pipeline.getRound(o, id);
  assert.deepEqual([draft.viewer, draft.round.status, draft.round.sealed, draft.round.tieBreak, draft.round.bidValidDays, draft.round.organizerSide], ["organizer", "draft", true, "additional_round", 14, "nfr"]);
  // A draft is nobody's business but the organiser's.
  for (const outsider of [S.t1, S.tB, S.t2, await admin(), await dealer2()]) await rejectsWith(pipeline.getRound(outsider, id), "not_found");
  assert.deepEqual((await pipeline.listRounds(S.t1)).map((r) => r.id), []);
});

test("participants: verified organisations that follow exactly this object, each once; two at least before the round opens", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = S.round.a;
  // An unverified organisation is not invited.
  const unverified = await caseOf(S.t2, S.brief.t2, [S.unit.a], PERIOD, "confirmed");
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: unverified }), "opportunity", "validation.invitee.not_verified");
  // Another period or another unit is another object.
  const otherPeriod = await caseOf(S.tC, S.brief.tC, [S.unit.a], OTHER_PERIOD, "confirmed");
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: otherPeriod }), "opportunity", "validation.invitee.object");
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: S.opp.b.tB }), "opportunity", "validation.invitee.object");
  // A unit the dealer has not confirmed is not put to anybody.
  const unconfirmed = await caseOf(S.tC, S.brief.tC, [S.unit.a], PERIOD, "qualified");
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: unconfirmed }), "opportunity", "validation.invitee.unit_not_confirmed");
  // A case with a direct negotiation on the table is not put into a round beside it.
  const direct = await pipeline.openOffer(d1, S.opp.a.t1, terms({ [S.unit.a]: 55_000_000 }));
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: S.opp.a.t1 }), "opportunity", "validation.invitee.in_negotiation");
  await pipeline.withdrawOffer(d1, direct.id, { basedOn: direct.versionId, reason: "Uji M5: dialihkan ke bidding." });
  for (const outsider of [S.t1, await dealer2()]) await rejectsWith(pipeline.inviteToRound(outsider, id, { opportunity: S.opp.a.t1 }), "not_found");

  await pipeline.inviteToRound(o, id, { opportunity: S.opp.a.t1 });
  await fieldError(pipeline.inviteToRound(o, id, { opportunity: S.opp.a.t1 }), "opportunity", "validation.invitee.duplicate");
  await failsWith(pipeline.openRound(o, id), "round_state", "too_few_participants");
  const second = await pipeline.inviteToRound(d1, id, { opportunity: S.opp.a.tB });
  // Taking a participant off and on again is possible while the round is a draft.
  await pipeline.removeInvitation(o, id, second.invitationId);
  await pipeline.inviteToRound(o, id, { opportunity: S.opp.a.tB });

  // The deadline must leave the minimum time of the transaction rules (demo value: 24 hours).
  await db.query("UPDATE bid_round SET deadline = now() + interval '2 hours' WHERE id = $1", [id]);
  await fieldError(pipeline.openRound(o, id), "deadline", "validation.bid_deadline");
  await db.query("UPDATE bid_round SET deadline = now() + interval '48 hours' WHERE id = $1", [id]);

  const before = await notified(S.tB.accountId, "notification.bid_invited");
  const opened = await pipeline.openRound(o, id);
  assert.deepEqual([opened.status, opened.participants], ["open", 2]);
  assert.equal(await notified(S.tB.accountId, "notification.bid_invited"), before + 1);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE kind = 'bid_invited' AND opportunity_id = ANY($1::uuid[])", [[S.opp.a.t1, S.opp.a.tB]]), 2);
  const row = await one("SELECT mandate_id, opens_at FROM bid_round WHERE id = $1", [id]);
  assert.ok(row.mandate_id, "the round names the mandate on record when it was opened");
  // An open round is not edited, and its list is closed.
  await failsWith(pipeline.updateRound(o, id, roundInput(S.unit.a)), "round_state", "open");
  await failsWith(pipeline.inviteToRound(o, id, { opportunity: unconfirmed }), "round_state", "open");
  // The same space is in one round at a time for an overlapping period.
  const twin = await pipeline.createRound(d1, roundInput(S.unit.a, { title: "Putaran kembar" }));
  await db.query("INSERT INTO invitation (round_id, organization_id, opportunity_id, invited_by) SELECT $1, o.organization_id, o.id, $3 FROM opportunity o WHERE o.id = ANY($2::uuid[])", [twin.id, [otherPeriod, unverified], d1.accountId]);
  await failsWith(pipeline.openRound(d1, twin.id), "round_state", "unit_in_other_round");
  // One commercial process per case: no direct negotiation beside the round.
  await failsWith(pipeline.openOffer(d1, S.opp.a.t1, terms({ [S.unit.a]: 55_000_000 })), "offer_state", "in_bidding_round");

  // What a participant reads: the terms and its own corner. No list of participants, no count.
  const mine = await pipeline.getRound(S.tB, id);
  assert.deepEqual([mine.viewer, mine.round.status, mine.round.minAnnualRent, mine.invitation.state, mine.bid, mine.result], ["participant", "open", 50_000_000, "invited", null, "pending"]);
  assert.deepEqual(Object.keys(mine).sort(), ["bid", "can", "invitation", "result", "round", "viewer"]);
  assert.deepEqual(mine.can, { bid: true, withdrawBid: false, decline: true, accept: false, withdrawAward: false });
  assert.deepEqual((await pipeline.listRounds(S.tB)).map((r) => [r.id, r.viewer]), [[id, "participant"]]);
  for (const outsider of [S.t2, S.tC, await admin(), await dealer2()]) await rejectsWith(pipeline.getRound(outsider, id), "not_found");
});

test("AC-077, BR-077: a tenant without an invitation cannot bid, even when it knows the round; the attempt is kept", async () => {
  const id = S.round.a;
  const before = await refusals(id, "not_invited");
  for (const uninvited of [S.t2, S.tC]) await rejectsWith(pipeline.submitBid(uninvited, id, bidOf(S.unit.a, 90_000_000)), "not_invited");
  assert.equal(await refusals(id, "not_invited"), before + 2);
  assert.equal(await auditCount("bid.refused", "denied") >= 2, true);
  // Nobody on the organiser's side bids, and nobody bids for a tenant.
  for (const other of [await officer(), await manager(), await dealer1(), await admin()]) await rejectsWith(pipeline.submitBid(other, id, bidOf(S.unit.a, 90_000_000)), "forbidden");
  assert.equal(await n("SELECT count(*) AS n FROM offer WHERE round_id = $1", [id]), 0);
  // The database refuses a bid without an invitation too, whatever the application does.
  const [stray] = await db.query("INSERT INTO offer (opportunity_id, organization_id, kind, round_id, opened_by, opened_side) VALUES ($1, $2, 'bid', $3, $4, 'tenant') RETURNING id", [S.opp.a.t1, S.tC.organizationId, id, S.tC.accountId]);
  await assert.rejects(db.query(
    "INSERT INTO offer_version (offer_id, version_no, period_from, period_to, annual_rent, payment_schedule, valid_until, author_account, author_side) VALUES ($1, 1, '2027-06-01', '2030-06-01', 90000000, 'annual_upfront', now() + interval '10 days', $2, 'tenant')",
    [stray.id, S.tC.accountId]), (e) => e.code === "23514" && e.constraint === "bid_invited");
  await db.query("DELETE FROM offer WHERE id = $1", [stray.id]);
  // Once it is invited to a round that is opened, the same tenant bids like anybody else (round B below).
});

test("AC-078, BR-078: bids are sealed, a revision is a new version, and a bid at the deadline is refused and recorded", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = S.round.a;
  await fieldError(pipeline.submitBid(S.t1, id, bidOf(S.unit.a, 40_000_000)), "units", "validation.bid_below_minimum");
  await fieldError(pipeline.submitBid(S.t1, id, bidOf(S.unit.b, 60_000_000)), "units", "validation.unit_unknown");
  const first = await pipeline.submitBid(S.t1, id, bidOf(S.unit.a, 60_000_000));
  assert.deepEqual([first.versionNo, first.replay], [1, false]);
  // The same bid sent twice is one bid.
  assert.deepEqual(await pipeline.submitBid(S.t1, id, bidOf(S.unit.a, 60_000_000)), { ...first, replay: true });
  const b1 = await pipeline.submitBid(S.tB, id, bidOf(S.unit.a, 66_000_000));
  // A revision before the deadline is a new version; the last one that was not withdrawn counts.
  const b2 = await pipeline.submitBid(S.tB, id, bidOf(S.unit.a, 70_000_000));
  assert.deepEqual([b2.versionNo, b2.offerId], [2, b1.offerId]);
  assert.equal((await one("SELECT state FROM offer_version WHERE id = $1", [b1.versionId])).state, "superseded");
  // Taking the bid back and entering again before the deadline is possible; the history keeps every version.
  await pipeline.withdrawBid(S.tB, id, { reason: "Uji M5: perhitungan diulang." });
  assert.equal((await pipeline.getRound(S.tB, id)).bid.status, "withdrawn");
  const b3 = await pipeline.submitBid(S.tB, id, bidOf(S.unit.a, 70_000_000));
  S.bidB = b3.versionId;
  S.bidT1 = first.versionId;
  assert.equal(b3.versionNo, 3);
  // The time of receipt is the database server's, never the sender's.
  const stamped = await one("SELECT received_at <= clock_timestamp() AND received_at > now() - interval '1 minute' AS ok FROM offer_version WHERE id = $1", [b3.versionId]);
  assert.equal(stamped.ok, true);

  // Sealed: a participant reads its own bid and nothing of anybody else.
  const mine = await pipeline.getRound(S.t1, id);
  assert.deepEqual(mine.bid.versions.map((v) => [v.versionNo, v.annualRent, v.state]), [[1, 60_000_000, "current"]]);
  assert.deepEqual([...new Set(amountsIn(mine))].sort(), ["50000000", "60000000"]);
  assert.equal(JSON.stringify(mine).includes(S.tB.organizationId), false);
  assert.equal(JSON.stringify(mine).includes("Peserta Bidding B"), false);
  // Sealed for the organiser as well until the deadline: a count, no amount.
  for (const organiser of [o, d1, await manager()]) {
    const view = await pipeline.getRound(organiser, id);
    assert.deepEqual([view.comparison, view.bidCount, view.recommendation], [null, 2, null]);
    assert.deepEqual([...new Set(amountsIn(view))], ["50000000"]);
  }
  // A bid is not part of the negotiation history of its case, and nothing is in a notification or in the audit trail.
  assert.deepEqual((await pipeline.getNegotiation(d1, S.opp.a.tB)).offers, []);
  // An amount is eight digits or more. Identifiers are taken out first: a random UUID can carry eight digits in a row and is not an amount.
  const UUIDS = "'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'";
  assert.equal(await n(`SELECT count(*) AS n FROM audit_event WHERE action LIKE 'bid.%' AND regexp_replace(metadata::text, ${UUIDS}, '', 'g') ~ '[0-9]{8}'`), 0);
  assert.equal(await n(`SELECT count(*) AS n FROM notification WHERE message_key LIKE 'notification.bid%' AND regexp_replace(params::text, ${UUIDS}, '', 'g') ~ '[0-9]{8}'`), 0);
  // Nothing is evaluated or selected while the round is open.
  await failsWith(pipeline.evaluateRound(o, id), "round_state", "open");
  await failsWith(pipeline.awardRound(d1, id, { version: b3.versionId, reason: "Mencoba memilih sebelum tenggat." }), "round_state", "open");

  // The deadline is reached. A bid received now is late, whoever sends it and whatever it says.
  await reachDeadline(id);
  const late = await refusals(id, "late");
  await rejectsWith(pipeline.submitBid(S.t1, id, bidOf(S.unit.a, 99_000_000)), "bid_late");
  await rejectsWith(pipeline.submitBid(S.tB, id, bidOf(S.unit.a, 99_000_000)), "bid_late");
  assert.equal(await refusals(id, "late"), late + 2);
  const kept = await one("SELECT organization_id, account_id, deadline FROM bid_refusal WHERE round_id = $1 AND reason = 'late' ORDER BY id LIMIT 1", [id]);
  assert.deepEqual([kept.organization_id, kept.account_id], [S.t1.organizationId, S.t1.accountId]);
  const closed = await one("SELECT status, closed_at = deadline AS at_deadline FROM bid_round WHERE id = $1", [id]);
  assert.deepEqual([closed.status, closed.at_deadline], ["closed", true]);
  assert.equal(Number((await one("SELECT annual_rent FROM offer_version v JOIN offer f ON f.current_version_id = v.id WHERE f.round_id = $1 AND f.organization_id = $2", [id, S.t1.organizationId])).annual_rent), 60_000_000);
  // After the deadline a bid binds: it is neither changed nor taken back.
  await failsWith(pipeline.withdrawBid(S.t1, id, { reason: "Mencoba menarik setelah tenggat." }), "round_state", "closed");
  await failsWith(pipeline.declineInvitation(S.t1, id, { reason: "Mencoba menolak setelah tenggat." }), "round_state", "closed");

  // The database refuses a late version by itself: "at the deadline" is already late, and the stored status does not matter.
  const offerT1 = (await one("SELECT id FROM offer WHERE round_id = $1 AND organization_id = $2", [id, S.t1.organizationId])).id;
  const lateRow = "INSERT INTO offer_version (offer_id, version_no, parent_id, period_from, period_to, annual_rent, payment_schedule, valid_until, author_account, author_side) VALUES ($1, 2, $2, '2027-06-01', '2030-06-01', 99000000, 'annual_upfront', now() + interval '10 days', $3, 'tenant')";
  await assert.rejects(db.query(lateRow, [offerT1, first.versionId, S.t1.accountId]), (e) => e.code === "23514" && e.constraint === "bid_round_open");
  await db.query("UPDATE bid_round SET status = 'open' WHERE id = $1", [id]);
  await assert.rejects(db.query(lateRow, [offerT1, first.versionId, S.t1.accountId]), (e) => e.code === "23514" && e.constraint === "bid_before_deadline");
  await db.query("UPDATE bid_round SET status = 'closed' WHERE id = $1", [id]);
});

test("AC-079, BR-079: the comparison opens to evaluators after the deadline; the mandate holder selects with a reason; the tenant accepts", async () => {
  const o = await officer(), m = await manager(), d1 = await dealer1();
  const id = S.round.a;
  // After the deadline the evaluators read the comparison. The participants still read their own bid only.
  const cmp = await pipeline.getRound(o, id);
  assert.deepEqual(cmp.comparison.map((c) => [c.organizationName, c.annualRent, c.versionNo, c.valid, c.rank]), [["PT Peserta Bidding B (simulasi)", 70_000_000, 3, true, 1], [(await one("SELECT name FROM organization WHERE id = $1", [S.t1.organizationId])).name, 60_000_000, 1, true, 2]]);
  assert.deepEqual(cmp.refusals.map((r) => [r.reason, r.count]), [["late", 2], ["not_invited", 2]]);
  assert.deepEqual([...new Set(amountsIn(await pipeline.getRound(S.t1, id)))].sort(), ["50000000", "60000000"]);
  for (const outsider of [S.t1, S.tB, S.t2, await admin()]) await rejectsWith(pipeline.evaluateRound(outsider, id), outsider.role === "tenant" && outsider !== S.t2 ? "forbidden" : "not_found");

  const ev = await pipeline.evaluateRound(o, id);
  assert.deepEqual(ev, { status: "evaluated", outcome: "winner", recommendedVersionId: S.bidB, validBids: 2 });
  // A recommendation selects nobody.
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1", [id]), 0);
  assert.deepEqual([await statusOf(S.opp.a.tB), await statusOf(S.opp.a.t1)], ["qualified", "negotiating"]);

  // An Officer prepares and never selects; a Manager holds no mandate for this station; a tenant selects nobody.
  const reason = "Sewa tertinggi di antara bid yang sah, sesuai kriteria yang diumumkan.";
  for (const notSelector of [o, m]) await rejectsWith(pipeline.awardRound(notSelector, id, { version: S.bidB, reason }), "forbidden");
  await rejectsWith(pipeline.awardRound(S.tB, id, { version: S.bidB, reason }), "forbidden");
  await rejectsWith(pipeline.awardRound(await dealer2(), id, { version: S.bidB, reason }), "not_found");
  assert.equal(await auditCount("offer.award", "denied") >= 3, true);
  await rejectsWith(pipeline.awardRound(d1, id, { version: S.bidB, reason: "ok" }), "invalid_input");
  // Only a bid that counts can be selected: not a replaced version.
  const replaced = (await one("SELECT id FROM offer_version WHERE offer_id = (SELECT offer_id FROM offer_version WHERE id = $1) AND version_no = 1", [S.bidB])).id;
  await failsWith(pipeline.awardRound(d1, id, { version: replaced, reason }), "award_state", "bid_not_valid");

  const award = await pipeline.awardRound(d1, id, { version: S.bidB, reason });
  assert.equal(award.recommended, true);
  const row = await one("SELECT version_id, actor_account, actor_role, mandate_id, reason, basis, status, organization_id FROM award WHERE id = $1", [award.awardId]);
  assert.deepEqual([row.version_id, row.actor_account, row.actor_role, row.reason, row.status, row.organization_id], [S.bidB, d1.accountId, "dealer", reason, "selected", S.tB.organizationId]);
  assert.ok(row.mandate_id, "the selection names the mandate it was made under");
  assert.deepEqual([row.basis.validBids, row.basis.rank, row.basis.recommended, row.basis.tieBreak], [2, 1, true, "additional_round"]);
  assert.equal((await one("SELECT mandate_id FROM offer_approval WHERE version_id = $1 AND side = 'dealer'", [S.bidB])).mandate_id, row.mandate_id);
  // One selection in force per round.
  await failsWith(pipeline.awardRound(d1, id, { version: S.bidT1, reason }), "round_state", "awarded");
  await assert.rejects(db.query("INSERT INTO award (round_id, version_id, offer_id, organization_id, opportunity_id, actor_account, actor_role, mandate_id, reason, basis) SELECT round_id, version_id, offer_id, organization_id, opportunity_id, actor_account, actor_role, mandate_id, reason, basis FROM award WHERE id = $1", [award.awardId]), (e) => e.code === "23505" && e.constraint === "award_in_force_idx");

  // Selected is not yet final: the selected tenant is told, the other participant learns nothing yet.
  assert.equal((await pipeline.getRound(S.tB, id)).result, "selected");
  assert.deepEqual([(await pipeline.getRound(S.t1, id)).result, (await pipeline.getRound(S.t1, id)).can.accept], ["pending", false]);
  assert.equal(await statusOf(S.opp.a.tB), "qualified");
  await failsWith(pipeline.acceptAward(S.t1, id), "award_state", "no_award");
  for (const notWinner of [o, d1]) await rejectsWith(pipeline.acceptAward(notWinner, id), "forbidden");

  const before = await notified(S.t1.accountId, "notification.bid_not_selected");
  const done = await pipeline.acceptAward(S.tB, id);
  assert.deepEqual(done, { awardState: "accepted", opportunityId: S.opp.a.tB, opportunityState: "selected", versionId: S.bidB });
  assert.equal(await statusOf(S.opp.a.tB), "selected");
  assert.equal((await one("SELECT agreed_version_id FROM opportunity WHERE id = $1", [S.opp.a.tB])).agreed_version_id, S.bidB);
  assert.equal((await one("SELECT prior_state FROM award WHERE id = $1", [award.awardId])).prior_state, "qualified");
  // Selected is not a hold: the ledger is untouched.
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.unit.a]), 0);
  await failsWith(pipeline.acceptAward(S.tB, id), "award_state", "accepted");

  // The result per participant, without a number and without a name.
  assert.equal(await notified(S.t1.accountId, "notification.bid_not_selected"), before + 1);
  const loser = await pipeline.getRound(S.t1, id);
  assert.equal(loser.result, "not_selected");
  assert.deepEqual([...new Set(amountsIn(loser))].sort(), ["50000000", "60000000"]);
  assert.equal(JSON.stringify(loser).includes("Peserta Bidding B"), false);
  assert.equal((await pipeline.getRound(S.tB, id)).result, "won");
  // The agreed bid is now the agreed version of the winner's case, for its parties.
  const agreed = (await pipeline.getNegotiation(d1, S.opp.a.tB)).offers;
  assert.deepEqual(agreed.map((f) => [f.kind, f.status, f.versions[0].annualRent]), [["bid", "agreed", 70_000_000]]);
  assert.deepEqual((await pipeline.getNegotiation(d1, S.opp.a.t1)).offers.filter((f) => f.kind === "bid"), []);
  // A round whose selection was accepted is not cancelled; the way back is a withdrawal with a reason.
  await failsWith(pipeline.cancelRound(o, id, { reason: "Mencoba membatalkan setelah pemenang menerima." }), "round_state", "award_accepted");
});

test("AC-080, BR-080, G05: the winner steps back, nobody moves up; a replacement is a new selection that must be accepted", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = await openedRound(d1, "b", ["t1", "tB", "tC"]);
  // The tenant that was refused in round A bids here, now that it is invited (AC-077, second half).
  const bC = await pipeline.submitBid(S.tC, id, bidOf(S.unit.b, 66_000_000));
  const bT1 = await pipeline.submitBid(S.t1, id, bidOf(S.unit.b, 60_000_000));
  const bB = await pipeline.submitBid(S.tB, id, bidOf(S.unit.b, 72_000_000));
  await reachDeadline(id);
  assert.equal((await pipeline.evaluateRound(d1, id)).recommendedVersionId, bB.versionId);
  const reason = "Sewa tertinggi di antara tiga bid yang sah.";
  await pipeline.awardRound(d1, id, { version: bB.versionId, reason });
  await pipeline.acceptAward(S.tB, id);
  assert.equal(await statusOf(S.opp.b.tB), "selected");
  // The winner's accepted bid is a complete agreement: it may hold the space. The others hold nothing.
  const hold = await pipeline.createReservation(S.tB, S.opp.b.tB);
  assert.deepEqual([hold.status, await statusOf(S.opp.b.tB), await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.unit.b])], ["held", "reserved", 1]);
  for (const [actor, opportunity] of [[S.tC, S.opp.b.tC], [S.t1, S.opp.b.t1]]) await failsWith(pipeline.createReservation(actor, opportunity), "reservation_state", "not_selected");

  // Nobody but the winner or the mandate holder takes the selection back.
  await failsWith(pipeline.withdrawAward(S.tC, id, { reason: "Bukan pemenang." }), "award_state", "no_award");
  await rejectsWith(pipeline.withdrawAward(o, id, { reason: "Officer bukan pemilih." }), "forbidden");
  await fieldError(pipeline.withdrawAward(S.tB, id, { reason: "x" }), "reason", "validation.reason");
  const back = await pipeline.withdrawAward(S.tB, id, { reason: "Rencana pembukaan gerai dibatalkan kantor pusat." });
  // The round is evaluated again on the bids that still bind. A recommendation, and nothing more.
  assert.deepEqual(back, { awardState: "withdrawn", side: "winner", roundStatus: "evaluated", outcome: "winner", recommendedVersionId: bC.versionId });
  assert.deepEqual([await statusOf(S.opp.b.tB), (await one("SELECT agreed_version_id FROM opportunity WHERE id = $1", [S.opp.b.tB])).agreed_version_id], ["qualified", null]);
  assert.equal((await one("SELECT status FROM offer WHERE id = $1", [bB.offerId])).status, "withdrawn");
  // The winner's hold is released in the same commit, and it is handed to nobody.
  assert.deepEqual([(await one("SELECT status, end_reason FROM reservation WHERE id = $1", [hold.id])).end_reason, await n("SELECT count(*) AS n FROM reservation WHERE status = 'held' AND opportunity_id = ANY($1::uuid[])", [Object.values(S.opp.b)])], ["award_withdrawn", 0]);
  // BR-080: the second participant holds nothing and was selected by nobody.
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1 AND status IN ('selected', 'accepted')", [id]), 0);
  assert.equal(await statusOf(S.opp.b.tC), "qualified");
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.unit.b]), 0);
  assert.deepEqual([(await pipeline.getRound(S.tC, id)).result, (await pipeline.getRound(S.tC, id)).can.accept], ["pending", false]);
  await failsWith(pipeline.acceptAward(S.tC, id), "award_state", "no_award");
  const view = await pipeline.getRound(d1, id);
  assert.deepEqual(view.comparison.map((c) => [c.annualRent, c.valid, c.rank, c.recommended]), [[66_000_000, true, 1, true], [60_000_000, true, 2, false], [72_000_000, false, null, false]]);
  assert.deepEqual(view.awards.map((a) => [a.status, a.withdrawnSide]), [["withdrawn", "winner"]]);
  // The withdrawn bid cannot be selected again.
  await failsWith(pipeline.awardRound(d1, id, { version: bB.versionId, reason }), "award_state", "bid_not_valid");

  // The ranking binds nobody: the mandate holder may select the second bid, with its reason on record.
  const second = await pipeline.awardRound(d1, id, { version: bT1.versionId, reason: "Kesiapan operasional lebih cepat sesuai kriteria yang diumumkan." });
  assert.equal(second.recommended, false);
  assert.deepEqual((await one("SELECT basis FROM award WHERE id = $1", [second.awardId])).basis.rank, 2);
  // A bid that no longer binds cannot be accepted.
  const valid = (await one("SELECT valid_until FROM offer_version WHERE id = $1", [bT1.versionId])).valid_until;
  await db.query("UPDATE offer_version SET valid_until = now() - interval '1 second' WHERE id = $1", [bT1.versionId]);
  await rejectsWith(pipeline.acceptAward(S.t1, id), "offer_expired");
  await db.query("UPDATE offer_version SET valid_until = $2 WHERE id = $1", [bT1.versionId, valid]);
  // The mandate holder takes back a selection nobody accepted yet: the bid still binds its author.
  const undone = await pipeline.withdrawAward(d1, id, { reason: "Penetapan dikoreksi: mengikuti rekomendasi evaluasi." });
  assert.deepEqual([undone.side, undone.roundStatus, undone.recommendedVersionId], ["organizer", "evaluated", bC.versionId]);
  assert.equal((await one("SELECT status FROM offer WHERE id = $1", [bT1.offerId])).status, "open");

  // The replacement: a new selection among the bids that still bind, accepted by that tenant.
  await pipeline.awardRound(d1, id, { version: bC.versionId, reason: "Pemenang pertama mundur. Bid sah tertinggi berikutnya dipilih." });
  await pipeline.acceptAward(S.tC, id);
  assert.deepEqual([await statusOf(S.opp.b.tC), await statusOf(S.opp.b.tB), await statusOf(S.opp.b.t1)], ["selected", "qualified", "qualified"]);
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1", [id]), 3);

  // The winner's case is closed afterwards: its selection ends with its bid, and again nobody moves up.
  await pipeline.transitionOpportunity(o, S.opp.b.tC, { target: "lost", reason: "Uji M5: tenant menghentikan ekspansi.", reasonCode: "tenant_declined" });
  const after = await pipeline.getRound(o, id);
  assert.deepEqual([after.round.status, after.awards[0].status, after.awards[0].withdrawnSide], ["evaluated", "withdrawn", "system"]);
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1 AND status IN ('selected', 'accepted')", [id]), 0);
  // One valid bid is left: no competition any more.
  assert.equal((await pipeline.evaluateRound(o, id)).outcome, "single_bid");
});

test("G05: one valid bid is no competition; it becomes the start of a direct negotiation, with no approval carried over", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = await openedRound(o, "c", ["t1", "tB"]);
  const only = await pipeline.submitBid(S.t1, id, bidOf(S.unit.c, 58_000_000));
  await pipeline.declineInvitation(S.tB, id, { reason: "Uji M5: tidak mengikuti putaran ini." });
  await rejectsWith(pipeline.submitBid(S.tB, id, bidOf(S.unit.c, 80_000_000)), "not_invited");
  await reachDeadline(id);
  const ev = await pipeline.evaluateRound(d1, id);
  assert.deepEqual(ev, { status: "evaluated", outcome: "single_bid", recommendedVersionId: null, validBids: 1 });
  await failsWith(pipeline.awardRound(d1, id, { version: only.versionId, reason: "Mencoba menetapkan bid tunggal." }), "award_state", "single_bid");
  assert.deepEqual((await pipeline.getRound(d1, id)).can, { edit: false, open: false, evaluate: false, award: false, convert: true, additionalRound: false, endWithoutAward: true, withdrawAward: false, cancel: true });
  await rejectsWith(pipeline.convertToNegotiation(S.t1, id), "forbidden");

  const conv = await pipeline.convertToNegotiation(o, id);
  assert.equal(conv.opportunityId, S.opp.c.t1);
  assert.deepEqual(await roundStatus(id), { status: "no_award", outcome: "direct_negotiation", recommended_version_id: null });
  assert.equal(await statusOf(S.opp.c.t1), "negotiating");
  const offer = await one("SELECT kind, status, origin_version_id FROM offer WHERE id = $1", [conv.offerId]);
  assert.deepEqual([offer.kind, offer.status, offer.origin_version_id], ["direct", "open", only.versionId]);
  assert.equal((await one("SELECT status FROM offer WHERE id = $1", [only.offerId])).status, "void");
  // The bid's terms are on the table; nobody's approval came with them.
  assert.equal(await n("SELECT count(*) AS n FROM offer_approval WHERE version_id = $1", [conv.versionId]), 0);
  const nego = await pipeline.getNegotiation(S.t1, S.opp.c.t1);
  assert.deepEqual([nego.offers[0].versions[0].annualRent, nego.offers[0].versions[0].missing.tenant, nego.can.decide], [58_000_000, true, true]);
  assert.equal((await pipeline.getRound(S.t1, id)).result, "no_award");
  // From here it is an ordinary direct negotiation: both parties approve the same version.
  await pipeline.decideOfferVersion(d1, conv.versionId, { decision: "approve" });
  assert.equal((await pipeline.decideOfferVersion(S.t1, conv.versionId, { decision: "approve" })).agreed, true);
  assert.equal(await statusOf(S.opp.c.t1), "selected");
});

test("G05: no valid bid ends the round without a winner", async () => {
  const o = await officer();
  const id = await openedRound(o, "d", ["t1", "tB"]);
  await pipeline.submitBid(S.t1, id, bidOf(S.unit.d, 58_000_000));
  await pipeline.withdrawBid(S.t1, id, { reason: "Uji M5: bid ditarik sebelum tenggat." });
  await reachDeadline(id);
  const before = await notified(S.tB.accountId, "notification.round_no_award");
  assert.deepEqual(await pipeline.evaluateRound(o, id), { status: "no_award", outcome: "no_valid_bid", recommendedVersionId: null, validBids: 0 });
  assert.deepEqual(await roundStatus(id), { status: "no_award", outcome: "no_valid_bid", recommended_version_id: null });
  assert.equal(await notified(S.tB.accountId, "notification.round_no_award"), before + 1);
  assert.deepEqual([(await pipeline.getRound(S.t1, id)).result, (await pipeline.getRound(S.tB, id)).result], ["no_award", "no_award"]);
  assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1", [id]), 0);
  await failsWith(pipeline.evaluateRound(o, id), "round_state", "no_award");
  // The space is free for another round afterwards.
  assert.deepEqual([await statusOf(S.opp.d.t1), await statusOf(S.opp.d.tB)], ["qualified", "qualified"]);
});

test("G05: equal highest bids go to an additional round among the tied, under the rule announced with the round", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = await openedRound(d1, "e", ["t1", "tB", "tC"]);
  await pipeline.submitBid(S.t1, id, bidOf(S.unit.e, 70_000_000));
  const tiedB = await pipeline.submitBid(S.tB, id, bidOf(S.unit.e, 70_000_000));
  await pipeline.submitBid(S.tC, id, bidOf(S.unit.e, 60_000_000));
  await reachDeadline(id);
  const ev = await pipeline.evaluateRound(o, id);
  assert.deepEqual([ev.outcome, ev.recommendedVersionId, ev.validBids], ["tie", null, 3]);
  // Picking one of the tied bids by hand would break the announced rule.
  await failsWith(pipeline.awardRound(d1, id, { version: tiedB.versionId, reason: "Mencoba memilih salah satu bid yang seri." }), "award_state", "tie_unresolved");
  await failsWith(pipeline.convertToNegotiation(o, id), "round_state", "outcome_tie");
  await fieldError(pipeline.openAdditionalRound(o, id, { deadline: inHours(1) }), "deadline", "validation.bid_deadline");

  const next = await pipeline.openAdditionalRound(o, id, { deadline: inHours(48) });
  assert.equal(next.participants, 2);
  assert.deepEqual(await roundStatus(id), { status: "no_award", outcome: "additional_round", recommended_version_id: null });
  const child = await pipeline.getRound(o, next.id);
  assert.deepEqual([child.round.status, child.round.parentRoundId, child.round.minAnnualRent, child.invitations.length], ["open", id, 70_000_000, 2]);
  // The third participant is out, and learns only that there was no winner.
  assert.deepEqual([(await pipeline.getRound(S.tC, id)).result, (await pipeline.getRound(S.t1, id)).result], ["no_award", "additional_round"]);
  await rejectsWith(pipeline.getRound(S.tC, next.id), "not_found");
  await rejectsWith(pipeline.submitBid(S.tC, next.id, bidOf(S.unit.e, 90_000_000)), "not_invited");
  // Nobody bids below the amount that tied.
  await fieldError(pipeline.submitBid(S.t1, next.id, bidOf(S.unit.e, 69_000_000)), "units", "validation.bid_below_minimum");
  const up = await pipeline.submitBid(S.t1, next.id, bidOf(S.unit.e, 73_000_000));
  await pipeline.submitBid(S.tB, next.id, bidOf(S.unit.e, 71_000_000));
  await reachDeadline(next.id);
  assert.deepEqual(await pipeline.evaluateRound(d1, next.id), { status: "evaluated", outcome: "winner", recommendedVersionId: up.versionId, validBids: 2 });
});

test("G05, G02: cancellation keeps every bid sealed, and a revoked mandate neither selects nor cancels", async () => {
  const o = await officer(), d1 = await dealer1();
  const id = await openedRound(d1, "f", ["t1", "tB"]);
  await pipeline.submitBid(S.t1, id, bidOf(S.unit.f, 61_000_000));
  const bB = await pipeline.submitBid(S.tB, id, bidOf(S.unit.f, 67_000_000));
  await reachDeadline(id);
  await pipeline.evaluateRound(o, id);

  // The mandate is revoked a moment before the selection.
  const mandate = await one("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND md.station_id = $2 AND md.revoked_at IS NULL", [d1.accountId, S.s1.id]);
  await platform.revokeMandate(o, mandate.id, { reason: "Uji M5: mandat dicabut sebelum penetapan." });
  try {
    await rejectsWith(pipeline.awardRound(d1, id, { version: bB.versionId, reason: "Mencoba menetapkan tanpa mandat sah." }), "not_found");
    // With no mandate on record NFR does not act for the station either.
    await rejectsWith(pipeline.cancelRound(o, id, { reason: "Mencoba membatalkan tanpa mandat tercatat." }), "forbidden");
    assert.equal(await n("SELECT count(*) AS n FROM award WHERE round_id = $1", [id]), 0);
  } finally {
    const { claimId } = await platform.submitStationClaim(d1, { stationId: S.s1.id, evidenceNote: "Uji M5: mandat dipulihkan setelah uji pencabutan." });
    await platform.reviewClaim(o, claimId, { decision: "accept", reason: "Uji M5: mandat dipulihkan." });
  }
  const again = await dealer1();
  await pipeline.awardRound(again, id, { version: bB.versionId, reason: "Sewa tertinggi di antara bid yang sah." });
  assert.notEqual((await one("SELECT mandate_id FROM award WHERE round_id = $1 AND status = 'selected'", [id])).mandate_id, mandate.id);

  // Cancelled before the selection was accepted: the selection goes with it, and nobody reads an amount any more.
  for (const outsider of [S.t1, await dealer2(), await admin()]) await rejectsWith(pipeline.cancelRound(outsider, id, { reason: "Bukan penyelenggara putaran ini." }), outsider.role === "tenant" ? "forbidden" : "not_found");
  await rejectsWith(pipeline.cancelRound(o, id, { reason: "x" }), "invalid_input");
  const before = await notified(S.tB.accountId, "notification.round_cancelled");
  assert.deepEqual(await pipeline.cancelRound(o, id, { reason: "Dealer menunda penyewaan ruang untuk renovasi." }), { status: "cancelled" });
  assert.equal(await notified(S.tB.accountId, "notification.round_cancelled"), before + 1);
  assert.equal(await n("SELECT count(*) AS n FROM offer WHERE round_id = $1 AND status = 'void'", [id]), 2);
  assert.equal((await one("SELECT status, withdrawn_side FROM award WHERE round_id = $1", [id])).withdrawn_side, "organizer");
  const view = await pipeline.getRound(o, id);
  assert.deepEqual([view.round.status, view.comparison, view.recommendation], ["cancelled", null, null]);
  assert.deepEqual(amountsIn(view), []);
  assert.deepEqual([(await pipeline.getRound(S.t1, id)).result, (await pipeline.getRound(S.tB, id)).result], ["cancelled", "cancelled"]);
  await failsWith(pipeline.acceptAward(S.tB, id), "award_state", "no_award");
  await failsWith(pipeline.submitBid(S.t1, id, bidOf(S.unit.f, 99_000_000)), "round_state", "cancelled");
  await failsWith(pipeline.cancelRound(o, id, { reason: "Membatalkan dua kali tidak mengubah apa pun." }), "round_state", "cancelled");
  assert.deepEqual([await statusOf(S.opp.f.t1), await statusOf(S.opp.f.tB)], ["qualified", "qualified"]);
});
