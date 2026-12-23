// NEG-01 (M5-1): direct negotiation. First offer, validity, counter offer and revision as new versions,
// approval and refusal per version, withdrawal, comparison, version and approval history, and the
// rule that an approval never moves to another version (AC-076, BR-076).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { auditCount, closePool, db, platform, rejectsWith, station } from "./helpers.mjs";
import { admin, briefFor, caseOf, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, notified, officer, one, smallMarketGroup, statusOf, tenant1, tenant2, terms } from "./m5-helpers.mjs";

after(closePool);
const PERIOD = { start: "2027-05-01", end: "2030-05-01" };
const S = { unit: {}, opp: {} };
const nego = (actor, id) => pipeline.getNegotiation(actor, id);
const versionState = async (id) => (await one("SELECT state FROM offer_version WHERE id = $1", [id])).state;
const offerState = async (id) => (await one("SELECT status FROM offer WHERE id = $1", [id])).status;

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const [key, rent] of [["a", 30_000_000], ["b", 24_000_000], ["c", 26_000_000], ["early", 30_000_000], ["rej", 30_000_000], ["exp", 30_000_000], ["wd", 30_000_000], ["closed", 30_000_000], ["mandate", 30_000_000]]) S.unit[key] = await makeUnit(S.s1.id, `NG-${key.toUpperCase()}`, rent);
  const t1 = await tenant1();
  S.brief = (await briefFor(t1, BRAND.uji, "Kios Negosiasi Uji", Object.values(S.unit))).briefId;
  S.opp.a = await caseOf(t1, S.brief, [S.unit.a], PERIOD);
  S.opp.two = await caseOf(t1, S.brief, [S.unit.b, S.unit.c], PERIOD);
  S.opp.early = await caseOf(t1, S.brief, [S.unit.early], PERIOD, "confirmed");
  for (const key of ["rej", "exp", "wd", "closed", "mandate"]) S.opp[key] = await caseOf(t1, S.brief, [S.unit[key]], PERIOD);
});

test("a first offer needs a case in Negotiating, the exact units, a validity within the limit, and a party to write it", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const good = terms({ [S.unit.a]: 60_000_000 }, { validDays: 10, conditions: "Sewa per tahun, dibayar di muka." });
  // Qualified with a confirmed unit is not yet a negotiation: the tenant has not accepted to discuss anything.
  await failsWith(pipeline.openOffer(o, S.opp.early, terms({ [S.unit.early]: 60_000_000 })), "opportunity_state", "qualified");
  for (const outsider of [await admin(), await tenant2(), await dealer2()]) await rejectsWith(pipeline.openOffer(outsider, S.opp.a, good), "not_found");
  await fieldError(pipeline.openOffer(o, S.opp.a, terms({ [S.unit.b]: 60_000_000 })), "units", "validation.unit_unknown");
  await fieldError(pipeline.openOffer(o, S.opp.a, terms({ [S.unit.a]: 60_000_000, [S.unit.b]: 1 })), "units", "validation.unit_unknown");
  await fieldError(pipeline.openOffer(o, S.opp.a, { ...good, validDays: 120 }), "validDays", "validation.offer_validity");
  await fieldError(pipeline.openOffer(o, S.opp.a, { ...good, start: "2030-01-01", end: "2029-01-01" }), "end", "validation.period_order");
  await rejectsWith(pipeline.openOffer(o, S.opp.a, { ...good, paymentSchedule: "sesuka hati" }), "invalid_input");
  assert.equal(await n("SELECT count(*) AS n FROM offer WHERE opportunity_id = $1", [S.opp.a]), 0);

  const before = await notified(t1.accountId, "notification.offer_made");
  const made = await pipeline.openOffer(o, S.opp.a, good);
  S.offerA = made.id;
  S.v1 = made.versionId;
  assert.equal(made.versionNo, 1);
  assert.equal(await notified(t1.accountId, "notification.offer_made"), before + 1);
  assert.equal(await notified(d1.accountId, "notification.offer_made") > 0, true);
  // NFR wrote it as facilitator: nobody has approved anything.
  assert.equal(await n("SELECT count(*) AS n FROM offer_approval WHERE version_id = $1", [S.v1]), 0);
  // One live negotiation per case.
  await failsWith(pipeline.openOffer(t1, S.opp.a, good), "offer_state", "offer_exists");

  const forTenant = await nego(t1, S.opp.a), forOfficer = await nego(o, S.opp.a), forDealer = await nego(d1, S.opp.a);
  const v = forTenant.offers[0].versions[0];
  assert.equal(v.annualRent, 60_000_000);
  assert.equal(v.kind, "initial");
  assert.equal(v.authorSide, "nfr");
  assert.deepEqual(v.missing, { tenant: true, stations: [S.s1.number] });
  assert.equal(v.periodRent, pipeline.rentOverPeriod(60_000_000, PERIOD.start, PERIOD.end));
  assert.deepEqual([forTenant.side, forOfficer.side, forDealer.side], ["tenant", "nfr", "dealer"]);
  assert.deepEqual(forTenant.can, { open: false, revise: true, decide: true, withdraw: false });
  assert.deepEqual(forDealer.can, { open: false, revise: true, decide: true, withdraw: false });
  // The Officer may write and take back its own version, and may never decide.
  assert.deepEqual(forOfficer.can, { open: false, revise: true, decide: false, withdraw: true });
  assert.equal(forOfficer.parameters.label, "demo");
  for (const outsider of [await admin(), await tenant2(), await dealer2()]) await rejectsWith(nego(outsider, S.opp.a), "not_found");
});

test("AC-076, BR-076: a counter offer replaces the version under consideration, and accepting the earlier version is refused", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  // NFR never approves: the rent is agreed between the tenant and the mandate holder.
  await rejectsWith(pipeline.decideOfferVersion(o, S.v1, { decision: "approve" }), "forbidden");
  await rejectsWith(pipeline.decideOfferVersion(await manager(), S.v1, { decision: "approve" }), "forbidden");
  await rejectsWith(pipeline.decideOfferVersion(await admin(), S.v1, { decision: "approve" }), "not_found");
  await rejectsWith(pipeline.decideOfferVersion(await tenant2(), S.v1, { decision: "approve" }), "not_found");
  assert.equal(await auditCount("offer.decide", "denied") >= 2, true);

  // The dealer approves version 1. One approval is not an agreement.
  const first = await pipeline.decideOfferVersion(d1, S.v1, { decision: "approve" });
  assert.deepEqual(first, { offerState: "open", versionState: "current", agreed: false, opportunityState: "negotiating" });
  // Saying it twice changes nothing.
  await pipeline.decideOfferVersion(d1, S.v1, { decision: "approve" });
  assert.equal(await n("SELECT count(*) AS n FROM offer_approval WHERE version_id = $1", [S.v1]), 1);

  // The tenant answers with a counter offer: version 2 is now the one under consideration.
  const counter = await pipeline.reviseOffer(t1, S.offerA, { ...terms({ [S.unit.a]: 54_000_000 }, { deposit: 5_000_000, note: "Mohon penyesuaian sewa tahun pertama." }), basedOn: S.v1 });
  S.v2 = counter.versionId;
  assert.deepEqual([counter.versionNo, counter.kind], [2, "counter"]);
  assert.equal(await versionState(S.v1), "superseded");
  assert.equal(await versionState(S.v2), "current");

  // Accepting the first version is refused, for everybody, and writing on top of it too.
  await rejectsWith(pipeline.decideOfferVersion(t1, S.v1, { decision: "approve" }), "offer_version_stale");
  await rejectsWith(pipeline.decideOfferVersion(d1, S.v1, { decision: "reject", reason: "Versi lama" }), "offer_version_stale");
  await rejectsWith(pipeline.reviseOffer(d1, S.offerA, { ...terms({ [S.unit.a]: 58_000_000 }), basedOn: S.v1 }), "offer_version_stale");
  await rejectsWith(pipeline.withdrawOffer(o, S.offerA, { basedOn: S.v1, reason: "Menarik versi lama" }), "offer_version_stale");
  assert.equal(await statusOf(S.opp.a), "negotiating");
  // The database refuses it as well, whatever the application does.
  await assert.rejects(db.query("INSERT INTO offer_approval (version_id, side, actor_account, decision, basis) VALUES ($1, 'tenant', $2, 'approve', 'explicit')", [S.v1, t1.accountId]), (e) => e.code === "23514" && e.constraint === "offer_approval_version_in_force");

  // The dealer's approval of version 1 did not move to version 2: only the tenant, as its author, stands behind it.
  const view = (await nego(d1, S.opp.a)).offers[0];
  assert.deepEqual(view.versions.map((v) => [v.versionNo, v.state, v.kind]), [[2, "current", "counter"], [1, "superseded", "initial"]]);
  assert.deepEqual(view.versions[0].missing, { tenant: false, stations: [S.s1.number] });
  assert.deepEqual(view.versions[0].approvals.map((a) => [a.side, a.basis, a.decision]), [["tenant", "author", "approve"]]);
  // Version 1 carried a text of conditions, version 2 carries none: that is a change as well.
  assert.deepEqual(view.versions[0].changes.sort(), ["annualRent", "conditions", "deposit", "unitRents", "validUntil"].sort());
  assert.equal(view.versions[0].rentDelta, -6_000_000);
  // The approval history of the replaced version is kept.
  assert.deepEqual(view.versions[1].approvals.map((a) => [a.side, a.stationNumber, a.basis]), [["dealer", S.s1.number, "explicit"]]);

  // The mandate holder approves version 2: both parties now stand behind the same version.
  const done = await pipeline.decideOfferVersion(d1, S.v2, { decision: "approve" });
  assert.deepEqual(done, { offerState: "agreed", versionState: "agreed", agreed: true, opportunityState: "selected" });
  assert.equal(await statusOf(S.opp.a), "selected");
  assert.equal((await one("SELECT agreed_version_id FROM opportunity WHERE id = $1", [S.opp.a])).agreed_version_id, S.v2);
  const approval = await one("SELECT mandate_id, station_id FROM offer_approval WHERE version_id = $1 AND side = 'dealer'", [S.v2]);
  assert.ok(approval.mandate_id, "the approval names the mandate it was given under");
  assert.equal(approval.station_id, S.s1.id);
  // Selected is not a hold: nothing is allocated yet.
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = $1 AND active", [S.unit.a]), 0);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'offer_agreed' AND to_state = 'selected'", [S.opp.a]), 1);

  // Nothing more is decided on an agreed offer, and no second negotiation is opened beside it.
  await failsWith(pipeline.decideOfferVersion(t1, S.v2, { decision: "reject", reason: "Berubah pikiran" }), "offer_state", "offer_closed");
  await rejectsWith(pipeline.reviseOffer(t1, S.offerA, { ...terms({ [S.unit.a]: 50_000_000 }), basedOn: S.v2 }), "offer_state");
  await failsWith(pipeline.openOffer(t1, S.opp.a, terms({ [S.unit.a]: 50_000_000 })), "opportunity_state", "selected");
  // The manual transition still cannot set what the agreement set.
  await failsWith(pipeline.transitionOpportunity(o, S.opp.a, { target: "reserved", reason: "Mencoba menahan tanpa reservasi" }), "transition_invalid", "needs_reservation");
});

test("a multi-unit offer prices every unit, and its total is the sum of the lines", async () => {
  const t1 = await tenant1(), d1 = await dealer1();
  await fieldError(pipeline.openOffer(d1, S.opp.two, terms({ [S.unit.b]: 40_000_000 })), "units", "validation.unit_unknown");
  const made = await pipeline.openOffer(d1, S.opp.two, terms({ [S.unit.b]: 40_000_000, [S.unit.c]: 44_000_000 }, { paymentSchedule: "quarterly" }));
  // The dealer wrote it: its approval for its station is given by writing it.
  const v1 = (await nego(t1, S.opp.two)).offers[0].versions[0];
  assert.equal(v1.annualRent, 84_000_000);
  assert.deepEqual(v1.units.map((u) => u.annualRent).sort(), [40_000_000, 44_000_000]);
  assert.deepEqual(v1.approvals.map((a) => [a.side, a.basis]), [["dealer", "author"]]);
  assert.deepEqual(v1.missing, { tenant: true, stations: [] });
  // The dealer revises its own version: a revision, not a counter offer, and again a new version.
  const rev = await pipeline.reviseOffer(d1, made.id, { ...terms({ [S.unit.b]: 40_000_000, [S.unit.c]: 42_000_000 }, { paymentSchedule: "quarterly" }), basedOn: made.versionId });
  assert.deepEqual([rev.versionNo, rev.kind], [2, "revision"]);
  const done = await pipeline.decideOfferVersion(t1, rev.versionId, { decision: "approve" });
  assert.equal(done.agreed, true);
  assert.equal(Number((await one("SELECT annual_rent FROM offer_version WHERE id = $1", [rev.versionId])).annual_rent), 82_000_000);
});

test("a refused counter offer closes the negotiation; the earlier version does not come back", async () => {
  const t1 = await tenant1(), d1 = await dealer1();
  const made = await pipeline.openOffer(d1, S.opp.rej, terms({ [S.unit.rej]: 66_000_000 }));
  const counter = await pipeline.reviseOffer(t1, made.id, { ...terms({ [S.unit.rej]: 40_000_000 }), basedOn: made.versionId });
  await fieldError(pipeline.decideOfferVersion(d1, counter.versionId, { decision: "reject" }), "reason", "validation.reason");
  const refused = await pipeline.decideOfferVersion(d1, counter.versionId, { decision: "reject", reason: "Di bawah tarif yang dapat kami terima." });
  assert.deepEqual(refused, { offerState: "rejected", versionState: "rejected", agreed: false, opportunityState: "negotiating" });
  assert.equal(await versionState(made.versionId), "superseded");
  // Neither the refused version nor the one before it can be accepted afterwards.
  await failsWith(pipeline.decideOfferVersion(t1, counter.versionId, { decision: "approve" }), "offer_state", "offer_closed");
  await rejectsWith(pipeline.decideOfferVersion(t1, made.versionId, { decision: "approve" }), "offer_version_stale");
  await rejectsWith(pipeline.reviseOffer(t1, made.id, { ...terms({ [S.unit.rej]: 45_000_000 }), basedOn: counter.versionId }), "offer_state");
  assert.equal(await statusOf(S.opp.rej), "negotiating");
  // The case is still open: a new negotiation starts from version 1 again, and the history keeps both.
  const second = await pipeline.openOffer(t1, S.opp.rej, terms({ [S.unit.rej]: 50_000_000 }));
  const view = await nego(t1, S.opp.rej);
  assert.deepEqual(view.offers.map((o) => [o.status, o.versions.length]), [["open", 1], ["rejected", 2]]);
  assert.equal(view.offers[1].closedReason, "Di bawah tarif yang dapat kami terima.");
  assert.equal(second.versionNo, 1);
});

test("a version past its validity cannot be approved; a new version continues the negotiation", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const made = await pipeline.openOffer(o, S.opp.exp, terms({ [S.unit.exp]: 60_000_000 }, { validDays: 1 }));
  // Test only: move the validity into the past. The use case compares it with the time of the database server.
  await db.query("UPDATE offer_version SET valid_until = now() - interval '1 second' WHERE id = $1", [made.versionId]);
  assert.equal((await nego(t1, S.opp.exp)).can.decide, false);
  await rejectsWith(pipeline.decideOfferVersion(t1, made.versionId, { decision: "approve" }), "offer_expired");
  assert.equal(await versionState(made.versionId), "expired");
  assert.equal(await offerState(made.id), "open");
  assert.equal(await n("SELECT count(*) AS n FROM offer_approval WHERE version_id = $1", [made.versionId]), 0);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'offer_expired'", [S.opp.exp]), 1);
  // The database refuses an approval of an expired version too.
  await db.query("UPDATE offer_version SET state = 'current' WHERE id = $1", [made.versionId]);
  await assert.rejects(db.query("INSERT INTO offer_approval (version_id, side, actor_account, decision, basis) VALUES ($1, 'tenant', $2, 'approve', 'explicit')", [made.versionId, t1.accountId]), (e) => e.code === "23514" && e.constraint === "offer_approval_version_valid");
  await db.query("UPDATE offer_version SET state = 'expired' WHERE id = $1", [made.versionId]);
  // A new version on top of the expired one is in force again.
  const next = await pipeline.reviseOffer(d1, made.id, { ...terms({ [S.unit.exp]: 60_000_000 }), basedOn: made.versionId });
  assert.equal(await versionState(made.versionId), "expired");
  assert.equal((await pipeline.decideOfferVersion(t1, next.versionId, { decision: "approve" })).agreed, true);
});

test("withdrawal: the author takes back its own version; after agreement either party steps back and the case returns to Negotiating", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const made = await pipeline.openOffer(d1, S.opp.wd, terms({ [S.unit.wd]: 60_000_000 }));
  await rejectsWith(pipeline.withdrawOffer(t1, made.id, { basedOn: made.versionId, reason: "Bukan penulis versi ini" }), "forbidden");
  await rejectsWith(pipeline.withdrawOffer(o, made.id, { basedOn: made.versionId, reason: "Bukan penulis versi ini" }), "forbidden");
  await fieldError(pipeline.withdrawOffer(d1, made.id, { basedOn: made.versionId, reason: "x" }), "reason", "validation.reason");
  assert.deepEqual(await pipeline.withdrawOffer(d1, made.id, { basedOn: made.versionId, reason: "Tarif akan dihitung ulang." }), { offerState: "withdrawn", opportunityState: "negotiating" });
  await failsWith(pipeline.decideOfferVersion(t1, made.versionId, { decision: "approve" }), "offer_state", "offer_closed");

  const again = await pipeline.openOffer(d1, S.opp.wd, terms({ [S.unit.wd]: 62_000_000 }));
  assert.equal((await pipeline.decideOfferVersion(t1, again.versionId, { decision: "approve" })).agreed, true);
  assert.equal(await statusOf(S.opp.wd), "selected");
  // NFR cannot undo an agreement of the parties.
  await rejectsWith(pipeline.withdrawOffer(o, again.id, { basedOn: again.versionId, reason: "NFR bukan pihak sewa" }), "forbidden");
  assert.deepEqual(await pipeline.withdrawOffer(t1, again.id, { basedOn: again.versionId, reason: "Rencana pembukaan ditunda." }), { offerState: "withdrawn", opportunityState: "negotiating" });
  assert.equal(await statusOf(S.opp.wd), "negotiating");
  assert.equal((await one("SELECT agreed_version_id FROM opportunity WHERE id = $1", [S.opp.wd])).agreed_version_id, null);
  assert.equal(await versionState(again.versionId), "withdrawn");
});

test("closing the case ends its offer: nothing is left that somebody could still approve", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const made = await pipeline.openOffer(d1, S.opp.closed, terms({ [S.unit.closed]: 60_000_000 }));
  await pipeline.transitionOpportunity(o, S.opp.closed, { target: "lost", reason: "Tenant memilih lokasi lain.", reasonCode: "other_location_chosen" });
  assert.equal(await offerState(made.id), "void");
  assert.equal(await versionState(made.versionId), "withdrawn");
  await failsWith(pipeline.decideOfferVersion(t1, made.versionId, { decision: "approve" }), "offer_state", "offer_closed");
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'offer_void'", [S.opp.closed]), 1);
});

test("G02: a mandate revoked a moment ago does not approve, and the approval right returns only with a new mandate", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const made = await pipeline.openOffer(t1, S.opp.mandate, terms({ [S.unit.mandate]: 60_000_000 }));
  const mandate = await one("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE mb.account_id = $1 AND md.station_id = $2 AND md.revoked_at IS NULL", [d1.accountId, S.s1.id]);
  await platform.revokeMandate(o, mandate.id, { reason: "Uji M5: mandat dicabut sementara." });
  try {
    // Without a mandate the dealer is no party to the case any more.
    await rejectsWith(pipeline.decideOfferVersion(d1, made.versionId, { decision: "approve" }), "not_found");
    await rejectsWith(nego(d1, S.opp.mandate), "not_found");
    assert.equal(await n("SELECT count(*) AS n FROM offer_approval WHERE version_id = $1 AND side = 'dealer'", [made.versionId]), 0);
    assert.equal(await statusOf(S.opp.mandate), "negotiating");
  } finally {
    // The later test files need dealer 01 on S1 again: a new claim, reviewed like any other.
    const { claimId } = await platform.submitStationClaim(d1, { stationId: S.s1.id, evidenceNote: "Uji M5: mandat dipulihkan setelah uji pencabutan." });
    await platform.reviewClaim(o, claimId, { decision: "accept", reason: "Uji M5: mandat dipulihkan." });
  }
  const done = await pipeline.decideOfferVersion(await dealer1(), made.versionId, { decision: "approve" });
  assert.equal(done.agreed, true);
  const used = await one("SELECT mandate_id FROM offer_approval WHERE version_id = $1 AND side = 'dealer'", [made.versionId]);
  assert.notEqual(used.mandate_id, mandate.id, "the approval names the new mandate, not the revoked one");
});
