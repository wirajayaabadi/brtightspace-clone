// Release 2 • The five flows from lead to monitoring, end to end through the use cases (M6.7):
//   F01 NFR Strategic Partnership, F02 Tenant Expansion, F03 Dealer Commercialization,
//   F04 Contract Renewal, F05 Competitive Commercial Offering.
// Each flow starts from a lead and ends in what the reports read. The closing tests check the state
// across modules: the allocation ledger, the audit trail of every case (NFR-05) and the four value
// classes. The database also holds the rows of the earlier files, so counts are compared with a
// reading taken before the flows.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as monitoring from "../../src/modules/monitoring/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { closePool, db, rejectsWith, station } from "./helpers.mjs";
import { approveAll, approvedContract, briefFor, caseOf, dealer1, dealer2, makeUnit, manager, n, officer, one, sign, smallMarketGroup, statusOf, tenant1, terms, verifiedTenant } from "./m5-helpers.mjs";
import { contractFromLead, P, shift, TODAY, year } from "./m6-helpers.mjs";

after(closePool);
const S = { unit: {}, c: {}, open: {}, opp: {} };
const FEE = 6_000_000;
const report = async () => ({ portfolio: await monitoring.portfolioReport(await officer()), pipeline: await monitoring.pipelineReport(await officer(), { start: TODAY, end: TODAY }), economics: await monitoring.economicSummary(await officer()) });
// Test only: the deadline of a round is reached now. Every use case compares it with the clock of the database server.
const reachDeadline = (id) => db.query("UPDATE bid_round SET opens_at = now() - interval '1 hour', deadline = clock_timestamp() WHERE id = $1", [id]);

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["f01", "f02", "f03", "f04", "f05"]) S.unit[key] = await makeUnit(S.s1.id, `R2-${key.toUpperCase()}`, 48_000_000);
  S.t1 = await tenant1();
  S.B = await verifiedTenant("PT Uji Rilis Dua Beta (simulasi)");
  S.tB = S.B.actor;
  const units = Object.values(S.unit);
  S.brief = (await briefFor(S.t1, BRAND.uji, "Kios Rilis Dua Uji", units)).briefId;
  S.briefB = (await briefFor(S.tB, S.B.brandId, "Gerai Rilis Dua Beta", units)).briefId;
  // Monitoring needs the first record of the pipeline; the reading before the flows may not exist on an empty database.
  S.before = { pipeline: await monitoring.whenAvailable(monitoring.pipelineReport(await officer(), { start: TODAY, end: TODAY })), economics: await monitoring.economicSummary(await officer()), outlets: (await monitoring.listOutlets(await officer())).length, audit: await n("SELECT count(*) AS n FROM audit_event") };
});

test("F01 NFR Strategic Partnership: outbound lead, proposal, agreed offer, hold, contract, opening, one fee from two sources, assisted", async () => {
  const [o, m, d1] = [await officer(), await manager(), await dealer1()];
  const c = await contractFromLead(S.t1, S.brief, S.unit.f01, "nfr_outbound");
  S.c.f01 = c;
  assert.deepEqual([await statusOf(c.opportunityId), (await one("SELECT status, allocation_state FROM contract WHERE id = $1", [c.id])).status], ["won", "active"]);
  // Signed and active is not open: no outlet is operating for this contract yet (BR-085).
  assert.equal(await monitoring.outletOfContract(o, c.id), null);
  const opened = await monitoring.recordOpening(S.t1, c.id, { opened: TODAY, note: "F01: gerai dibuka." });
  S.open.f01 = opened;
  assert.equal((await monitoring.recordObservation(o, opened.outletId, { observed: TODAY, status: "operating", note: "F01: ramai, tanpa data omzet." })).outletStatus, "operating");
  // Pertamina's fee has a recorded basis, and is reported by Pertamina Retail and by PPN: one receipt.
  await monitoring.recordEntitlement(m, c.id, { kind: "management_fee", basis: "fixed_per_year", amount: FEE, beneficiary: "pertamina_retail", evidence: "F01: lampiran perjanjian sintetis." });
  const first = await monitoring.recordEconomicEvent(o, c.id, { kind: "management_fee", amount: FEE, source: "pertamina_retail", reference: "R2-F01-PR", booked: TODAY });
  const second = await monitoring.recordEconomicEvent(o, c.id, { kind: "management_fee", amount: FEE, source: "ppn", reference: "R2-F01-PPN", booked: TODAY });
  assert.deepEqual([first.outcome, second.outcome, second.event, second.state], ["created", "attached", first.event, "confirmed"]);
  // The rent goes to the holder of the space and is never Pertamina's income.
  await monitoring.recordEconomicEvent(o, c.id, { kind: "rent", amount: 15_000_000, source: "dealer", reference: "R2-F01-SEWA", booked: TODAY });
  const eco = await monitoring.contractEconomics(o, c.id);
  assert.deepEqual([eco.realized.pertamina, eco.realized.mandateHolder, eco.realized.held.events], [FEE, 15_000_000, 0]);
  const a = await monitoring.getAttribution(o, opened.openingId);
  assert.deepEqual([a.evidence.leadSource, a.evidence.proposalAccepted, a.suggested], ["nfr_outbound", true, "assisted"]);
  assert.equal((await monitoring.decideAttribution(o, opened.openingId, { channel: "assisted", reason: "F01: lead NFR, proposal platform diterima tenant." })).state, "assisted");
});

test("F02 Tenant Expansion: the tenant registers its own interest, the dealer confirms, the outlet opens, generated", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const { id } = await pipeline.promote(S.t1, { brief: S.brief, units: [S.unit.f02], ...P, owner: S.t1.accountId, action: "F02: tenant ingin membuka gerai di lokasi ini" });
  assert.equal((await one("SELECT lead_source, created_role FROM opportunity WHERE id = $1", [id])).lead_source, "tenant_interest");
  // Interest holds nothing and is not a transaction: nothing on the ledger until both sides agreed and the tenant asked for the hold.
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.unit.f02]), 0);
  await pipeline.decideUnit(d1, id, S.unit.f02, { decision: "confirm" });
  const proposal = await pipeline.createProposal(o, { opportunities: [id], recipient: S.t1.organizationId });
  await pipeline.sendProposal(o, proposal.id);
  await pipeline.respondProposal(S.t1, proposal.id, { opportunity: id, decision: "accept" });
  const offer = await pipeline.openOffer(d1, id, terms({ [S.unit.f02]: 54_000_000 }));
  assert.equal((await pipeline.decideOfferVersion(S.t1, offer.versionId, { decision: "approve" })).opportunityState, "selected");
  await pipeline.createReservation(S.t1, id);
  const c = await approvedContract(S.t1, id);
  assert.equal((await sign(c.id, c.documentId, TODAY)).allocation, "secured");
  await pipeline.activateContract(o, c.id);
  S.c.f02 = { ...c, opportunityId: id };
  const opened = await monitoring.recordOpening(S.t1, c.id, { opened: TODAY });
  S.open.f02 = opened;
  // The tenant may record its own turnover; it stays its own and the dealer never reads it.
  await monitoring.recordObservation(S.t1, opened.outletId, { observed: TODAY, status: "operating", turnover: 80_000_000, turnoverPeriod: "month", shareTurnover: false });
  const seenByDealer = await monitoring.getOutlet(d1, opened.outletId);
  assert.equal(JSON.stringify(seenByDealer).includes("80000000"), false);
  const a = await monitoring.getAttribution(o, opened.openingId);
  assert.deepEqual([a.evidence.leadSource, a.suggested], ["tenant_interest", "generated"]);
  await monitoring.decideAttribution(o, opened.openingId, { channel: "generated", reason: "F02: minat dicatat tenant sendiri lewat platform." });
  const history = await monitoring.expansionHistory(S.t1);
  assert.ok(history.entries.some((e) => e.kind === "outlet_opened" && e.contractNumber === c.number));
});

test("F03 Dealer Commercialization: the dealer prepares the space, NFR verifies it, a referral becomes a contract, organic", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  // The dealer made the unit, published the tariff and set it available (makeUnit). A person with authority verifies it.
  const start = (await monitoring.portfolioReport(o)).occupancy;
  await inventory.verifyUnit(o, S.unit.f03, { note: "F03: dicek di lokasi, sesuai denah." });
  await inventory.recordOccupancy(d1, S.unit.f03, { state: "vacant" });
  const verified = (await monitoring.portfolioReport(o)).occupancy;
  assert.deepEqual([verified.eligible - start.eligible, verified.vacant - start.vacant, verified.excluded.unverified - start.excluded.unverified], [1, 1, -1]);
  // A dealer manages its own stations only.
  await rejectsWith(inventory.recordOccupancy(await dealer2(), S.unit.f03, { state: "occupied", occupantLabel: "Bukan mandat saya" }), "forbidden");
  // The tenant answers nothing on the platform: the case moves by NFR's record.
  const c = await contractFromLead(S.t1, S.brief, S.unit.f03, "dealer_referral", { accepted: false, rent: 50_000_000 });
  S.c.f03 = c;
  const opened = await monitoring.recordOpening(d1, c.id, { opened: TODAY, note: "F03: dicatat pemegang mandat." });
  S.open.f03 = opened;
  await inventory.recordOccupancy(d1, S.unit.f03, { state: "occupied", occupantLabel: "Kios Rilis Dua Uji" });
  const after = (await monitoring.portfolioReport(o)).occupancy;
  assert.deepEqual([after.occupied - verified.occupied, after.eligible - verified.eligible], [1, 0]);
  const a = await monitoring.getAttribution(o, opened.openingId);
  assert.deepEqual([a.evidence.leadSource, a.evidence.proposalAccepted, a.suggested], ["dealer_referral", false, "organic"]);
  await monitoring.decideAttribution(o, opened.openingId, { channel: "organic", reason: "F03: rujukan dealer; tenant tidak menjawab di platform." });
  // The dealer reads the rent its spaces are contracted to earn, and nothing about Pertamina's fee.
  const mine = await monitoring.partyEconomics(d1);
  assert.ok(mine.contractedRentPerYear >= 50_000_000 && mine.contracts >= 1);
  await rejectsWith(monitoring.contractEconomics(d1, c.id), "forbidden");
});

test("F04 Contract Renewal: reminder, intent of both sides, a renewal contract of its own, no overlap, retained", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  // A contract that ends in a hundred days: inside the reminder thresholds and the renewal window.
  const c = await contractFromLead(S.t1, S.brief, S.unit.f04, "nfr_outbound", { period: { start: year(0), end: shift(100) }, rent: 60_000_000 });
  S.c.f04 = c;
  const opened = await monitoring.recordOpening(S.t1, c.id, { opened: TODAY });
  S.open.f04 = opened;
  await monitoring.decideAttribution(o, opened.openingId, { channel: "assisted", reason: "F04: lead NFR, proposal platform diterima tenant." });
  const watch = async () => (await monitoring.listContractWatch(o, { contract: c.id })).items[0];
  assert.ok((await monitoring.runMonitoringClock()).reminders >= 1);
  assert.deepEqual([(await watch()).renewal, (await watch()).daysLeft, (await watch()).remindersSent], ["pending", 100, [180]]);
  // Stating an intent holds nothing.
  await monitoring.stateRenewalIntent(S.t1, c.id, { intent: "renew" });
  await monitoring.stateRenewalIntent(d1, c.id, { intent: "renew" });
  assert.equal(await n("SELECT count(*) AS n FROM contract WHERE predecessor_id = $1", [c.id]), 0);
  // The renewal has its own terms and starts on the first free day of the old period.
  const renewal = await pipeline.renewContract(o, c.id, { end: shift(100 + 365), units: [{ unit: S.unit.f04, annualRent: 66_000_000 }] });
  assert.equal((await watch()).renewal, "in_progress");
  await pipeline.submitContract(o, renewal.id);
  await approveAll(S.t1, renewal.id, renewal.documentId);
  assert.equal((await sign(renewal.id, renewal.documentId, TODAY)).allocation, "secured");
  S.c.f04renewal = renewal;
  const now = await watch();
  assert.deepEqual([now.renewal, now.successor.status], ["renewed", "signed"]);
  const rows = await db.query("SELECT annual_rent, period_from::text AS start, period_to::text AS \"end\" FROM contract WHERE id = ANY($1::uuid[]) ORDER BY period_from", [[c.id, renewal.id]]);
  assert.deepEqual(rows.map((r) => Number(r.annual_rent)), [60_000_000, 66_000_000]);
  assert.equal(rows[0].end, rows[1].start);
  // The renewal continues the same outlet and is counted as retained, never as a new outlet.
  assert.equal((await monitoring.outletOfContract(o, renewal.id)).id, opened.outletId);
  assert.equal(monitoring.retentionOf([now]).renewed, 1);
});

test("F05 Competitive Commercial Offering: sealed bids, the mandate holder selects, the winner holds the space, the other holds nothing", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const PERIOD = P;
  S.opp.t1 = await caseOf(S.t1, S.brief, [S.unit.f05], PERIOD, "confirmed");
  S.opp.tB = await caseOf(S.tB, S.briefB, [S.unit.f05], PERIOD, "confirmed");
  const { id } = await pipeline.createRound(d1, { station: S.s1.id, units: [S.unit.f05], ...PERIOD, title: "Putaran uji rilis dua", paymentSchedule: "annual_upfront", selectionCriteria: "Sewa per tahun tertinggi di antara bid yang sah. Penyelenggara dapat menutup tanpa pemenang.", deadline: new Date(Date.now() + 48 * 3_600_000).toISOString() });
  for (const opportunity of [S.opp.t1, S.opp.tB]) await pipeline.inviteToRound(d1, id, { opportunity });
  await pipeline.openRound(d1, id);
  await pipeline.submitBid(S.t1, id, { units: [{ unit: S.unit.f05, annualRent: 60_000_000 }] });
  const best = await pipeline.submitBid(S.tB, id, { units: [{ unit: S.unit.f05, annualRent: 72_000_000 }] });
  // Before the deadline a participant reads its own bid only.
  assert.equal(JSON.stringify(await pipeline.getRound(S.t1, id)).includes("72000000"), false);
  await reachDeadline(id);
  await rejectsWith(pipeline.submitBid(S.t1, id, { units: [{ unit: S.unit.f05, annualRent: 99_000_000 }] }), "bid_late");
  assert.deepEqual([(await pipeline.evaluateRound(o, id)).recommendedVersionId], [best.versionId]);
  // A recommendation selects nobody: the mandate holder does, with a reason.
  await rejectsWith(pipeline.awardRound(o, id, { version: best.versionId, reason: "Officer tidak memilih pemenang." }), "forbidden");
  await pipeline.awardRound(d1, id, { version: best.versionId, reason: "Sewa tertinggi di antara dua bid yang sah." });
  assert.equal((await pipeline.acceptAward(S.tB, id)).opportunityState, "selected");
  await pipeline.createReservation(S.tB, S.opp.tB);
  // The participant that was not selected cannot hold the same space.
  await assert.rejects(pipeline.createReservation(S.t1, S.opp.t1));
  const c = await approvedContract(S.tB, S.opp.tB);
  assert.equal((await sign(c.id, c.documentId, TODAY)).allocation, "secured");
  await pipeline.activateContract(o, c.id);
  S.c.f05 = { ...c, opportunityId: S.opp.tB };
  const opened = await monitoring.recordOpening(S.tB, c.id, { opened: TODAY });
  S.open.f05 = opened;
  const a = await monitoring.getAttribution(o, opened.openingId);
  assert.ok(a.supported.includes("unknown"));
  await monitoring.decideAttribution(o, opened.openingId, { channel: a.suggested, reason: "F05: diklasifikasi sesuai bukti lead dan penetapan putaran." });
  assert.equal(Number((await one("SELECT annual_rent FROM contract WHERE id = $1", [c.id])).annual_rent), 72_000_000);
});

test("end state across modules: one allocation per space and period, five operating outlets, a cohort that adds up, four value classes kept apart", async () => {
  const o = await officer();
  // The ledger: no two active allocations on the same cell with overlapping periods, in the whole database.
  assert.equal(await n(`SELECT count(*) AS n FROM allocation a JOIN allocation b ON a.cell_id = b.cell_id AND a.id < b.id AND a.active AND b.active AND a.span && b.span`), 0);
  // Five outlets were opened by the five flows; the renewal added none.
  const outlets = await monitoring.listOutlets(o);
  assert.equal(outlets.length - S.before.outlets, 5);
  const mine = outlets.filter((x) => Object.values(S.open).some((op) => op.outletId === x.id));
  assert.deepEqual(mine.map((x) => x.status), Array(5).fill("operating"));
  // The cohort of today: every case of the flows was created, the six with a signed contract are won, five opened.
  const now = await report();
  const was = S.before.pipeline ?? { created: 0, proposed: 0, won: 0, opened: 0, unknown: 0 };
  assert.deepEqual([now.pipeline.created - was.created, now.pipeline.won - was.won, now.pipeline.opened - was.opened, now.pipeline.unknown - was.unknown], [6, 5, 5, 0]);
  assert.ok(now.pipeline.won <= now.pipeline.created && now.pipeline.opened <= now.pipeline.won);
  // Money: Pertamina's realized total grew by the one fee of F01, once; the rent went to the holder.
  assert.deepEqual([now.economics.realized.pertamina - S.before.economics.realized.pertamina, now.economics.realized.mandateHolder - S.before.economics.realized.mandateHolder, now.economics.realized.held.events - S.before.economics.realized.held.events], [FEE, 15_000_000, 0]);
  // Contracted rent is not realized income and is reported on its own line.
  // In force today: the four first contracts and the contract of F04 that still runs. The renewal starts later and is not counted yet.
  assert.equal(now.economics.contracted.rentPerYear - S.before.economics.contracted.rentPerYear, 60_000_000 + 54_000_000 + 50_000_000 + 60_000_000 + 72_000_000);
  assert.equal(now.economics.contracted.contracts - S.before.economics.contracted.contracts, 5);
  assert.notEqual(now.economics.contracted.mandateHolderPerYear, now.economics.realized.mandateHolder);
  // The role dashboards read the same facts.
  for (const actor of [o, await manager(), await dealer1(), S.t1, S.tB]) assert.ok((await monitoring.roleDashboard(actor)).sections.length > 0);
});

test("NFR-05: every critical decision of the five cases is on the audit trail with actor, object, time and outcome, without private input", async () => {
  const cases = Object.values(S.c);
  const SYSTEM_WRITTEN = ["contract.reminder"];
  for (const c of cases) {
    const trail = await db.query("SELECT action, actor_account, actor_role, object_type, object_id, outcome, recorded_at FROM audit_event WHERE object_id = $1 AND outcome = 'success' ORDER BY recorded_at", [c.id]);
    const actions = trail.map((t) => t.action);
    assert.ok(actions.some((x) => x.startsWith("contract.")), `contract ${c.id}: ${actions.join(", ")}`);
    // What a person decided names the person. What the daily check wrote by itself (a reminder) names no one, and is no decision.
    for (const t of trail) {
      if (SYSTEM_WRITTEN.includes(t.action)) assert.equal(t.actor_account, null, `${t.action} is written by the system`);
      else assert.ok(t.actor_account && t.actor_role && t.object_type && t.recorded_at, `complete audit row: ${t.action}`);
    }
  }
  // The steps before the contract: promotion, the dealer's confirmation, the offer decision, the hold.
  for (const key of ["f01", "f02", "f03", "f04", "f05"]) {
    const actions = (await db.query("SELECT DISTINCT action FROM audit_event WHERE object_id = $1 AND outcome = 'success'", [S.c[key].opportunityId])).map((r) => r.action);
    assert.ok(actions.length >= 2, `opportunity of ${key}: ${actions.join(", ")}`);
  }
  // Openings, receipts and classifications name who recorded them.
  for (const action of ["contract.outlet_opening", "outlet.observation", "economic.entitlement", "economic.event", "attribution.decide", "renewal.intent", "contract.renew", "contract.sign", "contract.activate"]) assert.ok(await n("SELECT count(*) AS n FROM audit_event WHERE action = $1 AND outcome = 'success' AND actor_account IS NOT NULL", [action]) >= 1, action);
  // No rent, fee or turnover in the metadata written by the flows (identifiers aside).
  const UUIDS = "'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'";
  assert.equal(await n(`SELECT count(*) AS n FROM (SELECT metadata FROM audit_event ORDER BY recorded_at DESC LIMIT $1) x WHERE regexp_replace(metadata::text, ${UUIDS}, '', 'g') ~ '(80000000|72000000|66000000|54000000|15000000|6000000)'`, [(await n("SELECT count(*) AS n FROM audit_event")) - S.before.audit]), 0);
});
