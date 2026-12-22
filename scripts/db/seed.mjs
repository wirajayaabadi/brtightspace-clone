// Seed for local development and tests: synthetic accounts, organisations and stations (batch
// synthetic-fixture-v1), all flagged is_synthetic. The page snapshot is NOT seeded here: it comes in
// through the import pipeline (scripts/db/import.mjs), which keeps every source row traceable.
// No real person, no real e-mail address, no real password. Passwords are generated here and written
// to a local file under var/ (ignored by git). They are never printed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generatePassword, hashPassword } from "../../src/modules/platform/domain/password.ts";
import { organizationNameKey } from "../../src/modules/platform/domain/profile.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const FIXTURE_BATCH = "synthetic-fixture-v1";
export const credentialFile = (test) => path.join(ROOT, "var", test ? "akun-sintetis-uji.txt" : "akun-sintetis.txt");

const STATIONS = [
  { id: "00000000-0000-4000-8000-000000000101", key: "S1", number: "9900001", name: "SPBU Simulasi S1", city: "Kota Simulasi", lat: -6.2441, lng: 106.7836 },
  { id: "00000000-0000-4000-8000-000000000102", key: "S2", number: "9900002", name: "SPBU Simulasi S2", city: "Kota Simulasi", lat: -6.2501, lng: 106.7901 },
  { id: "00000000-0000-4000-8000-000000000103", key: "S3", number: "9900003", name: "SPBU Simulasi S3", city: "Kota Simulasi", lat: -6.2562, lng: 106.7969 },
];

const ORGANIZATIONS = {
  nfr: { name: "NFR Pertamina (simulasi)", kind: "pertamina_nfr", verified: true },
  t1: { name: "PT Brand Uji Satu (simulasi)", kind: "corporate_tenant", verified: true, profile: { type: "food_beverage", scale: "national", level1: { contactPhone: "+62 21 5550 0101", primaryBrand: "Brand Uji" } } },
  t2: { name: "PT Brand Uji Dua (simulasi)", kind: "corporate_tenant", verified: false, profile: { type: "convenience_store", scale: "regional", level1: { contactPhone: "+62 21 5550 0102", primaryBrand: "Brand Uji Dua" } } },
  d1: { name: "Dealer Uji Satu (simulasi)", kind: "dealer", verified: true, profile: { type: "other_service", scale: "regional", level1: { contactPhone: "+62 21 5550 0201", dealerModel: "dodo" } } },
  d2: { name: "Dealer Uji Dua (simulasi)", kind: "dealer", verified: false, profile: { type: "other_service", scale: "umkm", level1: { contactPhone: "+62 21 5550 0202", dealerModel: "dodo" } } },
};

const ACCOUNTS = [
  { email: "admin.uji@brightspace.test", name: "Admin Uji", role: "admin" },
  { email: "manager.uji@brightspace.test", name: "Manager Uji", role: "manager", org: "nfr", pic: false },
  { email: "officer.uji@brightspace.test", name: "Officer Uji", role: "officer", org: "nfr", pic: false },
  { email: "tenant01@brightspace.test", name: "Tenant Uji 01", role: "tenant", org: "t1", pic: true },
  { email: "tenant02@brightspace.test", name: "Tenant Uji 02", role: "tenant", org: "t2", pic: true },
  { email: "dealer01@brightspace.test", name: "Dealer Uji 01", role: "dealer", org: "d1", pic: true },
  { email: "dealer02@brightspace.test", name: "Dealer Uji 02", role: "dealer", org: "d2", pic: true },
];

// Fixed identifiers, so tests and demo scripts can name a fixture without searching for it.
const fx = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const UNIT = { A: fx(201), B: fx(202), C: fx(203), X: fx(204), Y: fx(205), K: fx(206), U: fx(207), D1: fx(208), D2: fx(209) };
export const CELL = { A: fx(301), B: fx(302), K: fx(303), U: fx(304) };
export const BRAND = { uji: fx(401), express: fx(402), dua: fx(403) };
export const FORMAT = { booth: fx(501), cafe: fx(502), kios: fx(503), gerai: fx(504) };
const FIXTURE_LABEL = "Fixture simulasi";

/**
 * Synthetic inventory. Every row is flagged is_synthetic and shown with a "Data simulasi" label.
 *   S1  area 100 m2 split into cell A 40 and cell B 60; units A, B and C = A + B (the same floor offered two ways)
 *   S2  unit X with no tariff on record, unit Y with tariff on request
 *   S3  unit K whose fixture contract has ended while the space is still occupied, unit U announced
 *       as upcoming without a verified release, and two units sharing one code (held for review)
 */
async function seedInventory(client, { officer, dealer }) {
  const [s1, s2, s3] = STATIONS.map((s) => s.id);
  const area = async (station, label, size) => (await client.query(
    "INSERT INTO area (station_id, label, size_m2, position, is_synthetic, created_by, effective_from) VALUES ($1, $2, $3, 'outside', true, $4, current_date - 1000) RETURNING id", [station, label, size, officer])).rows[0].id;
  const cell = (id, areaId, label, size) => client.query("INSERT INTO cell (id, area_id, label, size_m2) VALUES ($1, $2, $3, $4)", [id, areaId, label, size]);
  const unit = async (id, station, areaId, code, label, size, cells, o = {}) => {
    await client.query(
      `INSERT INTO unit (id, station_id, area_id, space_code, label, description, size_m2, electricity_w, position, origin, verification, reconciliation_hold, occupancy_state, occupant_label,
                         availability, availability_from, availability_verified, is_synthetic, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'outside', 'fixture', $9, $10, $11, $12, $13, $14, $15, true, $16)`,
      [id, station, areaId, code, label, o.description ?? `${label}. ${FIXTURE_LABEL}, bukan lahan nyata.`, size, o.electricity ?? null, o.verified ? "verified" : "unverified", o.hold ?? false,
        o.occupancy ?? "vacant", o.occupant ?? null, o.availability ?? "available", o.from ?? null, o.availabilityVerified ?? false, officer]);
    for (const c of cells) await client.query("INSERT INTO unit_cell (unit_id, cell_id, valid_from) VALUES ($1, $2, current_date - 1000)", [id, c]);
    await client.query(
      "INSERT INTO occupancy (unit_id, state, occupant_label, observed_on, value_kind, source_kind, source_label) VALUES ($1, $2, $3, current_date, 'simulated', 'system', $4)",
      [id, o.occupancy ?? "vacant", o.occupant ?? null, FIXTURE_LABEL]);
  };
  const tariff = (unitId, mode, amount, period, upper = null) => client.query(
    `INSERT INTO tariff (unit_id, mode, amount, upper_amount, period, value_kind, verification, source_kind, source_label, effective_from, recorded_by)
     VALUES ($1, $2, $3, $4, $5, 'simulated', 'unverified', 'system', $6, current_date, $7)`, [unitId, mode, amount, upper, period, FIXTURE_LABEL, dealer]);
  const contract = (unitId, cellId, from, to, ref) => client.query(
    `INSERT INTO allocation (cell_id, unit_id, span, kind, commitment_kind, commitment_ref, created_by)
     VALUES ($1, $2, daterange(current_date + $3::int, current_date + $4::int, '[)'), 'contract', 'fixture', $5, $6)`, [cellId, unitId, from, to, ref, officer]);

  const front = await area(s1, "Area depan (simulasi)", 100);
  await cell(CELL.A, front, "A", 40);
  await cell(CELL.B, front, "B", 60);
  await unit(UNIT.A, s1, front, "FX-A", "Unit A", 40, [CELL.A], { electricity: 2200, availabilityVerified: true });
  await unit(UNIT.B, s1, front, "FX-B", "Unit B", 60, [CELL.B], { electricity: 3500, availabilityVerified: true });
  await unit(UNIT.C, s1, front, "FX-C", "Unit C (gabungan A dan B)", 100, [CELL.A, CELL.B], { availabilityVerified: true });
  await tariff(UNIT.A, "fixed", 60_000_000, "year");
  await tariff(UNIT.B, "fixed", 5_000_000, "month");
  await tariff(UNIT.C, "starting_from", 110_000_000, "year");

  await unit(UNIT.X, s2, null, "FX-X", "Unit X", 90, []);
  await unit(UNIT.Y, s2, null, "FX-Y", "Unit Y", 25, []);
  await tariff(UNIT.Y, "on_request", null, null);

  const side = await area(s3, "Area samping (simulasi)", 50);
  await cell(CELL.K, side, "K", 30);
  await cell(CELL.U, side, "U", 20);
  await unit(UNIT.K, s3, side, "FX-K", "Unit K", 30, [CELL.K], { occupancy: "occupied", occupant: "Penyewa Simulasi", availability: "not_offered" });
  await unit(UNIT.U, s3, side, "FX-U", "Unit U", 20, [CELL.U], { occupancy: "occupied", occupant: "Penyewa Simulasi", availability: "upcoming", from: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10) });
  await contract(UNIT.K, CELL.K, -400, -5, "fixture-contract-K");
  await contract(UNIT.U, CELL.U, -300, 60, "fixture-contract-U");
  await tariff(UNIT.U, "fixed", 36_000_000, "year");
  // Two units that share one code: kept apart and held until a person decides (never joined by code alone).
  await unit(UNIT.D1, s3, null, "FX-D", "Unit D (baris 1)", 12, [], { hold: true });
  await unit(UNIT.D2, s3, null, "FX-D", "Unit D (baris 2)", 12, [], { hold: true });
  const issue = (await client.query(
    `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, group_key, summary, blocks)
     VALUES ('duplicate_code', 'high', 'station', $1, $1, $2, $3, ARRAY['aggregation', 'availability', 'allocation']) RETURNING id`,
    [s3, `${s3}|FX-D`, JSON.stringify({ code: "FX-D", station: STATIONS[2].number, units: 2 })])).rows[0].id;
  for (const id of [UNIT.D1, UNIT.D2]) await client.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, 'unit', $2)", [issue, id]);
}

/**
 * Synthetic brands and briefs. Brand Uji has two formats with different needs: Booth from 6 m2
 * with a private rent ceiling, Cafe from 80 m2. Electricity is stated as a preference, never as a
 * mandatory minimum. Requirements here are typed in as fixtures; none is derived from a unit.
 */
async function seedPartners(client, { orgId, accountId }) {
  const t1 = accountId["tenant01@brightspace.test"];
  const t2 = accountId["tenant02@brightspace.test"];
  const brand = (id, org, name, category, by) => client.query(
    "INSERT INTO brand (id, organization_id, name, name_key, category, is_synthetic, created_by) VALUES ($1, $2, $3, $4, $5, true, $6)", [id, org, name, organizationNameKey(name), category, by]);
  const format = (id, brandId, name, by) => client.query(
    "INSERT INTO business_format (id, brand_id, name, name_key, created_by) VALUES ($1, $2, $3, $4, $5)", [id, brandId, name, organizationNameKey(name), by]);
  const brief = async (formatId, title, by, requirements) => {
    const id = (await client.query(
      `INSERT INTO brief (format_id, version_no, status, title, conveyed_by, conveyed_on, scope_note, authored_by, authored_role, confirmed_by, confirmed_at)
       VALUES ($1, 1, 'confirmed', $2, 'Tenant Uji 01', current_date, $3, $4, 'tenant', $4, now()) RETURNING id`, [formatId, title, FIXTURE_LABEL, by])).rows[0].id;
    let position = 0;
    for (const [criterion, operator, value, kind] of requirements) {
      await client.query("INSERT INTO requirement (brief_id, criterion, operator, value, kind, position) VALUES ($1, $2, $3, $4, $5, $6)", [id, criterion, operator, JSON.stringify(value), kind, position++]);
    }
  };
  await brand(BRAND.uji, orgId.t1, "Brand Uji", "food_beverage", t1);
  await brand(BRAND.express, orgId.t1, "Brand Uji Express", "convenience_store", t1);
  await brand(BRAND.dua, orgId.t2, "Brand Uji Dua", "convenience_store", t2);
  await format(FORMAT.booth, BRAND.uji, "Booth", t1);
  await format(FORMAT.cafe, BRAND.uji, "Café", t1);
  await format(FORMAT.kios, BRAND.express, "Kios", t1);
  await format(FORMAT.gerai, BRAND.dua, "Gerai", t2);
  await brief(FORMAT.booth, "Kebutuhan Booth (simulasi)", t1, [
    ["size_m2", "min", { value: 6 }, "mandatory"],
    ["annual_rent", "max", { value: 60_000_000 }, "mandatory"],
    ["electricity_w", "min", { value: 2200 }, "preference"],
  ]);
  await brief(FORMAT.cafe, "Kebutuhan Café (simulasi)", t1, [
    ["size_m2", "min", { value: 80 }, "mandatory"],
    ["position", "equals", { value: "outside" }, "preference"],
  ]);
}

export async function seed(client, { test = false } = {}) {
  const existing = (await client.query("SELECT count(*)::int AS n FROM account")).rows[0].n;
  if (existing > 0) return `dilewati, sudah ada ${existing} akun (pakai reset untuk mengulang)`;
  const lines = [];
  await client.query("BEGIN");
  try {
    await client.query("INSERT INTO city (key, name) VALUES ('kota-simulasi', 'Kota Simulasi') ON CONFLICT DO NOTHING");
    for (const s of STATIONS) {
      await client.query(
        "INSERT INTO station (id, source_batch, source_key, number, name, city, city_key, address, latitude, longitude, origin, is_synthetic) VALUES ($1, $2, $3, $4, $5, $6, 'kota-simulasi', 'Jalan Simulasi No. 1 (alamat fiktif)', $7, $8, 'fixture', true)",
        [s.id, FIXTURE_BATCH, s.key, s.number, s.name, s.city, s.lat, s.lng]);
    }
    const orgId = {};
    for (const [key, o] of Object.entries(ORGANIZATIONS)) {
      orgId[key] = (await client.query(
        "INSERT INTO organization (name, name_key, kind, verification, verified_at, is_synthetic, origin) VALUES ($1, $2, $3, $4, $5, true, 'fixture') RETURNING id",
        [o.name, organizationNameKey(o.name), o.kind, o.verified ? "verified" : "unverified", o.verified ? new Date() : null])).rows[0].id;
      if (o.profile) await client.query("INSERT INTO business_profile (organization_id, business_type, scale, level1) VALUES ($1, $2, $3, $4)", [orgId[key], o.profile.type, o.profile.scale, JSON.stringify(o.profile.level1)]);
    }
    const accountId = {};
    const membershipId = {};
    for (const a of ACCOUNTS) {
      const password = generatePassword();
      accountId[a.email] = (await client.query(
        "INSERT INTO account (email, name, role, state, password_hash, email_verified_at, is_synthetic) VALUES ($1, $2, $3, 'active', $4, now(), true) RETURNING id",
        [a.email, a.name, a.role, hashPassword(password)])).rows[0].id;
      lines.push(`${a.email} ${password}`);
      if (a.org) membershipId[a.email] = (await client.query("INSERT INTO membership (organization_id, account_id, is_pic) VALUES ($1, $2, $3) RETURNING id", [orgId[a.org], accountId[a.email], a.pic])).rows[0].id;
      if (a.role === "tenant" || a.role === "dealer") await client.query("INSERT INTO onboarding (account_id, current_step, completed_at) VALUES ($1, 'review', now())", [accountId[a.email]]);
    }
    // Dealer 01 holds the mandate on synthetic station S1 through an accepted claim. No mandate is derived from a station number.
    const dealer = "dealer01@brightspace.test";
    const officer = accountId["officer.uji@brightspace.test"];
    const claim = (await client.query(
      `INSERT INTO claim (kind, account_id, organization_id, station_id, status, evidence_note, decided_by, decided_at, decision_reason)
       VALUES ('station_mandate', $1, $2, $3, 'accepted', 'Fixture sintetis: dealer pemegang mandat SPBU Simulasi S1.', $4, now(), 'Fixture sintetis.') RETURNING id`,
      [accountId[dealer], orgId.d1, STATIONS[0].id, officer])).rows[0].id;
    await client.query("INSERT INTO mandate (membership_id, organization_id, station_id, action, claim_id, granted_by) VALUES ($1, $2, $3, 'station.manage', $4, $5)", [membershipId[dealer], orgId.d1, STATIONS[0].id, claim, officer]);
    await seedInventory(client, { officer, dealer: accountId[dealer] });
    await seedPartners(client, { orgId, accountId });
    await client.query("INSERT INTO audit_event (action, object_type, outcome, reason, metadata) VALUES ('system.seed', 'database', 'success', $1, $2)", [FIXTURE_BATCH, JSON.stringify({ accounts: ACCOUNTS.length, stations: STATIONS.length, units: Object.keys(UNIT).length })]);
    await client.query("COMMIT");
    const file = credentialFile(test);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join("\n") + "\n", { encoding: "utf-8", mode: 0o600 });
    return `${ACCOUNTS.length} akun sintetis, ${Object.keys(ORGANIZATIONS).length} organisasi, ${STATIONS.length} SPBU simulasi. Password di ${path.relative(ROOT, file)}`;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
