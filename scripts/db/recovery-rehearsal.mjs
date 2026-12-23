// Backup and recovery rehearsal on the local test environment (M6.6, NFR-06).
//
//   node --env-file=.env.local scripts/db/recovery-rehearsal.mjs
//
// What it does, on this machine only:
//   1. reads a fingerprint of brightspace_test (migrations, rows per table, checksums of the critical tables)
//   2. backs up the database (pg_dump, custom format) and the private files (tar), and times both
//   3. commits one more transaction through a real use case: the transaction a daily backup would lose
//   4. restores into a new database, brightspace_restore, and a new files folder, and times both
//   5. verifies the restore against the fingerprint, checks every stored file against its recorded SHA-256,
//      checks that the allocation guard still refuses a double booking, and reads through the application
//   6. reconciles: lists what was committed after the backup and is therefore not in the restore
//   7. removes the restored database, the restored files and the dump
// It never touches a database other than brightspace_test (read, plus the one marker transaction) and
// brightspace_restore (created and dropped here). Writes var/perf/recovery-rehearsal.json.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import pg from "pg";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SOCKET = path.join(ROOT, "var/pg/run");
const PORT = String(process.env.BRIGHTSPACE_PG_PORT ?? 55432);
const source = new URL(process.env.DATABASE_URL_TEST ?? "");
if (source.pathname !== "/brightspace_test" || !["127.0.0.1", "localhost"].includes(source.hostname)) throw new Error("Latihan pemulihan hanya untuk brightspace_test pada mesin ini.");
const target = new URL(source); target.pathname = "/brightspace_restore";
const BACKUP = path.join(ROOT, "var/backup");
const FILES = path.join(ROOT, "var/files-test"), FILES_RESTORED = path.join(ROOT, "var/files-restore");
const dump = path.join(BACKUP, "rehearsal.dump"), archive = path.join(BACKUP, "rehearsal-files.tgz");
const steps = [];
const seconds = (t0) => Math.round((performance.now() - t0) / 100) / 10;
const admin = (tool, args) => {
  const r = spawnSync(tool, ["-h", SOCKET, "-p", PORT, "-U", "postgres", ...args], { encoding: "utf-8" });
  if (r.status !== 0) throw new Error(`${tool} gagal: ${(r.stderr || "").slice(0, 400)}`);
  return r.stdout;
};
const step = (name, result, status = "Lulus") => { steps.push({ name, result, status }); console.log(`  [${status}] ${name}: ${result}`); };

/** What must be identical after a restore. */
async function fingerprint(url) {
  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  try {
    const q = async (sql, params) => (await c.query(sql, params)).rows;
    const tables = (await q("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1")).map((r) => r.table_name);
    const rows = {};
    for (const t of tables) rows[t] = Number((await q(`SELECT count(*) AS n FROM "${t}"`))[0].n);
    const sum = async (sql) => (await q(`SELECT md5(coalesce(string_agg(x, '|' ORDER BY x), '')) AS h FROM (${sql}) s(x)`))[0].h;
    return {
      migrations: (await q("SELECT version, checksum FROM schema_migrations ORDER BY 1")).map((r) => `${r.version}:${r.checksum.slice(0, 12)}`),
      tables: tables.length, totalRows: Object.values(rows).reduce((a, b) => a + b, 0), rows,
      checksums: {
        contract: await sum("SELECT id::text || ':' || status || ':' || annual_rent || ':' || period_from || ':' || period_to || ':' || row_version FROM contract"),
        allocation: await sum("SELECT id::text || ':' || cell_id || ':' || span::text || ':' || active FROM allocation"),
        economic_event: await sum("SELECT id::text || ':' || kind || ':' || amount || ':' || state || ':' || booked_on FROM economic_event"),
        payment_ref: await sum("SELECT id::text || ':' || source || ':' || external_reference || ':' || amount || ':' || active FROM payment_ref"),
        opening: await sum("SELECT id::text || ':' || contract_id || ':' || opened_on FROM opening"),
        audit_event: await sum("SELECT id::text || ':' || action || ':' || outcome FROM audit_event"),
        unit: await sum("SELECT id::text || ':' || row_version FROM unit"),
      },
      constraints: Number((await q("SELECT count(*) AS n FROM pg_constraint c JOIN pg_namespace s ON s.oid = c.connamespace WHERE s.nspname = 'public'"))[0].n),
      triggers: Number((await q("SELECT count(*) AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'public' AND NOT t.tgisinternal"))[0].n),
      indexes: Number((await q("SELECT count(*) AS n FROM pg_indexes WHERE schemaname = 'public'"))[0].n),
      extensions: (await q("SELECT extname FROM pg_extension ORDER BY 1")).map((r) => r.extname),
      lastAuditAt: (await q("SELECT max(recorded_at) AS t FROM audit_event"))[0].t?.toISOString() ?? null,
    };
  } finally { await c.end(); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("Latihan backup dan pemulihan pada lingkungan uji lokal");
fs.mkdirSync(BACKUP, { recursive: true, mode: 0o700 });
const before = await fingerprint(source);
step("Sidik jari sumber", `${before.tables} tabel, ${before.totalRows} baris, ${before.migrations.length} migrasi, ${before.rows.contract} kontrak, ${before.rows.audit_event} baris audit`, "Selesai");

// 2. Backup.
let t0 = performance.now();
admin("pg_dump", ["-Fc", "-d", "brightspace_test", "-f", dump]);
const backupDbSeconds = seconds(t0);
const backupAt = new Date().toISOString();
t0 = performance.now();
const hasFiles = fs.existsSync(FILES);
if (hasFiles) { const r = spawnSync("tar", ["-czf", archive, "-C", FILES, "."]); if (r.status !== 0) throw new Error("tar gagal"); }
const backupFileSeconds = seconds(t0);
step("Backup database (pg_dump -Fc)", `${backupDbSeconds} detik, ${(fs.statSync(dump).size / 2 ** 20).toFixed(1)} MB`, "Selesai");
step("Backup berkas privat (tar)", hasFiles ? `${backupFileSeconds} detik, ${(fs.statSync(archive).size / 1024).toFixed(0)} kB` : "tidak ada folder berkas", "Selesai");

// 3. One transaction after the backup, through a real use case: what the restore cannot contain.
Object.assign(process.env, { DATABASE_URL: source.toString(), NODE_ENV: "test", LOG_LEVEL: "silent", FILE_STORAGE_DIR: FILES });
const { closePool, db } = await import("../../src/shared/db.ts");
const platform = await import("../../src/modules/platform/index.ts");
const monitoring = await import("../../src/modules/monitoring/index.ts");
const password = (email) => fs.readFileSync(path.join(ROOT, "var/akun-sintetis-uji.txt"), "utf-8").split("\n").find((l) => l.startsWith(email + " ")).slice(email.length + 1).trim();
const actorOf = async (email) => platform.resolveSession((await platform.login({ email, password: password(email) })).token);
const officer = await actorOf("officer.uji@brightspace.test");
const [contract] = await db.query("SELECT id, number FROM contract WHERE status = 'active' ORDER BY created_at DESC LIMIT 1");
let marker = null;
if (contract) {
  marker = await monitoring.raiseIssue(officer, contract.id, { kind: "other", severity: "low", title: "Latihan pemulihan: transaksi setelah backup", description: "Dicatat setelah backup diambil. Tidak boleh ada pada hasil pemulihan." });
  step("Transaksi setelah backup", `satu isu komersial pada kontrak ${contract.number}`, "Selesai");
}
const sourceRead = { outlets: (await monitoring.listOutlets(officer)).length, portfolio: await monitoring.portfolioReport(officer) };
const afterMarker = await db.query("SELECT action, object_type, recorded_at FROM audit_event WHERE recorded_at > $1 AND outcome = 'success' AND action NOT IN ('auth.login', 'report.read') ORDER BY recorded_at", [backupAt]);
await closePool();

// 4. Restore.
if (admin("psql", ["-d", "postgres", "-Atc", "SELECT 1 FROM pg_database WHERE datname = 'brightspace_restore'"]).trim()) admin("dropdb", ["brightspace_restore"]);
t0 = performance.now();
admin("createdb", ["-O", source.username, "brightspace_restore"]);
admin("pg_restore", ["-d", "brightspace_restore", "--exit-on-error", dump]);
const restoreDbSeconds = seconds(t0);
t0 = performance.now();
fs.rmSync(FILES_RESTORED, { recursive: true, force: true });
if (hasFiles) { fs.mkdirSync(FILES_RESTORED, { recursive: true, mode: 0o700 }); const r = spawnSync("tar", ["-xzf", archive, "-C", FILES_RESTORED]); if (r.status !== 0) throw new Error("untar gagal"); }
const restoreFileSeconds = seconds(t0);
step("Pemulihan database (createdb + pg_restore)", `${restoreDbSeconds} detik`, "Selesai");
step("Pemulihan berkas privat", hasFiles ? `${restoreFileSeconds} detik` : "tidak ada", "Selesai");

// 5. Verification.
const restored = await fingerprint(target);
const differingTables = Object.keys(before.rows).filter((t) => before.rows[t] !== restored.rows[t]);
step("Migrasi sama", `${restored.migrations.length} migrasi, checksum sama`, same(before.migrations, restored.migrations) ? "Lulus" : "Gagal");
step("Jumlah baris per tabel sama dengan saat backup", differingTables.length ? `berbeda: ${differingTables.join(", ")}` : `${restored.tables} tabel, ${restored.totalRows} baris`, differingTables.length ? "Gagal" : "Lulus");
step("Checksum tabel kritis sama (kontrak, alokasi, peristiwa ekonomi, referensi pembayaran, pembukaan, audit, unit)", Object.keys(before.checksums).filter((k) => before.checksums[k] !== restored.checksums[k]).join(", ") || "sama pada tujuh tabel", same(before.checksums, restored.checksums) ? "Lulus" : "Gagal");
step("Constraint, trigger, indeks dan extension sama", `${restored.constraints} constraint, ${restored.triggers} trigger, ${restored.indexes} indeks, extension ${restored.extensions.join(" ")}`, same([before.constraints, before.triggers, before.indexes, before.extensions], [restored.constraints, restored.triggers, restored.indexes, restored.extensions]) ? "Lulus" : "Gagal");

const c = new pg.Client({ connectionString: target.toString() });
await c.connect();
// Every stored file of the restore is on disk with the checksum the database recorded.
const files = (await c.query("SELECT id::text, sha256 FROM file_object WHERE state = 'ready' AND removed_at IS NULL")).rows;
let missing = 0, corrupt = 0;
for (const f of files) {
  const p = path.join(FILES_RESTORED, f.id.slice(0, 2), f.id);
  if (!fs.existsSync(p)) missing += 1;
  else if (crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex") !== f.sha256) corrupt += 1;
}
step("Berkas privat hasil pemulihan cocok dengan SHA-256 di database", `${files.length} berkas, ${missing} hilang, ${corrupt} berbeda`, files.length === 0 ? "Tidak teruji" : missing + corrupt === 0 ? "Lulus" : "Gagal");
// The guard against a double booking works in the restored database: a copy of an active allocation is refused.
let guard = "tidak ada alokasi aktif untuk diuji";
let guardOk = true;
const [active] = (await c.query("SELECT * FROM allocation WHERE active LIMIT 1")).rows;
if (active) {
  await c.query("BEGIN");
  try {
    const columns = Object.keys(active).filter((k) => k !== "id");
    await c.query(`INSERT INTO allocation (${columns.join(", ")}) SELECT ${columns.join(", ")} FROM allocation WHERE id = $1`, [active.id]);
    guard = "alokasi ganda DITERIMA"; guardOk = false;
  } catch (e) { guard = `alokasi ganda ditolak database (${e.code === "23P01" ? "exclusion constraint" : e.code})`; }
  await c.query("ROLLBACK");
}
step("Penjaga double booking berfungsi pada hasil pemulihan", guard, guardOk ? "Lulus" : "Gagal");
const markerThere = marker ? (await c.query("SELECT count(*)::int AS n FROM commercial_issue WHERE id = $1", [marker.id])).rows[0].n : 0;
await c.end();

// The application reads the restored database: the same figures as the source had (the marker changes no figure).
const probe = spawnSync(process.execPath, ["--input-type=module", "-e", `
  const platform = await import(${JSON.stringify(path.join(ROOT, "src/modules/platform/index.ts"))});
  const monitoring = await import(${JSON.stringify(path.join(ROOT, "src/modules/monitoring/index.ts"))});
  const { closePool } = await import(${JSON.stringify(path.join(ROOT, "src/shared/db.ts"))});
  const actor = await platform.resolveSession((await platform.login({ email: "officer.uji@brightspace.test", password: process.env.PROBE_PASSWORD })).token);
  const p = await monitoring.portfolioReport(actor);
  console.log(JSON.stringify({ outlets: (await monitoring.listOutlets(actor)).length, units: p.units, eligible: p.occupancy.eligible, inForce: p.contracts.inForce, realized: p.economics.realized.pertamina }));
  await closePool();`], { encoding: "utf-8", env: { ...process.env, DATABASE_URL: target.toString(), FILE_STORAGE_DIR: FILES_RESTORED, PROBE_PASSWORD: password("officer.uji@brightspace.test"), NODE_ENV: "test", LOG_LEVEL: "silent" } });
const read = probe.status === 0 ? JSON.parse(probe.stdout.trim().split("\n").at(-1)) : null;
const expected = { outlets: sourceRead.outlets, units: sourceRead.portfolio.units, eligible: sourceRead.portfolio.occupancy.eligible, inForce: sourceRead.portfolio.contracts.inForce, realized: sourceRead.portfolio.economics.realized.pertamina };
step("Aplikasi membaca database hasil pemulihan (login, daftar gerai, laporan portofolio)", read ? JSON.stringify(read) : (probe.stderr || "").slice(0, 300), read && same(read, expected) ? "Lulus" : "Gagal");

// 6. Reconciliation of the last transactions.
step("Rekonsiliasi: transaksi setelah backup tidak ada pada hasil pemulihan", `${afterMarker.length} peristiwa audit setelah backup (${[...new Set(afterMarker.map((a) => a.action))].join(", ") || "tidak ada"}); isu penanda pada hasil pemulihan: ${markerThere}`, marker && markerThere === 0 && afterMarker.length >= 1 ? "Lulus" : marker ? "Gagal" : "Tidak diuji");

// 7. Clean up.
admin("dropdb", ["brightspace_restore"]);
fs.rmSync(FILES_RESTORED, { recursive: true, force: true });
fs.rmSync(dump, { force: true }); fs.rmSync(archive, { force: true });
const result = {
  at: new Date().toISOString(), environment: "PostgreSQL 17 lokal, database brightspace_test, satu mesin",
  volume: { tables: before.tables, rows: before.totalRows, contracts: before.rows.contract, auditEvents: before.rows.audit_event, units: before.rows.unit, files: files.length },
  seconds: { backupDatabase: backupDbSeconds, backupFiles: backupFileSeconds, restoreDatabase: restoreDbSeconds, restoreFiles: restoreFileSeconds, restoreTotal: Math.round((restoreDbSeconds + restoreFileSeconds) * 10) / 10 },
  lostAfterBackup: afterMarker.map((a) => ({ action: a.action, objectType: a.object_type })),
  steps, passed: steps.every((s) => s.status !== "Gagal"),
};
fs.mkdirSync(path.join(ROOT, "var/perf"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "var/perf/recovery-rehearsal.json"), JSON.stringify(result, null, 2));
console.log(result.passed ? "Latihan pemulihan: semua pemeriksaan lulus." : "Latihan pemulihan: ADA PEMERIKSAAN GAGAL.");
process.exit(result.passed ? 0 : 1);
