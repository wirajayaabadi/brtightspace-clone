// Menjalankan uji peramban pada instans tersendiri, terpisah dari server dev:
// database uji (brightspace_test) dikosongkan dan diisi ulang, aplikasi dibangun, lalu
// `next start` berjalan di port 3223 dengan database uji. Server dev di port 3220 tidak disentuh.
// Pakai: npm run uji-peramban   (lewati build: LEWATI_BUILD=1; hanya API: npm run test:api; satu berkas saja: HANYA=peramban|m2|m3|m4|m5|m6|prospek)
// PAKAI_DB=1 memakai database uji apa adanya, tanpa mengosongkan: untuk menjalankan satu berkas di atas keadaan
// yang ditinggalkan berkas sebelumnya (uji M2, M3, M4 dan M5 mengandaikan berkas sebelumnya sudah berjalan; uji M6 dan uji API tidak).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseUrl, rebuild } from "../../scripts/db/db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.env.PORT_UJI ?? 3223);
const ASAL = `http://localhost:${PORT}`;
const url = databaseUrl(true);
if (!/\/brightspace_test$/.test(new URL(url).pathname)) throw new Error("DATABASE_URL_TEST harus menunjuk database brightspace_test.");

const client = new pg.Client({ connectionString: url });
await client.connect();
if (!process.env.PAKAI_DB) await rebuild(client, url, { test: true });
await client.end();

// Berkas privat instans uji disimpan di folder tersendiri, dikosongkan bersama database uji.
const BERKAS = path.join(ROOT, "var/files-test");
if (!process.env.PAKAI_DB) fs.rmSync(BERKAS, { recursive: true, force: true });
// BERKAS_R2=1: berkas privat instans uji disimpan di tiruan bucket S3 pada mesin ini (tests/helpers/s3-double.mjs),
// bukan di folder, sehingga jalur penyimpanan R2 ikut teruji lewat HTTP dan peramban. Tidak ada yang keluar dari mesin ini.
let tiruan = null, alamatTiruan = "";
let simpan = { FILE_STORAGE: "disk" };
if (process.env.BERKAS_R2) {
  tiruan = spawn(process.execPath, [path.join(ROOT, "tests/helpers/s3-double.mjs")], { stdio: ["ignore", "pipe", "inherit"] });
  alamatTiruan = await new Promise((resolve, reject) => {
    tiruan.stdout.once("data", (d) => resolve(String(d).trim()));
    tiruan.once("exit", () => reject(new Error("tiruan bucket berhenti sebelum siap")));
  });
  simpan = { FILE_STORAGE: "r2", R2_PRIVATE_ENDPOINT: alamatTiruan, R2_PRIVATE_BUCKET: "privat-uji", R2_PRIVATE_ACCESS_KEY_ID: "KUNCIUJI", R2_PRIVATE_SECRET_ACCESS_KEY: "rahasia-uji" };
}
const env = { ...process.env, DATABASE_URL: url, APP_BASE_URL: ASAL, LOG_LEVEL: "error", ...simpan, FILE_STORAGE_DIR: BERKAS };
const next = path.join(ROOT, "node_modules/.bin/next");
if (!process.env.LEWATI_BUILD) {
  const build = spawnSync(next, ["build"], { cwd: ROOT, env, stdio: ["ignore", "ignore", "inherit"] });
  if (build.status !== 0) { console.error("next build gagal"); process.exit(1); }
}

const server = spawn(next, ["start", "-p", String(PORT)], { cwd: ROOT, env, stdio: ["ignore", "ignore", "inherit"] });
const hentikan = () => { try { server.kill(); } catch {} try { tiruan?.kill(); } catch {} };
process.once("exit", hentikan);
for (const sinyal of ["SIGINT", "SIGTERM"]) process.once(sinyal, () => { hentikan(); process.exit(130); });

let siap = false;
for (let i = 0; i < 100 && !siap; i++) {
  try { siap = (await fetch(ASAL + "/", { redirect: "manual" })).status === 200; } catch { /* belum siap */ }
  if (!siap) await new Promise((r) => setTimeout(r, 300));
}
if (!siap) { console.error(`server uji tidak menjawab di ${ASAL}`); hentikan(); process.exit(1); }

// Uji kontrak API lebih dulu (cepat, tanpa peramban), lalu uji peramban, pada instans yang sama.
const envUji = { ...env, ASAL, NODE_ENV: "test", LOG_LEVEL: "silent" };
const hanya = process.env.HANYA ?? "";
let status = 0;
const jalan = (nama) => hanya === "" || hanya === nama;
if (jalan("api")) {
  const api = spawnSync(process.execPath, ["--test", "--test-concurrency=1", path.join(ROOT, "tests/api/api.test.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= api.status ?? 1;
}
if (jalan("peramban")) {
  const uji = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= uji.status ?? 1;
}
// Uji peramban M2 berjalan terakhir, pada keadaan database yang ditinggalkan uji sebelumnya.
if (jalan("m2")) {
  const m2 = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-m2.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= m2.status ?? 1;
}
// Uji peramban M3 berjalan sesudah M2: memakai brief yang dikonfirmasi di sana.
if (jalan("m3")) {
  const m3 = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-m3.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= m3.status ?? 1;
}
// Uji peramban M4 berjalan sesudah M3: skenario demonstrasi Release 1 memakai brief, bobot dan penilaian mitra dari sana.
if (jalan("m4")) {
  const m4 = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-m4.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= m4.status ?? 1;
}
// Uji peramban M5 berjalan sesudah M4: transaksi komersial memakai SPBU simulasi, akun dan parameter dari berkas sebelumnya.
if (jalan("m5")) {
  const m5 = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-m5.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= m5.status ?? 1;
}
// Uji peramban M6 berjalan sesudah M5: pemantauan outlet, ekonomi, laporan dan dashboard per peran. Menyiapkan
// kontraknya sendiri lewat use case, jadi dapat juga dijalankan sendiri di atas database uji yang baru (HANYA=m6).
if (jalan("m6")) {
  const m6 = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-m6.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= m6.status ?? 1;
}
// Uji peramban proposal tanpa akun (DEC-429) berjalan terakhir. Menyiapkan prospek, unit dan proposalnya sendiri lewat
// use case, jadi dapat juga dijalankan sendiri di atas database uji yang baru (HANYA=prospek).
if (jalan("prospek")) {
  const prospek = spawnSync(process.execPath, [path.join(ROOT, "tests/peramban/uji-prospek.mjs")], { cwd: ROOT, stdio: "inherit", env: envUji });
  status ||= prospek.status ?? 1;
}
if (tiruan) {
  // Dengan BERKAS_R2 semua isi berkas harus berada di tiruan bucket dan tidak satu pun di folder.
  const objek = Number(await (await fetch(alamatTiruan + "/__count")).text());
  const diFolder = fs.existsSync(BERKAS) ? fs.readdirSync(BERKAS, { recursive: true }).filter((n) => fs.statSync(path.join(BERKAS, n)).isFile()).length : 0;
  const baik = objek > 0 && diFolder === 0;
  console.log(`${baik ? "LOLOS" : "GAGAL"} berkas privat: ${objek} objek di tiruan bucket, ${diFolder} berkas di folder`);
  if (!baik) status ||= 1;
}
hentikan();
process.exit(status);
