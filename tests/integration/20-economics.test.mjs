// M6-2 • Economic contribution (BI-03, business rule 21): Pertamina's entitlement on a contract, economic
// events with their payment references, one fee reported by two entities counted once (AC-087), a
// report that does not match held out of the totals until a Manager decides, the four kinds of value
// side by side, and what each role may read about money.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { BRAND } from "../../scripts/db/seed.mjs";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as monitoring from "../../src/modules/monitoring/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { auditCount, closePool, db, rejectsWith, station } from "./helpers.mjs";
import { admin, agreedCase, briefFor, dealer1, dealer2, failsWith, fieldError, makeUnit, manager, n, notified, officer, one, reservedCase, smallMarketGroup, tenant1, verifiedTenant } from "./m5-helpers.mjs";
import { P, shift, signedContract, TODAY } from "./m6-helpers.mjs";

after(closePool);
const RENT = 60_000_000;
const FEE = 6_000_000;
const S = { unit: {}, c: {} };
const fee = (source, reference, amount = FEE, booked = TODAY) => ({ kind: "management_fee", amount, source, reference, booked });
const summary = async () => monitoring.economicSummary(await officer());
const eventRow = (id) => one("SELECT state, hold_reason, amount, seq, beneficiary, entitlement_id FROM economic_event WHERE id = $1", [id]);
const refs = async (id) => (await db.query("SELECT source, external_reference, amount, active FROM payment_ref WHERE event_id = $1 ORDER BY created_at, id", [id])).map((r) => [r.source, r.external_reference, Number(r.amount), r.active]);

before(async () => {
  S.s1 = await station("S1");
  await smallMarketGroup();
  for (const key of ["a", "b", "c", "d", "open", "draft"]) S.unit[key] = await makeUnit(S.s1.id, `EC-${key.toUpperCase()}`);
  S.t1 = await tenant1();
  S.tB = (await verifiedTenant("PT Uji Ekonomi Beta")).actor;
  S.brief = (await briefFor(S.t1, BRAND.uji, "Kios Ekonomi Uji", Object.values(S.unit))).briefId;
  S.base = await summary();
  for (const key of ["a", "b", "c", "d"]) S.c[key] = await signedContract(S.t1, S.brief, S.unit[key], P, { rent: RENT });
});

test("who may record and read money: NFR only; a Manager alone decides an ambiguous receipt", async () => {
  const id = S.c.a.id;
  const entitlement = { kind: "management_fee", basis: "fixed_per_year", amount: FEE, beneficiary: "pertamina_retail", evidence: "Perjanjian pengelolaan sintetis No. 01/UJI/2026 pasal 4." };
  for (const actor of [S.t1, S.tB, await dealer1(), await dealer2(), await admin()]) {
    await rejectsWith(monitoring.recordEntitlement(actor, id, entitlement), "forbidden");
    await rejectsWith(monitoring.recordEconomicEvent(actor, id, fee("pertamina_retail", "PR-DENIED-1")), "forbidden");
    await rejectsWith(monitoring.contractEconomics(actor, id), "forbidden");
    await rejectsWith(monitoring.economicSummary(actor), "forbidden");
  }
  assert.equal(await n("SELECT count(*) AS n FROM economic_event"), 0);
  assert.equal(await auditCount("economic.record", "denied") >= 10, true);
});

test("money is recorded against a signed contract, on a day that has come, not before the signature", async () => {
  const o = await officer();
  const held = await reservedCase(S.t1, S.brief, { [S.unit.draft]: RENT }, P);
  const draft = await pipeline.draftContract(o, held.id);
  await failsWith(monitoring.recordEconomicEvent(o, draft.id, fee("pertamina_retail", "PR-DRAFT-1")), "contract_state", "draft");
  await failsWith(monitoring.recordEntitlement(o, draft.id, { kind: "management_fee", basis: "fixed_per_year", amount: FEE, beneficiary: "pertamina_retail", evidence: "Belum ditandatangani." }), "contract_state", "draft");
  await fieldError(monitoring.recordEconomicEvent(o, S.c.a.id, fee("pertamina_retail", "PR-FUTURE-1", FEE, shift(2))), "booked", "validation.date_not_future");
  await fieldError(monitoring.recordEconomicEvent(o, S.c.a.id, fee("pertamina_retail", "PR-EARLY-1", FEE, shift(-40))), "booked", "validation.booked_before_signature");
  await fieldError(monitoring.recordEconomicEvent(o, S.c.a.id, { ...fee("pertamina_retail", "PR-ZERO-1"), amount: 0 }), "amount", "validation.number");
  await fieldError(monitoring.recordEconomicEvent(o, S.c.a.id, { ...fee("pertamina_retail", "PR-KIND-1"), kind: "bonus" }), "kind", "validation.invalid");
  await rejectsWith(monitoring.recordEconomicEvent(o, S.c.a.id, fee("pertamina_retail", "PR-VERSION-1"), {}, 999), "version_mismatch");
  assert.equal(await n("SELECT count(*) AS n FROM economic_event"), 0);
});

test("AC-087, BR-087: one fee of Rp6 juta reported by two entities is one event and one receipt of the Group", async () => {
  const [o, m] = [await officer(), await manager()];
  const id = S.c.a.id;
  // The payment to Pertamina Retail is recorded by the Officer.
  const first = await monitoring.recordEconomicEvent(o, id, fee("pertamina_retail", "PR-2026-0001"));
  assert.deepEqual([first.state, first.outcome, first.holdReason], ["confirmed", "created", null]);
  // The report to PPN of the same fee, recorded by the Manager: the same event, nothing added.
  const second = await monitoring.recordEconomicEvent(m, id, fee("ppn", "PPN-88/2026"));
  assert.deepEqual([second.event, second.state, second.outcome], [first.event, "confirmed", "attached"]);
  assert.equal(await n("SELECT count(*) AS n FROM economic_event WHERE contract_id = $1", [id]), 1);
  assert.deepEqual(await refs(first.event), [["pertamina_retail", "PR-2026-0001", FEE, true], ["ppn", "PPN-88/2026", FEE, true]]);
  // Two internal references, one fee: the Group received Rp6 juta, not Rp12 juta.
  const e = await monitoring.contractEconomics(o, id);
  assert.deepEqual([e.realized.pertamina, e.realized.mandateHolder, e.realized.events, e.realized.held.events], [FEE, 0, 1, 0]);
  assert.equal(e.events[0].references.length, 2);
  const s = await summary();
  assert.equal(s.realized.pertamina - S.base.realized.pertamina, FEE);
  assert.equal(s.realized.events - S.base.realized.events, 1);

  // Sending either report again changes nothing, whoever sends it and however the reference is typed.
  for (const again of [fee("pertamina_retail", "PR-2026-0001"), fee("ppn", "ppn-88/2026"), fee("ppn", " PPN-88/2026 ")]) {
    const r = await monitoring.recordEconomicEvent(o, id, again);
    assert.deepEqual([r.event, r.state, r.outcome], [first.event, "confirmed", "replayed"]);
  }
  assert.equal((await refs(first.event)).length, 2);
  assert.equal((await summary()).realized.pertamina - S.base.realized.pertamina, FEE);
  // The same reference with another amount is not a second payment and not a correction: it is refused.
  await fieldError(monitoring.recordEconomicEvent(o, id, fee("ppn", "PPN-88/2026", 6_500_000)), "amount", "validation.reference_amount", "conflict");
  // A reference of a source names one payment: it cannot also be a fee of another contract or another day.
  await fieldError(monitoring.recordEconomicEvent(o, S.c.b.id, fee("ppn", "PPN-88/2026")), "reference", "validation.reference_used", "conflict");
  await fieldError(monitoring.recordEconomicEvent(o, id, { ...fee("ppn", "PPN-88/2026"), kind: "revenue_share" }), "reference", "validation.reference_used", "conflict");
  assert.equal(await n("SELECT count(*) AS n FROM economic_event"), 1);
  // The fee was received with no entitlement on record: it is counted, and shown as having no recorded basis.
  assert.equal((await summary()).realized.feesWithoutEntitlement - S.base.realized.feesWithoutEntitlement, 1);
  assert.equal(e.events[0].hasEntitlement, false);
});

test("entities reporting the same payment at the same moment still make one event", async () => {
  const [o, m] = [await officer(), await manager()];
  const before = await summary();
  // Two entities, one fee, the same instant.
  const [a, b] = await Promise.all([
    monitoring.recordEconomicEvent(o, S.c.d.id, { kind: "revenue_share", amount: 1_000_000, source: "pertamina_retail", reference: "PR-RACE-1", booked: TODAY }),
    monitoring.recordEconomicEvent(m, S.c.d.id, { kind: "revenue_share", amount: 1_000_000, source: "ppn", reference: "PPN-RACE-1", booked: TODAY }),
  ]);
  assert.equal(a.event, b.event);
  assert.deepEqual([a.outcome, b.outcome].sort(), ["attached", "created"]);
  assert.deepEqual([a.state, b.state], ["confirmed", "confirmed"]);
  // Every kind of source at once, each with its own reference, for one share of Rp2 juta.
  const sources = ["pertamina_retail", "ppn", "dealer", "tenant", "bank", "other"];
  const six = await Promise.all(sources.map((source, i) => monitoring.recordEconomicEvent(i % 2 ? m : o, S.c.c.id, { kind: "revenue_share", amount: 2_000_000, source, reference: `RACE-${source}`, booked: TODAY })));
  assert.equal(new Set(six.map((r) => r.event)).size, 1);
  assert.deepEqual([six.filter((r) => r.outcome === "created").length, six.filter((r) => r.outcome === "attached").length, six.every((r) => r.state === "confirmed")], [1, 5, true]);
  assert.equal((await refs(six[0].event)).length, 6);
  // The same report sent twenty times at once is one reference on one event.
  const many = await Promise.all(Array.from({ length: 20 }, () => monitoring.recordEconomicEvent(o, S.c.c.id, { kind: "rent", amount: 5_000_000, source: "dealer", reference: "DLR-SAME-1", booked: TODAY })));
  assert.equal(new Set(many.map((r) => r.event)).size, 1);
  assert.deepEqual([many.filter((r) => r.outcome === "created").length, many.filter((r) => r.outcome === "replayed").length], [1, 19]);
  assert.equal((await refs(many[0].event)).length, 1);
  const after = await summary();
  assert.deepEqual([after.realized.pertamina - before.realized.pertamina, after.realized.mandateHolder - before.realized.mandateHolder, after.realized.events - before.realized.events], [3_000_000, 5_000_000, 3]);
  assert.equal(await n("SELECT count(*) AS n FROM (SELECT contract_id, kind, booked_on, seq FROM economic_event WHERE state <> 'void' GROUP BY 1, 2, 3, 4 HAVING count(*) > 1) x"), 0);
});

test("a second report with another amount holds the event: it leaves every total and opens an issue (U08)", async () => {
  const [o, m] = [await officer(), await manager()];
  const id = S.c.b.id;
  const before = { s: await summary(), told: await notified(m.accountId, "notification.economic_held") };
  const first = await monitoring.recordEconomicEvent(o, id, fee("pertamina_retail", "PR-2026-0002"));
  assert.equal((await summary()).realized.pertamina - before.s.realized.pertamina, FEE);
  const second = await monitoring.recordEconomicEvent(o, id, fee("ppn", "PPN-91/2026", 5_000_000));
  assert.deepEqual([second.event, second.state, second.outcome, second.holdReason], [first.event, "held", "attached", "amount_mismatch"]);
  // Held: in no total. What the references say is shown beside it, lowest and highest reading.
  const s = await summary();
  assert.equal(s.realized.pertamina, before.s.realized.pertamina);
  assert.deepEqual([s.realized.held.events - before.s.realized.held.events, s.realized.held.low - before.s.realized.held.low, s.realized.held.high - before.s.realized.held.high], [1, 5_000_000, 11_000_000]);
  const view = await monitoring.contractEconomics(o, id);
  assert.deepEqual([view.realized.pertamina, view.realized.held.events, view.events[0].state, view.events[0].holdReason], [0, 1, "held", "amount_mismatch"]);
  // The hold is an issue where problems are worked on, raised by the system, and the Managers are told.
  const issue = await one("SELECT id, kind, severity, status, side, raised_by FROM commercial_issue WHERE event_id = $1", [first.event]);
  assert.deepEqual([issue.kind, issue.severity, issue.status, issue.side, issue.raised_by], ["reconciliation", "high", "open", "system", null]);
  assert.equal(await notified(m.accountId, "notification.economic_held"), before.told + 1);
  assert.equal((await monitoring.listIssues(o, { open: true })).some((x) => x.id === issue.id), true);
  // A further report gathers on the same held event and opens no second issue.
  const third = await monitoring.recordEconomicEvent(o, id, fee("bank", "TRX-556677"));
  assert.deepEqual([third.event, third.state], [first.event, "held"]);
  assert.equal(await n("SELECT count(*) AS n FROM commercial_issue WHERE event_id = $1", [first.event]), 1);

  // The Officer records; deciding is the Manager's. Two entities are two views of one payment: they are never split.
  const version = (await one("SELECT row_version FROM economic_event WHERE id = $1", [first.event])).row_version;
  for (const actor of [o, S.t1, await dealer1(), await admin()]) await rejectsWith(monitoring.resolveEconomicEvent(actor, first.event, { resolution: "same_payment", amount: FEE, reason: "Dicoba oleh yang tidak berwenang." }), "forbidden");
  await fieldError(monitoring.resolveEconomicEvent(m, first.event, { resolution: "separate_payments", reason: "Dianggap dua pembayaran." }), "resolution", "validation.resolution_sources_differ", "conflict");
  await fieldError(monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", reason: "Nilai tidak disebut." }), "amount", "validation.required");
  await fieldError(monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", amount: 5_500_000, reason: "Nilai tengah, tidak dilaporkan siapa pun." }), "amount", "validation.amount_not_reported");
  await fieldError(monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", amount: FEE, reason: "ok" }), "reason", "validation.reason");
  await rejectsWith(monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", amount: FEE, reason: "Versi lama." }, {}, version - 1), "version_mismatch");
  assert.deepEqual(await monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", amount: FEE, reason: "Bukti transfer bank menunjukkan Rp6 juta; laporan PPN salah ketik." }, {}, version), { state: "confirmed", events: [first.event] });
  const row = await eventRow(first.event);
  assert.deepEqual([row.state, row.hold_reason, Number(row.amount)], ["confirmed", null, FEE]);
  assert.equal((await summary()).realized.pertamina - before.s.realized.pertamina, FEE);
  const closed = await one("SELECT status, resolution, resolved_by FROM commercial_issue WHERE id = $1", [issue.id]);
  assert.deepEqual([closed.status, closed.resolved_by, closed.resolution.startsWith("same_payment: ")], ["resolved", m.accountId, true]);
  // Decided once: it is not on hold any more.
  await fieldError(monitoring.resolveEconomicEvent(m, first.event, { resolution: "same_payment", amount: FEE, reason: "Diputuskan dua kali." }), "resolution", "validation.resolution_not_held", "conflict");
  assert.equal(await auditCount("economic.resolve"), 1);
});

test("a second reference from the same source is ambiguous; a Manager may separate two payments, and a later report joins the one it matches", async () => {
  const [o, m] = [await officer(), await manager()];
  const id = S.c.b.id;
  const before = await summary();
  const rent = (reference, amount, source = "dealer") => ({ kind: "rent", amount, source, reference, booked: TODAY });
  const first = await monitoring.recordEconomicEvent(o, id, rent("DLR-INV-0101", 15_000_000));
  const second = await monitoring.recordEconomicEvent(o, id, rent("DLR-INV-0102", 15_000_000));
  assert.deepEqual([second.event, second.state, second.holdReason], [first.event, "held", "ambiguous_reference"]);
  assert.equal((await summary()).realized.mandateHolder, before.realized.mandateHolder);
  const done = await monitoring.resolveEconomicEvent(m, first.event, { resolution: "separate_payments", reason: "Dua termin sewa dibayar pada hari yang sama, dua kuitansi berbeda." });
  assert.deepEqual([done.state, done.events.length, done.events[0]], ["confirmed", 2, first.event]);
  const rows = await db.query("SELECT id, seq, state, amount, beneficiary FROM economic_event WHERE contract_id = $1 AND kind = 'rent' ORDER BY seq", [id]);
  assert.deepEqual(rows.map((r) => [r.seq, r.state, Number(r.amount), r.beneficiary]), [[1, "confirmed", 15_000_000, "mandate_holder"], [2, "confirmed", 15_000_000, "mandate_holder"]]);
  assert.deepEqual([await refs(rows[0].id), await refs(rows[1].id)], [[["dealer", "DLR-INV-0101", 15_000_000, true]], [["dealer", "DLR-INV-0102", 15_000_000, true]]]);
  // Rent is the mandate holder's: Rp30 juta for the dealer, nothing for Pertamina.
  const after = await summary();
  assert.deepEqual([after.realized.mandateHolder - before.realized.mandateHolder, after.realized.pertamina - before.realized.pertamina], [30_000_000, 0]);
  // The tenant's statement of the first instalment joins it; it does not become a third payment.
  const joined = await monitoring.recordEconomicEvent(o, id, rent("TNT-PAY-0001", 15_000_000, "tenant"));
  assert.deepEqual([joined.event, joined.state, joined.outcome], [rows[0].id, "confirmed", "attached"]);
  assert.equal((await summary()).realized.mandateHolder - before.realized.mandateHolder, 30_000_000);
});

test("an event recorded in error is voided by a Manager: it leaves the totals and frees its reference", async () => {
  const [o, m] = [await officer(), await manager()];
  const before = await summary();
  const wrong = await monitoring.recordEconomicEvent(o, S.c.c.id, fee("pertamina_retail", "PR-2026-0009"));
  assert.equal((await summary()).realized.pertamina - before.realized.pertamina, FEE);
  await rejectsWith(monitoring.resolveEconomicEvent(o, wrong.event, { resolution: "void", reason: "Salah kontrak." }), "forbidden");
  assert.deepEqual(await monitoring.resolveEconomicEvent(m, wrong.event, { resolution: "void", reason: "Dicatat pada kontrak yang salah." }), { state: "void", events: [wrong.event] });
  assert.equal((await summary()).realized.pertamina, before.realized.pertamina);
  assert.deepEqual(await refs(wrong.event), [["pertamina_retail", "PR-2026-0009", FEE, false]]);
  await fieldError(monitoring.resolveEconomicEvent(m, wrong.event, { resolution: "void", reason: "Dibatalkan dua kali." }), "resolution", "validation.resolution_not_held", "conflict");
  // The reference now names the payment on the right contract.
  const right = await monitoring.recordEconomicEvent(o, S.c.d.id, fee("pertamina_retail", "PR-2026-0009"));
  assert.deepEqual([right.outcome, right.state], ["created", "confirmed"]);
  assert.equal((await summary()).realized.pertamina - before.realized.pertamina, FEE);
});

test("business rule 21: the rent of a DODO space is not Pertamina's income; an entitlement on record is what makes a value Pertamina's", async () => {
  const [o, m] = [await officer(), await manager()];
  const id = S.c.a.id;
  // No entitlement on record: the whole contracted rent is the mandate holder's. A fee is shown only as a labelled simulation.
  const plain = await monitoring.contractEconomics(o, id);
  assert.deepEqual(plain.contracted, { mandateHolder: RENT, pertamina: 0, pertaminaUnknown: 0, mandateHolderNet: RENT });
  assert.deepEqual(plain.contractedPeriod, { rent: 2 * RENT, pertamina: 0 });
  // The scenarios are those of the active parameter, whichever version an earlier file of the suite left active: one unit, this rent.
  const fees = await intelligence.activeParameter("fee_scenarios");
  assert.deepEqual([plain.simulated.map((x) => [x.key, x.perYear]), plain.simulationRef, plain.simulationLabel], [fees.params.scenarios.map((x) => [x.key, monitoring.simulatedFeePerYear(x, 1, RENT)]), fees.ref, "demo"]);
  assert.deepEqual(plain.simulated[0], { key: "fixed-6m", label: fees.params.scenarios[0].label, perYear: FEE });

  // Validation of an entitlement.
  const base = { kind: "management_fee", basis: "fixed_per_year", amount: FEE, beneficiary: "pertamina_retail", evidence: "Perjanjian pengelolaan sintetis No. 01/UJI/2026 pasal 4." };
  await fieldError(monitoring.recordEntitlement(o, id, { ...base, amount: undefined }), "amount", "validation.required");
  await fieldError(monitoring.recordEntitlement(o, id, { ...base, basis: "percent_of_rent", amount: undefined }), "percent", "validation.required");
  await fieldError(monitoring.recordEntitlement(o, id, { ...base, basis: "percent_of_rent", percent: 140 }), "percent", "validation.percent");
  await fieldError(monitoring.recordEntitlement(o, id, { ...base, evidence: "ada" }), "evidence", "validation.too_short");
  await fieldError(monitoring.recordEntitlement(o, id, { ...base, kind: "rent" }), "basis", "validation.entitlement_rent_basis");

  // The worked example: a fixed fee of Rp6 juta per year, with its evidence.
  const made = await monitoring.recordEntitlement(o, id, base);
  assert.equal(made.replaced, null);
  const withFee = await monitoring.contractEconomics(o, id);
  assert.deepEqual(withFee.contracted, { mandateHolder: RENT, pertamina: FEE, pertaminaUnknown: 0, mandateHolderNet: RENT - FEE });
  assert.deepEqual(withFee.contractedPeriod, { rent: 2 * RENT, pertamina: 2 * FEE });
  // A real fee is on record: no simulation is shown beside it.
  assert.deepEqual(withFee.simulated, []);
  // A new entitlement of the same kind replaces the current one; the old one stays as history.
  const replaced = await monitoring.recordEntitlement(m, id, { ...base, basis: "percent_of_rent", amount: undefined, percent: 12.5, evidence: "Adendum sintetis No. 02/UJI/2026: fee 12,5% dari sewa." });
  assert.equal(replaced.replaced, made.id);
  const now = await monitoring.contractEconomics(o, id);
  assert.deepEqual([now.contracted.pertamina, now.contracted.mandateHolderNet, now.entitlements.map((x) => x.status)], [7_500_000, RENT - 7_500_000, ["current", "superseded"]]);
  // A share of turnover has no contracted value: counted as unknown, never guessed, never zero.
  await monitoring.recordEntitlement(o, id, { kind: "revenue_share", basis: "percent_of_turnover", percent: 3, beneficiary: "pertamina_patra_niaga", evidence: "Klausul bagi hasil sintetis pasal 7." });
  const mixed = await monitoring.contractEconomics(o, id);
  assert.deepEqual([mixed.contracted.pertamina, mixed.contracted.pertaminaUnknown, mixed.entitlements.find((x) => x.kind === "revenue_share").perYear], [7_500_000, 1, null]);
  // A share received while its entitlement is on record carries that basis; the fee recorded earlier had none.
  const share = await monitoring.recordEconomicEvent(o, id, { kind: "revenue_share", amount: 1_250_000, source: "pertamina_retail", reference: "PR-SHARE-0001", booked: TODAY });
  const view = await monitoring.contractEconomics(o, id);
  assert.deepEqual(view.events.map((x) => [x.kind, x.hasEntitlement]).sort(), [["management_fee", false], ["revenue_share", true]]);
  assert.equal((await eventRow(share.event)).beneficiary, "pertamina");

  // Rent received on a contract without a rent entitlement is the holder's, whatever the station is.
  const rent = await monitoring.recordEconomicEvent(o, id, { kind: "rent", amount: 30_000_000, source: "dealer", reference: "DLR-INV-0201", booked: TODAY });
  assert.equal((await eventRow(rent.event)).beneficiary, "mandate_holder");
  // A space Pertamina holds itself (entitlement to the rent): its rent is Pertamina's, and is not also the holder's.
  await monitoring.recordEntitlement(m, S.c.d.id, { kind: "rent", basis: "percent_of_rent", percent: 100, beneficiary: "pertamina_retail", evidence: "SPBU dikelola sendiri (contoh sintetis COCO)." });
  const own = await monitoring.contractEconomics(o, S.c.d.id);
  assert.deepEqual(own.contracted, { mandateHolder: 0, pertamina: RENT, pertaminaUnknown: 0, mandateHolderNet: 0 });
  const ownRent = await monitoring.recordEconomicEvent(o, S.c.d.id, { kind: "rent", amount: 30_000_000, source: "bank", reference: "TRX-2026-8888", booked: TODAY });
  const ownRow = await eventRow(ownRent.event);
  assert.deepEqual([ownRow.beneficiary, ownRow.entitlement_id !== null], ["pertamina", true]);
});

test("the four kinds of value are reported side by side and never added: estimated, simulated, contracted, realized", async () => {
  const o = await officer();
  const before = await summary();
  // An open opportunity with an offer on the table: an estimate, not a commitment.
  await agreedCase(S.t1, S.brief, { [S.unit.open]: 48_000_000 }, P);
  const s = await summary();
  assert.deepEqual([s.estimated.opportunities - before.estimated.opportunities, s.estimated.rentPerYear - before.estimated.rentPerYear], [1, 48_000_000]);
  // Nothing was signed for it: contracted and realized did not move.
  assert.deepEqual([s.contracted.contracts, s.contracted.rentPerYear, s.realized.pertamina], [before.contracted.contracts, before.contracted.rentPerYear, before.realized.pertamina]);
  // Four contracts of this file are in force. Contracted rent is rent; Pertamina's part is what the entitlements say.
  assert.equal(s.contracted.contracts - S.base.contracted.contracts, 4);
  assert.equal(s.contracted.rentPerYear - S.base.contracted.rentPerYear, 4 * RENT);
  assert.equal(s.contracted.pertaminaPerYear - S.base.contracted.pertaminaPerYear, 7_500_000 + RENT);
  assert.equal(s.contracted.mandateHolderNetPerYear - S.base.contracted.mandateHolderNetPerYear, 4 * RENT - 7_500_000 - RENT);
  assert.equal(s.contracted.valueUnknown - S.base.contracted.valueUnknown, 1);
  // Simulated: only for contracts without a fee entitlement on record (three of the four), under the labelled scenario.
  assert.deepEqual([s.simulated.contracts - S.base.simulated.contracts, s.simulated.feePerYear - S.base.simulated.feePerYear, s.simulated.ref, s.simulated.label], [3, 3 * FEE, (await intelligence.activeParameter("fee_scenarios")).ref, "demo"]);
  assert.match(s.simulated.scenario, /Simulasi/);
  // No field of the summary is a sum across kinds.
  assert.deepEqual(Object.keys(s).sort(), ["asOf", "contracted", "estimated", "realized", "simulated"]);
  // A day before anything was signed here: nothing contracted, nothing realized.
  const early = await monitoring.economicSummary(o, { asOf: shift(-30) });
  assert.equal(early.contracted.contracts <= s.contracted.contracts - 4, true);
  assert.deepEqual([early.asOf, early.realized.events, early.realized.pertamina, early.realized.mandateHolder, early.realized.held.events], [shift(-30), 0, 0, 0, 0]);
  await rejectsWith(monitoring.economicSummary(o, { asOf: "kemarin" }), "invalid_input");
});

test("what a party reads about money: the rent of its own contracts, never a fee or Pertamina's entitlement", async () => {
  const [o, d1] = [await officer(), await dealer1()];
  const dealer = await monitoring.partyEconomics(d1);
  const tenant = await monitoring.partyEconomics(S.t1);
  assert.equal(dealer.contractedRentPerYear >= 4 * RENT, true);
  assert.equal(tenant.contractedRentPerYear >= 4 * RENT, true);
  // Rent receipts of this file: Rp5 juta, two instalments of Rp15 juta, Rp30 juta, and Rp30 juta on the space whose rent is Pertamina's.
  // The tenant paid all of it; the mandate holder reads only the rent that is its own.
  assert.deepEqual([tenant.realizedRent, tenant.realizedEvents], [95_000_000, 5]);
  assert.deepEqual([dealer.realizedRent, dealer.realizedEvents], [65_000_000, 4]);
  assert.deepEqual(Object.keys(dealer).sort(), ["contractedRentPerYear", "contracts", "realizedEvents", "realizedRent"]);
  for (const actor of [S.tB, await dealer2(), await admin(), o]) {
    assert.deepEqual(await monitoring.partyEconomics(actor), { contracts: 0, contractedRentPerYear: 0, realizedRent: 0, realizedEvents: 0 }, actor.email);
  }
  // Revenue Realized as a milestone: NFR sees the first confirmed receipt, a party the first rent receipt, an outsider nothing.
  assert.equal(await monitoring.firstRealizedOn(o, S.c.a.id), TODAY);
  assert.equal(await monitoring.firstRealizedOn(S.t1, S.c.a.id), TODAY);
  assert.equal(await monitoring.firstRealizedOn(d1, S.c.c.id), TODAY);
  await rejectsWith(monitoring.firstRealizedOn(S.tB, S.c.a.id), "not_found");
  // No amount of a fee or of an entitlement reaches the audit trail.
  const audits = JSON.stringify(await db.query("SELECT metadata FROM audit_event WHERE action LIKE 'economic.%'"));
  for (const figure of ["6000000", "7500000", "30000000"]) assert.equal(audits.includes(figure), false, figure);
});
