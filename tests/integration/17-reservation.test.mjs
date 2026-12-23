// AST-05, AST-06 (M5-3): reservations. A hold is made from a complete agreement only (AC-021), all
// units or none, and two requests for the same physical space never both win (AC-022). The file
// also holds the transaction evidence of M5.7 for reservations: two concurrent requests, 50
// concurrent pairs, overlapping physical units, adjacent periods, an expired hold, a duplicate
// request and the rollback of a multi-unit request.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { closePool, db, platform, rejectsWith, station } from "./helpers.mjs";
import { admin, agreedCase, briefFor, caseOf, dealer1, dealer2, failsWith, fieldError, makeUnit, n, notified, officer, one, smallMarketGroup, statusOf, tenant1, tenant2, verifiedTenant } from "./m5-helpers.mjs";

after(closePool);
const P = { start: "2031-01-01", end: "2034-01-01" };
const S = { unit: {}, opp: {} };
const RENT = 60_000_000;
const activeRows = (unitIds) => n("SELECT count(*) AS n FROM allocation WHERE active AND unit_id = ANY($1::uuid[])", [[unitIds].flat()]);
const heldRows = (opportunityId) => n("SELECT count(*) AS n FROM reservation WHERE opportunity_id = $1 AND status = 'held'", [opportunityId]);
const reservations = (opportunityId) => n("SELECT count(*) AS n FROM reservation WHERE opportunity_id = $1", [opportunityId]);
const ledgerOf = (reservationId) => n("SELECT count(*) AS n FROM allocation WHERE active AND commitment_kind = 'reservation' AND commitment_ref = $1", [reservationId]);
const settled = (promises) => Promise.allSettled(promises);
/** No cell is ever committed twice for overlapping periods. The database guarantees it; the test still looks. */
const doubleBooked = () => n(
  `SELECT count(*) AS n FROM allocation a JOIN allocation b ON a.cell_id = b.cell_id AND a.id < b.id AND a.span && b.span WHERE a.active AND b.active`);
/** Test only: moves the end of a hold into the past, on the reservation and on its ledger rows, as if its time had run out. */
const lapse = async (reservationId) => {
  await db.query("UPDATE reservation SET hold_expires_at = now() - interval '1 second' WHERE id = $1", [reservationId]);
  await db.query("UPDATE allocation SET hold_expires_at = now() - interval '1 second' WHERE commitment_kind = 'reservation' AND commitment_ref = $1", [reservationId]);
};

/** A unit made of the given cells, priced and offered like any other test unit. */
async function unitOnCells(stationId, code, cellIds) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, stationId, { spaceCode: code, label: `Unit uji ${code}`, cellIds, electricityW: 2200, position: "inside" });
  await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: 30_000_000, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M5: tersedia" });
  return unitId;
}

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  const d1 = await dealer1();
  // One physical area in two cells: unit A, unit B and the combined unit C (A and B together).
  const area = await inventory.createArea(d1, S.s1.id, { label: "Area uji reservasi", position: "inside", cells: [{ label: "RV-a", sizeM2: 40 }, { label: "RV-b", sizeM2: 60 }] });
  S.unit.a = await unitOnCells(S.s1.id, "RV-A", [area.cellIds[0]]);
  S.unit.b = await unitOnCells(S.s1.id, "RV-B", [area.cellIds[1]]);
  S.unit.c = await unitOnCells(S.s1.id, "RV-C", area.cellIds);
  inventory.touchCatalog();
  for (const key of ["x", "dup", "y", "z", "e", "rel", "wd", "close", "mandate"]) S.unit[key] = await makeUnit(S.s1.id, `RV-${key.toUpperCase()}`);
  S.t1 = await tenant1();
  S.tB = (await verifiedTenant("PT Uji Reservasi Beta")).actor;
  const all = Object.values(S.unit);
  S.brief1 = (await briefFor(S.t1, BRAND.uji, "Kios Reservasi Uji", all)).briefId;
  S.briefB = (await briefFor(S.tB, (await one("SELECT id FROM brand WHERE organization_id = $1", [S.tB.organizationId])).id, "Gerai Reservasi Beta", all)).briefId;

  // AC-021: two interested parties on the same unit, side by side.
  S.opp.x1 = await caseOf(S.t1, S.brief1, [S.unit.x], P);
  S.opp.xB = await caseOf(S.tB, S.briefB, [S.unit.x], P);
  S.opp.dup = await agreedCase(S.t1, S.brief1, { [S.unit.dup]: RENT }, P);
  // AC-022: A and C agreed separately for the same period.
  S.opp.a = await agreedCase(S.t1, S.brief1, { [S.unit.a]: RENT }, P);
  S.opp.c = await agreedCase(S.tB, S.briefB, { [S.unit.c]: 110_000_000 }, P);
  S.opp.b = await agreedCase(S.t1, S.brief1, { [S.unit.b]: 50_000_000 }, P);
  S.opp.multi = await agreedCase(S.t1, S.brief1, { [S.unit.y]: RENT, [S.unit.c]: 110_000_000 }, P);
  // Adjacent and overlapping periods on one unit.
  S.opp.first = await agreedCase(S.t1, S.brief1, { [S.unit.z]: RENT }, { start: "2031-01-01", end: "2032-01-01" });
  S.opp.next = await agreedCase(S.t1, S.brief1, { [S.unit.z]: 66_000_000 }, { start: "2032-01-01", end: "2033-01-01" });
  S.opp.across = await agreedCase(S.tB, S.briefB, { [S.unit.z]: RENT }, { start: "2031-12-31", end: "2032-06-01" });
  S.opp.e1 = await agreedCase(S.t1, S.brief1, { [S.unit.e]: RENT }, P);
  S.opp.eB = await agreedCase(S.tB, S.briefB, { [S.unit.e]: RENT }, P);
  for (const key of ["rel", "wd", "close", "mandate"]) S.opp[key] = await agreedCase(S.t1, S.brief1, { [S.unit[key]]: RENT }, P);
});

test("AC-021, BR-021: interest, surveys and one-sided approvals hold nothing; only a complete agreement triggers a hold", async () => {
  const o = await officer(), d1 = await dealer1();
  // Two parties follow the same unit side by side. Nothing is held for either.
  assert.deepEqual([await statusOf(S.opp.x1), await statusOf(S.opp.xB)], ["negotiating", "negotiating"]);
  assert.equal(await activeRows(S.unit.x), 0);
  await failsWith(pipeline.createReservation(o, S.opp.x1), "reservation_state", "not_selected");
  // The dealer writes an offer: its own approval is there, the tenant's is not. Still no hold.
  const offer = await pipeline.openOffer(d1, S.opp.x1, { units: [{ unit: S.unit.x, annualRent: RENT }], paymentSchedule: "annual_upfront" });
  for (const actor of [o, d1, S.t1]) await failsWith(pipeline.createReservation(actor, S.opp.x1), "reservation_state", "not_selected");
  assert.equal((await pipeline.getReservationPanel(S.t1, S.opp.x1)).problem, "not_selected");
  assert.deepEqual((await pipeline.getReservationPanel(S.t1, S.opp.x1)).can, { create: false, release: false });
  assert.equal(await reservations(S.opp.x1), 0);

  await pipeline.decideOfferVersion(S.t1, offer.versionId, { decision: "approve" });
  // Selected is not exclusive: the agreement alone blocks nothing.
  assert.equal(await statusOf(S.opp.x1), "selected");
  assert.equal(await activeRows(S.unit.x), 0);
  // People outside the case do not learn that it exists.
  for (const outsider of [await admin(), await tenant2(), await dealer2(), S.tB]) {
    await rejectsWith(pipeline.createReservation(outsider, S.opp.x1), "not_found");
    await rejectsWith(pipeline.getReservationPanel(outsider, S.opp.x1), "not_found");
  }
  const panel = await pipeline.getReservationPanel(o, S.opp.x1);
  assert.deepEqual([panel.problem, panel.current, panel.conflicts.length, panel.holdHours, panel.parameterLabel], [null, null, 0, 72, "demo"]);
  for (const actor of [o, d1, S.t1]) assert.equal((await pipeline.getReservationPanel(actor, S.opp.x1)).can.create, true);

  const [toDealer, toOfficer] = [await notified(d1.accountId, "notification.reservation_made"), await notified(o.accountId, "notification.reservation_made")];
  const made = await pipeline.createReservation(S.t1, S.opp.x1);
  assert.deepEqual([made.status, made.replayed, made.units, made.cells, made.holdHours, made.opportunityState], ["held", false, 1, 1, 72, "reserved"]);
  assert.equal(await statusOf(S.opp.x1), "reserved");
  assert.equal(await notified(d1.accountId, "notification.reservation_made"), toDealer + 1);
  assert.equal(await notified(o.accountId, "notification.reservation_made"), toOfficer + 1);
  // The hold lasts what the parameter says, counted on the database clock, and remembers which parameter version that was.
  const row = await one("SELECT r.*, extract(epoch FROM (hold_expires_at - created_at)) AS seconds FROM reservation r WHERE id = $1", [made.id]);
  assert.equal(Math.round(Number(row.seconds)), 72 * 3600);
  assert.equal(row.parameter_ref, (await pipeline.transactionParameters()).ref);
  assert.equal(row.version_id, offer.versionId);
  const ledger = await one("SELECT kind, commitment_kind, hold_expires_at, to_char(lower(span), 'YYYY-MM-DD') AS d_from, to_char(upper(span), 'YYYY-MM-DD') AS d_to FROM allocation WHERE active AND unit_id = $1", [S.unit.x]);
  assert.deepEqual([ledger.kind, ledger.commitment_kind, ledger.d_from, ledger.d_to], ["hold", "reservation", P.start, P.end]);
  assert.equal(ledger.hold_expires_at.getTime(), made.holdExpiresAt.getTime());
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'reservation_made' AND to_state = 'reserved'", [S.opp.x1]), 1);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'reservation.create' AND object_id = $1 AND outcome = 'success'", [made.id]), 1);
  const held = await pipeline.getReservationPanel(d1, S.opp.x1);
  assert.deepEqual([held.current.id, held.current.status, held.current.units.map((u) => u.code), held.can], [made.id, "held", ["RV-X"], { create: false, release: true }]);

  // The other party goes on negotiating and reaches its own agreement. Its hold is refused, with the reason, and nothing of it is kept.
  const other = await pipeline.openOffer(d1, S.opp.xB, { units: [{ unit: S.unit.x, annualRent: 64_000_000 }], paymentSchedule: "annual_upfront" });
  await pipeline.decideOfferVersion(S.tB, other.versionId, { decision: "approve" });
  await failsWith(pipeline.createReservation(S.tB, S.opp.xB), "allocation_conflict", "RV-X: hold");
  assert.deepEqual([await statusOf(S.opp.xB), await reservations(S.opp.xB), await activeRows(S.unit.x)], ["selected", 0, 1]);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'reservation_conflict'", [S.opp.xB]), 1);
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'reservation.create' AND object_id = $1 AND outcome = 'failed' AND reason = 'allocation_conflict'", [S.opp.xB]), 1);
  // The refused party sees what blocks the space and until when, and never who.
  const blocked = await pipeline.getReservationPanel(S.tB, S.opp.xB);
  assert.deepEqual(blocked.conflicts.map((c) => [c.unitCode, c.blockedByCode, c.sameUnit, c.kind, c.from, c.to]), [["RV-X", "RV-X", true, "hold", P.start, P.end]]);
  assert.equal(blocked.conflicts[0].holdExpiresAt.getTime(), made.holdExpiresAt.getTime());
  assert.equal(JSON.stringify(blocked).includes(S.t1.organizationId), false);
  assert.equal(blocked.history.length, 0);
});

test("duplicate request: the same hold asked for several times at once is made once", async () => {
  const o = await officer(), d1 = await dealer1();
  const results = await Promise.all([S.t1, o, d1, S.t1, o, d1].map((actor) => pipeline.createReservation(actor, S.opp.dup.id)));
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.deepEqual([await reservations(S.opp.dup.id), await ledgerOf(results[0].id), await activeRows(S.unit.dup)], [1, 1, 1]);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'reservation_made'", [S.opp.dup.id]), 1);
  const again = await pipeline.createReservation(S.t1, S.opp.dup.id);
  assert.deepEqual([again.id, again.replayed, again.holdExpiresAt.getTime()], [results[0].id, true, results[0].holdExpiresAt.getTime()]);
  assert.equal(await reservations(S.opp.dup.id), 1);
  // The database itself allows one live hold per opportunity, and no ledger row for a reservation that does not exist.
  await assert.rejects(db.query(
    `INSERT INTO reservation (opportunity_id, organization_id, version_id, period_from, period_to, hold_expires_at, hold_hours, parameter_ref, created_by)
     SELECT opportunity_id, organization_id, version_id, period_from, period_to, hold_expires_at, hold_hours, parameter_ref, created_by FROM reservation WHERE id = $1`, [results[0].id]), (e) => e.code === "23505" && e.constraint === "reservation_live_idx");
  await assert.rejects(db.query(
    `INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref, hold_expires_at)
     SELECT cell_id, unit_id, daterange('2050-01-01', '2051-01-01', '[)'), 'hold', 'reservation', gen_random_uuid()::text, now() + interval '1 hour' FROM allocation WHERE commitment_ref = $1`, [results[0].id]), (e) => e.constraint === "allocation_reservation_fk");
  // And never two commitments on one cell for overlapping periods, whoever writes them.
  await assert.rejects(db.query(
    `INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref)
     SELECT cell_id, unit_id, daterange('2033-06-01', '2035-01-01', '[)'), 'contract', 'fixture', 'uji-m5-tumpang-tindih' FROM allocation WHERE commitment_ref = $1`, [results[0].id]), (e) => e.code === "23P01");
});

test("AC-022, BR-022: A and C agreed separately; of two reservations sent together one wins and one gets the conflict, 50 times out of 50", async () => {
  const wins = { a: 0, c: 0 };
  for (let round = 1; round <= 50; round += 1) {
    const [a, c] = await settled([pipeline.createReservation(S.t1, S.opp.a.id), pipeline.createReservation(S.tB, S.opp.c.id)]);
    const won = [a, c].filter((r) => r.status === "fulfilled"), lost = [a, c].filter((r) => r.status === "rejected");
    assert.equal(won.length, 1, `round ${round}: exactly one reservation succeeds (${a.status}, ${c.status}: ${a.reason?.message ?? ""} ${c.reason?.message ?? ""})`);
    assert.equal(lost[0].reason.code, "allocation_conflict", `round ${round}: the other is a conflict, not ${lost[0].reason.code ?? lost[0].reason}`);
    const winner = a.status === "fulfilled" ? "a" : "c", loser = winner === "a" ? "c" : "a";
    wins[winner] += 1;
    // The winner holds all its cells; the loser holds nothing and is where it was.
    assert.equal(await ledgerOf(won[0].value.id), winner === "a" ? 1 : 2, `round ${round}`);
    assert.deepEqual([await statusOf(S.opp[winner].id), await statusOf(S.opp[loser].id), await heldRows(S.opp[loser].id)], ["reserved", "selected", 0], `round ${round}`);
    assert.equal(await activeRows([S.unit.a, S.unit.b, S.unit.c]), winner === "a" ? 1 : 2, `round ${round}`);
    assert.equal(await doubleBooked(), 0, `round ${round}`);
    await pipeline.releaseReservation(winner === "a" ? S.t1 : S.tB, won[0].value.id, { reason: `Uji M5: putaran serentak ${round} selesai.` });
    assert.equal(await activeRows([S.unit.a, S.unit.b, S.unit.c]), 0, `round ${round}`);
  }
  assert.equal(wins.a + wins.c, 50);
  assert.equal(await n("SELECT count(*) AS n FROM reservation WHERE opportunity_id = ANY($1::uuid[])", [[S.opp.a.id, S.opp.c.id]]), 50);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = ANY($1::uuid[]) AND kind = 'reservation_conflict'", [[S.opp.a.id, S.opp.c.id]]), 50);
  console.log(`      50 pasangan serentak: A menang ${wins.a} kali, C menang ${wins.c} kali, 0 alokasi ganda.`);
});

test("overlapping physical units: a hold on A blocks the combined unit and leaves B free; a multi-unit request is all or nothing", async () => {
  const o = await officer();
  const a = await pipeline.createReservation(S.t1, S.opp.a.id);
  // B is another physical cell: it stays free.
  const b = await pipeline.createReservation(S.t1, S.opp.b.id);
  assert.equal(b.cells, 1);
  // C is A and B together: blocked by both, and the reader is told by which units.
  await failsWith(pipeline.createReservation(S.tB, S.opp.c.id), "allocation_conflict", "RV-C: hold");
  const blocked = await pipeline.getReservationPanel(S.tB, S.opp.c.id);
  assert.deepEqual(blocked.conflicts.map((c) => [c.unitCode, c.blockedByCode, c.sameUnit]), [["RV-C", "RV-A", false], ["RV-C", "RV-B", false]]);

  // Transaction rollback: unit Y is free and unit C is not. Nothing is held for Y, and no reservation is left behind.
  const before = { reservations: await n("SELECT count(*) AS n FROM reservation"), ledger: await n("SELECT count(*) AS n FROM allocation") };
  await failsWith(pipeline.createReservation(S.t1, S.opp.multi.id), "allocation_conflict", "RV-C");
  assert.deepEqual({ reservations: await n("SELECT count(*) AS n FROM reservation"), ledger: await n("SELECT count(*) AS n FROM allocation") }, before);
  assert.deepEqual([await activeRows(S.unit.y), await statusOf(S.opp.multi.id), await reservations(S.opp.multi.id)], [0, "selected", 0]);
  assert.equal(await n("SELECT count(*) AS n FROM reservation_unit ru WHERE NOT EXISTS (SELECT 1 FROM reservation r WHERE r.id = ru.reservation_id)"), 0);

  // Once A and B are free again the same request holds every cell of every unit in one commit.
  await pipeline.releaseReservation(o, a.id, { reason: "Uji M5: melepas A untuk unit gabungan." });
  await failsWith(pipeline.createReservation(S.t1, S.opp.multi.id), "allocation_conflict", "RV-B");
  await pipeline.releaseReservation(o, b.id, { reason: "Uji M5: melepas B untuk unit gabungan." });
  const multi = await pipeline.createReservation(S.t1, S.opp.multi.id);
  assert.deepEqual([multi.units, multi.cells, await ledgerOf(multi.id), await statusOf(S.opp.multi.id)], [2, 3, 3, "reserved"]);
  // Now A, B and C alone are all blocked by the combined hold.
  for (const [actor, id] of [[S.t1, S.opp.a.id], [S.t1, S.opp.b.id], [S.tB, S.opp.c.id]]) await rejectsWith(pipeline.createReservation(actor, id), "allocation_conflict");
  assert.equal(await doubleBooked(), 0);
});

test("adjacent periods: a period that starts on the day the other ends does not conflict; one day of overlap does", async () => {
  const first = await pipeline.createReservation(S.t1, S.opp.first.id);
  const next = await pipeline.createReservation(S.t1, S.opp.next.id);
  assert.deepEqual([first.replayed, next.replayed, await activeRows(S.unit.z)], [false, false, 2]);
  const spans = await db.query("SELECT to_char(lower(span), 'YYYY-MM-DD') AS d_from, to_char(upper(span), 'YYYY-MM-DD') AS d_to FROM allocation WHERE active AND unit_id = $1 ORDER BY span", [S.unit.z]);
  assert.deepEqual(spans.map((s) => [s.d_from, s.d_to]), [["2031-01-01", "2032-01-01"], ["2032-01-01", "2033-01-01"]]);
  // 2031-12-31 to 2032-06-01 touches both.
  await failsWith(pipeline.createReservation(S.tB, S.opp.across.id), "allocation_conflict", "RV-Z");
  assert.equal((await pipeline.getReservationPanel(S.tB, S.opp.across.id)).conflicts.length, 2);
  assert.equal(await doubleBooked(), 0);
});

test("expired reservation: a hold past its time blocks nothing from that moment, and the case returns to Selected", async () => {
  const o = await officer();
  const held = await pipeline.createReservation(S.t1, S.opp.e1.id);
  await rejectsWith(pipeline.createReservation(S.tB, S.opp.eB.id), "allocation_conflict");
  await lapse(held.id);
  // The periodic check has not run. The other party's request is decided on the clock alone.
  const taken = await pipeline.createReservation(S.tB, S.opp.eB.id);
  assert.deepEqual([taken.replayed, await ledgerOf(taken.id), await ledgerOf(held.id)], [false, 1, 0]);
  assert.equal(await doubleBooked(), 0);
  // Releasing a hold that has run out is answered as what it is.
  const toTenant = await notified(S.t1.accountId, "notification.reservation_expired");
  await failsWith(pipeline.releaseReservation(o, held.id, { reason: "Uji M5: melepas hold yang sudah habis." }), "reservation_state", "expired");
  assert.deepEqual([(await one("SELECT status, end_reason FROM reservation WHERE id = $1", [held.id])).status, await statusOf(S.opp.e1.id)], ["expired", "selected"]);
  assert.equal(await notified(S.t1.accountId, "notification.reservation_expired"), toTenant + 1);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'reservation_expired' AND to_state = 'selected'", [S.opp.e1.id]), 1);
  const panel = await pipeline.getReservationPanel(S.t1, S.opp.e1.id);
  assert.deepEqual([panel.current, panel.history.map((h) => h.status), panel.conflicts.map((c) => c.kind)], [null, ["expired"], ["hold"]]);
  // The agreement still stands, so a new hold may be asked for. The space is taken now.
  await rejectsWith(pipeline.createReservation(S.t1, S.opp.e1.id), "allocation_conflict");

  // The periodic check ends what nobody touched, once.
  await lapse(taken.id);
  assert.equal(await statusOf(S.opp.eB.id), "reserved");
  assert.ok((await pipeline.expireDueReservations()).expired >= 1);
  assert.deepEqual([await statusOf(S.opp.eB.id), (await one("SELECT status FROM reservation WHERE id = $1", [taken.id])).status, await activeRows(S.unit.e)], ["selected", "expired", 0]);
  assert.equal((await pipeline.expireDueReservations()).expired, 0);
  const again = await pipeline.createReservation(S.t1, S.opp.e1.id);
  assert.deepEqual([again.replayed, await reservations(S.opp.e1.id), await statusOf(S.opp.e1.id)], [false, 2, "reserved"]);
});

test("release, a withdrawn agreement and a closed case free the space in the same commit", async () => {
  const o = await officer(), d1 = await dealer1();
  const r = await pipeline.createReservation(d1, S.opp.rel.id);
  for (const outsider of [await admin(), await tenant2(), await dealer2(), S.tB]) await rejectsWith(pipeline.releaseReservation(outsider, r.id, { reason: "Bukan pihak pada kasus ini." }), "not_found");
  await fieldError(pipeline.releaseReservation(o, r.id, { reason: "x" }), "reason", "validation.reason");
  const toTenant = await notified(S.t1.accountId, "notification.reservation_released");
  assert.deepEqual(await pipeline.releaseReservation(d1, r.id, { reason: "Dealer menunda serah terima ruang." }), { status: "released", opportunityState: "selected" });
  assert.deepEqual([await activeRows(S.unit.rel), await statusOf(S.opp.rel.id), await notified(S.t1.accountId, "notification.reservation_released")], [0, "selected", toTenant + 1]);
  const ended = await one("SELECT status, end_reason, ended_by FROM reservation WHERE id = $1", [r.id]);
  assert.deepEqual([ended.status, ended.end_reason, ended.ended_by], ["released", "Dealer menunda serah terima ruang.", d1.accountId]);
  await failsWith(pipeline.releaseReservation(d1, r.id, { reason: "Melepas untuk kedua kalinya." }), "reservation_state", "released");
  // The agreement was not undone: a new hold is a new reservation.
  const second = await pipeline.createReservation(o, S.opp.rel.id);
  assert.notEqual(second.id, r.id);
  assert.deepEqual((await pipeline.getReservationPanel(o, S.opp.rel.id)).history.map((h) => [h.status, h.endReason]), [["released", "Dealer menunda serah terima ruang."]]);

  // A party steps back from the agreement while the space is held: the hold goes with it.
  const held = await pipeline.createReservation(S.t1, S.opp.wd.id);
  const back = await pipeline.withdrawOffer(S.t1, S.opp.wd.offerId, { basedOn: S.opp.wd.versionId, reason: "Kantor pusat menunda pembukaan gerai." });
  assert.deepEqual([back.opportunityState, await statusOf(S.opp.wd.id), await activeRows(S.unit.wd)], ["negotiating", "negotiating", 0]);
  assert.deepEqual([(await one("SELECT status, end_reason FROM reservation WHERE id = $1", [held.id])).end_reason, await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'reservation_released' AND reason_code = 'agreement_withdrawn'", [S.opp.wd.id])], ["agreement_withdrawn", 1]);
  await failsWith(pipeline.createReservation(S.t1, S.opp.wd.id), "reservation_state", "not_selected");

  // A cancelled case keeps no hold.
  const last = await pipeline.createReservation(S.t1, S.opp.close.id);
  await pipeline.transitionOpportunity(o, S.opp.close.id, { target: "cancelled", reason: "Uji M5: rencana dibatalkan.", reasonCode: pipeline.REASONS.cancelled[0] });
  assert.deepEqual([await statusOf(S.opp.close.id), (await one("SELECT status FROM reservation WHERE id = $1", [last.id])).status, await activeRows(S.unit.close)], ["cancelled", "released", 0]);
  await failsWith(pipeline.createReservation(S.t1, S.opp.close.id), "reservation_state", "not_selected");
  assert.equal(await doubleBooked(), 0);
});

test("G02: an agreement approved under a mandate that has ended since does not reserve", async () => {
  const o = await officer(), d1 = await dealer1();
  const mandate = await one("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND md.station_id = $2 AND md.revoked_at IS NULL", [d1.accountId, S.s1.id]);
  await platform.revokeMandate(o, mandate.id, { reason: "Uji M5: mandat dicabut setelah kesepakatan." });
  try {
    await rejectsWith(pipeline.createReservation(S.t1, S.opp.mandate.id), "mandate_invalid");
    await rejectsWith(pipeline.createReservation(o, S.opp.mandate.id), "mandate_invalid");
    await rejectsWith(pipeline.createReservation(d1, S.opp.mandate.id), "not_found");
    assert.equal((await pipeline.getReservationPanel(o, S.opp.mandate.id)).problem, "mandate_ended");
  } finally {
    const { claimId } = await platform.submitStationClaim(d1, { stationId: S.s1.id, evidenceNote: "Uji M5: mandat dipulihkan setelah uji pencabutan." });
    await platform.reviewClaim(o, claimId, { decision: "accept", reason: "Uji M5: mandat dipulihkan." });
  }
  // A new mandate is a new authority. It did not approve this version, so the agreement has to be made again.
  await rejectsWith(pipeline.createReservation(await dealer1(), S.opp.mandate.id), "mandate_invalid");
  assert.deepEqual([await reservations(S.opp.mandate.id), await activeRows(S.unit.mandate), await statusOf(S.opp.mandate.id)], [0, 0, "selected"]);
});
