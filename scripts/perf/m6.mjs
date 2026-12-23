// M6.5 performance measurement against the targets of docs/brightmatch/NFR.csv, on the production build
// and the local performance database (brightspace_perf: real catalogue and enrichment, see prepare.mjs).
//
//   node --env-file=.env.local scripts/perf/m6.mjs [http] [m6] [matching] [load]      (default: all four)
//
// What is measured, from the outside, over HTTP on `next start` (port 3224):
//   http      100 sequential trials per path (NFR-01): the answer in full, first trial reported apart
//   m6        the same for the role dashboards and reports of M6 (PERF_DB=test: on the test database with volume.mjs data)
//   matching  one official run per confirmed brief, 30 briefs (NFR-02), and reading the first page of results
//   load      20 clients at once on two read paths, with the memory of the server process before and after
// Needs a build (`npm run build`). Writes var/perf/m6-<part>.json; prints a summary. Passwords are read from
// var/akun-sintetis-perf.txt and never printed. Never runs against anything but brightspace_perf on this machine.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { credentialFile, perfUrl } from "./prepare.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PORT = Number(process.env.PORT_PERF ?? 3224);
const ORIGIN = `http://localhost:${PORT}`;
const parts = process.argv.slice(2).length ? process.argv.slice(2) : ["http", "m6", "matching", "load"];
// PERF_DB=test measures the M6 pages on the local test database instead (transactional volume made by volume.mjs).
const TARGET = process.env.PERF_DB === "test" ? "test" : "perf";
const url = TARGET === "test" ? process.env.DATABASE_URL_TEST : perfUrl();
if (!/^\/brightspace_(perf|test)$/.test(new URL(url).pathname) || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Pengukuran hanya pada brightspace_perf atau brightspace_test di mesin ini.");
const accounts = TARGET === "test" ? path.join(ROOT, "var/akun-sintetis-uji.txt") : credentialFile;
process.env.DATABASE_URL = url;
if (!fs.existsSync(path.join(ROOT, ".next/BUILD_ID"))) throw new Error("Belum ada build. Jalankan `npm run build` lebih dulu.");

const env = { ...process.env, DATABASE_URL: url, APP_BASE_URL: ORIGIN, LOG_LEVEL: "error", FILE_STORAGE_DIR: path.join(ROOT, "var/files-perf") };
const server = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT)], { cwd: ROOT, env, stdio: ["ignore", "ignore", "inherit"] });
const stop = () => { try { server.kill(); } catch {} };
process.once("exit", stop);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { stop(); process.exit(130); });
let ready = false;
for (let i = 0; i < 100 && !ready; i++) {
  try { ready = (await fetch(ORIGIN + "/", { redirect: "manual" })).status === 200; } catch { /* not yet */ }
  if (!ready) await new Promise((r) => setTimeout(r, 300));
}
if (!ready) { stop(); throw new Error("server kinerja tidak menjawab"); }

const password = (email) => {
  const line = fs.readFileSync(accounts, "utf-8").split("\n").find((l) => l.startsWith(email + " "));
  if (!line) throw new Error(`no account ${email}`);
  return line.slice(email.length + 1).trim();
};
async function signIn(email) {
  const r = await fetch(`${ORIGIN}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: password(email) }) });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status}`);
  const body = await r.json();
  return { cookie: r.headers.getSetCookie().find((c) => c.startsWith("bs_session=")).split(";")[0], csrf: body.csrfToken };
}
/** One request read to the end. Returns the time to the first byte and to the last, and the size. */
async function request(route, { session, method = "GET", body } = {}) {
  const headers = {};
  if (session) headers.Cookie = session.cookie;
  if (method !== "GET") { headers["Content-Type"] = "application/json"; headers["X-CSRF-Token"] = session.csrf; headers["Idempotency-Key"] = crypto.randomUUID(); }
  const t0 = performance.now();
  const r = await fetch(ORIGIN + route, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const first = performance.now() - t0;
  const text = await r.text();
  return { status: r.status, firstMs: first, ms: performance.now() - t0, bytes: Buffer.byteLength(text), text };
}
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
const round = (v) => Math.round(v * 10) / 10;
function summary(name, samples, note = "") {
  const all = samples.map((s) => s.ms).sort((a, b) => a - b), first = samples.map((s) => s.firstMs).sort((a, b) => a - b);
  const wrong = samples.filter((s) => s.status !== 200 && s.status !== 202).length;
  return { name, trials: samples.length, firstTrialMs: round(samples[0].ms), p50Ms: round(quantile(all, 0.5)), p95Ms: round(quantile(all, 0.95)), maxMs: round(all.at(-1)), ttfbP95Ms: round(quantile(first, 0.95)), kB: round(samples.at(-1).bytes / 1024), notOk: wrong, note };
}
async function trials(name, routes, opts = {}, note = "") {
  const samples = [];
  for (let i = 0; i < 100; i++) samples.push(await request(routes[i % routes.length], opts));
  const s = summary(name, samples, note);
  console.log(`  ${s.name}: p50 ${s.p50Ms} ms, p95 ${s.p95Ms} ms, maks ${s.maxMs} ms, pertama ${s.firstTrialMs} ms${s.notOk ? `, ${s.notOk} jawaban bukan 200` : ""}`);
  return s;
}
/** Resident memory of the server process and its children, in MB. */
function memory() {
  const rows = spawnSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf-8" }).stdout.trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const family = new Set([server.pid]);
  for (let grew = true; grew;) { grew = false; for (const [pid, ppid] of rows) if (family.has(ppid) && !family.has(pid)) { family.add(pid); grew = true; } }
  return Math.round(rows.filter(([pid]) => family.has(pid)).reduce((sum, [, , rss]) => sum + rss, 0) / 1024);
}
const { db, closePool } = await import("../../src/shared/db.ts");
const machine = { cpu: os.cpus()[0].model, cores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), node: process.version, network: "loopback (klien dan server pada mesin yang sama)" };
const [counts] = await db.query(`SELECT (SELECT count(*)::int FROM station) AS stations, (SELECT count(*)::int FROM unit) AS units, (SELECT count(*)::int FROM poi) AS places,
  (SELECT count(*)::int FROM population_cell) AS "populationCells", (SELECT count(*)::int FROM location_profile) AS profiles`);
const save = (part, data) => {
  fs.mkdirSync(path.join(ROOT, "var/perf"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, `var/perf/${part.startsWith("m6-") ? part : `m6-${part}`}.json`), JSON.stringify({ at: new Date().toISOString(), machine, counts, ...data }, null, 2));
};
const memoryStart = memory();

try {
  const tenant = await signIn("tenant01@brightspace.test"), officer = await signIn("officer.uji@brightspace.test"), manager = await signIn("manager.uji@brightspace.test"), dealer = await signIn("dealer01@brightspace.test");

  if (parts.includes("http")) {
    console.log("NFR-01: 100 percobaan per jalur");
    const rows = [];
    const cities = (await db.query("SELECT city FROM station WHERE NOT is_synthetic AND city IS NOT NULL GROUP BY city ORDER BY count(*) DESC LIMIT 10")).map((r) => r.city);
    const prefixes = ["31.", "34.1", "54.", "64.7", "14.2", "44.5", "74.9", "24.3", "33.1", "51.8"];
    // Public search and filter.
    rows.push(await trials("API katalog unit: saringan kota, status, luas, sewa", [
      ...cities.map((c) => `/api/v1/units?city=${encodeURIComponent(c)}&limit=25`),
      "/api/v1/units?status=available&minArea=10&maxArea=60", "/api/v1/units?minRent=10000000&maxRent=80000000&period=year", "/api/v1/units?position=inside&status=available&limit=100",
      ...prefixes.map((p) => `/api/v1/units?number=${p}`), "/api/v1/units?cursor=5000&limit=100",
    ]));
    rows.push(await trials("Halaman daftar lahan: kata kunci, luas, harga, status, halaman", [
      ...prefixes.map((p) => `/list/lahan?NoSPBU=${p}`), "/list/lahan", "/list/lahan?MinLuas=10&MaxLuas=60&IdTersewa=2", "/list/lahan?MinHarga=10000000&MaxHarga=80000000&TypePeriod=1",
      "/list/lahan?IdPosisiLahan=IN&IdTersewa=2&Page=7", "/list/lahan?Page=300", "/list/lahan?urutan=termurah",
    ]));
    rows.push(await trials("Halaman daftar SPBU: kata kunci dan halaman", [...prefixes.map((p) => `/list/spbu?NoSPBU=${p}`), "/list/spbu", "/list/spbu?Page=40"]));
    rows.push(await trials("Peta jelajah lahan: data satu pandangan", ["/map/lahan/items?Lat=-6.2&Long=106.82&Zoom=12", "/map/lahan/items?Lat=-7.26&Long=112.75&Zoom=12", "/map/lahan/items?Lat=-2.5&Long=118&Zoom=5", "/map/lahan/items?Lat=-6.9&Long=107.6&Zoom=10&IdTersewa=2"]));
    rows.push(await trials("Peta jelajah lahan: halaman", ["/map/lahan", "/map/lahan?IdTersewa=2"]));
    // Workspace search.
    rows.push(await trials("API cari SPBU (nomor)", prefixes.map((p) => `/api/v1/stations?number=${p}&limit=20`), { session: tenant }));
    const box = (w, s, e, n, z, more = "") => `/api/v1/geo/map?west=${w}&south=${s}&east=${e}&north=${n}&zoom=${z}${more}`;
    rows.push(await trials("API peta analisis: titik SPBU (Jakarta zoom 12, Jawa zoom 8, Indonesia zoom 5)", [box(106.7, -6.35, 106.95, -6.1, 12), box(105, -8.8, 115, -5.8, 8), box(94, -11, 142, 6.5, 5)], { session: tenant }));
    rows.push(await trials("API peta analisis: lapisan peluang, penduduk, kepadatan tempat, pesaing", [
      box(106.7, -6.35, 106.95, -6.1, 12, "&layer=opportunity&category=food_beverage"), box(106.7, -6.35, 106.95, -6.1, 12, "&layer=population"),
      box(106.7, -6.35, 106.95, -6.1, 12, "&layer=places"), box(106.78, -6.26, 106.81, -6.23, 14, "&layer=competitors&category=food_beverage"),
    ], { session: tenant }));
    rows.push(await trials("Halaman peta analisis (kerangka)", ["/dashboard/geo"], { session: tenant }));
    save("http", { rows, memoryMB: { start: memoryStart, end: memory() } });
  }

  if (parts.includes("m6")) {
    console.log(`M6: dashboard per peran dan laporan, 100 percobaan per jalur (${TARGET})`);
    const rows = [];
    const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const regions = (await db.query("SELECT city_key AS key FROM station WHERE city_key IS NOT NULL GROUP BY city_key ORDER BY count(*) DESC LIMIT 10")).map((r) => r.key);
    for (const [role, session] of [["Manager", manager], ["Officer", officer], ["Dealer", dealer], ["Tenant", tenant]]) rows.push(await trials(`Dashboard ${role} (/dashboard)`, ["/dashboard"], { session }));
    rows.push(await trials("Laporan portofolio (API, nasional)", ["/api/v1/reports/portfolio"], { session: manager }));
    rows.push(await trials("Laporan portofolio (API, satu kota)", regions.map((c) => `/api/v1/reports/portfolio?region=${encodeURIComponent(c)}`), { session: manager }));
    rows.push(await trials("Laporan pipeline (API, 90 hari terakhir)", [`/api/v1/reports/pipeline?start=${day(-90)}&end=${day(0)}`], { session: manager }));
    rows.push(await trials("Halaman laporan (/dashboard/reports)", ["/dashboard/reports"], { session: manager }));
    rows.push(await trials("Halaman laporan, satu kota", regions.map((c) => `/dashboard/reports?region=${encodeURIComponent(c)}`), { session: manager }));
    rows.push(await trials("Halaman gerai dan kontrak (/dashboard/outlets), Officer", ["/dashboard/outlets"], { session: officer }));
    rows.push(await trials("Halaman gerai dan kontrak (/dashboard/outlets), Tenant", ["/dashboard/outlets"], { session: tenant }));
    rows.push(await trials("Halaman kontrak (/dashboard/contracts)", ["/dashboard/contracts"], { session: officer }));
    rows.push(await trials("Halaman pipeline (/dashboard/pipeline)", ["/dashboard/pipeline"], { session: officer }));
    rows.push(await trials("Halaman kualitas data (/dashboard/data)", ["/dashboard/data"], { session: officer }));
    rows.push(await trials("Halaman SPBU kelolaan dealer (/dashboard/stations)", ["/dashboard/stations"], { session: dealer }));
    const [contract] = await db.query("SELECT c.id FROM contract c JOIN outlet o ON o.contract_id = c.id WHERE c.status = 'active' ORDER BY c.created_at LIMIT 1");
    if (contract) {
      rows.push(await trials("Halaman satu kontrak dengan pemantauan dan ekonomi", [`/dashboard/contracts/${contract.id}`], { session: officer }));
      const [outlet] = await db.query("SELECT id FROM outlet WHERE contract_id = $1", [contract.id]);
      rows.push(await trials("Halaman satu gerai", [`/dashboard/outlets/${outlet.id}`], { session: officer }));
    }
    const [volume] = await db.query(`SELECT (SELECT count(*)::int FROM opportunity) AS opportunities, (SELECT count(*)::int FROM contract) AS contracts, (SELECT count(*)::int FROM outlet) AS outlets,
      (SELECT count(*)::int FROM outlet_observation) AS observations, (SELECT count(*)::int FROM economic_event) AS "economicEvents", (SELECT count(*)::int FROM commercial_issue) AS issues, (SELECT count(*)::int FROM notification) AS notifications`);
    save(`m6-${TARGET}`, { volume, rows, memoryMB: { start: memoryStart, end: memory() } });
  }

  if (parts.includes("matching")) {
    console.log("NFR-02: 30 brief");
    const platform = await import("../../src/modules/platform/index.ts");
    const partner = await import("../../src/modules/partner/index.ts");
    const { BRAND } = await import("../db/seed.mjs");
    const actor = await platform.resolveSession((await platform.login({ email: "tenant01@brightspace.test", password: password("tenant01@brightspace.test") })).token);
    const req = (criterion, operator, value, kind) => ({ criterion, operator, value: { value }, kind });
    const briefs = [];
    for (let i = 1; i <= 30; i++) {
      const name = `Format Kinerja ${String(i).padStart(2, "0")}`;
      let [format] = await db.query("SELECT id FROM business_format WHERE brand_id = $1 AND name = $2", [BRAND.uji, name]);
      if (!format) format = await partner.createFormat(actor, BRAND.uji, { name });
      let [brief] = await db.query("SELECT id FROM brief WHERE format_id = $1 AND status = 'confirmed'", [format.id]);
      if (!brief) {
        // Thirty different briefs: size from 4 to 62 m2, rent ceiling from 20 to 310 million, alternating position and power.
        const draft = await partner.saveBriefDraft(actor, format.id, { title: `Kebutuhan ${name} (uji kinerja M6)`, requirements: [
          req("size_m2", "min", 4 + (i - 1) * 2, "mandatory"), req("annual_rent", "max", 20_000_000 + (i - 1) * 10_000_000, i % 3 === 0 ? "preference" : "mandatory"),
          req("position", "equals", i % 2 ? "inside" : "outside", i % 4 === 0 ? "mandatory" : "alternative"), req("electricity_w", "min", [900, 1300, 2200, 3500][i % 4], "preference"),
        ] });
        await partner.confirmBrief(actor, draft.id);
        brief = { id: draft.id };
      }
      briefs.push(brief.id);
    }
    const runs = [], reads = [], detail = [];
    for (const brief of briefs) {
      const run = await request("/api/v1/matching/runs", { session: tenant, method: "POST", body: { brief, mode: "official" } });
      runs.push(run);
      if (run.status !== 202) { detail.push({ brief, status: run.status, body: run.text.slice(0, 200) }); continue; }
      const id = JSON.parse(run.text).run;
      reads.push(await request(`/api/v1/matching/runs/${id}/results?limit=20`, { session: tenant }));
      const [row] = await db.query("SELECT summary FROM match_run WHERE id = $1", [id]);
      detail.push({ brief, ms: round(run.ms), candidates: row.summary?.candidates ?? null, scored: row.summary?.scored ?? null, skipped: row.summary?.skipped ?? null });
    }
    const rows = [summary("Matching resmi: satu brief terhadap seluruh unit kandidat (POST /matching/runs, inline)", runs), ...(reads.length ? [summary("Hasil matching: halaman pertama 20 baris", reads)] : [])];
    for (const s of rows) console.log(`  ${s.name}: p50 ${s.p50Ms} ms, p95 ${s.p95Ms} ms, maks ${s.maxMs} ms, ${s.trials} percobaan${s.notOk ? `, ${s.notOk} bukan 202/200` : ""}`);
    save("matching", { rows, detail, memoryMB: { start: memoryStart, end: memory() } });
  }

  if (parts.includes("load")) {
    console.log("Beban serentak: 20 klien");
    const rows = [];
    for (const [name, route, session] of [["API katalog unit, 20 klien × 25 permintaan", "/api/v1/units?status=available&limit=25", null], ["Dashboard Manager, 20 klien × 10 permintaan", "/dashboard", manager], ["Laporan portofolio nasional, 20 klien × 5 permintaan", "/api/v1/reports/portfolio", manager]]) {
      const each = name.includes("× 25") ? 25 : name.includes("× 10") ? 10 : 5;
      const before = memory(), t0 = performance.now(), samples = [];
      await Promise.all(Array.from({ length: 20 }, async () => { for (let i = 0; i < each; i++) samples.push(await request(route, session ? { session } : {})); }));
      const seconds = (performance.now() - t0) / 1000;
      rows.push({ ...summary(name, samples), perSecond: round(samples.length / seconds), memoryBeforeMB: before, memoryAfterMB: memory() });
      console.log(`  ${name}: p95 ${rows.at(-1).p95Ms} ms, ${rows.at(-1).perSecond} permintaan/detik, memori ${before} → ${rows.at(-1).memoryAfterMB} MB`);
    }
    // What the process keeps once the load is over: read again after half a minute of rest.
    const atEnd = memory();
    await new Promise((r) => setTimeout(r, 30_000));
    save("load", { rows, memoryMB: { start: memoryStart, end: atEnd, afterRest30s: memory() } });
    console.log(`  memori: awal ${memoryStart} MB, akhir beban ${atEnd} MB, setelah 30 detik diam ${memory()} MB`);
  }
} finally {
  await closePool();
  stop();
}
