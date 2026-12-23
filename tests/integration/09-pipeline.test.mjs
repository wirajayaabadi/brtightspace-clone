// MAT-10, OPP-01..03: candidates, promotion with holds, duplicate prevention, the dealer's word per unit,
// owner, follow-up activities, site survey, manual transitions with reasons, and who reads what.
// The tests bring their own units on synthetic station S1 (dealer 01 holds the mandate) and a format of Brand Uji.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND, UNIT } from "../../scripts/db/seed.mjs";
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
const req = (criterion, operator, value, kind = "preference") => ({ criterion, operator, value, kind });
const RULES = [req("size_m2", "min", { value: 6 }, "mandatory"), req("annual_rent", "max", { value: 60_000_000 }, "mandatory")];
const PERIOD = { start: "2027-03-01", end: "2030-03-01" };
const opportunities = () => n("SELECT count(*) AS n FROM opportunity");
const notified = (accountId, key) => n("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = $2", [accountId, key]);

const S = { unit: {} };
async function makeUnit(code, spec, annualTariff) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, S.s1.id, { spaceCode: code, label: `Unit uji ${code}`, ...spec });
  if (annualTariff) await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: annualTariff, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M4: tersedia" });
  inventory.touchCatalog();
  return unitId;
}
const promoteInput = async (units, extra = {}) => ({ brief: S.briefId, units, ...PERIOD, owner: (await officer()).accountId, action: "Hubungi PIC tenant untuk jadwal survei lokasi", ...extra });

before(async () => {
  S.s1 = await station("S1");
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
  S.unit.a = await makeUnit("M4-A", { sizeM2: 12, electricityW: 2200, position: "inside" }, 30_000_000);
  S.unit.b = await makeUnit("M4-B", { sizeM2: 14, electricityW: 2200, position: "inside" }, 42_000_000);
  S.unit.c = await makeUnit("M4-C", { sizeM2: 10, electricityW: 2200, position: "outside" }, 24_000_000);
  S.unit.dear = await makeUnit("M4-MAHAL", { sizeM2: 12, electricityW: 2200, position: "inside" }, 90_000_000);
  // Too small for the brief: fails a mandatory requirement that both sides know.
  S.unit.small = await makeUnit("M4-KECIL", { sizeM2: 4, electricityW: 2200, position: "inside" }, 20_000_000);
  S.unit.late = await makeUnit("M4-BELUM-DINILAI", { sizeM2: 12, electricityW: 2200, position: "inside" }, 30_000_000);
  const t1 = await tenant1();
  const format = await partner.createFormat(t1, BRAND.uji, { name: "Kios Pipeline Uji" });
  const draft = await partner.saveBriefDraft(t1, format.id, { title: "Kebutuhan Kios Pipeline (uji M4)", requirements: RULES });
  S.formatId = format.id;
  S.draftId = draft.id;
});

test("AC-064, AC-053: an Eligible result and a shortlist entry are candidates, never opportunities, until somebody promotes them", async () => {
  const t1 = await tenant1(), o = await officer();
  // A draft brief cannot be promoted from.
  await rejectsWith(pipeline.promote(o, { brief: S.draftId, units: [S.unit.a], ...PERIOD, owner: o.accountId, action: "Tindak lanjut pertama" }), "brief_not_confirmed");
  await partner.confirmBrief(t1, S.draftId);
  S.briefId = S.draftId;
  const before = await opportunities();
  const ref = await intelligence.runMatching(t1, { brief: S.briefId, mode: "official", units: [S.unit.a, S.unit.b, S.unit.c, S.unit.dear, S.unit.small, UNIT.X] });
  S.runId = ref.runId;
  const results = new Map((await intelligence.listRunResults(t1, ref.runId, { limit: 100 })).items.map((r) => [r.unit.uuid, r.eligibility]));
  assert.equal(results.get(S.unit.a), "eligible");
  assert.equal(results.get(S.unit.dear), "ineligible");
  // The evaluation alone creates nothing in the pipeline.
  assert.equal(await opportunities(), before);
  // Neither does saving a result to the shortlist.
  const publicId = (await inventory.loadCatalog(db)).lahan.find((l) => l.uuid === S.unit.a).id;
  assert.equal((await inventory.addToShortlist(t1, publicId)).added, true);
  assert.equal(await opportunities(), before);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event"), 0);

  // Each side reads its own evaluation. The tenant-side run applies the tenant's private requirement, so it gives NFR
  // no candidate and no ground to promote: NFR evaluates the brief itself, without the private requirement.
  assert.equal((await pipeline.listCandidates(o, { briefId: S.briefId })).length, 0, "a tenant-side run is not read by NFR");
  S.nfrRunId = (await intelligence.runMatching(o, { brief: S.briefId, mode: "official", units: [S.unit.a, S.unit.b, S.unit.c, S.unit.dear, S.unit.small, UNIT.X] })).runId;
  assert.notEqual(S.nfrRunId, S.runId);
  assert.equal(await opportunities(), before);

  const candidates = await pipeline.listCandidates(o, { briefId: S.briefId });
  const ids = candidates.map((c) => c.unit.id);
  for (const u of [S.unit.a, S.unit.b, S.unit.c]) assert.ok(ids.includes(u), "eligible unit is a candidate");
  assert.ok(!ids.includes(S.unit.small), "an ineligible result is not a candidate");
  // The rent limit is the tenant's private requirement. NFR's evaluation leaves it out, so the dear unit is a
  // candidate for NFR and not for the tenant; NFR learns nothing about the limit from its own list.
  assert.ok(ids.includes(S.unit.dear), "NFR's side does not apply the private rent limit");
  const own = (await pipeline.listCandidates(t1, { briefId: S.briefId })).map((c) => c.unit.id);
  assert.ok(own.includes(S.unit.a) && !own.includes(S.unit.dear) && !own.includes(S.unit.small), "the tenant's side applies its own limit");
  assert.deepEqual(candidates.find((c) => c.unit.id === S.unit.a).holds, []);
  assert.equal(candidates.find((c) => c.unit.id === S.unit.a).annualRent, 30_000_000);
  // The tenant sees the candidates of its own brief; another tenant sees none of them; a dealer and the administrator are refused.
  assert.ok((await pipeline.listCandidates(t1, { briefId: S.briefId })).length >= 3);
  assert.equal((await pipeline.listCandidates(await tenant2(), { briefId: S.briefId })).length, 0);
  await rejectsWith(pipeline.listCandidates(await dealer1()), "forbidden");
  await rejectsWith(pipeline.listCandidates(await admin()), "forbidden");

  const made = await pipeline.promote(o, await promoteInput([S.unit.a, S.unit.b]));
  assert.deepEqual({ state: made.state, existing: made.existing }, { state: "qualified", existing: false });
  S.id = made.id;
  assert.equal(await opportunities(), before + 1);
  const row = await one("SELECT status, lead_source, created_role, brief_version, interest_count FROM opportunity WHERE id = $1", [made.id]);
  assert.deepEqual(row, { status: "qualified", lead_source: "matching", created_role: "officer", brief_version: 1, interest_count: 1 });
  // The promotion is a recorded act of a named person.
  const event = await one("SELECT kind, to_state, actor_role FROM opportunity_event WHERE opportunity_id = $1", [made.id]);
  assert.deepEqual(event, { kind: "promoted", to_state: "qualified", actor_role: "officer" });
  assert.equal(await auditCount("opportunity.promote"), 1);
  // What was promoted is no longer a candidate; the third eligible unit still is.
  const after = (await pipeline.listCandidates(o, { briefId: S.briefId })).map((c) => c.unit.id);
  assert.ok(!after.includes(S.unit.a) && !after.includes(S.unit.b) && after.includes(S.unit.c));
  // The dealer that holds the mandate is asked to confirm its space.
  assert.equal(await notified((await dealer1()).accountId, "notification.opportunity_confirm_unit"), 1);
});

test("OPP-01: promotion is held while the mandate, the evaluation or a mandatory requirement is unclear", async () => {
  const o = await officer();
  const count = await opportunities();
  const held = async (units, hold, extra = {}) => {
    await assert.rejects(pipeline.promote(o, await promoteInput(units, extra)), (e) => {
      assert.equal(e.code, "opportunity_hold", `expected opportunity_hold, got ${e.code}`);
      assert.ok(String(e.message).includes(hold), `${e.message} should name ${hold}`);
      return true;
    });
  };
  await held([S.unit.c, S.unit.small], `not_eligible:ineligible@${S.unit.small}`);
  await held([S.unit.late], `not_evaluated@${S.unit.late}`);
  // Unit X stands on station S2, where nobody holds a mandate.
  await held([UNIT.X], `no_mandate_holder@${UNIT.X}`);
  assert.equal(await auditCount("opportunity.promote", "denied"), 3);
  // On the tenant's side the dear unit fails the tenant's own rent limit: the tenant cannot state interest in it.
  await assert.rejects(pipeline.promote(await tenant1(), await promoteInput([S.unit.dear])), (e) => e.code === "opportunity_hold" && String(e.message).includes(`not_eligible:ineligible@${S.unit.dear}`));
  assert.equal(await opportunities(), count);
  await fieldError(pipeline.promote(o, await promoteInput([S.unit.c], { start: "2030-03-01", end: "2027-03-01" })), "end", "validation.period_order");
  await fieldError(pipeline.promote(o, await promoteInput([S.unit.c], { start: "2020-01-01", end: "2021-01-01" })), "end", "validation.period_past");
  await fieldError(pipeline.promote(o, await promoteInput([])), "units", "validation.required");
  await fieldError(pipeline.promote(o, await promoteInput([S.unit.c], { owner: (await dealer1()).accountId })), "owner", "validation.owner");
  await fieldError(pipeline.promote(o, await promoteInput([S.unit.c], { owner: (await tenant2()).accountId })), "owner", "validation.owner");
  await fieldError(pipeline.promote(o, await promoteInput(["00000000-0000-4000-8000-00000000ffff"])), "units", "validation.unit_unknown");
  // Who may promote: NFR and the tenant's own PIC. Not another tenant, not a dealer, not the administrator.
  await rejectsWith(pipeline.promote(await tenant2(), await promoteInput([S.unit.c])), "not_found");
  await rejectsWith(pipeline.promote(await dealer1(), await promoteInput([S.unit.c])), "forbidden");
  await rejectsWith(pipeline.promote(await admin(), await promoteInput([S.unit.c])), "forbidden");
  assert.equal(await opportunities(), count);
});

test("AC-065: promoting the same format, period and units again, in another order, opens the existing case and records the interest", async () => {
  const t1 = await tenant1(), o = await officer();
  const count = await opportunities();
  const again = await pipeline.promote(t1, await promoteInput([S.unit.b, S.unit.a]));
  assert.deepEqual(again, { id: S.id, state: "qualified", existing: true });
  assert.equal(await opportunities(), count);
  assert.equal((await one("SELECT interest_count FROM opportunity WHERE id = $1", [S.id])).interest_count, 2);
  assert.equal(await n("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'interest' AND actor_role = 'tenant'", [S.id]), 1);
  assert.equal(await notified(o.accountId, "notification.opportunity_interest"), 1);
  // Another period or another set of units is another case.
  const other = await pipeline.promote(t1, await promoteInput([S.unit.c], { owner: t1.accountId }));
  assert.equal(other.existing, false);
  S.single = other.id;
  assert.equal((await one("SELECT lead_source FROM opportunity WHERE id = $1", [other.id])).lead_source, "tenant_interest");
  assert.equal(await opportunities(), count + 1);
  // The database itself refuses a twin of an active combination.
  const key = (await one("SELECT combination_key FROM opportunity WHERE id = $1", [S.id])).combination_key;
  await assert.rejects(db.query(
    `INSERT INTO opportunity (organization_id, brand_id, format_id, brief_id, brief_version, owner_account, period_from, period_to, lead_source, next_action, combination_key, created_by, created_role)
     SELECT organization_id, brand_id, format_id, brief_id, brief_version, owner_account, period_from, period_to, lead_source, next_action, $2, created_by, created_role FROM opportunity WHERE id = $1`, [S.id, key]), /opportunity_active_combination_idx/);
});

test("OPP-01: each party reads the case in its own scope", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const nfr = await pipeline.getOpportunity(o, S.id);
  assert.equal(nfr.party, "nfr");
  assert.deepEqual(nfr.units.map((u) => u.unitId).sort(), [S.unit.a, S.unit.b].sort());
  assert.deepEqual(nfr.summary.annualRent, { known: 72_000_000, unknown: 0 });
  assert.deepEqual(nfr.proposalBlockers, ["dealer_confirmation_pending"]);
  assert.ok(nfr.units.every((u) => u.eligibility === "eligible" && u.rentFinal === true && u.changed.length === 0));
  const tenant = await pipeline.getOpportunity(t1, S.id);
  assert.equal(tenant.party, "tenant_pic");
  assert.deepEqual(tenant.can, { manage: false, close: true, advance: false, cancel: false });
  // The stored score is NFR's own evaluation: NFR reads it, the tenant reads that the units are Eligible and no score.
  assert.ok(nfr.units.every((u) => typeof u.score === "number"));
  assert.ok(tenant.units.every((u) => u.eligibility === "eligible" && u.score === null));
  // The dealer sees its units, without the matching score of the tenant's brief.
  const dealer = await pipeline.getOpportunity(d1, S.id);
  assert.equal(dealer.party, "dealer");
  assert.ok(dealer.units.length === 2 && dealer.units.every((u) => u.score === null && u.eligibility === null && u.mayDecide));
  await rejectsWith(pipeline.getOpportunity(await tenant2(), S.id), "not_found");
  await rejectsWith(pipeline.getOpportunity(await dealer2(), S.id), "not_found");
  await rejectsWith(pipeline.getOpportunity(await admin(), S.id), "not_found");
  assert.deepEqual((await pipeline.listOpportunities(await tenant2())).items, []);
  assert.deepEqual((await pipeline.listOpportunities(await dealer2())).items, []);
  await rejectsWith(pipeline.listOpportunities(await admin()), "forbidden");
  assert.deepEqual((await pipeline.listOpportunities(t1)).items.map((x) => x.id).sort(), [S.id, S.single].sort());
  assert.ok((await pipeline.listOpportunities(d1)).items.some((x) => x.id === S.id));
  assert.equal((await pipeline.listOpportunities(o, { state: "qualified" })).items.length, 2);
  assert.equal((await pipeline.listOpportunities(o, { state: "lost" })).items.length, 0);
});

test("OPP-01: owner, next action, follow-up activities and a site survey are kept on the timeline", async () => {
  const o = await officer(), m = await manager(), t1 = await tenant1();
  await rejectsWith(pipeline.assignOwner(t1, S.id, { owner: m.accountId, reason: "Uji: tenant tidak menetapkan pemilik" }), "forbidden");
  const first = await pipeline.getOpportunity(o, S.id);
  await rejectsWith(pipeline.assignOwner(m, S.id, { owner: m.accountId, reason: "Uji: versi lama ditolak" }, {}, first.summary.version - 1), "version_mismatch");
  await pipeline.assignOwner(m, S.id, { owner: m.accountId, reason: "Uji: Manager mengambil alih kasus prioritas" });
  assert.equal((await pipeline.getOpportunity(o, S.id)).summary.owner.id, m.accountId);
  await pipeline.assignOwner(m, S.id, { owner: o.accountId, reason: "Uji: dikembalikan ke Officer" });
  await pipeline.setNextAction(o, S.id, { action: "Kirim ringkasan unit ke PIC tenant", due: "2020-01-05" });
  assert.equal((await pipeline.getOpportunity(o, S.id)).summary.overdue, true);

  await fieldError(pipeline.addActivity(o, S.id, { kind: "site_survey", title: "Survei lokasi unit A" }), "unit", "validation.required");
  await fieldError(pipeline.addActivity(o, S.id, { kind: "site_survey", title: "Survei lokasi unit lain", unit: S.unit.c }), "unit", "validation.unit_unknown");
  await rejectsWith(pipeline.addActivity(t1, S.id, { kind: "call", title: "Telepon dari tenant" }), "forbidden");
  const call = await pipeline.addActivity(o, S.id, { kind: "call", title: "Telepon PIC tenant", dueOn: "2027-01-10" });
  const survey = await pipeline.addActivity(o, S.id, { kind: "site_survey", title: "Survei lokasi unit A", unit: S.unit.a, dueOn: "2027-01-15", shared: true });
  S.surveyB = (await pipeline.addActivity(o, S.id, { kind: "site_survey", title: "Survei lokasi unit B", unit: S.unit.b, shared: true })).id;
  // A survey is closed with a result; a finding that was not observed stays empty instead of becoming a rating.
  await fieldError(pipeline.completeActivity(o, survey.id, { outcome: "Kunjungan selesai" }), "surveyResult", "validation.required");
  await pipeline.completeActivity(o, survey.id, { outcome: "Akses kendaraan baik, listrik perlu penambahan daya", surveyResult: "conditional", access: "good", utilities: "fair", visibility: "", measuredSizeM2: 11.5 });
  await pipeline.completeActivity(o, call.id, { outcome: "PIC meminta proposal tertulis" });
  await rejectsWith(pipeline.completeActivity(o, call.id, { outcome: "Dicatat dua kali" }), "opportunity_state");
  const stored = await one("SELECT status, survey_result, survey_findings FROM opportunity_activity WHERE id = $1", [survey.id]);
  assert.deepEqual(stored, { status: "done", survey_result: "conditional", survey_findings: { access: "good", utilities: "fair", measuredSizeM2: 11.5 } });
  // A conditional survey closes nothing by itself.
  assert.equal((await one("SELECT state FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [S.id, S.unit.a])).state, "active");

  const nfr = await pipeline.getOpportunity(o, S.id);
  assert.equal(nfr.activities.length, 3);
  assert.ok(nfr.timeline.some((e) => e.kind === "owner_changed" && e.internal) && nfr.timeline.some((e) => e.kind === "survey_recorded"));
  // The tenant reads what was shared with the parties: the surveys, not the internal call, the owner change or the next-action notes.
  const tenant = await pipeline.getOpportunity(t1, S.id);
  assert.deepEqual(tenant.activities.map((a) => a.kind), ["site_survey", "site_survey"]);
  assert.ok(tenant.timeline.every((e) => !e.internal && !["owner_changed", "next_action"].includes(e.kind)));
  assert.ok(tenant.timeline.filter((e) => e.actorRole === "officer").every((e) => e.actorName === null), "a tenant is not shown which NFR employee acted");
});

test("AC-066: a dealer's refusal stops follow-up on its unit only, keeps the reason, and tells the owner", async () => {
  const o = await officer(), d1 = await dealer1(), t1 = await tenant1();
  await rejectsWith(pipeline.decideUnit(await dealer2(), S.id, S.unit.b, { decision: "decline", reason: "Uji: bukan pemegang mandat" }), "not_found");
  await rejectsWith(pipeline.decideUnit(o, S.id, S.unit.b, { decision: "confirm" }), "forbidden");
  await rejectsWith(pipeline.decideUnit(t1, S.id, S.unit.b, { decision: "confirm" }), "forbidden");
  await fieldError(pipeline.decideUnit(d1, S.id, S.unit.b, { decision: "decline", reason: "" }), "reason", "validation.reason");
  const declined = await pipeline.decideUnit(d1, S.id, S.unit.b, { decision: "decline", reason: "Unit B akan dipakai gudang pelumas mulai 2027" });
  assert.deepEqual(declined, { dealerState: "declined", state: "qualified" });
  const unit = await one("SELECT state, dealer_state, dealer_reason FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [S.id, S.unit.b]);
  assert.deepEqual(unit, { state: "declined", dealer_state: "declined", dealer_reason: "Unit B akan dipakai gudang pelumas mulai 2027" });
  // The follow-up planned for that unit stops; the case and its other unit carry on.
  assert.equal((await one("SELECT status FROM opportunity_activity WHERE id = $1", [S.surveyB])).status, "cancelled");
  assert.equal(await notified(o.accountId, "notification.opportunity_unit_declined"), 1);
  await rejectsWith(pipeline.decideUnit(d1, S.id, S.unit.b, { decision: "confirm" }), "opportunity_state");
  await rejectsWith(pipeline.addActivity(o, S.id, { kind: "site_survey", title: "Survei ulang unit B", unit: S.unit.b }), "opportunity_state");
  const confirmed = await pipeline.decideUnit(d1, S.id, S.unit.a, { decision: "confirm" });
  assert.deepEqual(confirmed, { dealerState: "confirmed", state: "qualified" });
  const view = await pipeline.getOpportunity(o, S.id);
  assert.deepEqual(view.proposalBlockers, []);
  assert.deepEqual(view.summary.annualRent, { known: 30_000_000, unknown: 0 });
  // The reason is on the timeline for the parties of the case.
  const tenantView = await pipeline.getOpportunity(t1, S.id);
  assert.ok(tenantView.timeline.some((e) => e.kind === "unit_declined" && e.reason === "Unit B akan dipakai gudang pelumas mulai 2027"));
  // A mandate that ended no longer decides, even for a dealer that could a moment ago.
  await db.query("UPDATE mandate SET ends_at = starts_at + interval '1 millisecond' WHERE station_id = $1", [S.s1.id]);
  try {
    await rejectsWith(pipeline.decideUnit(d1, S.single, S.unit.c, { decision: "confirm" }), "not_found");
  } finally {
    await db.query("UPDATE mandate SET ends_at = NULL WHERE station_id = $1", [S.s1.id]);
  }
  // When the dealer refuses the last unit of a case, the case is lost for that reason.
  const last = await pipeline.decideUnit(d1, S.single, S.unit.c, { decision: "decline", reason: "Unit C ditarik dari penawaran" });
  assert.deepEqual(last, { dealerState: "declined", state: "lost" });
  assert.deepEqual(await one("SELECT status, closed_reason_code FROM opportunity WHERE id = $1", [S.single]), { status: "lost", closed_reason_code: "dealer_declined" });
});

test("OPP-01: only real transitions can be recorded by hand, each closing with a reason", async () => {
  const o = await officer(), t1 = await tenant1(), d1 = await dealer1();
  const REASON = "Uji integrasi: alasan perubahan status.";
  const problem = async (actor, target, code, detail, extra = {}) => {
    await assert.rejects(pipeline.transitionOpportunity(actor, S.id, { target, reason: REASON, ...extra }), (e) => {
      assert.equal(e.code, code, `expected ${code}, got ${e.code}`);
      if (detail) assert.equal(e.message, detail);
      return true;
    });
  };
  // Proposed needs a sent proposal. Since M5 the steps after negotiation follow an agreed offer, a reservation and a signed contract, never a hand-made transition.
  await problem(o, "proposed", "transition_invalid", "needs_sent_proposal");
  await problem(o, "negotiating", "transition_invalid", "needs_sent_proposal");
  await problem(o, "selected", "transition_invalid", "needs_agreed_offer");
  await problem(o, "reserved", "transition_invalid", "needs_reservation");
  await problem(o, "won", "transition_invalid", "needs_signed_contract");
  await problem(o, "menang", "transition_invalid", "unknown_target");
  await problem(t1, "cancelled", "transition_invalid", "nfr_only", { reasonCode: "duplicate" });
  await problem(d1, "lost", "forbidden");
  await rejectsWith(pipeline.transitionOpportunity(await tenant2(), S.id, { target: "lost", reason: REASON }), "not_found");
  await fieldError(pipeline.transitionOpportunity(o, S.id, { target: "lost", reason: "x" }), "reason", "validation.reason");
  await fieldError(pipeline.transitionOpportunity(o, S.id, { target: "lost", reason: REASON, reasonCode: "duplicate" }), "reasonCode", "validation.invalid");
  await fieldError(pipeline.transitionOpportunity(t1, S.id, { target: "lost", reason: REASON, reasonCode: "no_response" }), "reasonCode", "validation.invalid");
  assert.equal((await one("SELECT status FROM opportunity WHERE id = $1", [S.id])).status, "qualified");
  // Nothing above made a hold, an allocation or a contract.
  assert.equal(await n("SELECT count(*) AS n FROM allocation WHERE unit_id = ANY($1::uuid[])", [[S.unit.a, S.unit.b, S.unit.c]]), 0);

  const cancelled = await pipeline.transitionOpportunity(o, S.id, { target: "cancelled", reason: "Brief akan direvisi oleh tenant", reasonCode: "brief_revoked" });
  assert.equal(cancelled.state, "cancelled");
  const row = await one("SELECT status, closed_reason_code, closed_reason, closed_by FROM opportunity WHERE id = $1", [S.id]);
  assert.deepEqual(row, { status: "cancelled", closed_reason_code: "brief_revoked", closed_reason: "Brief akan direvisi oleh tenant", closed_by: o.accountId });
  await problem(o, "lost", "opportunity_state", "closed");
  await rejectsWith(pipeline.setNextAction(o, S.id, { action: "Tindak lanjut setelah ditutup" }), "opportunity_state");
  // History stays readable after closing, and the units are candidates again.
  const view = await pipeline.getOpportunity(t1, S.id);
  assert.equal(view.summary.state, "cancelled");
  assert.ok(view.timeline.some((e) => e.kind === "transition" && e.to === "cancelled" && e.reasonCode === "brief_revoked"));
  assert.ok((await pipeline.listCandidates(o, { briefId: S.briefId })).some((c) => c.unit.id === S.unit.a));
  // A closed case does not block a new one for the same combination.
  const reopened = await pipeline.promote(o, await promoteInput([S.unit.a, S.unit.b]));
  assert.equal(reopened.existing, false);
  assert.notEqual(reopened.id, S.id);
  // The tenant records its own refusal.
  const lost = await pipeline.transitionOpportunity(t1, reopened.id, { target: "lost", reason: "Lokasi lain sudah dipilih manajemen" });
  assert.equal(lost.state, "lost");
  assert.equal((await one("SELECT closed_reason_code FROM opportunity WHERE id = $1", [reopened.id])).closed_reason_code, "tenant_declined");
});

test("OPP-01: a stale evaluation holds promotion until the brief is evaluated again", async () => {
  const o = await officer();
  await db.query("UPDATE match_run SET stale_reason = 'data_changed', stale_at = now() WHERE id = $1", [S.nfrRunId]);
  await assert.rejects(pipeline.promote(o, await promoteInput([S.unit.a], { start: "2028-01-01", end: "2029-01-01" })), (e) => e.code === "opportunity_hold" && String(e.message).includes("evaluation_stale"));
  assert.equal((await pipeline.listCandidates(o, { briefId: S.briefId })).length, 0);
  await db.query("UPDATE match_run SET stale_reason = NULL, stale_at = NULL WHERE id = $1", [S.nfrRunId]);
});
