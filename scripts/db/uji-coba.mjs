// Trial data for mentors and the Pertamina team (decision of the user, 2026-12-23, DEC-406).
//
// Links the existing synthetic accounts to real stations and real brand names so the trial looks like
// the real network, while every commercial value stays a labelled simulation:
//   - dealer01 receives a mandate over four pilot stations of the public Brightspace snapshot, through an
//     accepted claim that says it is a trial and not the real dealer's mandate;
//   - the organisations of tenant01 and tenant02 are renamed "Kopi Kenangan (simulasi uji coba)" and
//     "Tomoro Coffee (simulasi uji coba)" and receive a brand, formats and briefs that are typed in here
//     as trial assumptions. Nothing is derived from where these brands operate today (business rule 22).
// The synthetic fixture (SPBU Simulasi S1 to S3, Brand Uji, units FX-*) is kept as it is.
//
// Idempotent: run again and it changes nothing. No password, no real person, no confidential source.
//
//   node --env-file=.env.local scripts/db/uji-coba.mjs          (database of DATABASE_URL)
//   node --env-file=.env.local scripts/db/uji-coba.mjs --test   (database of DATABASE_URL_TEST)
import { openClient } from "../../src/shared/db-connection.ts";
import { organizationNameKey } from "../../src/modules/platform/domain/profile.ts";

export const TRIAL_BATCH = "uji-coba-v1";
export const TRIAL_STATIONS = ["3113701", "3112402", "3412304", "3412504"];
const NOTE = "Simulasi uji coba BrightMatch.";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORGS = [
  {
    email: "tenant01@brightspace.test", name: "Kopi Kenangan (simulasi uji coba)", brand: "Kopi Kenangan",
    profile: { type: "food_beverage", scale: "national", primaryBrand: "Kopi Kenangan" },
    brandId: id(411),
    formats: [
      { id: id(511), name: "Kiosk Grab & Go", title: "Kebutuhan Kiosk Grab & Go (simulasi uji coba)", requirements: [
        ["size_m2", "between", { min: 6, max: 25 }, "mandatory"],
        ["annual_rent", "max", { value: 60_000_000 }, "mandatory"],
        ["city", "one_of", { values: ["Kodya Jakarta Selatan", "Kodya Jakarta Timur"] }, "mandatory"],
        ["electricity_w", "min", { value: 2200 }, "preference"],
      ] },
      { id: id(512), name: "Store", title: "Kebutuhan Store (simulasi uji coba)", requirements: [
        ["size_m2", "min", { value: 60 }, "mandatory"],
        ["annual_rent", "max", { value: 170_000_000 }, "mandatory"],
        ["electricity_w", "min", { value: 5500 }, "preference"],
        ["position", "equals", { value: "inside" }, "preference"],
      ] },
    ],
  },
  {
    email: "tenant02@brightspace.test", name: "Tomoro Coffee (simulasi uji coba)", brand: "Tomoro Coffee",
    profile: { type: "food_beverage", scale: "national", primaryBrand: "Tomoro Coffee" },
    brandId: id(412),
    formats: [
      { id: id(513), name: "Kiosk", title: "Kebutuhan Kiosk (simulasi uji coba)", requirements: [
        ["size_m2", "between", { min: 3, max: 12 }, "mandatory"],
        ["annual_rent", "max", { value: 50_000_000 }, "mandatory"],
        ["city", "one_of", { values: ["Kodya Jakarta Selatan"] }, "mandatory"],
        ["electricity_w", "min", { value: 1300 }, "preference"],
      ] },
    ],
  },
];

export async function applyTrial(client) {
  const one = async (sql, params) => (await client.query(sql, params)).rows[0];
  const changes = [];
  await client.query("BEGIN");
  try {
    const officer = (await one("SELECT id FROM account WHERE email = 'officer.uji@brightspace.test'"))?.id;
    if (!officer) throw new Error("Akun officer.uji tidak ada: jalankan seed lebih dulu.");

    for (const o of ORGS) {
      const m = await one(
        "SELECT a.id AS account_id, m.organization_id AS org_id, o.name FROM account a JOIN membership m ON m.account_id = a.id AND m.ends_at IS NULL JOIN organization o ON o.id = m.organization_id WHERE a.email = $1", [o.email]);
      if (!m) throw new Error(`${o.email} tidak memiliki organisasi aktif.`);
      if (m.name !== o.name) {
        await client.query(
          "UPDATE organization SET name = $2, name_key = $3, verification = 'verified', verified_at = coalesce(verified_at, now()), verified_by = coalesce(verified_by, $4), note = $5, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
          [m.org_id, o.name, organizationNameKey(o.name), officer, `${NOTE} Nama brand asli dipakai sebagai gambaran; bukan akun resmi ${o.brand}.`]);
        await client.query(
          "UPDATE business_profile SET business_type = $2, scale = $3, level1 = level1 || $4::jsonb, updated_at = now() WHERE organization_id = $1",
          [m.org_id, o.profile.type, o.profile.scale, JSON.stringify({ primaryBrand: o.profile.primaryBrand })]);
        changes.push(`organisasi ${o.email} → ${o.name}`);
      }
      const brand = await one(
        `INSERT INTO brand (id, organization_id, name, name_key, category, description, is_synthetic, created_by) VALUES ($1, $2, $3, $4, 'food_beverage', $5, true, $6)
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        [o.brandId, m.org_id, o.brand, organizationNameKey(o.brand), `${NOTE} Kebutuhan dan angka di platform ini adalah simulasi, bukan data atau komitmen ${o.brand}.`, m.account_id]);
      if (brand) changes.push(`brand ${o.brand}`);
      for (const f of o.formats) {
        const made = await one(
          "INSERT INTO business_format (id, brand_id, name, name_key, description, created_by) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING RETURNING id",
          [f.id, o.brandId, f.name, organizationNameKey(f.name), NOTE, m.account_id]);
        if (!made) continue;
        const brief = await one(
          `INSERT INTO brief (format_id, version_no, status, title, conveyed_by, conveyed_on, scope_note, authored_by, authored_role, confirmed_by, confirmed_at)
           VALUES ($1, 1, 'confirmed', $2, 'PIC simulasi uji coba', current_date, $3, $4, 'tenant', $4, now()) RETURNING id`,
          [f.id, f.title, `${NOTE} Bukan kebutuhan resmi ${o.brand}.`, m.account_id]);
        let position = 0;
        for (const [criterion, operator, value, kind] of f.requirements) {
          await client.query("INSERT INTO requirement (brief_id, criterion, operator, value, kind, position) VALUES ($1, $2, $3, $4, $5, $6)", [brief.id, criterion, operator, JSON.stringify(value), kind, position++]);
        }
        changes.push(`format ${o.brand} ${f.name} dengan brief terkonfirmasi`);
      }
    }

    const dealer = await one(
      "SELECT a.id AS account_id, m.id AS membership_id, m.organization_id AS org_id FROM account a JOIN membership m ON m.account_id = a.id AND m.ends_at IS NULL WHERE a.email = 'dealer01@brightspace.test'");
    if (!dealer) throw new Error("dealer01 tidak memiliki organisasi aktif.");
    for (const number of TRIAL_STATIONS) {
      const s = await one("SELECT id, number_conflict FROM station WHERE number = $1 AND NOT is_synthetic", [number]);
      if (!s) throw new Error(`SPBU ${number} tidak ada di database ini.`);
      if (s.number_conflict) throw new Error(`SPBU ${number} bernomor ganda: mandat ditahan.`);
      const held = await one("SELECT 1 FROM mandate WHERE organization_id = $1 AND station_id = $2 AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now())", [dealer.org_id, s.id]);
      if (held) continue;
      const claim = await one(
        `INSERT INTO claim (kind, account_id, organization_id, station_id, status, evidence_note, decided_by, decided_at, decision_reason)
         VALUES ('station_mandate', $1, $2, $3, 'accepted', $4, $5, now(), $6) RETURNING id`,
        [dealer.account_id, dealer.org_id, s.id, `${NOTE} Bukan mandat dealer SPBU ${number} yang sebenarnya.`, officer, `${NOTE} Diberikan untuk peragaan.`]);
      await client.query("INSERT INTO mandate (membership_id, organization_id, station_id, action, claim_id, granted_by) VALUES ($1, $2, $3, 'station.manage', $4, $5)",
        [dealer.membership_id, dealer.org_id, s.id, claim.id, officer]);
      changes.push(`mandat dealer01 atas SPBU ${number}`);
    }

    if (changes.length) {
      await client.query("INSERT INTO audit_event (action, object_type, outcome, reason, metadata) VALUES ('system.seed', 'database', 'success', $1, $2)", [TRIAL_BATCH, JSON.stringify({ changes: changes.length })]);
    }
    await client.query("COMMIT");
    return changes;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const test = process.argv.includes("--test");
  const url = test ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
  if (!url) throw new Error(test ? "DATABASE_URL_TEST belum diisi." : "DATABASE_URL belum diisi.");
  const client = await openClient(url);
  try {
    const changes = await applyTrial(client);
    console.log(changes.length ? `${changes.length} perubahan:\n- ${changes.join("\n- ")}` : "Tidak ada perubahan: data uji coba sudah ada.");
  } finally {
    await client.end();
  }
}
