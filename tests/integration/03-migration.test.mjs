// DGV-01, DGV-02, DGV-03, DGV-05: the non-destructive import pipeline.
// The test database is rebuilt before this file runs, with the page snapshot brought in through the
// pipeline. The first tests check that real batch; the later ones use small synthetic sources.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import * as governance from "../../src/modules/governance/index.ts";
import { closePool, db, rejectsWith } from "./helpers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TMP = fs.mkdtempSync(path.join(ROOT, "var", "uji-impor-"));
after(async () => { fs.rmSync(TMP, { recursive: true, force: true }); await closePool(); });

const one = async (sql, params = []) => (await db.query(sql, params))[0];
const n = async (sql, params = []) => Number((await one(sql, params)).n);
const hasSnapshot = fs.existsSync(path.join(ROOT, "data/spbu.json"));
const snapshotBatch = () => one("SELECT * FROM source_batch WHERE source = 'brightspace-snapshot' AND role = 'primary'");

/** Writes a synthetic source folder in the shape of data/*.json. */
function writeSource(name, { stations, units, date = "2026-01-01" }) {
  const dir = path.join(TMP, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "spbu.json"), JSON.stringify(stations));
  fs.writeFileSync(path.join(dir, "lahan.json"), JSON.stringify(units));
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ sumber: "Sumber sintetis untuk uji", tanggal: date }));
  return dir;
}
const st = (id, nomor, extra = {}) => ({ id, nomor, nama: `SPBU Uji ${nomor}`, alamat: "Jalan Uji", kota: "Kota Uji", kotaId: "kota-uji", lat: -6.3, lng: 106.8, fasilitas: [], foto: [], ...extra });
const un = (id, spbuId, kode, extra = {}) => ({ id, spbuId, kode, status: "Tersedia", luas: 10, daya: 1300, harga: 12_000_000, periode: "Tahun", outlet: "", deskripsi: "", tinggi: 3, panjang: 5, lebar: 2, lantai: "1", posisi: "Diluar Bangunan", foto: [], ...extra });
const read = (dir, source) => governance.readSnapshotDirectory(dir, { source, isSynthetic: true });

test("snapshot batch: every source row has an outcome and the counts match the source files", { skip: !hasSnapshot }, async () => {
  const batch = await snapshotBatch();
  assert.equal(batch.status, "processed");
  assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND outcome = 'pending'", [batch.id]), 0, "no row is left without an outcome");
  const files = Object.fromEntries(batch.manifest.files.map((f) => [f.name, f.rows]));
  const staged = Object.fromEntries((await db.query("SELECT object_type, count(*)::int AS n FROM source_row WHERE batch_id = $1 GROUP BY object_type", [batch.id])).map((r) => [r.object_type, r.n]));
  // Nothing is dropped between the file and staging.
  assert.equal(staged.station, files["spbu.json"]);
  assert.equal(staged.unit, files["lahan.json"]);
  assert.equal(staged.city, files["kota.json"]);
  // Every staged station and unit row is either linked to a canonical object, a duplicate of another row, or quarantined with a reason.
  for (const type of ["station", "unit"]) {
    const outcomes = Object.fromEntries((await db.query("SELECT outcome, count(*)::int AS n FROM source_row WHERE batch_id = $1 AND object_type = $2 GROUP BY outcome", [batch.id, type])).map((r) => [r.outcome, r.n]));
    assert.equal((outcomes.linked ?? 0) + (outcomes.duplicate ?? 0) + (outcomes.quarantined ?? 0), staged[type], `${type}: outcomes add up`);
    assert.equal(await n("SELECT count(*) AS n FROM source_row r WHERE r.batch_id = $1 AND r.object_type = $2 AND r.outcome IN ('linked', 'duplicate') AND NOT EXISTS (SELECT 1 FROM entity_link l WHERE l.source_row_id = r.id)", [batch.id, type]), 0, `${type}: linked rows are traceable`);
    assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND object_type = $2 AND outcome = 'quarantined' AND outcome_reason IS NULL", [batch.id, type]), 0, `${type}: quarantine states its reason`);
  }
  // Canonical units of this source = distinct source identifiers that were not quarantined.
  const distinct = await n("SELECT count(DISTINCT external_key) AS n FROM source_row WHERE batch_id = $1 AND object_type = 'unit' AND outcome <> 'quarantined'", [batch.id]);
  assert.equal(await n("SELECT count(*) AS n FROM identity_crosswalk WHERE source = 'brightspace-snapshot' AND object_type = 'unit'"), distinct);
  assert.equal(await n("SELECT count(*) AS n FROM unit WHERE origin = 'import'"), distinct);
});

test("snapshot batch: aggregates before and after migration are equal", { skip: !hasSnapshot }, async () => {
  const { report } = await snapshotBatch();
  assert.ok(report.aggregates, "the report compares source and canonical aggregates");
  for (const [key, equal] of Object.entries(report.aggregates.equal)) assert.equal(equal, true, `aggregate ${key}: source ${report.aggregates.source[key]} vs canonical ${report.aggregates.canonical[key]}`);
  // The same figures recomputed from the raw rows, independently of the report.
  const raw = await one(
    `SELECT count(DISTINCT external_key)::int AS units, coalesce(sum((raw->>'harga')::numeric) FILTER (WHERE first AND (raw->>'harga')::numeric > 0), 0)::text AS price
     FROM (SELECT external_key, raw, row_number() OVER (PARTITION BY external_key ORDER BY row_no) = 1 AS first FROM source_row WHERE batch_id = (SELECT id FROM source_batch WHERE source = 'brightspace-snapshot') AND object_type = 'unit') x`);
  const canonical = await one("SELECT count(*)::int AS units, (SELECT coalesce(sum(t.amount), 0)::text FROM tariff t JOIN unit u ON u.id = t.unit_id WHERE u.origin = 'import' AND t.effective_to IS NULL) AS price FROM unit WHERE origin = 'import'");
  assert.deepEqual(canonical, raw);
});

test("snapshot batch: the baseline figures hold for dataset version 2026-11-14", { skip: !hasSnapshot }, async (t) => {
  const batch = await snapshotBatch();
  // The baseline was measured on this version only. Another version is not compared with it.
  if (batch.version_label !== "2026-11-14") return t.skip(`dataset version is ${batch.version_label}`);
  assert.equal(batch.report.rows.station.total, 6627);
  assert.equal(batch.report.rows.unit.total, 33990);
  assert.equal(await n("SELECT count(*) AS n FROM unit WHERE origin = 'import'"), 33986, "33,986 distinct commercial space identifiers");
  assert.equal(batch.report.rows.unit.duplicate, 4, "four rows repeat an identifier already seen");
  assert.equal(await n("SELECT count(*) AS n FROM data_issue WHERE kind = 'duplicate_code' AND source_batch_id = $1", [batch.id]), 746, "746 repeated codes, one review task each");
});

test("a repeated space code never joins units: they stay separate and are held for review (AC-029)", { skip: !hasSnapshot }, async () => {
  const issue = await one("SELECT i.id, i.summary, i.blocks FROM data_issue i WHERE i.kind = 'duplicate_code' AND i.source_batch_id IS NOT NULL ORDER BY i.created_at LIMIT 1");
  const units = await db.query("SELECT u.id, u.space_code, u.reconciliation_hold, u.station_id FROM data_issue_subject s JOIN unit u ON u.id = s.object_id WHERE s.issue_id = $1", [issue.id]);
  assert.ok(units.length >= 2, "each row of the group is its own unit");
  assert.equal(new Set(units.map((u) => u.id)).size, units.length);
  assert.ok(units.every((u) => u.reconciliation_hold), "all are held");
  assert.deepEqual(["aggregation", "availability", "allocation"].filter((b) => !issue.blocks.includes(b)), []);
  // Each unit keeps its own source identifier.
  assert.equal(await n("SELECT count(DISTINCT external_key) AS n FROM identity_crosswalk WHERE object_type = 'unit' AND object_id = ANY($1::uuid[])", [units.map((u) => u.id)]), units.length);
});

test("importing the same version again changes nothing (idempotent re-import)", { skip: !hasSnapshot }, async () => {
  const before = await governance.canonicalCounts(db);
  const rows = await n("SELECT count(*) AS n FROM source_row");
  const history = await n("SELECT count(*) AS n FROM change_history");
  const { repeated, report } = await governance.importBundle(governance.readSnapshotDirectory(path.join(ROOT, "data")));
  assert.equal(repeated, true);
  assert.equal(report.batchId, (await snapshotBatch()).id);
  assert.deepEqual(await governance.canonicalCounts(db), before);
  assert.equal(await n("SELECT count(*) AS n FROM source_row"), rows);
  assert.equal(await n("SELECT count(*) AS n FROM change_history"), history);
  assert.equal(await n("SELECT count(*) AS n FROM source_batch WHERE source = 'brightspace-snapshot'"), 1);
});

test("synthetic source: standardisation, duplicates, quarantine, issues and source identifiers", async () => {
  const dir = writeSource("a", {
    stations: [st("ST-1", "8800001"), st("ST-2", "8200002", { lat: 0, lng: 0 }), st("ST-3", "8200002", { lat: -6.31, lng: 106.81 }), { nama: "tanpa id" }],
    units: [
      un("U-1", "ST-1", "K-01"),
      un("U-2", "ST-1", "K-02", { luas: 0, daya: -5, harga: null, status: "Tersewa", outlet: "Outlet Uji" }),
      un("U-3", "ST-1", "K-03"), un("U-4", "ST-1", "K-03", { luas: 12 }),
      un("U-1", "ST-1", "K-01"),
      un("U-5", "ST-9", "K-09"),
      un("U-6", "ST-1", "K-06", { luas: 25_000 }),
      { id: "U-7", spbuId: "ST-1" },
    ],
  });
  const { report, repeated } = await governance.importBundle(read(dir, "uji-sumber-a"));
  assert.equal(repeated, false);
  assert.deepEqual(report.rows.station, { total: 4, linked: 3, quarantined: 1 });
  assert.deepEqual(report.rows.unit, { total: 8, linked: 5, duplicate: 1, quarantined: 2 });
  const row = async (key, type = "unit") => db.query("SELECT r.outcome, r.outcome_reason, r.notes, l.object_id, l.effect FROM source_row r LEFT JOIN entity_link l ON l.source_row_id = r.id WHERE r.batch_id = $1 AND r.object_type = $2 AND r.external_key = $3 ORDER BY r.row_no", [report.batchId, type, key]);

  // The same identifier twice: one unit, the second row is a duplicate that points to the same unit.
  const twins = await row("U-1");
  assert.deepEqual(twins.map((r) => r.outcome), ["linked", "duplicate"]);
  assert.equal(twins[0].object_id, twins[1].object_id);
  // A unit whose station is not in the source is quarantined, not attached somewhere by guess.
  assert.deepEqual((await row("U-5")).map((r) => [r.outcome, r.outcome_reason]), [["quarantined", "station_not_in_source"]]);
  assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND outcome = 'quarantined' AND outcome_reason IS NULL", [report.batchId]), 0);

  // Zero and negative quantities become unknown; an empty price is no tariff at all (never zero, never "on request").
  const [u2] = await row("U-2");
  const unit2 = await one("SELECT size_m2, electricity_w, occupancy_state, availability, occupant_label, verification FROM unit WHERE id = $1", [u2.object_id]);
  assert.deepEqual(unit2, { size_m2: null, electricity_w: null, occupancy_state: "occupied", availability: "not_offered", occupant_label: "Outlet Uji", verification: "unverified" });
  assert.ok(u2.notes.includes("luas_zero_as_unknown"), `notes: ${u2.notes}`);
  assert.equal(await n("SELECT count(*) AS n FROM tariff WHERE unit_id = $1", [u2.object_id]), 0);
  // The raw value is kept as it came.
  assert.equal((await one("SELECT raw->>'luas' AS luas FROM source_row WHERE batch_id = $1 AND external_key = 'U-2'", [report.batchId])).luas, "0");
  // A listing price is Reported and Unverified, with its source and date.
  const [u1] = twins;
  assert.deepEqual(await one("SELECT mode, amount::int AS amount, period, annual_amount::int AS annual, value_kind, verification, source_kind, to_char(effective_from, 'YYYY-MM-DD') AS d FROM tariff WHERE unit_id = $1", [u1.object_id]),
    { mode: "listed", amount: 12_000_000, period: "year", annual: 12_000_000, value_kind: "reported", verification: "unverified", source_kind: "import", d: "2026-01-01" });

  // Repeated code -> separate units, one issue, both held. Repeated station number, empty coordinate and an extreme size are flagged too.
  const k3 = [...(await row("U-3")), ...(await row("U-4"))];
  assert.notEqual(k3[0].object_id, k3[1].object_id);
  assert.deepEqual((await db.query("SELECT reconciliation_hold FROM unit WHERE id = ANY($1::uuid[])", [k3.map((r) => r.object_id)])).map((r) => r.reconciliation_hold), [true, true]);
  assert.deepEqual(report.issuesOpened, { coordinate_missing: 1, duplicate_code: 1, duplicate_station_number: 1, extreme_value: 1 });
  const [s2] = await row("ST-2", "station");
  assert.deepEqual(await one("SELECT latitude, longitude, coordinate_state, number_conflict, ownership_inferred, verification, network_status FROM station WHERE id = $1", [s2.object_id]),
    { latitude: null, longitude: null, coordinate_state: "missing", number_conflict: true, ownership_inferred: "codo", verification: "unverified", network_status: "unconfirmed" });
  for (const [k, v] of Object.entries(report.aggregates.equal)) assert.equal(v, true, `aggregate ${k}`);
});

test("synthetic source: the same version is a no-op, changed content under a used label is refused", async () => {
  const dir = path.join(TMP, "a");
  const before = await governance.canonicalCounts(db);
  assert.equal((await governance.importBundle(read(dir, "uji-sumber-a"))).repeated, true);
  assert.deepEqual(await governance.canonicalCounts(db), before);
  // The file is corrected but keeps its label: refused, nothing staged.
  const units = JSON.parse(fs.readFileSync(path.join(dir, "lahan.json"), "utf-8"));
  units[0].luas = 11;
  const changed = writeSource("a-berubah", { stations: JSON.parse(fs.readFileSync(path.join(dir, "spbu.json"), "utf-8")), units });
  await rejectsWith(governance.importBundle(read(changed, "uji-sumber-a")), "batch_changed");
  assert.deepEqual(await governance.canonicalCounts(db), before);
});

test("synthetic source: a new version updates by source identifier, keeps history, and never overwrites a human correction", async () => {
  const [{ object_id: unitId }] = await db.query("SELECT object_id FROM identity_crosswalk WHERE source = 'uji-sumber-a' AND object_type = 'unit' AND external_key = 'U-1'");
  const [{ object_id: unit6 }] = await db.query("SELECT object_id FROM identity_crosswalk WHERE source = 'uji-sumber-a' AND object_type = 'unit' AND external_key = 'U-6'");
  // A person corrected the size of U-6 after the first import.
  await db.query("UPDATE unit SET size_m2 = 25 WHERE id = $1", [unit6]);
  await governance.recordChanges(db, [{ objectType: "unit", objectId: unit6, field: "size_m2", oldValue: 25000, newValue: 25, kind: "correction", actor: null, reason: "Uji: salah ketik pada sumber" }]);
  const units = [un("U-1", "ST-1", "K-01", { luas: 14, harga: 15_000_000 }), un("U-6", "ST-1", "K-06", { luas: 25_000 }), un("U-8", "ST-1", "K-08")];
  const dir = writeSource("a2", { stations: [st("ST-1", "8800001")], units, date: "2026-02-01" });
  const before = await governance.canonicalCounts(db);
  const { report } = await governance.importBundle(read(dir, "uji-sumber-a"));
  const after = await governance.canonicalCounts(db);
  assert.equal(after.units, before.units + 1, "only the new identifier creates a unit");
  assert.equal(after.stations, before.stations);
  assert.deepEqual(report.effects.unit, { created: 1, updated: 1, unchanged: 1 });
  // U-1: updated in place, old and new value in the history with the source's date as effective date.
  assert.equal(Number((await one("SELECT size_m2 FROM unit WHERE id = $1", [unitId])).size_m2), 14);
  const change = await one("SELECT old_value, new_value, change_kind, to_char(effective_date, 'YYYY-MM-DD') AS d FROM change_history WHERE object_type = 'unit' AND object_id = $1 AND field = 'size_m2'", [unitId]);
  assert.deepEqual([Number(change.old_value), Number(change.new_value), change.change_kind, change.d], [10, 14, "import", "2026-02-01"]);
  // The earlier tariff is closed, not overwritten.
  assert.deepEqual((await db.query("SELECT amount::int AS amount, effective_to IS NULL AS current FROM tariff WHERE unit_id = $1 ORDER BY recorded_at, effective_from", [unitId])).map((r) => [r.amount, r.current]), [[12_000_000, false], [15_000_000, true]]);
  // U-6: the corrected value stays; the differing source value becomes a conflict to review (AC-028).
  assert.equal(Number((await one("SELECT size_m2 FROM unit WHERE id = $1", [unit6])).size_m2), 25);
  assert.equal(report.valueConflicts, 1);
  const conflict = await one("SELECT summary FROM data_issue WHERE kind = 'value_conflict' AND object_id = $1 AND status = 'open'", [unit6]);
  assert.equal(conflict.summary.field, "size_m2");
  // Units of the first version that the second does not mention are kept. Absence is not deletion.
  assert.equal(await n("SELECT count(*) AS n FROM identity_crosswalk WHERE source = 'uji-sumber-a' AND object_type = 'unit'"), 6);
});

test("rollback removes what a batch created and keeps its raw rows; a batch others depend on is refused", async () => {
  const dir = writeSource("b", { stations: [st("SB-1", "8811001")], units: [un("B-1", "SB-1", "R-01"), un("B-2", "SB-1", "R-02")] });
  const before = await governance.canonicalCounts(db);
  const { report } = await governance.importBundle(read(dir, "uji-sumber-b"));
  assert.equal((await governance.canonicalCounts(db)).units, before.units + 2);
  await rejectsWith(governance.rollbackBatch(report.batchId, { reason: "" }), "invalid_input");
  const result = await governance.rollbackBatch(report.batchId, { reason: "Uji: sumber salah unggah" });
  assert.deepEqual(result.removed, { stations: 1, units: 2, issues: 0 });
  assert.deepEqual(await governance.canonicalCounts(db), before);
  assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1", [report.batchId]), 3, "raw rows stay");
  assert.equal((await one("SELECT status FROM source_batch WHERE id = $1", [report.batchId])).status, "rolled_back");
  // Brought in again after the rollback: same batch, processed again, no twins.
  const again = await governance.importBundle(read(dir, "uji-sumber-b"));
  assert.equal(again.report.batchId, report.batchId);
  assert.equal((await governance.canonicalCounts(db)).units, before.units + 2);
  // The first version of source A was followed by a second one that updated its objects: it cannot be undone blindly.
  const [first] = await db.query("SELECT id FROM source_batch WHERE source = 'uji-sumber-a' ORDER BY created_at LIMIT 1");
  await rejectsWith(governance.rollbackBatch(first.id, { reason: "Uji: seharusnya ditolak" }), "rollback_blocked");
});

test("reference source: identifiers are reconciled, nothing canonical changes, differences become review tasks", async () => {
  const dir = path.join(TMP, "ref");
  fs.mkdirSync(dir);
  // Extra columns stand for the confidential ones of a real export: they must never be staged.
  fs.writeFileSync(path.join(dir, "spbu.csv"), "id,nomor,nama,rahasia\nSB-1,8811001,SPBU Uji,jangan-dibaca\nSB-9,8811009,Tidak dikenal,jangan-dibaca\n");
  fs.writeFileSync(path.join(dir, "lahan.csv"), "lahan_id,spbu_id,kode,tenant,kontrak_nilai\nB-1,SB-1,R-01,PT Rahasia,123\nB-1,SB-1,R-01,PT Rahasia,123\nB-3,SB-1,R-03,PT Rahasia,456\n");
  const before = await governance.canonicalCounts(db);
  const bundle = governance.readReferenceDirectory(dir, { source: "uji-acuan", versionLabel: "2026-03-01", reconcileAgainst: "uji-sumber-b", isSynthetic: true });
  const { report } = await governance.importBundle(bundle);
  assert.deepEqual(report.reconciliation.station, { referenceRows: 2, referenceUnique: 2, canonical: 1, matched: 1, referenceOnly: 1, sourceOnly: 0, duplicate: 0, quarantined: 0 });
  assert.deepEqual(report.reconciliation.unit, { referenceRows: 3, referenceUnique: 2, canonical: 2, matched: 1, referenceOnly: 1, sourceOnly: 1, duplicate: 1, quarantined: 0 });
  const after = await governance.canonicalCounts(db);
  assert.deepEqual({ ...after, issuesOpen: 0 }, { ...before, issuesOpen: 0 }, "no canonical object is created, changed or removed");
  assert.equal(after.issuesOpen, before.issuesOpen + 1, "the unit only the primary source knows is flagged");
  assert.equal(await n("SELECT count(*) AS n FROM source_row WHERE batch_id = $1 AND outcome = 'pending'", [report.batchId]), 0);
  // Only identifier columns reach staging.
  const raw = JSON.stringify((await db.query("SELECT raw FROM source_row WHERE batch_id = $1", [report.batchId])).map((r) => r.raw));
  assert.ok(!/Rahasia|jangan-dibaca|kontrak|tenant|123|456/.test(raw), "no confidential column is stored");
  assert.equal((await governance.importBundle(bundle)).repeated, true);
});

test("every batch, of every source, ends with no pending row", async () => {
  assert.equal(await n("SELECT count(*) AS n FROM source_row r JOIN source_batch b ON b.id = r.batch_id WHERE b.status = 'processed' AND r.outcome = 'pending'"), 0);
  assert.equal(await n("SELECT count(*) AS n FROM source_batch WHERE status = 'staged'"), 0);
});
