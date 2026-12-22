// Moves the development database from the local cluster to a remote PostgreSQL (Supabase) — DEC-391.
//   node --env-file=.env.local scripts/db/cloud.mjs check     read-only report of the target
//   node --env-file=.env.local scripts/db/cloud.mjs prepare   create the schema and the extensions (citext, btree_gist, postgis)
//   node --env-file=.env.local scripts/db/cloud.mjs copy      migrate the target, then load every table in ONE transaction
//   node --env-file=.env.local scripts/db/cloud.mjs verify    compare structure, row counts and content fingerprints
//   node --env-file=.env.local scripts/db/cloud.mjs switch    make the target the application's DATABASE_URL (local one kept as DATABASE_URL_LOCAL)
//   node --env-file=.env.local scripts/db/cloud.mjs switch --back   use the local database again
//
// Target: DATABASE_URL_CLOUD or SUPABASE_DB_URL (before the switch), DATABASE_URL (after it).
// Source: DATABASE_URL_LOCAL when present, otherwise DATABASE_URL. The source is only ever read.
//
// Rules this tool keeps:
// - no secret is printed: only host, database and schema names;
// - the remote side is reached over verified TLS (see src/shared/db-connection.ts);
// - the tables live in a schema of their own ("brightspace" by default), which Supabase's Data API
//   does not expose and to which the roles anon and authenticated have no access;
// - nothing that already holds data is overwritten: copy refuses a schema it did not create itself;
// - the load is atomic: any error rolls everything back and leaves the target as it was.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./db.mjs";
import { connectionPlan, openClient, searchPathSql } from "../../src/shared/db-connection.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.local");
const CA_FILE = path.join(ROOT, "var/supabase-ca.crt");
const DEFAULT_SCHEMA = "brightspace";
const EXTENSIONS = ["citext", "btree_gist", "postgis"];
const REQUIRED_EXTENSIONS = ["citext", "btree_gist"];
const AWAITING = "brightspace-v2 • awaiting copy";
const COPIED = "brightspace-v2 • copied from the local development database";
const ident = (s) => `"${String(s).replaceAll('"', '""')}"`;
const log = (s) => console.log(s);

function fail(message) {
  const e = new Error(message);
  e.expected = true;
  return e;
}

/** The target URL with TLS settings filled in. Never printed. */
function targetUrl() {
  const local = process.env.DATABASE_URL_LOCAL;
  // Before the switch the target is DATABASE_URL_CLOUD, or SUPABASE_DB_URL (the name Supabase's own guides use).
  const raw = local ? process.env.DATABASE_URL : (process.env.DATABASE_URL_CLOUD ?? process.env.SUPABASE_DB_URL);
  if (!raw) throw fail("Koneksi cloud belum ada di .env.local. Tambahkan satu baris: DATABASE_URL_CLOUD=<connection string Supabase, session pooler atau direct, port 5432> (SUPABASE_DB_URL juga dibaca).");
  let u;
  try { u = new URL(raw); } catch { throw fail("DATABASE_URL_CLOUD bukan URL yang sah. Karakter khusus pada password harus di-percent-encode."); }
  const plan = connectionPlan(raw.replace(/([?&])sslmode=(require|verify-ca)\b/, "$1sslmode=verify-full"));
  if (plan.remote && !u.searchParams.has("sslrootcert") && u.searchParams.get("sslmode") !== "no-verify") {
    if (!fs.existsSync(CA_FILE)) {
      throw fail("Sertifikat CA Supabase belum ada. Unduh dari dashboard (Project Settings → Database → SSL Configuration → Download certificate) dan simpan sebagai var/supabase-ca.crt.");
    }
    u.searchParams.set("sslmode", "verify-full");
    u.searchParams.set("sslrootcert", CA_FILE);
  }
  return u.toString();
}

function sourceUrl() {
  const url = process.env.DATABASE_URL_LOCAL ?? process.env.DATABASE_URL;
  if (!url) throw fail("DATABASE_URL belum diatur.");
  if (connectionPlan(url).remote) throw fail("Sumber harus database lokal. Setelah berpindah, sumber dibaca dari DATABASE_URL_LOCAL.");
  return url;
}

async function extensionSchemas(client) {
  const rows = (await client.query(
    `SELECT e.extname AS name, n.nspname AS schema, e.extversion AS version
       FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = ANY($1)`, [EXTENSIONS])).rows;
  return new Map(rows.map((r) => [r.name, r]));
}

/** Opens the target and puts the search path on the session: the schema of the tables, then the schemas of the extensions. */
async function openTarget() {
  const url = targetUrl();
  const plan = connectionPlan(url);
  const bare = new URL(url);
  bare.searchParams.delete("search_path");
  const client = await openClient(bare.toString());
  const schema = plan.searchPath?.[0] ?? DEFAULT_SCHEMA;
  const installed = await extensionSchemas(client);
  const searchPath = plan.searchPath ?? [...new Set([schema, ...[...installed.values()].map((e) => e.schema)])];
  await client.query(searchPathSql(searchPath));
  return { client, url, plan, schema, searchPath, installed };
}

async function tablesOf(client, schema) {
  return (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename", [schema])).rows.map((r) => r.tablename);
}

async function schemaComment(client, schema) {
  return (await client.query("SELECT obj_description(oid, 'pg_namespace') AS c FROM pg_namespace WHERE nspname = $1", [schema])).rows[0]?.c ?? null;
}

async function sourceSchema(client) {
  return (await client.query("SELECT current_schema() AS s")).rows[0].s;
}

/** Roles other than the owner that can use the schema. Empty means the Data API cannot reach it. */
async function exposure(client, schema) {
  return (await client.query(
    `SELECT r.rolname FROM pg_roles r
      WHERE r.rolname IN ('anon', 'authenticated')
        AND has_schema_privilege(r.rolname, $1, 'USAGE')
     UNION ALL
     SELECT 'PUBLIC' WHERE EXISTS (
       SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = $1 AND a.grantee = 0 AND a.privilege_type = 'USAGE')`, [schema])).rows.map((r) => r.rolname);
}

// ── check ────────────────────────────────────────────────────────────────────────────────────────

async function check() {
  const t = await openTarget();
  const c = t.client;
  try {
    const one = async (sql, params) => (await c.query(sql, params)).rows[0];
    const info = await one("SELECT current_database() AS db, current_user AS usr, current_setting('server_version') AS version, pg_size_pretty(pg_database_size(current_database())) AS size");
    const ssl = await one("SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
    log(`Target: ${t.plan.host} • database ${info.db} • PostgreSQL ${info.version} • ukuran ${info.size}`);
    log(`Koneksi: ${t.plan.remote ? (t.plan.tls === "verified" ? "TLS, server diverifikasi" : "TLS TANPA verifikasi server (sslmode=no-verify)") : "lokal"}${ssl?.ssl ? ` (${ssl.version})` : ""}`);
    const times = [];
    for (let i = 0; i < 15; i += 1) { const s = performance.now(); await c.query("SELECT 1"); times.push(performance.now() - s); }
    times.sort((a, b) => a - b);
    log(`Latensi satu kueri: median ${times[7].toFixed(1)} ms, terendah ${times[0].toFixed(1)} ms, tertinggi ${times[14].toFixed(1)} ms`);
    const available = (await c.query("SELECT name, default_version FROM pg_available_extensions WHERE name = ANY($1)", [EXTENSIONS])).rows;
    for (const name of EXTENSIONS) {
      const inst = t.installed.get(name);
      const avail = available.find((a) => a.name === name);
      log(`Ekstensi ${name}: ${inst ? `aktif ${inst.version} di skema ${inst.schema}` : avail ? `tersedia ${avail.default_version}, belum diaktifkan` : "TIDAK tersedia di server ini"}`);
    }
    const exists = (await one("SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $1) AS e", [t.schema])).e;
    const tables = exists ? await tablesOf(c, t.schema) : [];
    const migrations = tables.includes("schema_migrations") ? (await c.query(`SELECT count(*)::int AS n FROM ${ident(t.schema)}.schema_migrations`)).rows[0].n : 0;
    log(`Skema ${t.schema}: ${exists ? `ada, ${tables.length} tabel, ${migrations} migrasi${(await schemaComment(c, t.schema)) ? `, tanda: ${await schemaComment(c, t.schema)}` : ""}` : "belum ada (jalankan prepare)"}`);
    log(`Search path yang dipakai: ${t.searchPath.join(", ")}`);
    const others = (await c.query(
      `SELECT schemaname, count(*)::int AS n FROM pg_tables
        WHERE schemaname NOT IN ('pg_catalog', 'information_schema', $1) AND schemaname !~ '^(pg_|auth$|storage$|realtime$|vault$|graphql|supabase_|extensions$|net$|cron$|pgsodium|pgbouncer$|_)'
        GROUP BY 1 ORDER BY 1`, [t.schema])).rows;
    log(others.length ? `Skema lain yang berisi tabel (tidak disentuh): ${others.map((o) => `${o.schemaname} ${o.n}`).join(", ")}` : "Tidak ada skema lain yang berisi tabel pengguna.");
    if (exists) {
      const exposed = await exposure(c, t.schema);
      log(exposed.length ? `PERHATIAN: skema ${t.schema} dapat dipakai oleh ${exposed.join(", ")}.` : `Skema ${t.schema} tidak dapat dipakai oleh anon, authenticated maupun PUBLIC.`);
    }
    let replica = "diizinkan";
    try { await c.query("BEGIN"); await c.query("SET LOCAL session_replication_role = replica"); } catch (e) { replica = `DITOLAK (${e.message})`; } finally { await c.query("ROLLBACK").catch(() => {}); }
    log(`Memuat tanpa trigger (session_replication_role = replica): ${replica}`);
  } finally {
    await c.end();
  }
}

// ── prepare ──────────────────────────────────────────────────────────────────────────────────────

async function prepare() {
  const t = await openTarget();
  const c = t.client;
  try {
    await c.query(`CREATE SCHEMA IF NOT EXISTS ${ident(t.schema)}`);
    const hasExtensionsSchema = (await c.query("SELECT 1 FROM pg_namespace WHERE nspname = 'extensions'")).rowCount > 0;
    const home = hasExtensionsSchema ? "extensions" : t.schema;
    const available = new Set((await c.query("SELECT name FROM pg_available_extensions WHERE name = ANY($1)", [EXTENSIONS])).rows.map((r) => r.name));
    for (const name of EXTENSIONS) {
      if (t.installed.has(name)) { log(`${name}: sudah aktif di skema ${t.installed.get(name).schema}`); continue; }
      if (!available.has(name)) {
        if (REQUIRED_EXTENSIONS.includes(name)) throw fail(`Ekstensi ${name} tidak tersedia di server target.`);
        log(`${name}: tidak tersedia di server ini, dilewati`);
        continue;
      }
      await c.query(`CREATE EXTENSION IF NOT EXISTS ${ident(name)} WITH SCHEMA ${ident(home)}`);
      log(`${name}: diaktifkan di skema ${home}`);
    }
    // A new schema grants nothing to anyone but its owner. Make that explicit for the roles of the Data API.
    for (const role of ["anon", "authenticated"]) {
      if ((await c.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rowCount) await c.query(`REVOKE ALL ON SCHEMA ${ident(t.schema)} FROM ${ident(role)}`);
    }
    await c.query(`REVOKE ALL ON SCHEMA ${ident(t.schema)} FROM PUBLIC`);
    const exposed = await exposure(c, t.schema);
    if (exposed.length) throw fail(`Skema ${t.schema} masih dapat dipakai oleh ${exposed.join(", ")}.`);
    log(`Skema ${t.schema} siap dan tertutup bagi anon, authenticated dan PUBLIC.`);
  } finally {
    await c.end();
  }
}

// ── copy ─────────────────────────────────────────────────────────────────────────────────────────

/** libpq environment for psql. Values go through the environment of the child process, never the command line. */
function libpqEnv(url) {
  const u = new URL(connectionPlan(url).connectionString);
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C",
    PGHOST: u.hostname.replace(/^\[|\]$/g, ""), PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)), PGCONNECT_TIMEOUT: "20",
    PGAPPNAME: "brightspace-v2 cloud copy", PGTZ: "UTC", PGDATESTYLE: "ISO", PGCLIENTENCODING: "UTF8",
  };
  const mode = u.searchParams.get("sslmode");
  if (mode) env.PGSSLMODE = mode === "no-verify" ? "require" : mode;
  if (u.searchParams.get("sslrootcert")) env.PGSSLROOTCERT = u.searchParams.get("sslrootcert");
  return env;
}

async function copyColumns(client, schema, table) {
  return (await client.query(
    `SELECT a.attname FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' ORDER BY a.attnum`, [schema, table])).rows.map((r) => r.attname);
}

async function migrationRows(client, schema) {
  return (await client.query(`SELECT version, checksum FROM ${ident(schema)}.schema_migrations ORDER BY version`)).rows.map((r) => `${r.version}:${r.checksum}`).join("\n");
}

async function copy() {
  const src = await openClient(sourceUrl());
  const t = await openTarget();
  const dst = t.client;
  try {
    const from = await sourceSchema(src);
    const same = await Promise.all([src, dst].map(async (c) => (await c.query("SELECT system_identifier::text AS id, current_database() AS db FROM pg_control_system()").catch(() => ({ rows: [{ id: "?", db: "?" }] }))).rows[0]));
    if (same[0].id !== "?" && same[0].id === same[1].id && same[0].db === same[1].db && from === t.schema) throw fail("Sumber dan target adalah skema yang sama.");
    if ((await dst.query("SELECT 1 FROM pg_namespace WHERE nspname = $1", [t.schema])).rowCount === 0) throw fail(`Skema ${t.schema} belum ada di target. Jalankan: cloud.mjs prepare`);
    for (const name of REQUIRED_EXTENSIONS) if (!t.installed.has(name)) throw fail(`Ekstensi ${name} belum aktif di target. Jalankan: cloud.mjs prepare`);

    // Only a schema this tool created itself is ever filled: empty, or migrated by an earlier attempt that did not finish.
    const existing = await tablesOf(dst, t.schema);
    const mark = await schemaComment(dst, t.schema);
    if (existing.length && mark !== AWAITING) {
      throw fail(mark === COPIED
        ? `Skema ${t.schema} di target sudah pernah diisi oleh alat ini. Jalankan verify. Tidak ada yang ditimpa.`
        : `Skema ${t.schema} di target sudah berisi ${existing.length} tabel yang bukan buatan alat ini. Tidak ada yang ditimpa.`);
    }
    await dst.query(`COMMENT ON SCHEMA ${ident(t.schema)} IS '${AWAITING}'`);
    const applied = await migrate(dst, (m) => log(`target ${m}`));
    log(`Target: ${applied} migrasi baru diterapkan di skema ${t.schema}.`);
    if ((await migrationRows(src, from)) !== (await migrationRows(dst, t.schema))) throw fail("Daftar migrasi sumber dan target berbeda. Jalankan db:migrate pada sumber lebih dulu.");

    const tables = (await tablesOf(src, from)).filter((n) => n !== "schema_migrations");
    const targetTables = (await tablesOf(dst, t.schema)).filter((n) => n !== "schema_migrations");
    if (tables.join() !== targetTables.join()) throw fail("Daftar tabel sumber dan target berbeda.");
    const sequences = (await src.query("SELECT sequencename AS name, last_value::text AS last FROM pg_sequences WHERE schemaname = $1 ORDER BY 1", [from])).rows;
    const sizes = new Map((await src.query("SELECT c.relname AS name, pg_total_relation_size(c.oid)::float8 AS bytes, c.reltuples::float8 AS rows FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind = 'r'", [from])).rows.map((r) => [r.name, r]));

    const psql = spawn("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"], { env: libpqEnv(t.url), stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    psql.stderr.on("data", (d) => { stderr += d; });
    const finished = new Promise((resolve) => psql.on("close", resolve));
    psql.stdin.on("error", () => { /* reported through the exit code */ });
    const write = (text) => new Promise((resolve) => { if (psql.stdin.write(text)) resolve(); else psql.stdin.once("drain", resolve); });

    const started = performance.now();
    await write(`BEGIN;\nSET LOCAL statement_timeout = 0;\nSET LOCAL idle_in_transaction_session_timeout = 0;\n${searchPathSql(t.searchPath).replace("SET ", "SET LOCAL ")};\nSET LOCAL session_replication_role = replica;\n`);
    // Rows that the migrations themselves inserted are replaced by the rows of the source, in this same transaction.
    await write(`TRUNCATE ${tables.map((n) => `${ident(t.schema)}.${ident(n)}`).join(", ")};\n`);
    let bytes = 0;
    for (const table of tables) {
      const columns = (await copyColumns(src, from, table)).map(ident).join(", ");
      const size = sizes.get(table);
      const big = (size?.bytes ?? 0) > 8 * 1024 * 1024;
      const s = performance.now();
      await write(`COPY ${ident(t.schema)}.${ident(table)} (${columns}) FROM STDIN;\n`);
      const out = spawn("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `COPY ${ident(from)}.${ident(table)} (${columns}) TO STDOUT`], { env: libpqEnv(sourceUrl()), stdio: ["ignore", "pipe", "pipe"] });
      let outErr = "";
      let tableBytes = 0;
      out.stderr.on("data", (d) => { outErr += d; });
      out.stdout.on("data", (d) => { tableBytes += d.length; });
      out.stdout.pipe(psql.stdin, { end: false });
      const code = await new Promise((resolve) => out.on("close", resolve));
      if (code !== 0 || psql.exitCode !== null) {
        psql.kill();
        await finished;
        throw fail(`Penyalinan berhenti pada tabel ${table}. Tidak ada yang tersimpan di target (transaksi dibatalkan). ${(outErr || stderr).trim().split("\n")[0] ?? ""}`);
      }
      await write("\\.\n");
      bytes += tableBytes;
      if (big) log(`  ${table}: ${(tableBytes / 1048576).toFixed(1)} MB dikirim dalam ${((performance.now() - s) / 1000).toFixed(1)} dtk`);
    }
    for (const seq of sequences) await write(`SELECT pg_catalog.setval('${ident(t.schema)}.${ident(seq.name)}', ${seq.last ?? 1}, ${seq.last !== null});\n`);
    await write(`COMMENT ON SCHEMA ${ident(t.schema)} IS '${COPIED}';\nCOMMIT;\n`);
    psql.stdin.end();
    const code = await finished;
    if (code !== 0) throw fail(`Target menolak muatan. Tidak ada yang tersimpan (transaksi dibatalkan). ${stderr.trim().split("\n")[0] ?? ""}`);
    log(`${tables.length} tabel, ${(bytes / 1048576).toFixed(1)} MB teks, dimuat dalam satu transaksi (${((performance.now() - started) / 1000).toFixed(1)} dtk).`);

    for (const table of tables) await dst.query(`ANALYZE ${ident(t.schema)}.${ident(table)}`);
    log("Statistik tabel diperbarui (ANALYZE). Lanjutkan dengan: cloud.mjs verify");
  } finally {
    await src.end();
    await dst.end();
  }
}

// ── verify ───────────────────────────────────────────────────────────────────────────────────────

const STRUCTURE = `
  SELECT
    (SELECT count(*) FROM pg_tables WHERE schemaname = $1)::int AS tables,
    (SELECT count(*) FROM information_schema.columns WHERE table_schema = $1)::int AS columns,
    (SELECT count(*) FROM pg_indexes WHERE schemaname = $1)::int AS indexes,
    (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = $1)::int AS constraints,
    (SELECT count(*) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND NOT g.tgisinternal)::int AS triggers,
    (SELECT count(*) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND NOT g.tgisinternal AND g.tgenabled <> 'O')::int AS triggers_off,
    (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = $1 AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e'))::int AS functions`;

async function verify() {
  const src = await openClient(sourceUrl());
  const t = await openTarget();
  const dst = t.client;
  let bad = 0;
  try {
    const from = await sourceSchema(src);
    for (const c of [src, dst]) await c.query("SET TIME ZONE 'UTC'; SET datestyle = ISO; SET intervalstyle = postgres; SET extra_float_digits = 1; SET bytea_output = hex");
    const [a, b] = await Promise.all([src.query(STRUCTURE, [from]), dst.query(STRUCTURE, [t.schema])]);
    const sa = a.rows[0];
    const sb = b.rows[0];
    for (const key of Object.keys(sa)) {
      const ok = sa[key] === sb[key];
      if (!ok) bad += 1;
      log(`${ok ? "sama " : "BEDA "} ${key}: sumber ${sa[key]}, target ${sb[key]}`);
    }
    if (sb.triggers_off !== 0) { bad += 1; log("BEDA  ada trigger yang tidak aktif di target"); }
    const migrationsEqual = (await migrationRows(src, from)) === (await migrationRows(dst, t.schema));
    if (!migrationsEqual) bad += 1;
    log(`${migrationsEqual ? "sama " : "BEDA "} daftar migrasi dan sidiknya`);

    const tables = (await tablesOf(src, from)).filter((n) => n !== "schema_migrations");
    const fingerprint = (schema, table) => `SELECT count(*)::text AS n, coalesce(sum(hashtextextended(t::text, 0)), 0)::text AS h FROM ${ident(schema)}.${ident(table)} t`;
    let rows = 0;
    let equal = 0;
    for (const table of tables) {
      const [x, y] = await Promise.all([src.query(fingerprint(from, table)), dst.query(fingerprint(t.schema, table))]);
      const ok = x.rows[0].n === y.rows[0].n && x.rows[0].h === y.rows[0].h;
      rows += Number(x.rows[0].n);
      if (ok) equal += 1;
      else { bad += 1; log(`BEDA  ${table}: sumber ${x.rows[0].n} baris, target ${y.rows[0].n} baris${x.rows[0].n === y.rows[0].n ? ", isi berbeda" : ""}`); }
    }
    log(`${equal} dari ${tables.length} tabel sama persis (jumlah baris dan sidik isi), ${rows.toLocaleString("id-ID")} baris diperiksa.`);
    const seqA = (await src.query("SELECT sequencename AS name, last_value::text AS last FROM pg_sequences WHERE schemaname = $1 ORDER BY 1", [from])).rows;
    const seqB = (await dst.query("SELECT sequencename AS name, last_value::text AS last FROM pg_sequences WHERE schemaname = $1 ORDER BY 1", [t.schema])).rows;
    const seqOk = JSON.stringify(seqA) === JSON.stringify(seqB);
    if (!seqOk) bad += 1;
    log(`${seqOk ? "sama " : "BEDA "} ${seqA.length} sequence`);
    const exposed = await exposure(dst, t.schema);
    if (exposed.length) { bad += 1; log(`BEDA  skema ${t.schema} dapat dipakai oleh ${exposed.join(", ")}`); }
    else log(`Skema ${t.schema} tertutup bagi anon, authenticated dan PUBLIC.`);
    const mark = await schemaComment(dst, t.schema);
    if (mark !== COPIED) { bad += 1; log(`BEDA  tanda skema: ${mark ?? "tidak ada"}`); }
    log(bad ? `HASIL: ${bad} perbedaan. Jangan berpindah.` : "HASIL: target identik dengan sumber.");
  } finally {
    await src.end();
    await dst.end();
  }
  if (bad) process.exitCode = 1;
}

// ── switch ───────────────────────────────────────────────────────────────────────────────────────

/** Rewrites the DATABASE_URL lines of .env.local in place; every other line is kept as it is. */
function rewriteEnv(values) {
  const lines = fs.readFileSync(ENV_FILE, "utf-8").split("\n");
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    const key = line.match(/^([A-Z_]+)=/)?.[1];
    if (key && key in values) {
      if (values[key] !== null && !seen.has(key)) out.push(`${key}=${values[key]}`);
      seen.add(key);
    } else out.push(line);
  }
  for (const [key, value] of Object.entries(values)) if (value !== null && !seen.has(key)) out.splice(out.length - (out.at(-1) === "" ? 1 : 0), 0, `${key}=${value}`);
  const tmp = `${ENV_FILE}.tmp`;
  fs.writeFileSync(tmp, out.join("\n"), { mode: 0o600 });
  fs.renameSync(tmp, ENV_FILE);
}

async function switchTo(back) {
  if (back) {
    const local = process.env.DATABASE_URL_LOCAL;
    if (!local) throw fail("DATABASE_URL_LOCAL tidak ada: aplikasi sudah memakai database lokal.");
    rewriteEnv({ DATABASE_URL: local, DATABASE_URL_CLOUD: process.env.DATABASE_URL, DATABASE_URL_LOCAL: null });
    log("Aplikasi kembali memakai database lokal. Koneksi cloud disimpan sebagai DATABASE_URL_CLOUD.");
    return;
  }
  if (process.env.DATABASE_URL_LOCAL) throw fail("Aplikasi sudah memakai database cloud.");
  const t = await openTarget();
  try {
    if ((await schemaComment(t.client, t.schema)) !== COPIED) throw fail(`Skema ${t.schema} di target belum diisi dan diverifikasi. Jalankan copy lalu verify.`);
  } finally {
    await t.client.end();
  }
  const final = new URL(t.url);
  final.searchParams.set("search_path", t.searchPath.join(","));
  // "$" would be read as a variable reference by the loader of .env.local; its encoded form means the same.
  rewriteEnv({ DATABASE_URL: final.toString().replaceAll("$", "%24"), DATABASE_URL_LOCAL: sourceUrl(), DATABASE_URL_CLOUD: null });
  log(`Aplikasi sekarang memakai ${t.plan.host}, skema ${t.schema}. Database lokal disimpan sebagai DATABASE_URL_LOCAL; database uji tetap lokal.`);
}

const [task, ...flags] = process.argv.slice(2);
const tasks = { check, prepare, copy, verify, switch: () => switchTo(flags.includes("--back")) };
if (!tasks[task]) {
  console.error("Pemakaian: cloud.mjs check|prepare|copy|verify|switch [--back]");
  process.exit(2);
}
tasks[task]().catch((e) => {
  console.error(e.expected ? e.message : `Gagal: ${e.message}`);
  process.exit(1);
});
