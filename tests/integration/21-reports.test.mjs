// M6-3 and M6-4 • Reports, attribution, business measures and the role dashboards (BI-01, BI-02, BI-04,
// BI-06; G07). The database holds the rows of the earlier test files, so every count is compared
// with a reading taken before the step under test.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as monitoring from "../../src/modules/monitoring/index.ts";
import { auditCount, closePool, rejectsWith, station } from "./helpers.mjs";
import { admin, briefFor, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, officer, one, smallMarketGroup, tenant1, verifiedTenant } from "./m5-helpers.mjs";
import { contractFromLead, shift, signedContract, TODAY } from "./m6-helpers.mjs";

after(closePool);
const S = { unit: {}, c: {} };
const portfolio = async (filter = {}) => monitoring.portfolioReport(await officer(), filter);
const pipeline = async (filter = {}) => monitoring.whenAvailable(monitoring.pipelineReport(await officer(), filter));
const NOTE = "Uji M6: dicek di lokasi, sesuai denah.";
const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const tile = (dash, section, key) => dash.sections.find((s) => s.key === section).tiles.find((t) => t.key === key)?.value;

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  S.pipelineBefore = await pipeline();
  for (const key of ["a", "b", "c", "u", "gen", "ast", "org", "unk", "wait"]) S.unit[key] = await makeUnit(S.s1.id, `RP-${key.toUpperCase()}`);
  S.t1 = await tenant1();
  S.tB = (await verifiedTenant("PT Uji Laporan Beta")).actor;
  S.brief = (await briefFor(S.t1, BRAND.uji, "Kios Laporan Uji", Object.values(S.unit))).briefId;
});

test("reports, measures and attribution are NFR's to read; a party and an administrator are refused", async () => {
  for (const actor of [S.t1, S.tB, await dealer1(), await dealer2(), await admin()]) {
    await rejectsWith(monitoring.portfolioReport(actor), "forbidden");
    await rejectsWith(monitoring.pipelineReport(actor), "forbidden");
    await rejectsWith(monitoring.businessMeasures(actor), "forbidden");
    await rejectsWith(monitoring.listAttributions(actor), "forbidden");
  }
  for (const actor of [await officer(), await manager()]) assert.equal((await monitoring.portfolioReport(actor)).asOf, TODAY);
  assert.equal(await auditCount("report.read", "denied") >= 15, true);
});

test("AC-086, BR-086: occupancy is read with its denominator, the conflicts left out of it and the reference day", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const start = await portfolio();
  // The basis and the day travel with the figure.
  assert.equal(start.asOf, TODAY);
  assert.match(start.basis, /occupied_units \/ verified_eligible_units_on_reference_date/);
  assert.equal(start.occupancy.excluded.total, start.occupancy.excluded.conflict + start.occupancy.excluded.unverified + start.occupancy.excluded.parent);
  assert.equal(start.units, start.occupancy.eligible + start.occupancy.excluded.total);

  // Three units are verified by a person with authority and observed: two occupied, one vacant.
  for (const key of ["a", "b", "c"]) await inventory.verifyUnit(o, S.unit[key], { note: NOTE });
  await inventory.recordOccupancy(d1, S.unit.a, { state: "occupied", occupantLabel: "Penyewa uji A" });
  await inventory.recordOccupancy(d1, S.unit.b, { state: "vacant" });
  await inventory.recordOccupancy(d1, S.unit.c, { state: "occupied", occupantLabel: "Penyewa uji C" });
  const clean = await portfolio();
  assert.deepEqual([clean.occupancy.eligible - start.occupancy.eligible, clean.occupancy.occupied - start.occupancy.occupied, clean.occupancy.vacant - start.occupancy.vacant, clean.occupancy.excluded.unverified - start.occupancy.excluded.unverified],
    [3, 2, 1, -3]);

  // Unit C gets a contract, then its size is disputed while committed: an open issue holds it (a conflict).
  S.c.c = await signedContract(S.t1, S.brief, S.unit.c);
  const covered = await portfolio();
  assert.deepEqual([covered.occupancy.covered - clean.occupancy.covered, covered.occupancy.coveredOutside - clean.occupancy.coveredOutside], [1, 0]);
  const change = await inventory.updateUnit(d1, S.unit.c, { sizeM2: 20, reason: "Uji M6: ukuran lapangan berbeda dari kontrak." });
  assert.equal(change.state, "review");
  const held = await portfolio();
  // Two valid units and one conflict: the conflict left the denominator and is counted beside it.
  assert.deepEqual([held.occupancy.eligible - start.occupancy.eligible, held.occupancy.occupied - start.occupancy.occupied, held.occupancy.vacant - start.occupancy.vacant, held.occupancy.excluded.conflict - start.occupancy.excluded.conflict],
    [2, 1, 1, 1]);
  // Its contract is still a fact: covered, outside the denominator.
  assert.deepEqual([held.occupancy.covered - clean.occupancy.covered, held.occupancy.coveredOutside - clean.occupancy.coveredOutside], [0, 1]);
  assert.equal(held.occupancy.rate, held.occupancy.occupied / held.occupancy.eligible);
  assert.equal(held.units, held.occupancy.eligible + held.occupancy.excluded.total);
  // An unverified unit never entered it.
  assert.equal(await n("SELECT count(*) AS n FROM unit WHERE id = $1 AND verification = 'unverified'", [S.unit.u]), 1);
});

test("a combined unit is not counted on top of its parts", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const start = await portfolio();
  const area = await inventory.createArea(d1, S.s1.id, { label: "Area uji laporan", position: "outside", cells: [{ label: "RP-P", sizeM2: 10 }, { label: "RP-Q", sizeM2: 14 }] });
  const ids = [];
  for (const [code, cells] of [["RP-P", [area.cellIds[0]]], ["RP-Q", [area.cellIds[1]]], ["RP-PQ", area.cellIds]]) ids.push((await inventory.createUnit(d1, S.s1.id, { spaceCode: code, label: `Unit ${code}`, cellIds: cells })).unitId);
  for (const id of ids) await inventory.verifyUnit(o, id, { note: NOTE });
  await inventory.recordOccupancy(d1, ids[2], { state: "occupied", occupantLabel: "Penyewa gabungan" });
  const now = await portfolio();
  assert.deepEqual([now.units - start.units, now.occupancy.eligible - start.occupancy.eligible, now.occupancy.excluded.parent - start.occupancy.excluded.parent, now.occupancy.occupied - start.occupancy.occupied], [3, 2, 1, 0]);
});

test("G07: one level down by scope, and every level adds up to the figure above it", async () => {
  const all = await portfolio();
  assert.deepEqual([all.drill.by, all.drill.truncated], ["city", false]);
  const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);
  assert.deepEqual([sum(all.drill.rows, "units"), sum(all.drill.rows, "eligible"), sum(all.drill.rows, "occupied"), sum(all.drill.rows, "excluded")], [all.units, all.occupancy.eligible, all.occupancy.occupied, all.occupancy.excluded.total]);
  const city = all.drill.rows.find((r) => r.key === "kota-simulasi");
  const region = await portfolio({ region: "kota-simulasi" });
  assert.deepEqual([region.region.key, region.drill.by, region.units, region.occupancy.eligible], ["kota-simulasi", "station", city.units, city.eligible]);
  assert.deepEqual([sum(region.drill.rows, "units"), sum(region.drill.rows, "eligible")], [region.units, region.occupancy.eligible]);
  const here = region.drill.rows.find((r) => r.key === S.s1.id);
  assert.equal(here.name.includes(S.s1.number), true);
  assert.equal(here.units, await n("SELECT count(*) AS n FROM unit WHERE station_id = $1 AND lifecycle = 'active'", [S.s1.id]));
  // The economic values of a region are those of its stations.
  assert.equal(region.economics.contracted.contracts <= all.economics.contracted.contracts, true);
  await fieldError(portfolio({ region: "kota-yang-tidak-ada" }), "region", "validation.invalid");
});

test("AC-085, BR-085: signed without an opening is a contract and not an operating outlet", async () => {
  const o = await officer();
  const start = { p: await portfolio(), l: await pipeline() };
  S.c.wait = await signedContract(S.t1, S.brief, S.unit.wait);
  const signed = { p: await portfolio(), l: await pipeline() };
  // The contract report moved; the outlet report did not.
  assert.deepEqual([signed.p.contracts.inForce - start.p.contracts.inForce, signed.p.contracts.active - start.p.contracts.active, signed.p.contracts.signedNotOpened - start.p.contracts.signedNotOpened, signed.p.outlets.operating - start.p.outlets.operating],
    [1, 1, 1, 0]);
  assert.deepEqual([signed.l.won - start.l.won, signed.l.activated - start.l.activated, signed.l.opened - start.l.opened, signed.l.signedNotOpened - start.l.signedNotOpened], [1, 1, 0, 1]);
  // Preparing the outlet is still not an opening.
  await monitoring.onboardOutlet(o, S.c.wait.id, {});
  const preparing = await portfolio();
  assert.deepEqual([preparing.outlets.onboarding - signed.p.outlets.onboarding, preparing.outlets.operating - signed.p.outlets.operating, preparing.contracts.signedNotOpened - signed.p.contracts.signedNotOpened], [1, 0, 0]);
  // A person records the opening: now it operates, and it is no longer "signed, not opened".
  const opening = await monitoring.recordOpening(o, S.c.wait.id, { opened: TODAY });
  const open = { p: await portfolio(), l: await pipeline() };
  assert.deepEqual([open.p.outlets.operating - signed.p.outlets.operating, open.p.outlets.onboarding - signed.p.outlets.onboarding, open.p.contracts.signedNotOpened - signed.p.contracts.signedNotOpened, open.p.contracts.inForce - signed.p.contracts.inForce], [1, 0, -1, 0]);
  assert.deepEqual([open.l.opened - signed.l.opened, open.l.won - signed.l.won, open.l.signedNotOpened - signed.l.signedNotOpened], [1, 0, -1]);
  // Nobody classified it yet: it is reported with the unknown ones, not left out.
  assert.deepEqual([open.l.attribution.unclassified - signed.l.attribution.unclassified, open.l.unknown - signed.l.unknown], [1, 1]);
  S.openingWait = opening.openingId;
  // An outlet seen closed leaves the operating count and stays on record.
  await monitoring.recordObservation(o, opening.outletId, { observed: TODAY, status: "paused", note: "Uji: tutup sementara untuk renovasi." });
  const paused = await portfolio();
  assert.deepEqual([paused.outlets.operating - open.p.outlets.operating, paused.outlets.paused - open.p.outlets.paused], [-1, 1]);
});

test("AC-090, BR-090: a day before the first record answers 'data not available yet', never zeros", async () => {
  const o = await officer();
  const now = await portfolio();
  const early = dayBefore(now.historyStart);
  await assert.rejects(monitoring.portfolioReport(o, { asOf: early }), (e) => {
    assert.deepEqual([e.code, e.status, e.message, e.fieldErrors.asOf], ["history_unavailable", 422, now.historyStart, "validation.before_history"]);
    return true;
  });
  // The first day on record can be asked for; a day to come cannot; nonsense is refused as input.
  assert.equal((await monitoring.portfolioReport(o, { asOf: now.historyStart })).asOf, now.historyStart);
  await fieldError(monitoring.portfolioReport(o, { asOf: shift(1) }), "asOf", "validation.date_not_future");
  await fieldError(monitoring.portfolioReport(o, { asOf: "23-12-2026" }), "asOf", "validation.date");
  // The pipeline has its own first day.
  const all = await pipeline();
  await failsWith(monitoring.pipelineReport(o, { start: dayBefore(dayBefore(all.historyStart)), end: dayBefore(all.historyStart) }), "history_unavailable", all.historyStart);
  // A window that starts too early is answered from the first record on, and says so.
  const partial = await pipeline({ start: dayBefore(all.historyStart), end: TODAY });
  assert.deepEqual([partial.partial, partial.start, partial.created], [true, all.historyStart, all.created]);
  assert.equal((await pipeline({ start: all.historyStart, end: TODAY })).partial, false);
  await fieldError(monitoring.pipelineReport(o, { start: TODAY, end: all.historyStart === TODAY ? dayBefore(TODAY) : all.historyStart }), "end", "validation.requirement_range");
  await fieldError(monitoring.pipelineReport(o, { end: shift(3) }), "end", "validation.date_not_future");

  // An observation dated in the past moves the first day back, and a report for that day reads what was known then.
  await inventory.recordOccupancy(await dealer1(), S.unit.a, { state: "vacant", observedOn: shift(-10), note: "Uji: catatan lama, direkam terlambat." });
  const past = await portfolio({ asOf: shift(-5) });
  assert.deepEqual([past.asOf, past.readAsOfToday, past.historyStart <= shift(-10)], [shift(-5), ["hold", "lifecycle"], true]);
  // Nothing was signed, opened or received five days ago in this database.
  assert.deepEqual([past.contracts.inForce, past.outlets.operating, past.economics.realized.events, past.economics.contracted.contracts], [0, 0, 0, 0]);
  // Unit A was not verified yet on that day: outside the denominator then, inside it today.
  assert.equal(past.occupancy.eligible < now.occupancy.eligible, true);
  assert.deepEqual((await portfolio()).readAsOfToday, []);
});

test("AC-088, BR-088: assisted needs the trail; without it the classification is unknown", async () => {
  const [o, m] = [await officer(), await manager()];
  // The old lead (NFR approached the tenant) with a proposal sent through the platform and accepted there.
  S.c.ast = await contractFromLead(S.t1, S.brief, S.unit.ast, "nfr_outbound");
  // A dealer's referral whose tenant never answered on the platform.
  S.c.org = await contractFromLead(S.t1, S.brief, S.unit.org, "dealer_referral", { accepted: false });
  // A lead whose origin nobody stated.
  S.c.unk = await contractFromLead(S.t1, S.brief, S.unit.unk, "other");
  // A lead first recorded from a recommendation of the platform.
  S.c.gen = await contractFromLead(S.t1, S.brief, S.unit.gen, undefined);
  const open = {};
  for (const key of ["ast", "org", "unk", "gen"]) open[key] = (await monitoring.recordOpening(o, S.c[key].id, { opened: TODAY })).openingId;

  const ast = await monitoring.getAttribution(o, open.ast);
  assert.deepEqual([ast.evidence.leadSource, ast.evidence.proposalSentOn, ast.evidence.proposalAccepted, ast.supported, ast.suggested, ast.current, ast.version], ["nfr_outbound", TODAY, true, ["assisted", "unknown"], "assisted", null, 1]);
  // Calling it generated is refused: the lead did not start on the platform. The refusal is on record; nothing is stored.
  await fieldError(monitoring.decideAttribution(o, open.ast, { channel: "generated", reason: "Dianggap hasil rekomendasi platform." }), "channel", "validation.attribution_lead_not_platform");
  await fieldError(monitoring.decideAttribution(o, open.ast, { channel: "organic", reason: "Dianggap tanpa bantuan platform." }), "channel", "validation.attribution_material_step_on_record");
  assert.equal(await n("SELECT count(*) AS n FROM attribution WHERE opening_id = $1", [open.ast]), 0);
  assert.equal(await auditCount("attribution.decide", "denied") >= 2, true);
  await fieldError(monitoring.decideAttribution(o, open.ast, { channel: "assisted", reason: "ya" }), "reason", "validation.reason");
  await fieldError(monitoring.decideAttribution(o, open.ast, { channel: "sponsored", reason: "Saluran yang tidak ada." }), "channel", "validation.invalid");
  await rejectsWith(monitoring.decideAttribution(o, open.ast, { channel: "assisted", reason: "Versi yang salah." }, {}, 7), "version_mismatch");
  for (const actor of [S.t1, await dealer1(), await admin()]) await rejectsWith(monitoring.decideAttribution(actor, open.ast, { channel: "assisted", reason: "Bukan wewenang pihak ini." }), "forbidden");
  const reason = "Lead dari pendekatan NFR; proposal lewat platform diterima tenant sebelum tanda tangan.";
  const decided = await monitoring.decideAttribution(o, open.ast, { channel: "assisted", reason }, {}, 1);
  assert.deepEqual([decided.state, decided.replayed], ["assisted", false]);
  // The same decision again changes nothing, whatever version it carries.
  assert.deepEqual(await monitoring.decideAttribution(o, open.ast, { channel: "assisted", reason }, {}, 1), { state: "assisted", id: decided.id, replayed: true });
  const stored = await one("SELECT channel, suggested, evidence, decided_role FROM attribution WHERE id = $1", [decided.id]);
  assert.deepEqual([stored.channel, stored.suggested, stored.evidence.leadSource, stored.evidence.proposalAccepted, stored.evidence.supported, stored.decided_role], ["assisted", "assisted", "nfr_outbound", true, ["assisted", "unknown"], "officer"]);

  // The lead without a trail: unknown is the only classification the record supports.
  const unk = await monitoring.getAttribution(o, open.unk);
  assert.deepEqual([unk.evidence.leadSource, unk.supported, unk.suggested], ["other", ["unknown"], "unknown"]);
  for (const channel of ["generated", "assisted", "organic"]) await rejectsWith(monitoring.decideAttribution(o, open.unk, { channel, reason: "Dicoba tanpa jejak yang cukup." }), "invalid_input");
  assert.equal((await monitoring.decideAttribution(o, open.unk, { channel: "unknown", reason: "Sumber lead tidak dicatat; jejak tidak cukup." })).state, "unknown");

  // The referral nobody answered on the platform: the platform took no material step.
  const org = await monitoring.getAttribution(o, open.org);
  assert.deepEqual([org.evidence.leadSource, org.evidence.proposalSentOn, org.evidence.proposalAccepted, org.supported, org.missing.assisted], ["dealer_referral", TODAY, false, ["organic", "unknown"], "no_material_step"]);
  await fieldError(monitoring.decideAttribution(o, open.org, { channel: "assisted", reason: "Proposal memang dikirim lewat platform." }), "channel", "validation.attribution_no_material_step");
  assert.equal((await monitoring.decideAttribution(m, open.org, { channel: "organic", reason: "Rujukan dealer; tenant tidak menjawab di platform." })).state, "organic");

  // The lead recorded from a recommendation.
  const gen = await monitoring.getAttribution(o, open.gen);
  assert.deepEqual([gen.evidence.leadSource, gen.evidence.fromRecommendation, gen.supported, gen.suggested], ["matching", true, ["generated", "unknown"], "generated"]);
  assert.equal((await monitoring.decideAttribution(o, open.gen, { channel: "generated", reason: "Lead pertama dicatat dari hasil rekomendasi resmi." })).state, "generated");
  // One classification per outlet: a later decision replaces the current one and the earlier stays as history.
  const again = await monitoring.decideAttribution(m, open.gen, { channel: "unknown", reason: "Ditinjau ulang: sumber lead perlu dikonfirmasi ke tenant." }, {}, 2);
  assert.equal(again.state, "unknown");
  const history = await monitoring.attributionHistory(o, open.gen);
  assert.deepEqual(history.map((h) => [h.channel, h.status]), [["unknown", "current"], ["generated", "superseded"]]);
  assert.equal(await n("SELECT count(*) AS n FROM attribution WHERE opening_id = $1 AND status = 'current'", [open.gen]), 1);
  await monitoring.decideAttribution(o, open.gen, { channel: "generated", reason: "Dikonfirmasi: lead pertama dari rekomendasi platform." }, {}, 3);
  await rejectsWith(monitoring.getAttribution(o, S.c.gen.id), "not_found");
  S.open = open;

  // The list shows every opened outlet, the undecided one included.
  const list = await monitoring.listAttributions(o);
  const mine = Object.fromEntries(list.filter((a) => [...Object.values(open), S.openingWait].includes(a.openingId)).map((a) => [a.openingId, a.current?.channel ?? null]));
  assert.deepEqual(mine, { [open.ast]: "assisted", [open.org]: "organic", [open.unk]: "unknown", [open.gen]: "generated", [S.openingWait]: null });
});

test("the pipeline of a cohort: what was created, proposed, won and opened, with the attribution of the openings", async () => {
  const now = await pipeline();
  const b = S.pipelineBefore;
  const d = (k) => now[k] - (b ? b[k] : 0);
  // This file promoted six cases (C, the waiting one and four leads); all were proposed, signed and activated; five opened.
  assert.deepEqual([d("created"), d("proposed"), d("won"), d("activated"), d("opened"), d("signedNotOpened")], [6, 6, 6, 6, 5, 1]);
  const a = (k) => now.attribution[k] - (b ? b.attribution[k] : 0);
  assert.deepEqual([a("generated"), a("assisted"), a("organic"), a("unknown"), a("unclassified")], [1, 1, 1, 1, 1]);
  // "Unknown" in the report is what has no supported classification: decided unknown, or not decided.
  assert.equal(now.unknown - (b ? b.unknown : 0), 2);
  assert.equal(now.created, now.open + now.won + now.lost + now.cancelled);
  // Conversion waits for cases old enough: selected today, none has had the observation time yet.
  assert.deepEqual([now.conversion.matureSelected, now.conversion.rate, now.conversion.waiting >= 6, now.conversion.observationDays, now.conversion.parameter.label], [0, null, true, 180, "demo"]);
  // Time to offer: the brief of this file was confirmed and offered today; briefs never offered are counted beside the median.
  assert.equal(now.timeToOffer.briefs, now.timeToOffer.offered + now.timeToOffer.notOffered);
  assert.equal(now.timeToOffer.offered >= 1, true);
  assert.equal(now.timeToOffer.medianDays !== null && now.timeToOffer.medianDays >= 0 && now.timeToOffer.medianDays < 1, true);
  assert.deepEqual([now.interest.opportunities, now.interest.tenants >= 1, now.interest.recorded >= now.interest.opportunities], [now.created, true, true]);
  // A window with nothing in it is an empty cohort of a known period, not an error.
  const first = await pipeline({ start: now.historyStart, end: now.historyStart });
  assert.equal(first.created <= now.created, true);
});

test("business measures: an increment is not estimated without a comparator; what is shown is the trail, per classification", async () => {
  const [o, m] = [await officer(), await manager()];
  const before = await monitoring.businessMeasures(o);
  assert.deepEqual([before.incremental.estimable, before.incremental.reason, before.history.trend], [false, "no_comparator", "not_available"]);
  assert.deepEqual(Object.keys(before.incremental.byChannel).sort(), ["assisted", "generated", "organic", "unclassified", "unknown"]);
  // A fee received on the assisted outlet and rent on the organic one land in their own classification, and nowhere else.
  await monitoring.recordEconomicEvent(o, S.c.ast.id, { kind: "management_fee", amount: 6_000_000, source: "pertamina_retail", reference: "PR-RPT-0001", booked: TODAY });
  await monitoring.recordEconomicEvent(o, S.c.ast.id, { kind: "management_fee", amount: 6_000_000, source: "ppn", reference: "PPN-RPT-0001", booked: TODAY });
  await monitoring.recordEconomicEvent(o, S.c.org.id, { kind: "rent", amount: 20_000_000, source: "dealer", reference: "DLR-RPT-0001", booked: TODAY });
  const now = await monitoring.businessMeasures(m);
  const delta = (channel, k) => now.incremental.byChannel[channel][k] - before.incremental.byChannel[channel][k];
  assert.deepEqual([delta("assisted", "realizedPertamina"), delta("assisted", "realizedMandateHolder"), delta("organic", "realizedMandateHolder"), delta("organic", "realizedPertamina"), delta("generated", "realizedPertamina"), delta("unknown", "realizedPertamina")],
    [6_000_000, 0, 20_000_000, 0, 0, 0]);
  assert.deepEqual([now.incremental.byChannel.assisted.outlets >= 1, now.incremental.byChannel.assisted.contractedRentPerYear >= 60_000_000, now.incremental.byChannel.unclassified.outlets >= 1], [true, true, true]);
  // Every outlet is in exactly one classification.
  assert.equal(Object.values(now.incremental.byChannel).reduce((a, v) => a + v.outlets, 0), await n("SELECT count(*) AS n FROM opening"));
  // Commercial occupancy carries its denominator and its day.
  const p = await portfolio();
  assert.deepEqual(now.commercialOccupancy, { covered: p.occupancy.covered, eligible: p.occupancy.eligible, rate: p.occupancy.coverageRate, excluded: p.occupancy.excluded.total, asOf: TODAY });
  // Strategic partnership conversion and expansion are counts with their denominators; an empty one gives no rate.
  assert.equal(now.strategic.rate === null ? now.strategic.partners === 0 : now.strategic.rate === now.strategic.withSignedContract / now.strategic.partners, true);
  assert.deepEqual([now.expansion.brandsSigned >= 1, now.expansion.brandsExpanded >= 1, now.expansion.outletsOpened, now.expansion.rate], [true, true, await n("SELECT count(*) AS n FROM opening"), now.expansion.brandsExpanded / now.expansion.brandsSigned]);
  // Retention: nothing of this file has reached its end, so no rate is invented for it.
  assert.equal(now.retention.rate === null ? now.retention.eligible === 0 : now.retention.eligible > 0, true);
  assert.deepEqual([now.history.inventoryFrom, now.history.pipelineFrom], [p.historyStart, (await pipeline()).historyStart]);
});

test("role dashboards: each role reads its own sections, from its own scope", async () => {
  const [o, m, d1, d2, a] = [await officer(), await manager(), await dealer1(), await dealer2(), await admin()];
  const keys = (dash) => dash.sections.map((s) => s.key);
  const mDash = await monitoring.roleDashboard(m);
  assert.deepEqual(keys(mDash), ["portfolio", "strategic", "economic", "matrix", "occupancy", "tenant_mix", "expansion", "exposure", "conversion", "data_quality"]);
  const oDash = await monitoring.roleDashboard(o);
  assert.deepEqual(keys(oDash), ["pipeline", "follow_up", "partners", "verification", "recommendations", "expiring"]);
  const dDash = await monitoring.roleDashboard(d1);
  assert.deepEqual(keys(dDash), ["stations", "inventory", "availability", "interest", "negotiation", "rental", "contracts"]);
  const tDash = await monitoring.roleDashboard(S.t1);
  assert.deepEqual(keys(tDash), ["brands", "recommended", "plans", "finance", "opportunities", "proposals", "bidding", "outlets", "contracts"]);
  assert.equal(await monitoring.roleDashboard(a), null);
  for (const dash of [mDash, oDash, dDash, tDash]) {
    assert.equal(dash.asOf, TODAY);
    for (const s of dash.sections) {
      assert.equal(s.tiles.length > 0 || s.notes.length > 0, true, `${dash.role}.${s.key}`);
      for (const t of s.tiles) assert.equal(t.value === null || Number.isFinite(t.value), true, `${dash.role}.${s.key}.${t.key}`);
    }
  }
  // A dashboard of another role is not handed out.
  await assert.rejects(monitoring.managerDashboard(o));
  await assert.rejects(monitoring.officerDashboard(S.t1));

  // The Manager's figures are the reports' figures.
  const p = await portfolio();
  assert.deepEqual([tile(mDash, "portfolio", "units"), tile(mDash, "portfolio", "eligible_units"), tile(mDash, "occupancy", "occupied_units"), tile(mDash, "occupancy", "excluded_conflict"), tile(mDash, "expansion", "signed_not_opened")],
    [p.units, p.occupancy.eligible, p.occupancy.occupied, p.occupancy.excluded.conflict, p.contracts.signedNotOpened]);
  assert.deepEqual([tile(mDash, "economic", "realized_pertamina"), tile(mDash, "economic", "contracted_rent")], [p.economics.realized.pertamina, p.economics.contracted.rentPerYear]);
  assert.equal(mDash.sections.find((s) => s.key === "economic").notes.includes("four_values"), true);
  assert.equal(tile(mDash, "data_quality", "units_on_hold") >= 1, true);
  // The Officer's queue.
  assert.equal(tile(oDash, "verification", "openings_unclassified"), await n("SELECT count(*) AS n FROM opening op WHERE NOT EXISTS (SELECT 1 FROM attribution a WHERE a.opening_id = op.id AND a.status = 'current')"));
  assert.equal(tile(oDash, "pipeline", "opportunities_mine") >= 0, true);
  assert.equal(tile(oDash, "recommendations", "runs_official") >= 1, true);

  // The dealer of S1 sees its station; a dealer without it sees none of this. Neither reads a fee or Pertamina's part.
  assert.equal(tile(dDash, "inventory", "units"), await n("SELECT count(*) AS n FROM unit u WHERE u.lifecycle = 'active' AND u.station_id IN (SELECT md.station_id FROM mandate md WHERE md.membership_id = $1 AND md.revoked_at IS NULL)", [d1.membershipId]));
  assert.equal(tile(dDash, "contracts", "contracts_active") >= 6, true);
  assert.equal(tile(dDash, "rental", "realized_rent") >= 20_000_000, true);
  const other = await monitoring.roleDashboard(d2);
  assert.deepEqual([tile(other, "contracts", "contracts_active"), tile(other, "rental", "realized_rent"), tile(other, "interest", "interest_open")], [0, 0, 0]);
  for (const dash of [dDash, tDash, other]) {
    const text = JSON.stringify(dash);
    for (const word of ["pertamina", "fee", "simulated", "attribution"]) assert.equal(text.includes(word), false, `${dash.role}: ${word}`);
  }
  // The tenant reads its own organisation; another tenant reads nothing of it.
  assert.equal(tile(tDash, "contracts", "contracts_in_force") >= 6, true);
  assert.equal(tile(tDash, "outlets", "outlets_operating") >= 4, true);
  const beta = await monitoring.roleDashboard(S.tB);
  assert.deepEqual([tile(beta, "contracts", "contracts_in_force"), tile(beta, "outlets", "outlets_operating"), tile(beta, "opportunities", "stage_negotiating"), tile(beta, "brands", "brands_active")], [0, 0, 0, 1]);
  // No dashboard carries a turnover figure of a tenant.
  for (const dash of [mDash, oDash, dDash, tDash]) assert.equal(JSON.stringify(dash).includes("turnover_value"), false);
});
