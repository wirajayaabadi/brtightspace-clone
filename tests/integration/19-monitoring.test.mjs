// M6-1 • Outlet performance monitoring (BI-01, BI-05): onboarding, the opening as a fact of its own
// (AC-085), observations without a turnover figure (AC-089), commercial issues, the expiry reminder,
// renewal intent and state, tenant retention, expansion history, and who sees what.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as monitoring from "../../src/modules/monitoring/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { auditCount, closePool, db, rejectsWith, station } from "./helpers.mjs";
import { admin, approveAll, approvedContract, briefFor, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, notified, officer, one, reservedCase, sign, smallMarketGroup, tenant1, verifiedTenant } from "./m5-helpers.mjs";

after(closePool);
const iso = (d) => d.toISOString().slice(0, 10);
const now = new Date();
const TODAY = iso(now);
const shift = (days) => iso(new Date(now.getTime() + days * 86_400_000));
const year = (offset) => `${now.getUTCFullYear() + offset}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
const P = { start: year(0), end: year(2) };
// A contract that ends in a hundred days: inside the widest reminder threshold and the renewal window.
const SHORT = { start: year(0), end: shift(100) };
const RENT = 60_000_000;
const S = { unit: {}, c: {} };
// The test database also holds what the earlier test files made: counts are taken against what was there before.
const mine = () => [S.c.late, S.c.main, S.c.short, S.c.renewal].filter(Boolean).map((c) => c.id);

/** A signed contract of tenant 1 on `unit`; active when asked. */
async function contract(tenant, briefId, unit, period, { activate = true } = {}) {
  const held = await reservedCase(tenant, briefId, { [unit]: RENT }, period);
  const c = await approvedContract(tenant, held.id);
  assert.equal((await sign(c.id, c.documentId, TODAY)).allocation, "secured");
  if (activate) await pipeline.activateContract(await officer(), c.id);
  return { ...c, opportunityId: held.id };
}

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["main", "late", "short", "idle"]) S.unit[key] = await makeUnit(S.s1.id, `MN-${key.toUpperCase()}`);
  S.t1 = await tenant1();
  S.tB = (await verifiedTenant("PT Uji Monitoring Beta")).actor;
  S.brief = (await briefFor(S.t1, BRAND.uji, "Kios Monitoring Uji", Object.values(S.unit))).briefId;
  S.base = { openings: await n("SELECT count(*) AS n FROM opening"), operating: await n("SELECT count(*) AS n FROM outlet WHERE status = 'operating'") };
});

test("onboarding: only under a signed contract, only by people who can see it, one outlet per contract", async () => {
  const o = await officer();
  // Approved is not signed: nothing to prepare yet.
  const held = await reservedCase(S.t1, S.brief, { [S.unit.late]: RENT }, P);
  const approved = await approvedContract(S.t1, held.id);
  await failsWith(monitoring.onboardOutlet(o, approved.id), "contract_state", "approved");
  assert.equal((await sign(approved.id, approved.documentId, TODAY)).allocation, "secured");
  S.c.late = approved;

  // People outside the contract do not learn that it exists; the administrator has no business right.
  for (const actor of [S.tB, await dealer2()]) await rejectsWith(monitoring.onboardOutlet(actor, approved.id), "not_found");
  await rejectsWith(monitoring.onboardOutlet(await admin(), approved.id), "forbidden");
  await fieldError(monitoring.onboardOutlet(o, approved.id, { plannedOpenOn: shift(-400) }), "plannedOpenOn", "validation.date_before_period");

  const made = await monitoring.onboardOutlet(o, approved.id, { name: "Kios Uji Monitoring SPBU S1", plannedOpenOn: shift(30) });
  S.outletLate = made.id;
  await failsWith(monitoring.onboardOutlet(S.t1, approved.id), "conflict", "outlet_exists");
  const row = await one("SELECT status, opened_on, is_synthetic, organization_id FROM outlet WHERE id = $1", [made.id]);
  assert.deepEqual([row.status, row.opened_on, row.is_synthetic, row.organization_id], ["onboarding", null, true, S.t1.organizationId]);
  assert.equal(await notified(S.t1.accountId, "notification.outlet_onboarding") >= 1, true);

  // Steps are recorded by whoever did them: the dealer hands over, the tenant fits out.
  assert.deepEqual(await monitoring.recordOutletStep(await dealer1(), made.id, { step: "handover", doneOn: TODAY, note: "Ruang diserahkan dalam keadaan kosong." }), { step: "handover", remaining: ["fit_out", "permits", "utilities", "ready"] });
  assert.deepEqual((await monitoring.recordOutletStep(S.t1, made.id, { step: "fit_out", doneOn: TODAY })).remaining, ["permits", "utilities", "ready"]);
  await failsWith(monitoring.recordOutletStep(o, made.id, { step: "handover", doneOn: TODAY }), "conflict", "step_already_recorded");
  await fieldError(monitoring.recordOutletStep(o, made.id, { step: "permits", doneOn: shift(2) }), "doneOn", "validation.date_not_future");
  await rejectsWith(monitoring.recordOutletStep(S.tB, made.id, { step: "permits", doneOn: TODAY }), "not_found");
});

test("AC-085, BR-085: a signed contract is not an operating outlet; the opening is recorded by a person, once", async () => {
  const o = await officer();
  const c = S.c.late;
  // Won and signed, no opening: the outlet is in preparation and no outlet operates.
  assert.equal((await one("SELECT status FROM opportunity WHERE id = (SELECT opportunity_id FROM contract WHERE id = $1)", [c.id])).status, "won");
  assert.equal(await n("SELECT count(*) AS n FROM opening"), S.base.openings);
  assert.equal(await n("SELECT count(*) AS n FROM outlet WHERE status = 'operating'"), S.base.operating);

  // Seeing it trade is not an opening; before the opening the only thing to see is "not open yet".
  await fieldError(monitoring.recordObservation(o, S.outletLate, { observed: TODAY, status: "operating" }), "status", "validation.observation_before_opening");
  assert.equal((await monitoring.recordObservation(await dealer1(), S.outletLate, { observed: TODAY, status: "not_open", note: "Masih dalam pengerjaan interior." })).outletStatus, "onboarding");

  // Signed but not active: no opening.
  await failsWith(monitoring.recordOpening(S.t1, c.id, { opened: TODAY }), "contract_state", "signed");
  await pipeline.activateContract(o, c.id);
  // Active is still not operating.
  assert.equal((await pipeline.getContract(o, c.id)).milestones.outletOperational, null);
  assert.equal((await monitoring.getOutlet(o, S.outletLate)).status, "onboarding");

  await fieldError(monitoring.recordOpening(S.t1, c.id, { opened: shift(3) }), "openedOn", "validation.date_not_future");
  await fieldError(monitoring.recordOpening(S.t1, c.id, { opened: TODAY, outlet: "00000000-0000-4000-8000-000000000000" }), "outlet", "validation.outlet_unknown");
  for (const actor of [S.tB, await dealer2()]) await rejectsWith(monitoring.recordOpening(actor, c.id, { opened: TODAY }), "not_found");
  await rejectsWith(monitoring.recordOpening(await admin(), c.id, { opened: TODAY }), "forbidden");

  // The tenant records the day its outlet opened.
  const opened = await monitoring.recordOpening(S.t1, c.id, { opened: TODAY, outlet: S.outletLate, note: "Gerai dibuka untuk umum." });
  assert.deepEqual([opened.outletId, opened.openedOn], [S.outletLate, TODAY]);
  const view = await monitoring.getOutlet(o, S.outletLate);
  assert.deepEqual([view.status, view.openedOn, view.opening.id, view.opening.recordedRole], ["operating", TODAY, opened.openingId, "tenant"]);
  assert.equal((await pipeline.getContract(o, c.id)).milestones.outletOperational, TODAY);
  assert.equal(await notified((await dealer1()).accountId, "notification.outlet_opened") >= 1, true);
  await failsWith(monitoring.recordOpening(o, c.id, { opened: TODAY }), "contract_state", "already_recorded");
  await failsWith(pipeline.recordOutletOpening(o, c.id, { openedOn: TODAY }), "contract_state", "already_recorded");
  // The opening is a fact: it cannot be rewritten or removed, whatever the application does.
  await db.query("UPDATE opening SET opened_on = opened_on - 30 WHERE id = $1", [opened.openingId]);
  await db.query("DELETE FROM opening WHERE id = $1", [opened.openingId]);
  assert.equal(iso(new Date((await one("SELECT opened_on FROM opening WHERE id = $1", [opened.openingId])).opened_on.getTime() + 12 * 3_600_000)), TODAY);
  assert.equal(await auditCount("contract.outlet_opening") >= 1, true);
});

test("the opening recorded from the contract page (NFR) creates the outlet it belongs to", async () => {
  const o = await officer();
  S.c.main = await contract(S.t1, S.brief, S.unit.main, P);
  assert.equal(await monitoring.outletOfContract(o, S.c.main.id), null);
  assert.deepEqual(await pipeline.recordOutletOpening(o, S.c.main.id, { openedOn: TODAY, note: "Dicek Officer di lokasi." }), { operationalOn: TODAY });
  const outlet = await monitoring.outletOfContract(o, S.c.main.id);
  assert.equal(outlet.status, "operating");
  S.outletMain = outlet.id;
  assert.equal(await n("SELECT count(*) AS n FROM opening WHERE contract_id = $1 AND outlet_id = $2", [S.c.main.id, outlet.id]), 1);
  // Two contracts, two openings: the count of operating outlets is the count of openings, never of won cases.
  assert.equal(await n("SELECT count(*) AS n FROM outlet WHERE status = 'operating'"), S.base.operating + 2);
  assert.equal(await n("SELECT count(*) AS n FROM opening"), S.base.openings + 2);
});

test("AC-089, BR-089: an observation is saved without a turnover figure, and an absent figure is not zero", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const before = await auditCount("outlet.observation");
  const plain = await monitoring.recordObservation(o, S.outletMain, { observed: TODAY, status: "operating", note: "Ramai pada jam makan siang." });
  const stored = await one("SELECT turnover, turnover_period, turnover_shared, side FROM outlet_observation WHERE id = $1", [plain.id]);
  assert.deepEqual([stored.turnover, stored.turnover_period, stored.turnover_shared, stored.side], [null, null, false, "nfr"]);

  // The figure is the tenant's own: nobody else may state it.
  for (const actor of [o, d1]) await fieldError(monitoring.recordObservation(actor, S.outletMain, { observed: TODAY, status: "operating", turnover: 50_000_000, turnoverPeriod: "month" }), "turnover", "validation.turnover_tenant_only");
  await fieldError(monitoring.recordObservation(S.t1, S.outletMain, { observed: TODAY, status: "operating", turnover: 50_000_000 }), "turnoverPeriod", "validation.turnover_period");
  const kept = await monitoring.recordObservation(S.t1, S.outletMain, { observed: TODAY, status: "operating", turnover: 48_500_000, turnoverPeriod: "month" });
  const shared = await monitoring.recordObservation(S.t1, S.outletMain, { observed: TODAY, status: "operating", turnover: 52_000_000, turnoverPeriod: "month", shareTurnover: true });

  const seenBy = async (actor) => Object.fromEntries((await monitoring.getOutlet(actor, S.outletMain)).observations.map((x) => [x.id, x.turnover]));
  const [tenantSees, nfrSees, dealerSees] = [await seenBy(S.t1), await seenBy(o), await seenBy(d1)];
  assert.deepEqual(tenantSees[plain.id], { state: "none" });
  assert.deepEqual(tenantSees[kept.id], { state: "value", amount: 48_500_000, period: "month", shared: false });
  // NFR learns that a figure exists, not the figure, unless the tenant shared it.
  assert.deepEqual(nfrSees[kept.id], { state: "given_not_shared" });
  assert.deepEqual(nfrSees[shared.id], { state: "value", amount: 52_000_000, period: "month", shared: true });
  assert.deepEqual(nfrSees[plain.id], { state: "none" });
  // The dealer learns nothing about turnover, not even whether a figure exists.
  for (const id of [plain.id, kept.id, shared.id]) assert.deepEqual(dealerSees[id], { state: "hidden" });
  assert.equal(JSON.stringify(await monitoring.getOutlet(d1, S.outletMain)).includes("48500000"), false);
  assert.equal(JSON.stringify(await monitoring.getOutlet(o, S.outletMain)).includes("48500000"), false);

  // The audit trail says that a figure was given, never the figure.
  assert.equal(await auditCount("outlet.observation"), before + 3);
  const audits = await db.query("SELECT metadata FROM audit_event WHERE action = 'outlet.observation' AND object_id = $1", [S.outletMain]);
  assert.equal(audits.some((a) => a.metadata.turnoverGiven === true), true);
  assert.equal(JSON.stringify(audits).includes("48500000") || JSON.stringify(audits).includes("52000000"), false);
  // Observations are history: they are not edited or removed.
  await db.query("UPDATE outlet_observation SET turnover = 1, turnover_period = 'month' WHERE id = $1", [plain.id]);
  await db.query("DELETE FROM outlet_observation WHERE id = $1", [plain.id]);
  assert.equal((await one("SELECT turnover FROM outlet_observation WHERE id = $1", [plain.id])).turnover, null);
});

test("operational status follows the newest observation; an older one recorded late is history", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  await fieldError(monitoring.recordObservation(o, S.outletMain, { observed: TODAY, status: "not_open" }), "status", "validation.observation_after_opening");
  await fieldError(monitoring.recordObservation(o, S.outletMain, { observed: shift(1), status: "operating" }), "observedOn", "validation.date_not_future");
  await rejectsWith(monitoring.recordObservation(S.tB, S.outletMain, { observed: TODAY, status: "operating" }), "not_found");
  await rejectsWith(monitoring.recordObservation(await dealer2(), S.outletMain, { observed: TODAY, status: "operating" }), "not_found");

  assert.equal((await monitoring.recordObservation(d1, S.outletMain, { observed: TODAY, status: "paused", note: "Tutup sementara untuk perbaikan." })).outletStatus, "paused");
  assert.equal((await monitoring.getOutlet(S.t1, S.outletMain)).status, "paused");
  assert.equal(await notified(S.t1.accountId, "notification.outlet_status") >= 1, true);
  // The contract is still active while its outlet is paused: two different facts.
  assert.equal((await one("SELECT status FROM contract WHERE id = $1", [S.c.main.id])).status, "active");
  assert.equal((await monitoring.recordObservation(o, S.outletMain, { observed: TODAY, status: "operating" })).outletStatus, "operating");
  const list = await monitoring.listOutlets(o);
  const mine = list.find((x) => x.id === S.outletMain);
  assert.deepEqual([mine.status, mine.lastObservedOn, mine.lastObservedStatus, mine.stale], ["operating", TODAY, "operating", false]);
});

test("who sees which outlets: tenant its own, dealer its mandated stations, admin none", async () => {
  const both = [S.outletLate, S.outletMain].sort();
  const ids = async (actor) => (await monitoring.listOutlets(actor)).map((x) => x.id).filter((id) => both.includes(id)).sort();
  for (const actor of [await officer(), await manager(), S.t1, await dealer1()]) assert.deepEqual(await ids(actor), both, actor.role);
  for (const actor of [S.tB, await dealer2(), await admin()]) assert.deepEqual((await monitoring.listOutlets(actor)).length, 0, actor.email);
  for (const actor of [S.tB, await dealer2()]) await rejectsWith(monitoring.getOutlet(actor, S.outletMain), "not_found");
  await rejectsWith(monitoring.getOutlet(await admin(), S.outletMain), "forbidden");
  await rejectsWith(monitoring.outletOfContract(S.tB, S.c.main.id), "not_found");
  const view = await monitoring.getOutlet(S.t1, S.outletMain);
  assert.deepEqual([view.can.stateTurnover, view.can.handleIssue, view.side], [true, false, "tenant"]);
  assert.deepEqual([(await monitoring.getOutlet(await dealer1(), S.outletMain)).can.stateTurnover, (await monitoring.getOutlet(await officer(), S.outletMain)).can.handleIssue], [false, true]);
});

test("commercial issue: raised by a party, handled and closed by NFR, a closed one stays closed", async () => {
  const [o, m, d1] = [await officer(), await manager(), await dealer1()];
  const issue = { kind: "space_condition", severity: "medium", title: "Atap bocor di area gerai", description: "Air masuk saat hujan deras sejak pekan lalu, mengganggu operasional gerai." };
  await fieldError(monitoring.raiseIssue(S.t1, S.c.main.id, { ...issue, title: "Boc" }), "title", "validation.too_short");
  for (const actor of [S.tB, await dealer2()]) await rejectsWith(monitoring.raiseIssue(actor, S.c.main.id, issue), "not_found");
  await rejectsWith(monitoring.raiseIssue(await admin(), S.c.main.id, issue), "forbidden");
  const { id } = await monitoring.raiseIssue(S.t1, S.c.main.id, issue);
  const row = await one("SELECT status, side, outlet_id FROM commercial_issue WHERE id = $1", [id]);
  assert.deepEqual([row.status, row.side, row.outlet_id], ["open", "tenant", S.outletMain]);
  assert.equal(await notified(d1.accountId, "notification.issue_raised") >= 1, true);
  assert.equal(await notified(o.accountId, "notification.issue_raised") >= 1, true);

  // The parties see it; they do not close it themselves.
  for (const actor of [S.t1, d1]) {
    assert.equal((await monitoring.listIssues(actor, { open: true })).some((x) => x.id === id), true);
    await rejectsWith(monitoring.handleIssue(actor, id, { status: "resolved", resolution: "Selesai menurut kami." }), "forbidden");
  }
  assert.deepEqual(await monitoring.listIssues(S.tB), []);
  assert.deepEqual(await monitoring.handleIssue(o, id, { status: "in_progress" }), { status: "in_progress" });
  await fieldError(monitoring.handleIssue(o, id, { status: "resolved" }), "resolution", "validation.reason");
  await rejectsWith(monitoring.handleIssue(m, id, { status: "resolved", resolution: "Atap diperbaiki dealer, dicek Officer." }, {}, 1), "version_mismatch");
  assert.deepEqual(await monitoring.handleIssue(m, id, { status: "resolved", resolution: "Atap diperbaiki dealer, dicek Officer." }, {}, 2), { status: "resolved" });
  await rejectsWith(monitoring.handleIssue(o, id, { status: "in_progress" }), "issue_closed");
  assert.equal((await monitoring.getOutlet(S.t1, S.outletMain)).issues.find((x) => x.id === id).resolution, "Atap diperbaiki dealer, dicek Officer.");
  assert.equal((await monitoring.listOutlets(o)).find((x) => x.id === S.outletMain).openIssues, 0);
});

test("contract expiry reminder: once per threshold, to the parties and to NFR", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  S.c.short = await contract(S.t1, S.brief, S.unit.short, SHORT);
  const before = { t: await notified(S.t1.accountId, "notification.contract_expiring"), d: await notified(d1.accountId, "notification.contract_expiring"), o: await notified(o.accountId, "notification.contract_expiring") };
  // The two-year contracts are far from their end: only the short one is reminded of.
  assert.deepEqual(await monitoring.runMonitoringClock(), { reminders: 1 });
  assert.deepEqual([await notified(S.t1.accountId, "notification.contract_expiring"), await notified(d1.accountId, "notification.contract_expiring"), await notified(o.accountId, "notification.contract_expiring")], [before.t + 1, before.d + 1, before.o + 1]);
  const sent = await db.query("SELECT threshold_days, parameter_ref FROM contract_reminder WHERE contract_id = $1", [S.c.short.id]);
  assert.deepEqual(sent.map((r) => [r.threshold_days, r.parameter_ref]), [[180, "monitoring@1"]]);
  // Running the check again, and twice at once, sends nothing more.
  assert.deepEqual(await monitoring.runMonitoringClock(), { reminders: 0 });
  assert.deepEqual((await Promise.all([monitoring.runMonitoringClock(), monitoring.runMonitoringClock()])).map((r) => r.reminders), [0, 0]);
  assert.equal(await notified(S.t1.accountId, "notification.contract_expiring"), before.t + 1);
});

test("renewal opportunity: intent commits nothing, a draft is not a renewal, a signed renewal is; retention is counted with its denominator", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const watch = async (actor = o) => (await monitoring.listContractWatch(actor)).items;
  const short = async (actor = o) => (await watch(actor)).find((c) => c.id === S.c.short.id);
  const first = await short();
  assert.deepEqual([first.renewal, first.daysLeft, first.remindersSent, first.successor], ["pending", 100, [180], null]);
  assert.equal((await watch()).find((c) => c.id === S.c.main.id).renewal, "not_due");
  assert.deepEqual((await monitoring.listContractWatch(o, { withinDays: 180 })).items.map((c) => c.id).filter((id) => mine().includes(id)), [S.c.short.id]);

  // Each side speaks for itself; saying no always says why.
  assert.deepEqual(await monitoring.stateRenewalIntent(S.t1, S.c.short.id, { intent: "renew" }), { side: "tenant", intent: "renew" });
  await fieldError(monitoring.stateRenewalIntent(d1, S.c.short.id, { intent: "not_renew" }), "reason", "validation.reason");
  await monitoring.stateRenewalIntent(d1, S.c.short.id, { intent: "not_renew", reason: "Ruang akan dipakai dealer sendiri." });
  for (const actor of [S.tB, await dealer2()]) await rejectsWith(monitoring.stateRenewalIntent(actor, S.c.short.id, { intent: "renew" }), "not_found");
  await rejectsWith(monitoring.stateRenewalIntent(await admin(), S.c.short.id, { intent: "renew" }), "forbidden");
  assert.equal((await short()).renewal, "declined");
  assert.equal((await short(S.t1)).can.myIntent, "renew");
  // An intent holds no space and changes no contract.
  assert.equal(await n("SELECT count(*) AS n FROM contract WHERE predecessor_id = $1", [S.c.short.id]), 0);
  // The dealer changes its mind.
  await monitoring.stateRenewalIntent(d1, S.c.short.id, { intent: "renew" });
  assert.equal((await short()).renewal, "pending");
  assert.deepEqual((await short()).intents.map((x) => [x.side, x.intent]), [["dealer", "renew"], ["tenant", "renew"]]);

  // The renewal is a contract of its own. Drafted: in progress. Signed: renewed.
  const end = shift(100 + 365);
  const renewal = await pipeline.renewContract(o, S.c.short.id, { end, units: [{ unit: S.unit.short, annualRent: 66_000_000 }] });
  assert.equal((await short()).renewal, "in_progress");
  S.c.renewal = renewal;
  const own = async () => (await watch()).filter((c) => mine().includes(c.id));
  assert.equal(monitoring.retentionOf(await own()).inProgress, 1);
  await pipeline.submitContract(o, renewal.id);
  await approveAll(S.t1, renewal.id, renewal.documentId);
  await sign(renewal.id, renewal.documentId, TODAY);
  const after = await short();
  assert.deepEqual([after.renewal, after.successor.status, after.can.stateIntent], ["renewed", "signed", false]);
  // No more reminder for a contract whose renewal is signed.
  assert.deepEqual(await monitoring.runMonitoringClock(), { reminders: 0 });

  // A renewal continues the outlet of the first contract: it has no opening of its own.
  const opened = await monitoring.recordOpening(S.t1, S.c.short.id, { opened: TODAY });
  await failsWith(monitoring.onboardOutlet(o, renewal.id), "contract_state", "renewal_continues_outlet");
  await failsWith(monitoring.recordOpening(o, renewal.id, { opened: TODAY }), "contract_state", "renewal_continues_outlet");
  assert.equal((await monitoring.outletOfContract(o, renewal.id)).id, opened.outletId);
  const view = await monitoring.getOutlet(o, opened.outletId);
  assert.deepEqual(view.contracts.map((c) => c.id), [S.c.short.id, renewal.id]);
  assert.equal((await pipeline.getContract(o, renewal.id)).milestones.outletOperational, TODAY);
  assert.equal((await pipeline.getContract(o, renewal.id)).can.recordOpening, false);
  assert.equal((await watch()).find((c) => c.id === renewal.id).outlet.id, opened.outletId);

  // Retention: nothing has reached its end except the renewed one. The rate has a denominator, and no rate is shown without one.
  const r = monitoring.retentionOf(await own());
  assert.deepEqual([r.eligible, r.renewed, r.lapsed, r.declined, r.rate, r.pending], [1, 1, 0, 0, 1, 0]);
  assert.equal(monitoring.retentionOf([]).rate, null);
  // What each reader sees of the watch list.
  assert.deepEqual((await watch(S.tB)).length + (await watch(await dealer2())).length + (await watch(await admin())).length, 0);
  assert.equal((await watch(S.t1)).length, (await watch()).length);
});

test("expansion history: what was signed and opened here, in order, per reader", async () => {
  const o = await officer();
  const h = await monitoring.expansionHistory(o);
  const numbers = (await db.query("SELECT number FROM contract WHERE id = ANY($1::uuid[])", [mine()])).map((r) => r.number);
  const own = h.entries.filter((e) => numbers.includes(e.contractNumber));
  const kinds = own.map((e) => e.kind);
  assert.equal(kinds.filter((k) => k === "contract_signed").length, 3);
  assert.equal(kinds.filter((k) => k === "outlet_opened").length, 3);
  assert.equal(kinds.filter((k) => k === "renewal_signed").length, 1);
  assert.equal(h.since <= TODAY, true);
  assert.equal(own.every((e) => e.stationNumber === S.s1.number && e.tenantName && e.brandName), true);
  assert.deepEqual([...h.entries].sort((a, b) => a.at.localeCompare(b.at)).map((e) => e.at), h.entries.map((e) => e.at));
  assert.equal((await monitoring.expansionHistory(S.t1)).entries.length, h.entries.length);
  // Another tenant has no history here, and is not told about this one's.
  const other = await monitoring.expansionHistory(S.tB);
  assert.deepEqual([other.entries.length, other.since], [0, null]);
  assert.equal((await monitoring.expansionHistory(await admin())).entries.length, 0);
});
