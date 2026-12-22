// Seed for local development and tests. Two clearly separated batches:
//   brightspace-snapshot-2026-11-14  station references copied from the public snapshot (Unverified, not official data)
//   synthetic-fixture-v1             synthetic accounts, organisations and stations, all flagged is_synthetic
// No real person, no real e-mail address, no real password. Passwords are generated here and written
// to a local file under var/ (ignored by git). They are never printed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generatePassword, hashPassword } from "../../src/modules/platform/domain/password.ts";
import { organizationNameKey } from "../../src/modules/platform/domain/profile.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SNAPSHOT_BATCH = "brightspace-snapshot-2026-11-14";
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

async function importSnapshotStations(client) {
  const file = path.join(ROOT, "data/spbu.json");
  if (!fs.existsSync(file)) return 0;
  const rows = JSON.parse(fs.readFileSync(file, "utf-8"));
  const ok = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : null);
  await client.query(
    `INSERT INTO station (source_batch, source_key, number, name, city, latitude, longitude)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::float8[], $7::float8[])
     ON CONFLICT (source_batch, source_key) DO NOTHING`,
    [SNAPSHOT_BATCH, rows.map((s) => s.id), rows.map((s) => String(s.nomor ?? "")), rows.map((s) => s.nama ?? ""), rows.map((s) => s.kota ?? null),
      rows.map((s) => ok(s.lat, -90, 90)), rows.map((s) => ok(s.lng, -180, 180))],
  );
  // Same number on more than one station (G21): flag for reconciliation, never merge automatically.
  await client.query(`UPDATE station s SET number_conflict = true WHERE source_batch = $1 AND EXISTS (SELECT 1 FROM station x WHERE x.number = s.number AND x.id <> s.id)`, [SNAPSHOT_BATCH]);
  return rows.length;
}

export async function seed(client, { test = false } = {}) {
  const existing = (await client.query("SELECT count(*)::int AS n FROM account")).rows[0].n;
  if (existing > 0) return `dilewati, sudah ada ${existing} akun (pakai reset untuk mengulang)`;
  const lines = [];
  await client.query("BEGIN");
  try {
    const stations = await importSnapshotStations(client);
    for (const s of STATIONS) {
      await client.query(
        "INSERT INTO station (id, source_batch, source_key, number, name, city, latitude, longitude, is_synthetic) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)",
        [s.id, FIXTURE_BATCH, s.key, s.number, s.name, s.city, s.lat, s.lng]);
    }
    const orgId = {};
    for (const [key, o] of Object.entries(ORGANIZATIONS)) {
      orgId[key] = (await client.query(
        "INSERT INTO organization (name, name_key, kind, verification, verified_at, is_synthetic) VALUES ($1, $2, $3, $4, $5, true) RETURNING id",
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
    await client.query("INSERT INTO audit_event (action, object_type, outcome, reason, metadata) VALUES ('system.seed', 'database', 'success', $1, $2)", [FIXTURE_BATCH, JSON.stringify({ accounts: ACCOUNTS.length, stations })]);
    await client.query("COMMIT");
    const file = credentialFile(test);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, lines.join("\n") + "\n", { encoding: "utf-8", mode: 0o600 });
    return `${ACCOUNTS.length} akun sintetis, ${Object.keys(ORGANIZATIONS).length} organisasi, ${stations} SPBU potret + ${STATIONS.length} SPBU simulasi. Password di ${path.relative(ROOT, file)}`;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
