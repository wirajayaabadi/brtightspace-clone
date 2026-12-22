// FIN-01 .. FIN-04: private simulations, the worked example of Paket 2 section 11 through the stored path,
// metric-level consent to one NFR account, expiry, revocation, exports and the access history.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { actorOf, auditCount, closePool, db, rejectsWith } from "./helpers.mjs";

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
const M = 1_000_000;
const ORACLE = { initialInvestment: 100 * M, dailyTransactions: 100, averageTransactionValue: 20_000, operatingDays: 300, cogsRate: 55, operatingExpenses: 159 * M, rent: 60 * M, managementFee: 6 * M, horizonYears: 3, discountRate: 10 };
const inDays = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
const byKey = (metrics) => Object.fromEntries(metrics.map((m) => [m.key, m]));
const S = {};

before(async () => {
  const t1 = await tenant1();
  const format = await partner.createFormat(t1, BRAND.uji, { name: "Kios Kelayakan Uji" });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Kelayakan (uji M4)", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] });
  await partner.confirmBrief(t1, draft.id);
  S.briefId = draft.id;
});

test("AC-068: the stored simulation reproduces the worked example, base and downside, in the same units", async () => {
  const t1 = await tenant1();
  const base = await pipeline.createSimulation(t1, { brief: S.briefId, name: "Dasar", scenarioKind: "base", inputs: ORACLE });
  S.base = base.id;
  const m = byKey(base.metrics);
  assert.deepEqual([m.sales_year1.value, m.cash_flow_year1.value, m.break_even_sales.value, m.payback_years.value, m.npv.value, m.irr.value, m.initial_investment.value], [600 * M, 45 * M, 500 * M, 2.22, 11_908_340, 16.65, 100 * M]);
  assert.equal(m.viability_status.text, "meets_criteria");
  const down = await pipeline.createSimulation(t1, { brief: S.briefId, name: "Downside", scenarioKind: "downside", basedOn: base.id, inputs: { ...ORACLE, dailyTransactions: 90 } });
  S.down = down.id;
  const d = byKey(down.metrics);
  assert.deepEqual([d.sales_year1.value, d.cash_flow_year1.value, d.npv.value], [540 * M, 18 * M, -55_236_664]);
  assert.equal(d.viability_status.text, "does_not_meet");
  assert.deepEqual([d.payback_years.value, d.payback_years.reason], [null, "not_recovered_in_horizon"]);

  const view = await pipeline.getSimulation(t1, base.id);
  assert.equal(view.reproduced, true);
  assert.equal(view.formulaVersion, "fin-v1");
  assert.deepEqual(view.projection.years.map((y) => y.cashFlow), [45 * M, 45 * M, 45 * M]);
  assert.deepEqual(view.scenarios.map((s) => [s.key, s.cashFlow]), [["downside", 18 * M], ["base", 45 * M], ["upside", 72 * M]]);
  assert.equal(view.sensitivity.length, pipeline.SENSITIVITY_DRIVERS.length);
  // The stored result belongs to the stored inputs: a changed input no longer matches its digest.
  await db.query("UPDATE simulation SET inputs = jsonb_set(inputs, '{rent}', '1'::jsonb) WHERE id = $1", [down.id]);
  assert.equal((await pipeline.getSimulation(t1, down.id)).reproduced, false);
  await db.query("UPDATE simulation SET inputs = jsonb_set(inputs, '{rent}', '60000000'::jsonb) WHERE id = $1", [down.id]);
  assert.equal((await pipeline.getSimulation(t1, down.id)).reproduced, true);
  // The same figures through the contract's flows mode.
  const flows = await pipeline.createSimulation(t1, { brief: S.briefId, initial: 100 * M, flows: [45 * M, 45 * M, 45 * M], discount: 10 });
  assert.deepEqual([byKey(flows.metrics).npv.value, byKey(flows.metrics).irr.value], [11_908_340, 16.65]);
  assert.equal(byKey(flows.metrics).sales_year1.reason, "not_in_flows_mode");
});

test("FIN-02: an empty input is stored as absent and named; limits and mixed modes are refused", async () => {
  const t1 = await tenant1();
  const { rent: _rent, ...withoutRent } = ORACLE;
  const partial = await pipeline.createSimulation(t1, { brief: S.briefId, name: "Belum lengkap", inputs: { ...withoutRent, rent: null, taxRate: null } });
  const stored = await one("SELECT inputs, result->'projection'->'missing' AS missing FROM simulation WHERE id = $1", [partial.id]);
  assert.equal("rent" in stored.inputs, false);
  assert.equal("taxRate" in stored.inputs, false);
  assert.deepEqual(stored.missing, ["rent"]);
  const m = byKey(partial.metrics);
  assert.deepEqual([m.npv.value, m.npv.reason, m.viability_status.text], [null, "missing_input:rent", "not_computable"]);
  assert.equal((await pipeline.listSimulations(t1)).find((x) => x.id === partial.id).complete, false);
  await fieldError(pipeline.createSimulation(t1, { brief: S.briefId, inputs: { ...ORACLE, operatingDays: 400 } }), "operatingDays", "validation.finance_range");
  await fieldError(pipeline.createSimulation(t1, { brief: S.briefId, inputs: { ...ORACLE, cogsRate: "55" } }), "inputs", "validation.finance_number");
  await fieldError(pipeline.createSimulation(t1, { brief: S.briefId, inputs: ORACLE, initial: 1, flows: [1], discount: 10 }), "flows", "validation.finance_mode");
  await fieldError(pipeline.createSimulation(t1, { brief: S.briefId, initial: 100 * M, discount: 10 }), "flows", "validation.required");
});

test("AC-067: two private scenarios exist for the tenant and for nobody else", async () => {
  const t1 = await tenant1(), o = await officer();
  const mine = await pipeline.listSimulations(t1);
  assert.ok(mine.some((x) => x.id === S.base) && mine.some((x) => x.id === S.down));
  // NFR, a dealer, the administrator and another tenant: no list, no detail, no metric, not even that it exists.
  assert.deepEqual(await pipeline.listSharedWithMe(o), []);
  for (const actor of [o, await manager(), await dealer1(), await admin(), await tenant2()]) {
    await rejectsWith(pipeline.getSimulation(actor, S.base), "not_found");
    await rejectsWith(pipeline.readMetrics(actor, S.base), "not_found");
    await rejectsWith(pipeline.exportMetricsCsv(actor, S.base), "not_found");
    await rejectsWith(pipeline.archiveSimulation(actor, S.base), "not_found");
  }
  for (const actor of [o, await dealer1(), await admin()]) await rejectsWith(pipeline.listSimulations(actor), "forbidden");
  assert.deepEqual((await pipeline.listSimulations(await tenant2())).filter((x) => x.id === S.base), []);
  await rejectsWith(pipeline.createSimulation(await tenant2(), { brief: S.briefId, inputs: ORACLE }), "not_found");
  await rejectsWith(pipeline.createSimulation(o, { brief: S.briefId, inputs: ORACLE }), "forbidden");
  await rejectsWith(pipeline.listSharedWithMe(await dealer1()), "forbidden");
  await rejectsWith(pipeline.listSharedWithMe(await admin()), "forbidden");
  // Every attempt from outside is on record, with no figure in it.
  assert.equal(await n("SELECT count(*) AS n FROM financial_access_log WHERE simulation_id = $1 AND outcome = 'denied' AND metrics = '{}'", [S.base]), 10);
  assert.equal(await n("SELECT count(*) AS n FROM financial_access_log WHERE simulation_id = $1 AND outcome = 'granted'", [S.base]), 0);
  // Neither the audit trail nor a notification carries a financial value.
  const leaked = await n("SELECT count(*) AS n FROM audit_event WHERE action LIKE 'simulation.%' AND (metadata::text ~ '(600000000|45000000|11908340|100000000)')");
  assert.equal(leaked, 0);
  assert.ok((await auditCount("simulation.create")) >= 3);
});

test("AC-069: consent for the viability status alone opens that metric to that person and nothing else", async () => {
  const t1 = await tenant1(), o = await officer(), m = await manager();
  const view = await pipeline.getSimulation(t1, S.base);
  const id = (key) => view.metrics.find((x) => x.key === key).id;
  await fieldError(pipeline.grantConsent(t1, S.base, { metrics: [id("viability_status")], recipient: (await dealer1()).accountId, expires: inDays(30) }), "recipient", "validation.recipient");
  await fieldError(pipeline.grantConsent(t1, S.base, { metrics: [id("viability_status")], recipient: (await admin()).accountId, expires: inDays(30) }), "recipient", "validation.recipient");
  await fieldError(pipeline.grantConsent(t1, S.base, { metrics: [id("viability_status")], recipient: o.accountId, expires: inDays(-1) }), "expires", "validation.date_future");
  await fieldError(pipeline.grantConsent(t1, S.base, { metrics: [id("viability_status")], recipient: o.accountId, expires: inDays(400) }), "expires", "validation.consent_too_long");
  // A metric of another simulation cannot be slipped in.
  const other = (await pipeline.getSimulation(t1, S.down)).metrics[0].id;
  await fieldError(pipeline.grantConsent(t1, S.base, { metrics: [other], recipient: o.accountId, expires: inDays(30) }), "metrics", "validation.invalid");
  await rejectsWith(pipeline.grantConsent(o, S.base, { metrics: [id("npv")], recipient: o.accountId, expires: inDays(30) }), "not_found");
  await rejectsWith(pipeline.grantConsent(await tenant2(), S.base, { metrics: [id("npv")], recipient: o.accountId, expires: inDays(30) }), "not_found");

  const granted = await pipeline.grantConsent(t1, S.base, { metrics: [id("viability_status")], recipient: o.accountId, expires: inDays(30) });
  assert.equal(granted.grants.length, 1);
  S.grantStatus = granted.grants[0];
  const shared = await pipeline.readMetrics(o, S.base);
  assert.equal(shared.own, false);
  assert.deepEqual(shared.metrics.map((x) => [x.key, x.text, x.value]), [["viability_status", "meets_criteria", null]]);
  // Nothing else travels with it: no NPV, no sales, no cost, no investment, no inputs, no yearly table.
  const wire = JSON.stringify(shared);
  for (const secret of ["11908340", "600000000", "555000000", "45000000", "100000000", "dailyTransactions", "operatingExpenses", "cashFlow"]) assert.ok(!wire.includes(secret), `shared view leaks ${secret}`);
  // The grant is for the Officer. The Manager, and every other role, still get nothing.
  for (const actor of [m, await dealer1(), await admin(), await tenant2()]) await rejectsWith(pipeline.readMetrics(actor, S.base), "not_found");
  await rejectsWith(pipeline.getSimulation(o, S.base), "not_found");
  const list = await pipeline.listSharedWithMe(o);
  assert.deepEqual(list.map((x) => [x.simulationId, x.metricKeys]), [[S.base, ["viability_status"]]]);
  assert.deepEqual(await pipeline.listSharedWithMe(m), []);
  // The other scenario of the same tenant stays closed.
  await rejectsWith(pipeline.readMetrics(o, S.down), "not_found");
  assert.equal((await pipeline.listSimulations(t1)).find((x) => x.id === S.base).openGrants, 1);
});

test("AC-070: after revocation or expiry the next read and the next export no longer carry the value", async () => {
  const t1 = await tenant1(), o = await officer();
  const view = await pipeline.getSimulation(t1, S.base);
  const id = (key) => view.metrics.find((x) => x.key === key).id;
  const two = await pipeline.grantConsent(t1, S.base, { metrics: [id("npv"), id("payback_years")], recipient: o.accountId, expires: "2027-06-30" });
  const before = await pipeline.exportMetricsCsv(o, S.base);
  assert.match(before.csv, /^metric,unit,value,status,reason,label\n/);
  assert.ok(before.csv.includes("npv,idr,11908340") && before.csv.includes("payback_years,years,2.22") && before.csv.includes("viability_status,status,,meets_criteria"));
  assert.ok(before.csv.trim().split("\n").slice(1).every((line) => line.endsWith(",simulation")), "every exported value is labelled as a simulation");

  const npvGrant = (await one("SELECT c.id FROM consent c WHERE c.metric_id = $1 AND c.recipient_account = $2 AND c.revoked_at IS NULL", [id("npv"), o.accountId])).id;
  assert.ok(two.grants.includes(npvGrant));
  await rejectsWith(pipeline.revokeConsent(o, npvGrant, { reason: "Uji: penerima tidak dapat mencabut" }), "not_found");
  await rejectsWith(pipeline.revokeConsent(await tenant2(), npvGrant, { reason: "Uji: tenant lain tidak dapat mencabut" }), "not_found");
  await fieldError(pipeline.revokeConsent(t1, npvGrant, { reason: "" }), "reason", "validation.reason");
  assert.deepEqual(await pipeline.revokeConsent(t1, npvGrant, { reason: "Angka akan diperbarui setelah survei" }), { state: "revoked" });
  await rejectsWith(pipeline.revokeConsent(t1, npvGrant, { reason: "Dicabut dua kali" }), "consent_state");
  // The very next read and export are without the revoked value; the others stay.
  const afterRead = await pipeline.readMetrics(o, S.base);
  assert.deepEqual(afterRead.metrics.map((x) => x.key), ["viability_status", "payback_years"]);
  const afterExport = await pipeline.exportMetricsCsv(o, S.base);
  assert.ok(!afterExport.csv.includes("npv") && !afterExport.csv.includes("11908340") && afterExport.csv.includes("payback_years,years,2.22"));

  // Expiry works the same way without anybody acting.
  await db.query("UPDATE consent SET granted_at = now() - interval '2 days', expires_at = now() - interval '1 minute' WHERE metric_id = $1 AND revoked_at IS NULL", [id("payback_years")]);
  assert.deepEqual((await pipeline.readMetrics(o, S.base)).metrics.map((x) => x.key), ["viability_status"]);
  await pipeline.revokeConsent(t1, S.grantStatus, { reason: "Uji: pencabutan izin terakhir" });
  await rejectsWith(pipeline.readMetrics(o, S.base), "not_found");
  await rejectsWith(pipeline.exportMetricsCsv(o, S.base), "not_found");
  assert.deepEqual(await pipeline.listSharedWithMe(o), []);

  // The tenant reads who asked, through which channel, and what they were given: keys, never values.
  const history = (await pipeline.getSimulation(t1, S.base)).access;
  assert.ok(history.some((h) => h.outcome === "granted" && h.channel === "export" && h.metrics.includes("npv")));
  assert.ok(history.some((h) => h.outcome === "granted" && h.channel === "export" && !h.metrics.includes("npv") && h.metrics.includes("payback_years")));
  assert.deepEqual([history[0].outcome, history[0].channel, history[0].metrics], ["denied", "export", []]);
  assert.ok(history.every((h) => h.metrics.every((k) => pipeline.METRIC_KEYS.includes(k))));
  const consents = (await pipeline.getSimulation(t1, S.base)).consents;
  assert.deepEqual(consents.map((c) => [c.metricKey, c.state]).sort(), [["npv", "revoked"], ["payback_years", "expired"], ["viability_status", "revoked"]]);
  assert.equal(await auditCount("consent.grant"), 2);
  assert.equal(await auditCount("consent.revoke"), 2);
});

test("FIN-01: a grant given again replaces the earlier one; archiving closes every grant", async () => {
  const t1 = await tenant1(), o = await officer();
  const view = await pipeline.getSimulation(t1, S.down);
  const status = view.metrics.find((x) => x.key === "viability_status").id;
  const first = await pipeline.grantConsent(t1, S.down, { metrics: [status], recipient: o.accountId, expires: inDays(10) });
  const second = await pipeline.grantConsent(t1, S.down, { metrics: [status], recipient: o.accountId, expires: inDays(20) });
  assert.notEqual(first.grants[0], second.grants[0]);
  assert.equal((await one("SELECT revoke_reason FROM consent WHERE id = $1", [first.grants[0]])).revoke_reason, "replaced");
  assert.deepEqual((await pipeline.readMetrics(o, S.down)).metrics.map((x) => [x.key, x.text]), [["viability_status", "does_not_meet"]]);
  await pipeline.archiveSimulation(t1, S.down);
  await rejectsWith(pipeline.readMetrics(o, S.down), "not_found");
  await rejectsWith(pipeline.archiveSimulation(t1, S.down), "simulation_state");
  await rejectsWith(pipeline.grantConsent(t1, S.down, { metrics: [status], recipient: o.accountId, expires: inDays(10) }), "simulation_state");
  assert.equal(await n("SELECT count(*) AS n FROM consent WHERE simulation_id = $1 AND revoked_at IS NULL", [S.down]), 0);
});
