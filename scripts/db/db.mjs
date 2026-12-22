// Database tasks for local development and tests.
//   node --env-file=.env.local scripts/db/db.mjs migrate [--test]
//   node --env-file=.env.local scripts/db/db.mjs reset   [--test] [--no-snapshot]   (drop everything, migrate, seed, import the snapshot)
//   node --env-file=.env.local scripts/db/db.mjs seed    [--test]
//   node --env-file=.env.local scripts/db/db.mjs status  [--test]
// Migrations are forward-only SQL files in db/migrations, each applied in one transaction.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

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
    const { closePool } = await import("../../src/shared/db.ts");
    await closePool();
  }
  return { migrations, seeded, imported };
}

async function main() {
  const [task, ...flags] = process.argv.slice(2);
  const test = flags.includes("--test");
  const url = databaseUrl(test);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const name = new URL(url).pathname.slice(1);
  try {
    if (task === "migrate") {
      const n = await migrate(client, console.log);
      console.log(`${name}: ${n} migrasi baru.`);
    } else if (task === "reset") {
      const r = await rebuild(client, url, { test, snapshot: !flags.includes("--no-snapshot") });
      console.log(`${name}: dikosongkan, ${r.migrations} migrasi, seed: ${r.seeded}; ${r.imported}`);
    } else if (task === "seed") {
      const { seed } = await import("./seed.mjs");
      console.log(`${name}: seed: ${await seed(client, { test })}`);
    } else if (task === "status") {
      const rows = (await client.query("SELECT version, applied_at FROM schema_migrations ORDER BY version").catch(() => ({ rows: [] }))).rows;
      const postgis = (await client.query("SELECT default_version FROM pg_available_extensions WHERE name = 'postgis'")).rows[0];
      console.log(`${name}: ${rows.length} migrasi diterapkan${rows.length ? " (terakhir " + rows.at(-1).version + ")" : ""}.`);
      console.log(postgis ? `PostGIS tersedia (${postgis.default_version}).` : "PostGIS belum terpasang di server ini. Dibutuhkan mulai M3 (lihat db/README.md).");
    } else {
      console.error("Pemakaian: db.mjs migrate|reset|seed|status [--test]");
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1); });
