// Database tasks for local development and tests.
//   node --env-file=.env.local scripts/db/db.mjs migrate [--test]
//   node --env-file=.env.local scripts/db/db.mjs reset   [--test] [--no-snapshot]   (drop everything, migrate, seed, import the snapshot)
//   node --env-file=.env.local scripts/db/db.mjs seed    [--test]
//   node --env-file=.env.local scripts/db/db.mjs status  [--test]
//   node --env-file=.env.local scripts/db/db.mjs configure [--test]   (demo parameters, weights, rubric and the synthetic enrichment; never overwrites)
// Migrations are forward-only SQL files in db/migrations, each applied in one transaction.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIGRATIONS = path.join(ROOT, "db/migrations");

export function databaseUrl(test) {
  const url = test ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
  if (!url) throw new Error(`${test ? "DATABASE_URL_TEST" : "DATABASE_URL"} belum diatur. Jalankan: npm run db:init`);
  return url;
}

/** reset is destructive: only allowed on a local database whose name starts with "brightspace_". */
function assertLocalDisposable(url) {
  const u = new URL(url);
  const local = ["127.0.0.1", "localhost", "::1"].includes(u.hostname);
  const name = u.pathname.replace(/^\//, "");
  if (!local || !/^brightspace_(dev|test)$/.test(name)) throw new Error(`reset ditolak: "${name}" di ${u.hostname} bukan database lokal brightspace_dev atau brightspace_test.`);
}

export async function migrate(client, log = () => {}) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied = new Map((await client.query("SELECT version, checksum FROM schema_migrations")).rows.map((r) => [r.version, r.checksum]));
  const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  let count = 0;
  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS, file), "utf-8");
    const checksum = crypto.createHash("sha256").update(sql).digest("hex");
    const version = file.replace(/\.sql$/, "");
    if (applied.has(version)) {
      if (applied.get(version) !== checksum) throw new Error(`Migrasi ${version} sudah diterapkan tetapi isinya berubah. Buat migrasi baru, jangan mengubah yang lama.`);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)", [version, checksum]);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw new Error(`Migrasi ${version} gagal: ${e.message}`);
    }
    log(`diterapkan: ${version}`);
    count += 1;
  }
  return count;
}

export async function dropAll(client) {
  await client.query("DROP SCHEMA public CASCADE");
  await client.query("CREATE SCHEMA public");
}

/**
 * Empties the database and builds it again: migrations, synthetic seed, then the page snapshot through
 * the import pipeline (when data/ holds one). Used by `reset` and by the test runners.
 */
export async function rebuild(client, url, { test = false, snapshot = true } = {}) {
  assertLocalDisposable(url);
  await dropAll(client);
  const migrations = await migrate(client);
  const { seed } = await import("./seed.mjs");
  const seeded = await seed(client, { test });
  let imported = "potret tidak diimpor";
  if (snapshot && fs.existsSync(path.join(ROOT, "data/spbu.json"))) {
    const { importSnapshot } = await import("./import.mjs");
    const { report } = await importSnapshot(url);
    imported = `potret ${report.versionLabel}: ${report.canonical.after.stations} SPBU, ${report.canonical.after.units} unit, ${report.canonical.after.issuesOpen} isu terbuka`;
  }
  const configured = await configure(url);
  return { migrations, seeded, imported, configured };
}

/**
 * Demo configuration of the analysis (M3): parameters, category weights, the partner rubric and the
 * synthetic enrichment of the synthetic stations. Labelled 'demo' or synthetic; an existing version
 * is never overwritten, so this is safe to run after every migration.
 */
export async function configure(url) {
  process.env.DATABASE_URL = url;
  const { ensureDemoConfiguration } = await import("../../src/modules/strategy/index.ts");
  const { closePool } = await import("../../src/shared/db.ts");
  try {
    const r = await ensureDemoConfiguration();
    return `parameter ${r.parameters}, bobot ${r.weightSets}, rubrik ${r.rubrics}, enrichment simulasi ${r.fixtureVersion ? "ada" : "tidak ada"}`;
  } finally {
    await closePool();
  }
}

async function main() {
  const [task, ...flags] = process.argv.slice(2);
  const test = flags.includes("--test");
  const url = databaseUrl(test);
  const { openClient } = await import("../../src/shared/db-connection.ts");
  const client = await openClient(url);
  const name = new URL(url).pathname.slice(1);
  try {
    if (task === "migrate") {
      const n = await migrate(client, console.log);
      console.log(`${name}: ${n} migrasi baru.`);
      console.log(`${name}: konfigurasi demo: ${await configure(url)}`);
    } else if (task === "reset") {
      const r = await rebuild(client, url, { test, snapshot: !flags.includes("--no-snapshot") });
      console.log(`${name}: dikosongkan, ${r.migrations} migrasi, seed: ${r.seeded}; ${r.imported}; konfigurasi demo: ${r.configured}`);
    } else if (task === "seed") {
      const { seed } = await import("./seed.mjs");
      console.log(`${name}: seed: ${await seed(client, { test })}`);
    } else if (task === "configure") {
      console.log(`${name}: konfigurasi demo: ${await configure(url)}`);
    } else if (task === "status") {
      const rows = (await client.query("SELECT version, applied_at FROM schema_migrations ORDER BY version").catch(() => ({ rows: [] }))).rows;
      const postgis = (await client.query("SELECT default_version, installed_version FROM pg_available_extensions WHERE name = 'postgis'")).rows[0];
      const where = (await client.query("SELECT current_schema() AS schema, inet_server_addr() IS NULL OR host(inet_server_addr()) IN ('127.0.0.1', '::1') AS local")).rows[0];
      console.log(`${name}: skema ${where.schema}, server ${where.local ? "lokal" : "jauh (" + new URL(url).hostname + ")"}.`);
      const versions = (await client.query("SELECT scope, label FROM enrichment_version WHERE status = 'active' ORDER BY scope").catch(() => ({ rows: [] }))).rows;
      console.log(versions.length ? `Enrichment aktif: ${versions.map((v) => `${v.scope} = ${v.label}`).join("; ")}.` : "Belum ada versi enrichment aktif (lihat scripts/geo/enrich.mjs).");
      console.log(`${name}: ${rows.length} migrasi diterapkan${rows.length ? " (terakhir " + rows.at(-1).version + ")" : ""}.`);
      console.log(postgis?.installed_version ? `PostGIS aktif di database ini (${postgis.installed_version}).`
        : postgis ? `PostGIS tersedia di server (${postgis.default_version}) tetapi belum diaktifkan di database ini.`
        : "PostGIS belum terpasang di server ini. M3 berjalan dengan mesin spasial sementara (GiST point/box + geodesi di aplikasi), lihat docs/brightmatch/GEOSPATIAL_METHODOLOGY.md.");
    } else {
      console.error("Pemakaian: db.mjs migrate|reset|seed|configure|status [--test]");
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
