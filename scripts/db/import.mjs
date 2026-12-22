// Import pipeline from the command line. Works on the development database, or on the test database with --test.
//   node --env-file=.env.local scripts/db/import.mjs snapshot  [--dir data] [--test]
//   node --env-file=.env.local scripts/db/import.mjs reference --dir <folder with spbu.csv and lahan.csv> [--source bright-match-export] [--version 2026-12-21]
//   node --env-file=.env.local scripts/db/import.mjs status
//   node --env-file=.env.local scripts/db/import.mjs rollback <batch id> --reason "<why>"
// Running the same source version twice changes nothing. Nothing is ever sent anywhere.
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const governance = () => import("../../src/modules/governance/index.ts");
const database = () => import("../../src/shared/db.ts");

/** One line per fact, for people. */
export function summarize(report, repeated) {
  const lines = [`${report.source} ${report.versionLabel} (${report.role})${repeated ? ": sudah pernah diimpor, tidak ada yang berubah" : ""}`];
  for (const [type, r] of Object.entries(report.rows)) {
    const parts = Object.entries(r).filter(([k]) => k !== "total").map(([k, v]) => `${k} ${v}`).join(", ");
    lines.push(`  baris ${type}: ${r.total} (${parts})`);
  }
  const { before, after } = report.canonical;
  lines.push(`  kanonik: SPBU ${before.stations} → ${after.stations}, unit ${before.units} → ${after.units}, tarif berlaku ${before.tariffs} → ${after.tariffs}, isu terbuka ${before.issuesOpen} → ${after.issuesOpen}`);
  if (report.aggregates) lines.push(`  agregat sumber = kanonik: ${Object.entries(report.aggregates.equal).map(([k, v]) => `${k} ${v ? "sama" : "BEDA"}`).join(", ")}`);
  if (report.reconciliation) {
    const { station, unit } = report.reconciliation;
    lines.push(`  rekonsiliasi SPBU: cocok ${station.matched}, hanya di sumber utama ${station.sourceOnly}, hanya di acuan ${station.referenceOnly}`);
    lines.push(`  rekonsiliasi unit: cocok ${unit.matched}, hanya di sumber utama ${unit.sourceOnly}, hanya di acuan ${unit.referenceOnly}, kode berbeda ${report.reconciliation.codeDiffers}`);
  }
  const issues = Object.entries(report.issuesOpened);
  if (issues.length) lines.push(`  isu baru: ${issues.map(([k, v]) => `${k} ${v}`).join(", ")}`);
  return lines.join("\n");
}

/** Imports the page snapshot in `dir` into the database at `url`. Returns the report. */
export async function importSnapshot(url, { dir = path.join(ROOT, "data"), options = {} } = {}) {
  process.env.DATABASE_URL = url;
  const g = await governance();
  return g.importBundle(g.readSnapshotDirectory(dir, options));
}

export async function importReference(url, { dir, source = "bright-match-export", version = "2026-12-21", against = "brightspace-snapshot" }) {
  process.env.DATABASE_URL = url;
  const g = await governance();
  return g.importBundle(g.readReferenceDirectory(dir, { source, versionLabel: version, reconcileAgainst: against }));
}

async function main() {
  const [task, ...rest] = process.argv.slice(2);
  const flag = (name) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
  const test = rest.includes("--test");
  const url = test ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL belum diatur. Jalankan: npm run db:init");
  process.env.DATABASE_URL = url;
  const { db, closePool } = await database();
  try {
    if (task === "snapshot") {
      const { report, repeated } = await importSnapshot(url, { dir: path.resolve(flag("dir") ?? path.join(ROOT, "data")) });
      console.log(summarize(report, repeated));
    } else if (task === "reference") {
      if (!flag("dir")) throw new Error("Sebutkan folder acuan: --dir <folder berisi spbu.csv dan lahan.csv>");
      const { report, repeated } = await importReference(url, { dir: path.resolve(flag("dir")), source: flag("source"), version: flag("version") });
      console.log(summarize(report, repeated));
    } else if (task === "status") {
      const rows = await db.query("SELECT id, source, version_label, role, status, processed_at, (SELECT count(*) FROM source_row r WHERE r.batch_id = b.id) AS rows FROM source_batch b ORDER BY created_at");
      if (rows.length === 0) console.log("Belum ada batch sumber.");
      for (const r of rows) console.log(`${r.id}  ${r.source} ${r.version_label}  ${r.role}  ${r.status}  ${r.rows} baris`);
    } else if (task === "rollback") {
      const g = await governance();
      const result = await g.rollbackBatch(rest[0], { reason: flag("reason") ?? "" });
      console.log(`Batch ${result.batchId} dibatalkan: ${result.removed.stations} SPBU, ${result.removed.units} unit, ${result.removed.issues} isu dihapus. Baris mentah tetap tersimpan.`);
    } else {
      console.error("Pemakaian: import.mjs snapshot|reference|status|rollback [--test]");
      process.exitCode = 2;
    }
  } finally {
    await closePool();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.detail ?? e.message, e.code ?? ""); process.exit(1); });
