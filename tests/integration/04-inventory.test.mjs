// AST-01..04, DGV-01, DGV-03..05, MKT-03, MKT-04, CORE-03: commercial assets on the synthetic stations S1 to S3.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { CELL, UNIT } from "../../scripts/db/seed.mjs";
import * as governance from "../../src/modules/governance/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import { actorOf, closePool, db, newOrganizationPic, platform, rejectsWith, station } from "./helpers.mjs";

after(closePool);
const officer = () => actorOf("officer.uji@brightspace.test");
const manager = () => actorOf("manager.uji@brightspace.test");
const dealer1 = () => actorOf("dealer01@brightspace.test");
const dealer2 = () => actorOf("dealer02@brightspace.test");
const tenant1 = () => actorOf("tenant01@brightspace.test");
const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const unitOf = async (id) => (await inventory.loadUnits(db, "u.id = $1", [id]))[0];
const fieldError = async (promise, field, message) => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, "invalid_input", `expected invalid_input, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};

test("a dealer manages only the stations it holds a mandate for; other roles are kept out", async () => {
  const [s1, s2] = [await station("S1"), await station("S2")];
  const d1 = await dealer1();
  const ws = await inventory.getStationWorkspace(d1, s1.id);
  assert.deepEqual([ws.can.manageUnits, ws.can.publishTariff, ws.can.setAvailability, ws.can.manageEntitlement, ws.can.editStation], [true, true, true, false, false]);
  // No mandate on S2: nothing of its workspace is returned, and no write goes through.
  await rejectsWith(inventory.getStationWorkspace(d1, s2.id), "forbidden");
  await rejectsWith(inventory.createUnit(d1, s2.id, { spaceCode: "Z-1", sizeM2: 10 }), "forbidden");
  await rejectsWith(inventory.publishTariff(d1, UNIT.X, { mode: "fixed", amount: 1_000_000, period: "month" }), "forbidden");
  await rejectsWith(inventory.setAvailability(d1, UNIT.X, { availability: "not_offered" }), "forbidden");
  await rejectsWith(inventory.updateUnit(d1, UNIT.X, { label: "Milik orang lain", reason: "Uji otorisasi" }), "forbidden");
  await rejectsWith(governance.listIssues(d1, { stationId: s2.id }), "forbidden");
  await rejectsWith(governance.listIssues(d1, {}), "forbidden");
  assert.ok((await governance.listIssues(d1, { stationId: s1.id })).total >= 0);
  // A dealer without any mandate, a tenant and an administrator see no workspace at all.
  for (const actor of [await dealer2(), await tenant1(), await actorOf("admin.uji@brightspace.test")]) {
    await rejectsWith(inventory.getStationWorkspace(actor, s1.id), "forbidden");
    await rejectsWith(inventory.createUnit(actor, s1.id, { spaceCode: "Z-2", sizeM2: 10 }), "forbidden");
  }
  // NFR reads every station. The tariff stays the dealer's decision: not even an Officer publishes one.
  const nfr = await inventory.getStationWorkspace(await officer(), s2.id);
  assert.deepEqual([nfr.can.manageUnits, nfr.can.publishTariff, nfr.can.manageEntitlement], [true, false, true]);
  await rejectsWith(inventory.publishTariff(await officer(), UNIT.A, { mode: "fixed", amount: 1_000_000, period: "month" }), "forbidden");
  await rejectsWith(inventory.createUnit(await manager(), s1.id, { spaceCode: "Z-3", sizeM2: 10 }), "forbidden");
  assert.ok(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'unit.manage' AND outcome = 'denied'") >= 3, "denials are audited");
});

test("ownership inferred from a station number stays Unverified and opens no right (AC-030)", async () => {
  const { stationId } = await inventory.createStation(await officer(), { number: "3499901", name: "SPBU Uji Inferensi", city: "Kota Simulasi", latitude: -6.2, longitude: 106.8, reason: "Uji inferensi kepemilikan" });
  assert.deepEqual(await one("SELECT ownership_inferred, verification, network_status, origin FROM station WHERE id = $1", [stationId]),
    { ownership_inferred: "dodo", verification: "unverified", network_status: "unconfirmed", origin: "managed" });
  const { unitId } = await inventory.createUnit(await officer(), stationId, { spaceCode: "INF-1", sizeM2: 20 });
  // The number says "dealer owned". No dealer gets to act on it without a mandate granted through a claim.
  for (const dealer of [await dealer1(), await dealer2()]) {
    await rejectsWith(inventory.publishTariff(dealer, unitId, { mode: "fixed", amount: 10_000_000, period: "year" }), "forbidden");
    await rejectsWith(inventory.setAvailability(dealer, unitId, { availability: "available" }), "forbidden");
    await rejectsWith(inventory.getStationWorkspace(dealer, stationId), "forbidden");
  }
  assert.equal(await n("SELECT count(*) AS n FROM mandate WHERE station_id = $1", [stationId]), 0, "no mandate is issued automatically");
  // The same number entered twice goes to reconciliation before any claim.
  const twin = await inventory.createStation(await officer(), { number: "3499901", name: "SPBU Uji Inferensi (kembar)", reason: "Uji nomor kembar" });
  assert.equal(twin.numberConflict, true);
  assert.equal(await n("SELECT count(*) AS n FROM station WHERE number = '3499901' AND number_conflict"), 2);
});

test("a dealer that loses its mandate is stopped at the next step, without private detail (AC-003)", async () => {
  const s2 = await station("S2");
  // Earlier test files may have left a mandate on S2. A station carries one open mandate, so it ends first.
  for (const m of await db.query("SELECT id FROM mandate WHERE station_id = $1 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now())", [s2.id])) await platform.revokeMandate(await officer(), m.id, { reason: "Uji: menyiapkan SPBU untuk pengujian berikutnya." });
  const d = await newOrganizationPic("dealer", "Dealer Uji Mandat Dicabut");
  const { claimId } = await platform.submitStationClaim(d.actor, { stationId: s2.id, evidenceNote: "Uji: surat penunjukan pengelola SPBU simulasi S2." });
  await platform.reviewClaim(await officer(), claimId, { decision: "accept", reason: "Uji: bukti sesuai." });
  const actor = await actorOf(d.email, "Uji-Integrasi-2026x");
  const before = await inventory.getStationWorkspace(actor, s2.id);
  assert.equal(before.units.length, 2);
  await inventory.setAvailability(actor, UNIT.Y, { availability: "available", note: "Uji sebelum pencabutan" });
  const [mandate] = (await platform.listMandates(actor)).filter((m) => m.status === "active");
  await platform.revokeMandate(await officer(), mandate.id, { reason: "Uji: kerja sama berakhir." });
  // Same session, next request: the right is checked again and is gone.
  for (const call of [() => inventory.getStationWorkspace(actor, s2.id), () => inventory.setAvailability(actor, UNIT.Y, { availability: "not_offered" }), () => inventory.publishTariff(actor, UNIT.X, { mode: "fixed", amount: 5_000_000, period: "year" })]) {
    await assert.rejects(call(), (e) => {
      assert.equal(e.code, "forbidden");
      assert.ok(!/FX-|Unit|tarif|Rp|\d{4,}/.test(`${e.message} ${JSON.stringify(e.fieldErrors ?? {})}`), `the refusal carries no detail of the station: ${e.message}`);
      return true;
    });
  }
  assert.equal((await unitOf(UNIT.Y)).availability, "available", "the refused write changed nothing");
});

test("an area split into cells keeps parent, children and dates; shared floor is counted once (AC-017)", async () => {
  const s1 = await station("S1");
  const ws = await inventory.getStationWorkspace(await dealer1(), s1.id);
  const [a, b, c] = ["FX-A", "FX-B", "FX-C"].map((code) => ws.units.find((u) => u.code === code));
  assert.deepEqual([a.sizeM2, b.sizeM2, c.sizeM2], [40, 60, 100]);
  assert.deepEqual(c.cells.map((x) => x.id).sort(), [CELL.A, CELL.B].sort());
  // Units add up to 200 m2, the floor is 100 m2. The physical figure counts each cell once.
  assert.equal(ws.units.reduce((sum, u) => sum + u.sizeM2, 0), 200);
  assert.equal(ws.physicalAreaM2, 100);
  const area = ws.areas.find((x) => x.cells.length === 2);
  assert.deepEqual([area.sizeM2, area.cells.map((x) => x.sizeM2).sort(), /^\d{4}-\d{2}-\d{2}$/.test(area.effectiveFrom)], [100, [40, 60], true]);
  assert.deepEqual(area.cells.map((x) => x.units.length), [2, 2], "each cell names the units that use it");

  // A dealer adds an area with two cells and a unit made of both: its size is derived from the cells.
  const d1 = await dealer1();
  await fieldError(inventory.createArea(d1, s1.id, { label: "Area belakang", cells: [] }), "cells", "validation.cells");
  const made = await inventory.createArea(d1, s1.id, { label: "Area belakang", position: "outside", cells: [{ label: "P", sizeM2: 15 }, { label: "Q", sizeM2: 25 }] });
  await fieldError(inventory.createUnit(d1, s1.id, { spaceCode: "FX-PQ", cellIds: made.cellIds, sizeM2: 99 }), "sizeM2", "validation.size_from_cells");
  const { unitId } = await inventory.createUnit(d1, s1.id, { spaceCode: "FX-PQ", label: "Unit PQ", cellIds: made.cellIds });
  const pq = await unitOf(unitId);
  assert.deepEqual([pq.sizeM2, pq.cells.length, pq.availability, pq.origin, pq.verification], [40, 2, "needs_confirmation", "managed", "unverified"]);
  assert.equal((await inventory.getStationWorkspace(d1, s1.id)).physicalAreaM2, 140);
  // A cell of another station cannot be used, and a code already on the station is refused.
  await fieldError(inventory.createUnit(d1, s1.id, { spaceCode: "FX-BAD", cellIds: [CELL.K] }), "cellIds", "validation.cells_station");
  await rejectsWith(inventory.createUnit(d1, s1.id, { spaceCode: "fx-a", sizeM2: 5 }), "name_taken");
  await fieldError(inventory.updateUnit(d1, unitId, { sizeM2: 55, reason: "Uji: luas mengikuti sel" }), "sizeM2", "validation.size_from_cells");
});

test("allocation is atomic on physical cells: A and C never overlap, B stays free (AST-01)", async () => {
  const from = day(30), to = day(395);
  const base = { from, to, kind: "contract", commitmentKind: "fixture" };
  const c = await inventory.allocate({ ...base, unitIds: [UNIT.C], commitmentRef: "uji-kontrak-C" });
  assert.deepEqual([c.cells, c.replayed], [2, false]);
  // The same commitment sent again returns the first result and writes nothing.
  const again = await inventory.allocate({ ...base, unitIds: [UNIT.C], commitmentRef: "uji-kontrak-C" });
  assert.deepEqual([again.replayed, again.allocationIds.sort()], [true, c.allocationIds.sort()]);
  await rejectsWith(inventory.allocate({ ...base, unitIds: [UNIT.A], commitmentRef: "uji-kontrak-A" }), "allocation_conflict");
  await rejectsWith(inventory.allocate({ ...base, unitIds: [UNIT.B], commitmentRef: "uji-kontrak-B" }), "allocation_conflict");
  // A period that only touches the end is free: [from, to) excludes the last day.
  const next = await inventory.allocate({ ...base, from: to, to: day(500), unitIds: [UNIT.A], commitmentRef: "uji-kontrak-A-berikut" });
  assert.equal(next.cells, 1);
  assert.equal((await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-kontrak-C", reason: "Uji selesai" })).released, 2);
  await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-kontrak-A-berikut", reason: "Uji selesai" });

  // A and C asked for at the same moment: exactly one wins, whichever it is. Nothing is half written.
  for (let round = 0; round < 5; round++) {
    const results = await Promise.allSettled([
      inventory.allocate({ ...base, unitIds: [UNIT.A], commitmentRef: `uji-balap-A-${round}` }),
      inventory.allocate({ ...base, unitIds: [UNIT.C], commitmentRef: `uji-balap-C-${round}` }),
    ]);
    const won = results.filter((r) => r.status === "fulfilled");
    assert.equal(won.length, 1, `round ${round}: one request wins`);
    assert.equal(results.find((r) => r.status === "rejected").reason.code, "allocation_conflict");
    const aWon = results[0].status === "fulfilled";
    assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE active AND cell_id = ANY($1::uuid[])", [[CELL.A, CELL.B]]), aWon ? 1 : 2);
    if (aWon) {
      // A is committed: B is still free, the combined unit C is not.
      const b = await inventory.allocate({ ...base, unitIds: [UNIT.B], commitmentRef: `uji-balap-B-${round}` });
      assert.equal(b.cells, 1);
      await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: `uji-balap-B-${round}`, reason: "Uji selesai" });
    }
    await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: `uji-balap-${aWon ? "A" : "C"}-${round}`, reason: "Uji selesai" });
  }
  // Two units that share a cell cannot be asked for together; a held unit cannot be committed at all.
  await rejectsWith(inventory.allocate({ ...base, unitIds: [UNIT.A, UNIT.C], commitmentRef: "uji-kontrak-A-dan-C" }), "allocation_conflict");
  await rejectsWith(inventory.allocate({ ...base, unitIds: [UNIT.D1], commitmentRef: "uji-kontrak-D1" }), "unit_on_hold");
  // The database refuses a double allocation even when the application check is bypassed.
  await db.query("INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref) VALUES ($1, $2, daterange($3::date, $4::date, '[)'), 'contract', 'fixture', 'uji-langsung-1')", [CELL.A, UNIT.A, from, to]);
  await assert.rejects(db.query("INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref) VALUES ($1, $2, daterange($3::date, $4::date, '[)'), 'contract', 'fixture', 'uji-langsung-2')", [CELL.A, UNIT.C, from, to]), /allocation_cell_id_span_excl|conflicting key/);
  await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-langsung-1", reason: "Uji selesai" });
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE active AND cell_id = ANY($1::uuid[])", [[CELL.A, CELL.B]]), 0);
});

test("occupancy, contract, availability and reservation are four separate facts", async () => {
  const d1 = await dealer1();
  const start = await unitOf(UNIT.B);
  assert.deepEqual([start.occupancy, start.contract, start.availability, start.reservation, start.publicLabel], ["vacant", "none", "available", "none", "available"]);
  // A hold for a negotiation: reservation changes, the other three do not.
  await inventory.allocate({ unitIds: [UNIT.B], from: day(0), to: day(14), kind: "hold", commitmentKind: "fixture", commitmentRef: "uji-hold-B", holdExpiresAt: new Date(Date.now() + 3_600_000).toISOString() });
  const held = await unitOf(UNIT.B);
  assert.deepEqual([held.occupancy, held.contract, held.availability, held.reservation, held.publicLabel], ["vacant", "none", "available", "held", "needs_confirmation"]);
  await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-hold-B", reason: "Uji selesai" });
  // A running contract: contract status changes; availability is still what the dealer said, and "available" is now refused.
  await inventory.allocate({ unitIds: [UNIT.B], from: day(-10), to: day(100), kind: "contract", commitmentKind: "fixture", commitmentRef: "uji-kontrak-B-jalan" });
  const committed = await unitOf(UNIT.B);
  assert.deepEqual([committed.occupancy, committed.contract, committed.availability, committed.publicLabel, committed.contractEnds], ["vacant", "active", "available", "occupied", day(100)]);
  await rejectsWith(inventory.setAvailability(d1, UNIT.B, { availability: "available" }), "unit_committed");
  await fieldError(inventory.setAvailability(d1, UNIT.B, { availability: "upcoming" }), "availableFrom", "validation.available_from");
  await fieldError(inventory.setAvailability(d1, UNIT.B, { availability: "upcoming", availableFrom: day(50) }), "availableFrom", "validation.available_before_contract_end");
  assert.equal((await inventory.setAvailability(d1, UNIT.B, { availability: "upcoming", availableFrom: day(100) })).publicLabel, "upcoming");
  // The combined unit C shares cell B: it is blocked by B's contract although C itself has none.
  const c = await unitOf(UNIT.C);
  assert.deepEqual([c.contract, c.publicLabel], ["active", "occupied"]);
  // Occupancy is an observation. Recording it changes neither contract nor availability.
  await inventory.recordOccupancy(d1, UNIT.B, { state: "occupied", occupantLabel: "Penyewa Simulasi B", note: "Uji: dicek di lokasi" });
  const seen = await unitOf(UNIT.B);
  assert.deepEqual([seen.occupancy, seen.occupantLabel, seen.contract, seen.availability], ["occupied", "Penyewa Simulasi B", "active", "upcoming"]);
  await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-kontrak-B-jalan", reason: "Uji selesai" });
  await inventory.recordOccupancy(d1, UNIT.B, { state: "vacant" });
  await inventory.setAvailability(d1, UNIT.B, { availability: "available" });
  // A unit under reconciliation cannot be offered; taking it off the market is still allowed.
  await rejectsWith(inventory.setAvailability(await officer(), UNIT.D1, { availability: "available" }), "unit_on_hold");
  assert.equal((await inventory.setAvailability(await officer(), UNIT.D1, { availability: "not_offered" })).availability, "not_offered");
});

test("tariff: an inverted range is refused, 'starting from' is labelled and never final (AC-019)", async () => {
  const d1 = await dealer1();
  const before = (await unitOf(UNIT.A)).tariff;
  assert.deepEqual([before.mode, before.amount, before.period, before.annualAmount], ["fixed", 60_000_000, "year", 60_000_000]);
  await fieldError(inventory.publishTariff(d1, UNIT.A, { mode: "range", amount: 66_000_000, upperAmount: 60_000_000, period: "year" }), "upperAmount", "validation.tariff_range");
  // Zero is not an amount; an empty amount is not a fixed tariff.
  await fieldError(inventory.publishTariff(d1, UNIT.A, { mode: "fixed", amount: 0, period: "year" }), "amount", "validation.number");
  await fieldError(inventory.publishTariff(d1, UNIT.A, { mode: "fixed", amount: "", period: "year" }), "amount", "validation.tariff_amount");
  await fieldError(inventory.publishTariff(d1, UNIT.A, { mode: "fixed", amount: 5_000_000, period: "" }), "period", "validation.tariff_period");
  await fieldError(inventory.publishTariff(d1, UNIT.A, { mode: "on_request", amount: 5_000_000, period: "year" }), "amount", "validation.tariff_on_request");
  // Nothing was written by the refused attempts: the earlier tariff is still in force.
  assert.equal((await unitOf(UNIT.A)).tariff.id, before.id);

  const published = await inventory.publishTariff(d1, UNIT.A, { mode: "starting_from", amount: 5_500_000, period: "month", note: "Uji: harga pembuka" });
  assert.equal(published.annualAmount, 66_000_000, "a monthly tariff compares on a yearly basis");
  const now = (await unitOf(UNIT.A)).tariff;
  assert.deepEqual([now.mode, now.amount, now.period, now.annualAmount, now.verification, now.sourceKind, now.valueKind], ["starting_from", 5_500_000, "month", 66_000_000, "verified", "dealer", "reported"]);
  assert.equal(inventory.isFinalTariff(now.mode), false);
  const pub = (await inventory.loadCatalog(db)).lahan.find((l) => l.uuid === UNIT.A);
  assert.deepEqual([pub.tarif.mode, pub.tarif.final, pub.tarif.annualAmount, pub.tarif.verified], ["starting_from", false, 66_000_000, true]);
  // The earlier tariff is closed, not overwritten; both values stay as evidence and the dealer's is the reference (AC-028).
  assert.deepEqual((await db.query("SELECT mode, effective_to IS NULL AS current FROM tariff WHERE unit_id = $1 ORDER BY recorded_at", [UNIT.A])).map((r) => [r.mode, r.current]), [["fixed", false], ["starting_from", true]]);
  const evidence = (await governance.listEvidence(db, "unit", UNIT.A)).filter((e) => e.field === "tariff");
  assert.equal(evidence.length, 2);
  const reference = evidence.filter((e) => e.isReference);
  assert.deepEqual([reference.length, reference[0].sourceKind, reference[0].value.mode, typeof reference[0].referenceReason, /^\d{4}-\d{2}-\d{2}$/.test(reference[0].effectiveDate)], [1, "dealer", "starting_from", "string", true]);
  assert.ok(evidence.some((e) => !e.isReference && e.value.amount === 60_000_000), "the value that was replaced is still shown, with its source");
  // On request carries no number. It is not zero.
  await inventory.publishTariff(d1, UNIT.B, { mode: "on_request", amount: "", period: "" });
  const b = (await unitOf(UNIT.B)).tariff;
  assert.deepEqual([b.mode, b.amount, b.annualAmount, b.period], ["on_request", null, null, null]);
  await inventory.publishTariff(d1, UNIT.B, { mode: "fixed", amount: 5_000_000, period: "month" });
});

test("a size correction on a committed unit waits for review and keeps the old figure (AC-018)", async () => {
  const s1 = await station("S1");
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, s1.id, { spaceCode: "FX-R", label: "Unit R", sizeM2: 30 });
  // Not committed: the correction takes effect at once, with old and new value in the history.
  const direct = await inventory.updateUnit(d1, unitId, { sizeM2: 32, reason: "Uji: hasil ukur ulang" });
  assert.deepEqual([direct.state, direct.changed], ["updated", ["size_m2"]]);
  await inventory.allocate({ unitIds: [unitId], from: day(-5), to: day(200), kind: "contract", commitmentKind: "fixture", commitmentRef: "uji-kontrak-R" });
  const proposed = await inventory.updateUnit(d1, unitId, { sizeM2: 36, label: "Unit R (depan)", reason: "Uji: luas pada kontrak berbeda" });
  assert.deepEqual([proposed.state, proposed.changed], ["review", ["label"]]);
  const pending = await unitOf(unitId);
  assert.deepEqual([pending.sizeM2, pending.label, pending.onHold], [32, "Unit R (depan)", true], "the old size stays until the decision");
  const issue = await governance.getIssue(await officer(), proposed.issueId);
  assert.deepEqual([issue.kind, issue.status, issue.summary.current, issue.summary.proposed, issue.blocks], ["material_change_review", "open", 32, 36, ["allocation"]]);
  const waiting = (await governance.listEvidence(db, "unit", unitId)).filter((e) => e.field === "size_m2" && e.value === 36);
  assert.deepEqual([waiting.length, waiting[0].isReference, waiting[0].sourceKind], [1, false, "dealer"]);
  // The dealer cannot decide its own proposal; the Officer does, with a reason.
  await rejectsWith(governance.resolveIssue(d1, proposed.issueId, { resolution: "corrected", reason: "Uji: dealer memutuskan sendiri" }), "forbidden");
  await rejectsWith(governance.resolveIssue(await officer(), proposed.issueId, { resolution: "retired", reason: "Uji: keputusan tidak berlaku" }), "invalid_input");
  const decided = await governance.resolveIssue(await officer(), proposed.issueId, { resolution: "corrected", reason: "Uji: sesuai berita acara ukur" });
  assert.equal(decided.state, "resolved");
  const after = await unitOf(unitId);
  assert.deepEqual([after.sizeM2, after.onHold, after.cells[0].sizeM2], [36, false, 36]);
  await rejectsWith(governance.resolveIssue(await officer(), proposed.issueId, { resolution: "dismissed", reason: "Uji: sudah ditutup" }), "issue_closed");
  const history = (await governance.listHistory(db, "unit", unitId)).filter((h) => h.field === "size_m2");
  assert.deepEqual(history.map((h) => [h.oldValue, h.newValue, h.kind]).sort(), [[30, 32, "correction"], [32, 36, "correction"]]);
  await inventory.releaseCommitment({ commitmentKind: "fixture", commitmentRef: "uji-kontrak-R", reason: "Uji selesai" });
});

test("an ended contract on a space still occupied opens a check and does not open availability (AC-020)", async () => {
  const before = await unitOf(UNIT.K);
  assert.deepEqual([before.occupancy, before.availability], ["occupied", "not_offered"]);
  const result = await inventory.processExpiries(day(0));
  assert.ok(result.contractsEnded >= 1 && result.verificationTasks >= 1, JSON.stringify(result));
  const k = await unitOf(UNIT.K);
  assert.deepEqual([k.occupancy, k.contract, k.availability, k.availabilityVerified, k.publicLabel, k.onHold], ["occupied", "expired", "needs_confirmation", false, "needs_confirmation", true]);
  const issue = await one("SELECT id, kind, risk, blocks, summary FROM data_issue WHERE kind = 'occupancy_after_expiry' AND object_id = $1 AND status = 'open'", [UNIT.K]);
  assert.deepEqual([issue.risk, issue.blocks, issue.summary.contractEnded], ["high", ["availability", "allocation"], day(-5)]);
  // While the check is open nobody offers or commits the space.
  await rejectsWith(inventory.setAvailability(await officer(), UNIT.K, { availability: "available" }), "unit_on_hold");
  await rejectsWith(inventory.allocate({ unitIds: [UNIT.K], from: day(10), to: day(100), kind: "contract", commitmentKind: "fixture", commitmentRef: "uji-kontrak-K-baru" }), "unit_on_hold");
  // Running the job again creates no second task.
  assert.equal((await inventory.processExpiries(day(0))).verificationTasks, 0);
  // Unit U has a running contract and an announced release date that nobody verified: shown as upcoming, date indicative (AC-016).
  const u = (await inventory.loadCatalog(db)).lahan.find((l) => l.uuid === UNIT.U);
  assert.deepEqual([u.label, u.tersediaMulai, u.ketersediaanTerverifikasi, u.simulasi], ["upcoming", day(60), false, true]);
  // A person checks the space: it is empty. The Officer closes the task, then the space can be offered.
  await inventory.recordOccupancy(await officer(), UNIT.K, { state: "vacant", note: "Uji: lokasi sudah kosong" });
  await governance.resolveIssue(await officer(), issue.id, { resolution: "corrected", reason: "Uji: sudah diperiksa di lokasi" });
  assert.equal((await inventory.setAvailability(await officer(), UNIT.K, { availability: "available" })).publicLabel, "available");
});

test("the expiry check is run by the Officer only, and running it again changes nothing (AST-04)", async () => {
  for (const actor of [await manager(), await dealer1(), await tenant1()]) await rejectsWith(inventory.runExpiryCheck(actor), "forbidden");
  const audits = await n("SELECT count(*) AS n FROM audit_event WHERE action = 'allocation.expire'");
  assert.deepEqual(await inventory.runExpiryCheck(await officer()), { contractsEnded: 0, holdsEnded: 0, verificationTasks: 0 });
  assert.equal(await n("SELECT count(*) AS n FROM audit_event WHERE action = 'allocation.expire'"), audits + 1, "every run is recorded");
});

test("a status change keeps old and new value; a late-recorded correction stays traceable (AC-032)", async () => {
  const d1 = await dealer1();
  const s1 = await station("S1");
  const { unitId } = await inventory.createUnit(d1, s1.id, { spaceCode: "FX-H", sizeM2: 18 });
  await inventory.recordOccupancy(d1, unitId, { state: "vacant", note: "Uji: kosong hari ini" });
  // Found out later: the space was already occupied twenty days ago. Recorded today, effective then.
  await inventory.recordOccupancy(d1, unitId, { state: "occupied", occupantLabel: "Penyewa Lama", observedOn: day(-20), note: "Uji: koreksi surut" });
  await fieldError(inventory.recordOccupancy(d1, unitId, { state: "vacant", observedOn: day(3) }), "observedOn", "validation.date_future");
  // The unit shows the newest observation by date, not the one typed in last.
  assert.equal((await unitOf(unitId)).occupancy, "vacant");
  const history = (await governance.listHistory(db, "unit", unitId)).filter((h) => h.field === "occupancy");
  const late = history.find((h) => h.kind === "correction");
  assert.deepEqual([late.effectiveDate, late.recordedAt.toISOString().slice(0, 10), late.newValue.state, late.reason, late.actorRole], [day(-20), day(0), "occupied", "Uji: koreksi surut", "dealer"]);
  assert.ok(late.effectiveDate < late.recordedAt.toISOString().slice(0, 10), "effective date and recorded date are kept apart");
  assert.equal(history.find((h) => h.kind === "update").oldValue.state, "unknown");
  await inventory.setAvailability(d1, unitId, { availability: "available", effectiveDate: day(-2), note: "Uji: berlaku sejak dua hari lalu" });
  const availability = (await governance.listHistory(db, "unit", unitId)).find((h) => h.field === "availability");
  assert.deepEqual([availability.oldValue.availability, availability.newValue.availability, availability.effectiveDate], ["needs_confirmation", "available", day(-2)]);
  // Verification is a statement by a named account on a date. There is no numeric confidence anywhere.
  await fieldError(inventory.verifyUnit(d1, unitId, { note: "pendek" }), "note", "validation.note");
  await inventory.verifyUnit(d1, unitId, { note: "Uji: ukuran dan posisi dicek di lokasi." });
  const verified = await unitOf(unitId);
  assert.deepEqual([verified.verification, verified.verifiedAt instanceof Date], ["verified", true]);
  // Since M3 the schema holds computed analysis results (Matching Score, the two Portfolio Optimization axes) and one
  // attribute copied from the place source (its own confidence that a place exists, used only as an inclusion filter).
  // Since M4 an opportunity keeps, per unit, a copy of the Matching Score it was promoted with (opportunity_unit.score).
  // None of them rates the quality of catalogue data. Any other such column still fails here.
  const columns = (await db.query("SELECT table_name || '.' || column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND column_name ~ '(confidence|score)' ORDER BY 1")).map((r) => r.c);
  assert.deepEqual(columns, ["assessment.x_score", "assessment.y_score", "match_result.score", "opportunity_unit.score", "poi.confidence"], "no data confidence score exists; analysis results are the only score columns");
});

test("a repeated code is resolved by a person: retire one, keep the space, lift the hold", async () => {
  const s3 = await station("S3");
  const page = await governance.listIssues(await officer(), { kind: "duplicate_code", stationId: s3.id });
  assert.equal(page.total, 1);
  const issue = await governance.getIssue(await officer(), page.items[0].id);
  assert.equal(issue.subjectList.length, 2);
  await rejectsWith(governance.resolveIssue(await manager(), issue.id, { resolution: "kept_separate", reason: "Uji: manager tidak memutuskan" }), "forbidden");
  await rejectsWith(governance.resolveIssue(await officer(), issue.id, { resolution: "corrected", reason: "Uji: kode belum diubah" }), "issue_not_corrected");
  await fieldError(governance.resolveIssue(await officer(), issue.id, { resolution: "retired", reason: "Uji: semua dihapus", retireUnitIds: [UNIT.D1, UNIT.D2] }), "retireUnitIds", "validation.retire_units");
  const result = await governance.resolveIssue(await officer(), issue.id, { resolution: "retired", reason: "Uji: baris kedua salinan baris pertama", retireUnitIds: [UNIT.D2] });
  assert.deepEqual(result, { state: "resolved", retired: 1 });
  const rows = await db.query("SELECT id, lifecycle, reconciliation_hold FROM unit WHERE id = ANY($1::uuid[]) ORDER BY id", [[UNIT.D1, UNIT.D2]]);
  assert.deepEqual(rows.map((r) => [r.lifecycle, r.reconciliation_hold]), [["active", false], ["retired", false]]);
  // Retired, not deleted: the row, its history and the decision stay.
  const closed = await governance.getIssue(await officer(), issue.id);
  assert.deepEqual([closed.status, closed.resolution, closed.resolutionReason, closed.resolvedBy], ["resolved", "retired", "Uji: baris kedua salinan baris pertama", "Officer Uji"]);
  assert.equal((await governance.listHistory(db, "unit", UNIT.D2)).find((h) => h.field === "lifecycle").newValue, "retired");
  assert.ok(!(await inventory.loadCatalog(db)).lahan.some((l) => l.uuid === UNIT.D2), "a retired unit leaves the public catalogue");
  // The quality summary counts issues; it does not compute a score.
  const summary = await governance.getQualitySummary(await officer());
  assert.ok(summary.issues.some((i) => i.kind === "duplicate_code" && i.closed >= 1));
  assert.ok(!JSON.stringify(Object.keys(summary)).match(/score|confidence/i));
  await rejectsWith(governance.getQualitySummary(await dealer1()), "forbidden");
});

test("missing data stays missing: never zero, never a guess", async () => {
  const s2 = await station("S2");
  const x = await unitOf(UNIT.X);
  assert.deepEqual([x.tariff, x.electricityW, x.heightM], [null, null, null]);
  assert.ok(["electricity_w", "height_m", "tariff"].every((f) => x.missing.includes(f)) && !x.missing.includes("size_m2"), `missing lists the absent fields by name: ${x.missing}`);
  const catalog = await inventory.loadCatalog(db);
  const px = catalog.lahan.find((l) => l.uuid === UNIT.X);
  assert.deepEqual([px.harga, px.tarif, px.daya, px.tinggi], [null, null, null, null]);
  const py = catalog.lahan.find((l) => l.uuid === UNIT.Y);
  assert.deepEqual([py.tarif.mode, py.tarif.amount, py.tarif.annualAmount, py.harga], ["on_request", null, null, null]);
  // A station whose units state no amount has no minimum price. It is not "from Rp0".
  assert.equal(catalog.spbu.find((s) => s.uuid === s2.id).hargaMin, null);
  // Zero is refused as an input; an empty field is accepted as "not known".
  await fieldError(inventory.createUnit(await officer(), s2.id, { spaceCode: "FX-0", sizeM2: 0 }), "sizeM2", "validation.number");
  const { unitId } = await inventory.createUnit(await officer(), s2.id, { spaceCode: "FX-N", sizeM2: "", electricityW: "" });
  const blank = await unitOf(unitId);
  assert.deepEqual([blank.sizeM2, blank.electricityW], [null, null]);
  assert.equal((await inventory.getStationWorkspace(await officer(), s2.id)).physicalAreaM2, null, "a total that would hide an unknown is not shown");
});

test("shortlist and comparison: one yearly basis, on request is labelled, a changed tariff is flagged (AC-015)", async () => {
  const t1 = await tenant1();
  const catalog = await inventory.loadCatalog(db);
  const pub = (uuid) => catalog.lahan.find((l) => l.uuid === uuid).id;
  await rejectsWith(inventory.addToShortlist(await dealer1(), pub(UNIT.A)), "forbidden");
  await rejectsWith(inventory.addToShortlist(t1, "tidak-ada-di-katalog"), "not_found");
  for (const u of [UNIT.A, UNIT.B, UNIT.Y, UNIT.X]) assert.equal((await inventory.addToShortlist(t1, pub(u))).added, true);
  assert.equal((await inventory.addToShortlist(t1, pub(UNIT.A))).added, false);
  const list = await inventory.getShortlist(t1);
  assert.deepEqual(list.items.map((i) => i.unit.kode), ["FX-A", "FX-B", "FX-Y", "FX-X"]);
  assert.ok(list.items.every((i) => !i.tariffChanged));
  const rows = await inventory.compareUnits([pub(UNIT.A), pub(UNIT.B), pub(UNIT.Y), pub(UNIT.X)]);
  // A: 5.5 million a month "starting from"; B: 5 million a month; Y: on request; X: no tariff on record.
  assert.deepEqual(rows.map((r) => [r.unit.kode, r.tariffState, r.annual]), [["FX-A", "amount", 66_000_000], ["FX-B", "amount", 60_000_000], ["FX-Y", "on_request", null], ["FX-X", "unknown", null]]);
  assert.deepEqual(rows.map((r) => r.annualPerM2), [1_650_000, 1_000_000, null, null]);
  await fieldError(inventory.compareUnits([]), "_", "validation.compare_count");
  // The dealer publishes a new tariff for A: the tenant's saved item is flagged, not removed.
  await inventory.publishTariff(await dealer1(), UNIT.A, { mode: "fixed", amount: 60_000_000, period: "year" });
  const changed = await inventory.getShortlist(t1);
  assert.deepEqual(changed.items.map((i) => [i.unit.kode, i.tariffChanged]), [["FX-A", true], ["FX-B", false], ["FX-Y", false], ["FX-X", false]]);
  await inventory.acknowledgeTariff(t1, pub(UNIT.A));
  assert.ok((await inventory.getShortlist(t1)).items.every((i) => !i.tariffChanged));
  // Another tenant's shortlist is its own.
  assert.equal((await inventory.getShortlist(await actorOf("tenant02@brightspace.test"))).items.length, 0);
  await inventory.removeFromShortlist(t1, pub(UNIT.X));
  assert.equal((await inventory.getShortlist(t1)).items.length, 3);
});

test("the public catalogue shows only what a visitor may see, and follows every change", async () => {
  const before = await inventory.catalogVersion(db);
  const catalog = await inventory.catalog();
  const s1 = await station("S1");
  const pub = catalog.spbu.find((s) => s.uuid === s1.id);
  assert.deepEqual([pub.simulasi, pub.nomor], [true, "9900001"]);
  const units = catalog.lahanPerSpbu.get(pub.id);
  assert.ok(units.length >= 3 && units.every((u) => u.simulasi), "every unit of a simulated station is labelled as simulation, whoever entered it");
  assert.ok(units.filter((u) => u.asal === "fixture").every((u) => u.sumber === "Data simulasi"));
  // No account, organisation, evidence, issue or source row leaves through the projection.
  const keys = new Set(units.flatMap((u) => Object.keys(u)));
  for (const forbidden of ["createdBy", "recordedBy", "provenance", "issue", "raw", "organizationId", "evidence"]) assert.ok(!keys.has(forbidden), forbidden);
  // A unit taken off the market disappears from the catalogue; the version moves, so readers reload.
  const d1 = await dealer1();
  const target = units.find((u) => u.kode === "FX-PQ");
  await inventory.setAvailability(d1, target.uuid, { availability: "not_offered" });
  assert.ok(await inventory.catalogVersion(db) > before);
  await new Promise((r) => setTimeout(r, 1100));
  const next = await inventory.catalog();
  assert.ok(!next.lahanById.has(target.id));
  assert.equal(next.spbuById.get(pub.id).jumlahLahan, pub.jumlahLahan - 1);
});
