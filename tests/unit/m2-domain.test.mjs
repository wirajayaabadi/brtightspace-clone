// M2 domain rules: source standardisation, status separation, tariffs, requirement briefs,
// data quality helpers and the authorisation policy of commercial master data. Pure rules, no database. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { annualAmount, coordinateState, extremeFindings, inferOwnership, parseCsv, standardizeStation, standardizeUnit } from "../../src/modules/governance/domain/standardize.ts";
import { completeness, freshness, ISSUE_DEFAULTS, ISSUE_KINDS, VALUE_KINDS } from "../../src/modules/governance/domain/issues.ts";
import { annualTariff, cellArea, contractStatus, isFinalTariff, periodsOverlap, publicLabel, tariffProblem } from "../../src/modules/inventory/domain/unit.ts";
import { briefCompleteness, CRITERIA, maskValue, requirementFromForm, requirementProblem } from "../../src/modules/partner/domain/requirements.ts";
import { can, decide } from "../../src/modules/platform/domain/policy.ts";

const ORG_A = "org-a";
const actor = (role, over = {}) => ({ accountId: `acc-${role}`, role, state: "active", organizationId: role === "tenant" || role === "dealer" ? ORG_A : null, organizationKind: null, membershipId: "m1", isPic: true, ...over });
const sourceUnit = (over = {}) => ({ id: "u1", spbuId: "s1", kode: "L-01", status: "Tersedia", luas: 12, daya: 2200, tinggi: 3, panjang: 4, lebar: 3, harga: 5_000_000, periode: "Bulan", posisi: "Didalam Bangunan", ...over });

test("source unit: zero means not filled in and becomes unknown, with a note per attribute (empty is not zero)", () => {
  const r = standardizeUnit(sourceUnit({ luas: 0, daya: 0, tinggi: 0, harga: 0 }));
  assert.equal(r.ok, true);
  assert.deepEqual([r.value.sizeM2, r.value.electricityW, r.value.heightM, r.value.tariff], [null, null, null, null]);
  for (const note of ["luas_zero_as_unknown", "daya_zero_as_unknown", "tinggi_zero_as_unknown", "price_zero_as_unknown"]) assert.ok(r.notes.includes(note), note);
  const empty = standardizeUnit(sourceUnit({ luas: null, harga: "" }));
  assert.deepEqual([empty.value.sizeM2, empty.value.tariff, empty.notes], [null, null, []], "an empty value needs no note: nothing was changed");
});

test("source unit: status, period and position are mapped; what is not recognised is noted, never guessed", () => {
  const rented = standardizeUnit(sourceUnit({ status: "Tersewa", outlet: "  Kopi   Uji ", periode: "Tahun", posisi: "Diluar Bangunan" })).value;
  assert.deepEqual([rented.occupancy, rented.availability, rented.occupantLabel, rented.rentPeriod, rented.position], ["occupied", "not_offered", "Kopi Uji", "year", "outside"]);
  const free = standardizeUnit(sourceUnit({ outlet: "Nama Lama" })).value;
  assert.deepEqual([free.occupancy, free.availability, free.occupantLabel, free.tariff], ["vacant", "available", null, { amount: 5_000_000, period: "month" }]);
  const odd = standardizeUnit(sourceUnit({ status: "Dipesan", periode: "Minggu", posisi: "Atap" }));
  assert.deepEqual([odd.value.occupancy, odd.value.availability, odd.value.tariff], ["unknown", "needs_confirmation", null]);
  for (const note of ["status_unrecognised", "period_unrecognised", "position_unrecognised", "price_without_period"]) assert.ok(odd.notes.includes(note), note);
  assert.ok(standardizeUnit(sourceUnit({ luas: -4 })).notes.includes("luas_invalid"));
});

test("source rows without an identifier, a station or a code are refused with a reason (quarantine, not a silent drop)", () => {
  assert.deepEqual(standardizeUnit(sourceUnit({ id: "" })), { ok: false, reason: "missing_identifier" });
  assert.deepEqual(standardizeUnit(sourceUnit({ spbuId: null })), { ok: false, reason: "missing_station_identifier" });
  assert.deepEqual(standardizeUnit(sourceUnit({ kode: "  " })), { ok: false, reason: "missing_space_code" });
  assert.deepEqual(standardizeUnit("baris"), { ok: false, reason: "not_an_object" });
  assert.deepEqual(standardizeStation({ id: "s1" }), { ok: false, reason: "missing_number_and_name" });
});

test("source station: (0, 0) is an empty coordinate; a point outside Indonesia is kept and flagged", () => {
  const zero = standardizeStation({ id: "s1", nomor: "31.137.01", nama: "SPBU Uji", lat: 0, lng: 0 });
  assert.deepEqual([zero.value.latitude, zero.value.longitude, zero.value.coordinateState], [null, null, "missing"]);
  assert.ok(zero.notes.includes("coordinate_zero_as_unknown"));
  const far = standardizeStation({ id: "s2", nomor: "3113701", nama: "SPBU Uji", lat: 48.85, lng: 2.35 });
  assert.deepEqual([far.value.latitude, far.value.coordinateState], [48.85, "suspect"]);
  assert.ok(far.notes.includes("coordinate_outside_indonesia"));
  assert.equal(coordinateState(-6.2, 106.8), "ok");
  assert.equal(standardizeStation({ id: "s3", nomor: "3113701", lat: -6.2 }).value.latitude, null, "half a coordinate is no coordinate");
});

test("ownership inferred from a station number is a label only: unknown for non-standard numbers (business rules 6 and 7)", () => {
  assert.deepEqual(["31.137.01", "3213701", "3413701", "3513701", "ABC", "311"].map(inferOwnership), ["coco", "codo", "dodo", null, null, null]);
});

test("extreme values are reported for review; a monthly tariff is compared on a yearly basis", () => {
  const u = standardizeUnit(sourceUnit({ luas: 25_000, harga: 900_000_000, periode: "Bulan" })).value;
  assert.deepEqual(extremeFindings(u), ["size_m2", "tariff"]);
  assert.equal(u.sizeM2, 25_000, "the value is kept as the source gave it");
  assert.equal(annualAmount(5_000_000, "month"), 60_000_000);
  assert.deepEqual(extremeFindings(standardizeUnit(sourceUnit()).value), []);
});

test("CSV reader: quoted commas, doubled quotes, line breaks in quotes, BOM; only the allowed columns leave it", () => {
  const rows = parseCsv('\ufeffid,kode,tenant,catatan\r\n1,"L-01, sisi ""barat""",PT Rahasia,"baris 1\nbaris 2"\n2,L-02,PT Lain,\n', ["id", "kode", "catatan"]);
  assert.deepEqual(rows, [{ id: "1", kode: 'L-01, sisi "barat"', catatan: "baris 1\nbaris 2" }, { id: "2", kode: "L-02", catatan: "" }]);
  assert.ok(rows.every((r) => !("tenant" in r)), "a column that may not be read is never returned");
});

test("public label: occupancy, contract, availability and reservation stay separate facts", () => {
  const f = (over = {}) => ({ occupancy: "vacant", availability: "available", contract: "none", reservation: "none", ...over });
  assert.equal(publicLabel(f()), "available");
  assert.equal(publicLabel(f({ contract: "active" })), "occupied", "an active contract outranks an availability flag");
  assert.equal(publicLabel(f({ contract: "active", availability: "upcoming" })), "upcoming");
  assert.equal(publicLabel(f({ reservation: "held" })), "needs_confirmation", "a held unit is never shown as available");
  assert.equal(publicLabel(f({ occupancy: "occupied" })), "needs_confirmation", "offered but still occupied: nobody may promise it");
  assert.equal(publicLabel(f({ availability: "not_offered" })), "not_offered");
  assert.equal(publicLabel(f({ availability: "not_offered", occupancy: "occupied" })), "occupied");
  assert.equal(publicLabel(f({ occupancy: "unknown", availability: "needs_confirmation" })), "needs_confirmation");
  assert.equal(publicLabel(f({ contract: "expired", occupancy: "occupied", availability: "not_offered" })), "occupied", "an ended contract frees nothing by itself");
});

test("contract status and overlap use half-open periods: touching periods do not collide", () => {
  const p = [{ from: "2026-01-01", to: "2026-07-01" }];
  assert.deepEqual(["2025-12-31", "2026-01-01", "2026-06-30", "2026-07-01"].map((d) => contractStatus(p, d)), ["upcoming", "active", "active", "expired"]);
  assert.equal(contractStatus([], "2026-01-01"), "none");
  assert.equal(periodsOverlap(p[0], { from: "2026-07-01", to: "2027-01-01" }), false);
  assert.equal(periodsOverlap(p[0], { from: "2026-06-30", to: "2027-01-01" }), true);
});

test("tariff: an inverted range is refused, on request carries no number, only a fixed tariff is final", () => {
  const t = (over = {}) => ({ mode: "fixed", amount: 60_000_000, upperAmount: null, period: "year", ...over });
  assert.equal(tariffProblem(t()), null);
  assert.deepEqual(tariffProblem(t({ mode: "range", upperAmount: 50_000_000 })), { field: "upperAmount", message: "validation.tariff_range" });
  assert.equal(tariffProblem(t({ mode: "range", upperAmount: 60_000_000 })), null);
  assert.equal(tariffProblem(t({ mode: "range" }))?.field, "upperAmount");
  assert.equal(tariffProblem(t({ amount: 0 }))?.message, "validation.tariff_amount", "zero is not a tariff");
  assert.equal(tariffProblem(t({ period: null }))?.field, "period");
  assert.equal(tariffProblem(t({ upperAmount: 70_000_000 }))?.message, "validation.tariff_upper_unused");
  assert.equal(tariffProblem(t({ mode: "on_request", amount: null, period: null })), null);
  assert.equal(tariffProblem(t({ mode: "on_request" }))?.message, "validation.tariff_on_request");
  assert.deepEqual(["fixed", "negotiable", "starting_from", "range", "on_request", "listed"].map(isFinalTariff), [true, false, false, false, false, false]);
  assert.deepEqual([annualTariff(5_000_000, "month"), annualTariff(60_000_000, "year"), annualTariff(null, "year"), annualTariff(5_000_000, null)], [60_000_000, 60_000_000, null, null]);
});

test("area of cells: unknown as soon as one cell has no size; a partial sum is never shown", () => {
  assert.equal(cellArea([40, 60]), 100);
  assert.equal(cellArea([12.345, 0.005]), 12.35);
  assert.equal(cellArea([40, null]), null);
  assert.equal(cellArea([]), null);
});

test("requirements: electricity is never mandatory, ranges are not swapped, empty fields create no requirement (business rule 12)", () => {
  const r = (over = {}) => ({ criterion: "size_m2", operator: "between", value: { min: 8, max: 20 }, kind: "mandatory", ...over });
  assert.equal(requirementProblem(r()), null);
  assert.equal(requirementProblem(r({ value: { min: 30, max: 10 } })), "validation.requirement_range");
  assert.equal(requirementProblem(r({ value: { min: 0, max: 10 } })), "validation.requirement_value", "zero is not a stated size");
  assert.equal(requirementProblem(r({ criterion: "electricity_w", operator: "min", value: { value: 2200 } })), "validation.electricity_not_mandatory");
  assert.equal(requirementProblem(r({ criterion: "electricity_w", operator: "min", value: { value: 2200 }, kind: "preference" })), null);
  assert.equal(requirementProblem(r({ criterion: "omzet" })), "validation.criterion");
  assert.equal(requirementProblem(r({ criterion: "height_m", operator: "max", value: { value: 3 } })), "validation.operator");
  assert.equal(requirementProblem(r({ criterion: "position", operator: "equals", value: { value: "atap" } })), "validation.requirement_value");
  assert.equal(CRITERIA.electricity_w.neverMandatory, true);

  assert.equal(requirementFromForm("size_m2", { operator: "between", min: "", max: " " }), null);
  assert.equal(requirementFromForm("city", { value: "" }), null);
  assert.deepEqual(requirementFromForm("size_m2", { operator: "between", min: "8,5", max: "20", kind: "mandatory" }).value, { min: 8.5, max: 20 });
  assert.deepEqual(requirementFromForm("annual_rent", { operator: "max", value: "50.000.000" }).value, { value: 50_000_000 });
  assert.deepEqual(requirementFromForm("city", { value: "Jakarta Selatan; Depok,Bogor" }).value, { values: ["Jakarta Selatan", "Depok", "Bogor"] });
  assert.equal(requirementFromForm("position", { value: "inside" }).kind, "preference", "a requirement is a preference unless the tenant says otherwise");
});

test("private financial input is masked for every reader without the right; completeness is a list of names, not a score", () => {
  const rent = { criterion: "annual_rent", operator: "max", value: { value: 50_000_000 }, kind: "preference" };
  const size = { criterion: "size_m2", operator: "min", value: { value: 10 }, kind: "mandatory" };
  assert.deepEqual([maskValue(rent, false), maskValue(rent, true), maskValue(size, false)], [null, { value: 50_000_000 }, { value: 10 }]);
  assert.deepEqual(briefCompleteness([size, rent]), { stated: ["size_m2"], missing: ["city", "position"] });
  assert.deepEqual(completeness({ a: 0, b: "", c: null, d: [], e: "x" }, ["a", "b", "c", "d", "e", "f"]), { filled: ["a", "e"], missing: ["b", "c", "d", "f"] });
});

test("data quality: freshness is current, stale or unknown; every issue kind has a risk; no numeric confidence score", () => {
  const today = new Date("2026-12-22T00:00:00Z");
  assert.deepEqual([freshness("availability", "2026-12-01", today), freshness("availability", "2026-11-01", today), freshness("tariff", "2026-11-01", today), freshness("tariff", null, today), freshness("tariff", "bukan tanggal", today)],
    ["current", "stale", "current", "unknown", "unknown"]);
  for (const kind of ISSUE_KINDS) assert.ok(["high", "medium", "low"].includes(ISSUE_DEFAULTS[kind].risk) && Array.isArray(ISSUE_DEFAULTS[kind].blocks), kind);
  assert.ok(ISSUE_DEFAULTS.duplicate_code.blocks.includes("allocation"), "a duplicated code is never joined to a contract by code alone");
  assert.deepEqual([...VALUE_KINDS], ["reported", "derived", "estimated", "simulated"]);
});

test("policy M2: a dealer manages only stations it holds a mandate for; NFR sets no tariff (business rules 5 and 24)", () => {
  const dealer = actor("dealer");
  for (const action of ["station.read_workspace", "unit.manage", "availability.set", "data.verify", "tariff.publish", "history.read", "issue.read"]) {
    assert.equal(can(dealer, action, { mandateActive: true }), true, action);
    assert.equal(can(dealer, action, { mandateActive: false }), false, action);
    assert.equal(can(dealer, action, { organizationId: ORG_A }), false, `${action}: owning organisation without a mandate`);
    assert.equal(can(actor("tenant"), action, { mandateActive: true }), false, `${action}: tenant`);
    assert.equal(can(actor("admin"), action, { mandateActive: true }), false, `${action}: administrator`);
  }
  for (const role of ["officer", "manager"]) assert.equal(can(actor(role), "tariff.publish", { mandateActive: true }), false, role);
  assert.equal(decide(actor("officer"), "tariff.publish", {}).reason, "no_active_mandate");
  assert.equal(can(actor("officer"), "unit.manage", {}), true);
  assert.equal(can(actor("manager"), "unit.manage", {}), false, "the Manager reads and decides reviews; master data is kept by the Officer");
  assert.equal(can(actor("manager"), "station.read_workspace", {}), true);
  assert.deepEqual(["officer", "manager", "dealer", "tenant", "admin"].map((r) => can(actor(r), "station.create", { mandateActive: true })), [true, false, false, false, false]);
  assert.deepEqual(["officer", "manager", "dealer", "tenant", "admin"].map((r) => can(actor(r), "entitlement.manage", { mandateActive: true })), [true, false, false, false, false]);
});

test("policy M2: governance, partners and briefs", () => {
  const roles = ["officer", "manager", "dealer", "tenant", "admin"];
  assert.deepEqual(roles.map((r) => can(actor(r), "issue.resolve", { mandateActive: true })), [true, false, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "import.run", {})), [true, false, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "expiry.process", {})), [true, false, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "import.read", {})), [true, true, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "partner.read", {})), [true, true, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "partner.manage", {})), [true, false, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "brand.review.propose", {})), [true, false, false, false, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "brand.review.decide", {})), [false, true, false, false, false]);
  assert.equal(decide(actor("manager"), "brand.review.decide", { accountId: "acc-manager" }).allowed, false, "nobody decides on its own proposal");
  assert.deepEqual(roles.map((r) => can(actor(r), "shortlist.manage", {})), [false, false, false, true, false]);

  const pic = actor("tenant");
  const member = actor("tenant", { isPic: false });
  assert.equal(can(pic, "brand.manage", { organizationId: ORG_A }), true);
  assert.equal(can(pic, "brand.manage", { organizationId: "org-b" }), false);
  assert.equal(can(member, "brand.manage", { organizationId: ORG_A }), false);
  assert.equal(can(actor("officer"), "brand.manage", { organizationId: ORG_A, prospect: true }), true);
  assert.equal(can(actor("officer"), "brand.manage", { organizationId: ORG_A }), false, "once the company signed in, its brands are its own");
  // Only the tenant states its needs: an Officer may draft what was conveyed, nobody confirms on the tenant's behalf.
  assert.deepEqual([can(pic, "brief.draft", { organizationId: ORG_A }), can(actor("officer"), "brief.draft", { organizationId: ORG_A }), can(actor("manager"), "brief.draft", { organizationId: ORG_A })], [true, true, false]);
  assert.deepEqual(roles.map((r) => can(actor(r), "brief.confirm", { organizationId: ORG_A })), [false, false, false, true, false]);
  assert.equal(can(member, "brief.confirm", { organizationId: ORG_A }), false);
  assert.equal(can(pic, "brief.confirm", { organizationId: "org-b" }), false);
  assert.deepEqual([can(pic, "brief.read", { organizationId: ORG_A }), can(pic, "brief.read", { organizationId: "org-b" }), can(actor("officer"), "brief.read", { organizationId: ORG_A }), can(actor("dealer"), "brief.read", { organizationId: ORG_A })], [true, false, true, false]);
});
