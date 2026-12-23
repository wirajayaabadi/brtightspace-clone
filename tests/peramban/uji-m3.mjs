// Uji peramban M3: ruang kerja peta (lapisan, daftar seiring, pilih, banding, simpan), analisis lokasi dan
// Best Use (cakupan, kosong bukan nol, tautan patokan lama), pencocokan (brief terkonfirmasi, syarat wajib,
// rincian skor, simulasi, umpan balik, sisi tenant dan NFR), pengaturan analisis (bobot, parameter, rubrik AHP),
// Portfolio Optimization (contoh hitung dokumen: 77,14 dan 71,43, sensitivitas 69,70, validasi oleh orang lain),
// rencana ekspansi (unit yang saling eksklusif dihitung satu kali, skenario), outlet dan kanibalisasi,
// navigasi per peran, tampilan ponsel dan dua bahasa. Dijalankan oleh jalankan.mjs sesudah uji-m2.mjs pada
// instans uji yang sama (database brightspace_test, fixture sintetis berlabel). Pakai: npm run uji-peramban
// Angka acuan dibaca dari read model yang sama dengan halaman; masukan contoh hitung berasal dari Paket 4.
// Password akun sintetis dibaca dari var/akun-sintetis-uji.txt dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";
import { BRAND, FORMAT, UNIT } from "../../scripts/db/seed.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const intelligence = await import("../../src/modules/intelligence/index.ts");
const strategy = await import("../../src/modules/strategy/index.ts");
const { db, closePool } = await import("../../src/shared/db.ts");
const { id: kamus } = await import("../../src/shared/i18n/id.ts");
const inventory = await import("../../src/modules/inventory/index.ts");
const { actorOf } = await import("../integration/helpers.mjs");
const katalog = await inventory.loadCatalog();

const ASAL = process.env.ASAL ?? "http://localhost:3223";
const V2 = path.resolve(import.meta.dirname, "../..");
const KELUAR = path.join(import.meta.dirname, "potret");
fs.mkdirSync(KELUAR, { recursive: true });
const sandiUji = (email) => {
  const baris = fs.readFileSync(`${V2}/var/akun-sintetis-uji.txt`, "utf-8").split("\n").find((x) => x.startsWith(email + " "));
  if (!baris) throw new Error("akun uji tidak ada: " + email);
  return baris.trim().split(/\s+/)[1];
};
const S1 = "00000000-0000-4000-8000-000000000101";
const S2 = "00000000-0000-4000-8000-000000000102";
const S3 = "00000000-0000-4000-8000-000000000103";
const TENANT1 = "tenant01@brightspace.test", TENANT2 = "tenant02@brightspace.test", DEALER1 = "dealer01@brightspace.test", OFFICER = "officer.uji@brightspace.test", MANAGER = "manager.uji@brightspace.test";

const b = await buka({ lebar: 1440, tinggi: 900 });
const hasil = [];
const cek = (nama, ok, ket = "") => { hasil.push([ok ? "LOLOS" : "GAGAL", nama, ket]); console.log(ok ? "LOLOS" : "GAGAL", nama, ket); };
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const klik = (sel) => b.nilai(`${q(sel)}.click()`);
const ketik = async (sel, teks) => { await b.nilai(`${q(sel)}.focus()`); await b.kirim("Input.insertText", { text: teks }); };
const tungguSampai = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await b.nilai(expr).catch(() => false)) return true; await b.jeda(150); } return false; };
const alamat = () => b.nilai("location.pathname + location.search");
const teks = (pola) => `document.body.innerText.includes(${JSON.stringify(pola)})`;
/** Mengisi isian formulir (input, select, textarea) dan membuka lipatan yang memuatnya. */
const setel = (sel, nilai) => b.nilai(`(() => { const el = ${q(sel)}; if (!el) throw new Error("isian tidak ada: " + ${JSON.stringify(sel)}); const d = el.closest("details"); if (d) d.open = true; el.scrollIntoView({ block: "center" }); if (el.type === "checkbox") el.checked = ${JSON.stringify(nilai)} === true; else el.value = ${JSON.stringify(nilai)}; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const kirimForm = (sel) => b.nilai(`${q(sel)}.form.requestSubmit()`);
const berhasil = (ms = 8000) => tungguSampai(`[...document.querySelectorAll("[role=status]")].some(e => e.textContent.trim().length > 0 && !e.closest("[data-geo-workspace]"))`, ms);
const pesanGalat = () => b.nilai(`[...document.querySelectorAll("[role=alert]")].map(e => e.textContent.trim()).filter(Boolean).join(" | ").slice(0, 240)`);
const masuk = async (email) => {
  await b.ke(ASAL + "/?masuk=1", 1500);
  if (!(await tungguSampai(`document.querySelector("dialog")?.open === true && !!document.querySelector("#masuk-email")`, 15000))) throw new Error(`masuk ${email}: dialog login tidak terbuka (sesi sebelumnya masih aktif?)`);
  await ketik("#masuk-email", email);
  await ketik("#masuk-password", sandiUji(email));
  await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
  return tungguSampai(`location.pathname === "/dashboard"`, 15000);
};
const keluar = async () => {
  const tombol = `[...document.querySelectorAll("nav[aria-label='Menu utama'] button")].find(x => x.textContent.trim() === "Logout")`;
  const sudahKeluar = `location.pathname === "/" && !!document.querySelector("[data-buka-login]")`;
  await b.ke(ASAL + "/", 1200);
  if (!(await tungguSampai(`!!(${tombol}) || (${sudahKeluar})`, 15000))) throw new Error("keluar: menu akun tidak muncul");
  await b.nilai(`${tombol}?.click()`);
  const ok = await tungguSampai(sudahKeluar, 15000);
  if (!ok) throw new Error("keluar: sesi masih aktif setelah Logout");
  return ok;
};
const menuDasbor = () => b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].map(a => a.getAttribute("href"))`);
/** Halaman tertutup: penanda tanpa akses tampil, atau peran itu dialihkan keluar dari halaman tersebut. */
const tanpaAkses = async (jalur) => { await b.ke(ASAL + jalur, 1800); return b.nilai(`!!document.querySelector("[data-no-access]") || location.pathname !== ${JSON.stringify(jalur.split("?")[0])}`); };
const tanpaMelebar = async () => {
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden, .tanpa-batang-gulir, .leaflet-container, .animate-geser-kiri, .animate-geser-kanan"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 40))`);
  return [lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`];
};
/** Kunci kamus yang tampil mentah pada halaman (seharusnya tidak ada). */
const kunciMentah = () => b.nilai(`(document.querySelector("main")?.innerText.match(/\\b(?:geo|bestuse|competition|cannibal|outlets|gap|matching|analysis|portfolio|plans|validation|error|notification)\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*\\b/g) ?? []).slice(0, 5)`);
const halamanBersih = async (nama) => { const k = await kunciMentah(); cek(`${nama}: tidak ada kunci kamus tampil mentah`, k.length === 0, JSON.stringify(k)); };
const data = (sel, nama) => b.nilai(`${q(sel)}?.dataset.${nama}`);
const petaSiap = (ms = 15000) => tungguSampai(`document.querySelector("[data-geo-workspace]")?.dataset.mapState === "ready" && !!document.querySelector(".leaflet-container")`, ms);
const dekat = (a, x, tol = 0.011) => Math.abs(Number(a) - Number(x)) <= tol;
const dua = (v) => (v === null || v === undefined ? "" : Number(v).toFixed(2));

// Acuan: pelaku yang sama dengan sesi peramban, dibaca lewat lapisan aplikasi.
const tenant1 = await actorOf(TENANT1), officer = await actorOf(OFFICER);
const s1 = (await intelligence.getStationIntelligence(officer, S1)).station;
const s2 = (await intelligence.getStationIntelligence(officer, S2)).station;
const s3 = (await intelligence.getStationIntelligence(officer, S3)).station;
const [merekBooth] = await db.query("SELECT b.id, b.name, b.category FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE f.id = $1", [FORMAT.booth]);
const [kotaFixture] = await db.query("SELECT city_key FROM station WHERE id = $1", [S1]).catch(() => [undefined]);

// =========================================================== manager: pengaturan analisis (sebelum pencocokan)
const manager = await actorOf(MANAGER);
// Prasyarat dinyatakan di sini dan tidak diandaikan dari urutan uji. Pada paket penuh, uji API M5 berjalan lebih dulu di
// database yang sama dan menerbitkan kelompok pembanding minimal tiga SPBU. Pemeriksaan "data tidak cukup" di bawah
// berlaku untuk nilai bawaan, jadi nilai bawaan diterbitkan kembali lewat lapisan aplikasi (profil ikut dihitung ulang).
const pasarAwal = await intelligence.activeParameter("market");
const kelompokBawaan = intelligence.DEMO_PARAMETERS.market.minGroup;
if (pasarAwal.params.minGroup !== kelompokBawaan) await intelligence.publishParameter(manager, { key: "market", params: { ...pasarAwal.params, minGroup: kelompokBawaan }, reason: "Uji peramban M3: kembali ke kelompok pembanding minimal bawaan sebelum pemeriksaan data tidak cukup." });
cek("prasyarat: kelompok pembanding minimal memakai nilai bawaan", (await intelligence.activeParameter("market")).params.minGroup === kelompokBawaan, String(kelompokBawaan));
cek("login manager", await masuk(MANAGER), await alamat());
const menuManager = await menuDasbor();
cek("menu manager: kelima halaman M3 ada", ["/dashboard/geo", "/dashboard/matching", "/dashboard/plans", "/dashboard/portfolio", "/dashboard/analysis"].every((h) => menuManager.includes(h)), JSON.stringify(menuManager));
await b.ke(ASAL + "/dashboard/analysis", 2500);
cek("pengaturan analisis: manager dapat menerbitkan; nilai contoh diberi label bukan kebijakan resmi", (await data("[data-analysis]", "canPublish")) === "true" && (await b.nilai(`document.querySelectorAll('[data-parameter][data-parameter-label="demo"]').length >= 1 && !!document.querySelector("#weights-category")`)));
cek("pengaturan analisis: versi data sekitar tercantum dengan cakupan dan statusnya", await b.nilai(`document.querySelectorAll('[data-enrichment-versions] tr[data-status="active"]').length >= 1`), JSON.stringify(await b.nilai(`[...document.querySelectorAll("[data-enrichment-versions] tr[data-version]")].map(r => [r.dataset.scope, r.dataset.status])`)));
await halamanBersih("pengaturan analisis");
const versiPasar = Number(await data('[data-parameter="market"]', "parameterVersion"));
// Jaringan fixture hanya tiga SPBU: dengan kelompok pembanding minimal bawaan, pembacaan pasar belum dapat dibuat.
const awalS1 = await intelligence.getBestUse(manager, S1);
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}`, 2500);
const awalTabel = await b.nilai(`[...document.querySelectorAll("[data-best-use-table] tr[data-category]")].map(r => [r.dataset.quadrant, r.dataset.demand, r.dataset.supply])`);
cek("data tidak cukup: kelompok pembanding terlalu kecil, semua kategori tanpa kuadran dan tanpa angka, alasannya disebut", awalS1.categories.every((c) => c.quadrant === "insufficient_data") && awalTabel.length === awalS1.categories.length && awalTabel.every((r) => r[0] === "insufficient_data" && r[1] === "" && r[2] === "") && (await data("[data-best-use]", "recommended")) === "" && (await b.nilai(teks(kamus["geo.reason.comparison_group_too_small"]))), JSON.stringify(awalTabel.slice(0, 3)));
await b.potretPenuh(`${KELUAR}/m3-analisis-data-tidak-cukup.png`, 5200);
await b.ke(ASAL + "/dashboard/analysis", 2500);
await setel("#param-market-minGroup", "3");
await setel("#param-market-label", "approved");
await setel("#param-market-reason", "Uji: jaringan fixture kecil, kelompok pembanding minimal tiga SPBU.");
await kirimForm("#param-market-reason");
cek("parameter pasar: versi baru terbit dengan status yang dipilih Manager, versi lama masuk riwayat", (await tungguSampai(`document.querySelector('[data-parameter="market"]')?.dataset.parameterVersion === "${versiPasar + 1}" && document.querySelector('[data-parameter="market"]').dataset.parameterLabel === "approved"`, 20000)) && (await b.nilai(`document.querySelectorAll("[data-parameter-history] [data-history]").length >= 1`)), await pesanGalat());
const lanjutS1 = await intelligence.getBestUse(manager, S1);
cek("parameter pasar: profil lokasi dihitung ulang, pembacaan pasar S1 kini tersedia", lanjutS1.categories.some((c) => c.quadrant !== "insufficient_data"), JSON.stringify(lanjutS1.categories.map((c) => c.quadrant)));
// Rubrik AHP: matriks yang tidak konsisten ditahan; matriks contoh Paket 4 diterbitkan.
const versiRubrik = Number(await data('[data-rubric="partner"]', "rubricVersion"));
const isiRubrik = async (matriks) => { await setel("#rubric-partner-matrixX", matriks); await setel("#rubric-partner-matrixY", matriks); await setel("#rubric-partner-threshold", "70"); await setel("#rubric-partner-crLimit", "0.1"); await setel("#rubric-partner-sensitivityChange", "0.1"); await setel("#rubric-partner-reason", "Uji: perbandingan berpasangan dari lokakarya."); await kirimForm("#rubric-partner-reason"); };
await isiRubrik("1 9 1/9\n1/9 1 9\n9 1/9 1");
cek("rubrik tidak konsisten (CR di atas batas): ditahan untuk ditinjau, rubrik aktif tidak berubah", (await tungguSampai(`!!document.querySelector("[data-rubric-held]")`, 10000)) && (await data('[data-rubric="partner"]', "rubricVersion")) === String(versiRubrik), await pesanGalat());
await b.ke(ASAL + "/dashboard/analysis", 2500);
await isiRubrik("1 2 4\n1/2 1 2\n1/4 1/2 1");
cek("rubrik contoh hitung: terbit sebagai versi aktif baru", await tungguSampai(`Number(document.querySelector('[data-rubric="partner"]')?.dataset.rubricVersion) > ${versiRubrik}`, 10000), await pesanGalat());
const sumbu = await b.nilai(`Object.fromEntries([...document.querySelectorAll('[data-rubric="partner"] [data-axis]')].map(a => [a.dataset.axis, { cr: a.dataset.cr, bobot: [...a.querySelectorAll("[data-criterion]")].map(r => Number(r.dataset.weight)) }]))`);
cek("contoh hitung AHP: bobot 4/7, 2/7, 1/7 dan CR 0", ["x", "y"].every((a) => sumbu[a] && Number(sumbu[a].cr) === 0 && [4 / 7, 2 / 7, 1 / 7].every((w, i) => dekat(sumbu[a].bobot[i], w, 1e-5))), JSON.stringify(sumbu));
await b.potretPenuh(`${KELUAR}/m3-pengaturan-analisis.png`, 7000);
await keluar();


// =========================================================== tenant: navigasi dan peta
cek("login tenant", await masuk(TENANT1), await alamat());
const menuTenant = await menuDasbor();
cek("menu tenant: Peta & Analisis, Pencocokan dan Rencana Ekspansi ada; Portfolio dan Pengaturan Analisis tidak", ["/dashboard/geo", "/dashboard/matching", "/dashboard/plans"].every((h) => menuTenant.includes(h)) && !menuTenant.includes("/dashboard/portfolio") && !menuTenant.includes("/dashboard/analysis"), JSON.stringify(menuTenant));
cek("tenant: Portfolio Optimization tertutup", await tanpaAkses("/dashboard/portfolio"), await alamat());
cek("tenant: pengaturan analisis tertutup", await tanpaAkses("/dashboard/analysis"), await alamat());

await b.ke(ASAL + `/dashboard/geo?lat=${s1.lat}&lng=${s1.lng}&zoom=15`, 2500);
cek("peta: ruang kerja memuat peta dan data dari server", await petaSiap(), JSON.stringify(await b.nilai(`({ ...document.querySelector("[data-geo-workspace]")?.dataset })`)));
const peta1 = await b.nilai(`(() => { const w = document.querySelector("[data-geo-workspace]"); return { mode: w.dataset.mapMode, cocok: Number(w.dataset.mapMatched), daftar: [...document.querySelectorAll("[data-geo-list] [data-station]")].map(e => e.dataset.station) }; })()`);
cek("peta: pada zoom dekat SPBU tampil satu per satu dan daftar seiring dengan peta", peta1.mode === "stations" && peta1.cocok >= 1 && peta1.daftar.length === peta1.cocok && peta1.daftar.includes(s1.key), JSON.stringify(peta1).slice(0, 200));
cek("peta: hanya SPBU di dalam bingkai yang dimuat, bukan seluruh jaringan", peta1.cocok < (await db.query("SELECT count(*)::int AS n FROM station"))[0].n, String(peta1.cocok));
await b.nilai(`document.querySelector('[data-station=${JSON.stringify(s1.key)}] button').click()`);
cek("peta: memilih dari daftar menandai baris dan membuka panel SPBU", await tungguSampai(`document.querySelector("[data-geo-selected]")?.dataset.geoSelected === ${JSON.stringify(s1.key)} && document.querySelector('[data-station=${JSON.stringify(s1.key)}]').dataset.selected === "true"`), await data("[data-geo-selected]", "geoSelected"));
cek("peta: alamat halaman menyimpan posisi dan SPBU terpilih", await tungguSampai(`location.search.includes("focus=") && location.search.includes("zoom=")`), await alamat());
cek("peta: legenda lapisan SPBU tampil", (await data("[data-legend]", "legend")) === "stations" && (await b.nilai(`document.querySelectorAll("[data-legend] li").length >= 2`)));
await b.potret(`${KELUAR}/m3-peta.png`);
await halamanBersih("peta");

// Lapisan: penduduk (dengan sumber dan catatan bukan jumlah pengunjung), tempat, tarif, peluang, pesaing.
await setel("#geo-layer", "population");
cek("lapisan penduduk: dimuat, sumber disebut, dan dinyatakan bukan jumlah pengunjung", (await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "population" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready" && !!document.querySelector("[data-geo-source]")`)) && (await b.nilai(teks(kamus["geo.population_not_footfall"]))), await b.nilai(`document.querySelector("[data-geo-source]")?.innerText`));
await b.potret(`${KELUAR}/m3-peta-penduduk.png`);
await setel("#geo-layer", "places");
cek("lapisan kepadatan tempat: dimuat dengan sumbernya", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "places" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready" && (document.querySelector("[data-geo-source]")?.innerText.length ?? 0) > 10`), await b.nilai(`document.querySelector("[data-geo-source]")?.innerText`));
await setel("#geo-layer", "rental");
cek("lapisan tarif sewa: kelas warna per SPBU, tarif kosong punya kelas sendiri", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "rental" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready" && [...document.querySelectorAll("[data-geo-list] [data-station]")].every(e => e.dataset.class)`), JSON.stringify(await b.nilai(`[...new Set([...document.querySelectorAll("[data-geo-list] [data-station]")].map(e => e.dataset.class))]`)));
await setel("#geo-layer", "vacancy");
cek("lapisan kekosongan: dimuat", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "vacancy" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready"`));
await setel("#geo-layer", "tenants");
cek("lapisan sebaran tenant: dimuat", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "tenants" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready"`));
await setel("#geo-category", merekBooth.category);
await setel("#geo-layer", "opportunity");
const bacaS1 = (await intelligence.getBestUse(tenant1, S1)).categories.find((c) => c.category === merekBooth.category);
cek("lapisan peluang: kelas SPBU sama dengan pembacaan pasar kategori itu", (await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "opportunity" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready"`)) && (await data(`[data-station=${JSON.stringify(s1.key)}]`, "class")) === bacaS1.quadrant, `${await data(`[data-station=${JSON.stringify(s1.key)}]`, "class")} vs ${bacaS1.quadrant}`);
await b.potret(`${KELUAR}/m3-peta-peluang.png`);
await setel("#geo-layer", "competitors");
cek("lapisan pesaing: dimuat dengan sumbernya", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "competitors" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready" && !!document.querySelector("[data-geo-source]")`), await data("[data-geo-workspace]", "layerNote"));
await setel("#geo-layer", "stations");
await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layer === "stations" && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready"`);
await klik("#geo-vacant");
const kosongSaja = await (async () => { await tungguSampai(`location.search.includes("vacant=1") && document.querySelector("[data-geo-workspace]").dataset.mapState === "ready"`, 8000); await b.jeda(400); return b.nilai(`[...document.querySelectorAll("[data-geo-list] [data-station]")].map(e => Number(e.dataset.vacant))`); })();
cek("saringan hanya yang punya lahan kosong: semua baris punya lahan kosong, saringan tersimpan di alamat", kosongSaja.length >= 1 && kosongSaja.every((n) => n > 0) && (await alamat()).includes("vacant=1"), JSON.stringify(kosongSaja.slice(0, 8)));
await klik("#geo-vacant");
await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.mapState === "ready" && !!document.querySelector('[data-station=${JSON.stringify(s2.key)}]')`, 6000);

// Banding dan simpan.
await b.nilai(`for (const k of ${JSON.stringify([s1.key, s2.key])}) document.querySelector('[data-station="' + k + '"] input[type=checkbox]').click()`);
cek("peta: dua SPBU dicentang memunculkan tautan banding", await tungguSampai(`!!document.querySelector("[data-geo-compare]")`), await b.nilai(`document.querySelector("[data-geo-compare]")?.getAttribute("href")`));
await klik("[data-geo-compare]");
cek("banding lokasi: dua SPBU berdampingan dengan cakupan masing-masing", (await tungguSampai(`location.pathname === "/dashboard/geo/compare" && !!document.querySelector("[data-compare]")`)) && (await b.nilai(`document.querySelector("[data-compare]").innerText.includes(${JSON.stringify(s1.number)}) && document.querySelector("[data-compare]").innerText.includes(${JSON.stringify(s2.number)})`)), await alamat());
await b.potretPenuh(`${KELUAR}/m3-banding.png`, 4200);
await halamanBersih("banding lokasi");
await b.ke(ASAL + `/dashboard/geo?lat=${s1.lat}&lng=${s1.lng}&zoom=15&focus=${encodeURIComponent(s1.key)}`, 2500);
await petaSiap();
await tungguSampai(`!!document.querySelector("[data-geo-selected] form button")`);
await b.nilai(`document.querySelector("[data-geo-selected] form button").click()`);
await tungguSampai(`!document.querySelector("[data-geo-selected] form button")`, 8000);
await b.ke(ASAL + "/dashboard/geo/saved", 2000);
cek("SPBU tersimpan: SPBU yang disimpan dari peta ada di daftar", await b.nilai(`!!document.querySelector("[data-saved-stations]") && document.querySelector("[data-saved-stations]").innerText.includes(${JSON.stringify(s1.number)})`), await alamat());
await halamanBersih("SPBU tersimpan");

await b.ke(ASAL + "/dashboard/geo?lat=-2.5&lng=118&zoom=5", 2500);
await petaSiap();
const jumlahBerkoordinat = (await db.query("SELECT count(*)::int AS n FROM station WHERE latitude IS NOT NULL AND longitude IS NOT NULL"))[0].n;
cek("peta: pada zoom jauh SPBU digabung menjadi kelompok", jumlahBerkoordinat <= 60 || (await data("[data-geo-workspace]", "mapMode")) === "clusters", `${await data("[data-geo-workspace]", "mapMode")} ${await data("[data-geo-workspace]", "mapMatched")} dari ${jumlahBerkoordinat}`);
await setel("#geo-layer", "competitors");
cek("lapisan pesaing pada zoom jauh: diminta memperbesar, tidak memuat semua tempat", await tungguSampai(`document.querySelector("[data-geo-workspace]").dataset.layerNote === "zoom_in"`), await data("[data-geo-workspace]", "layerNote"));

// =========================================================== tenant: analisis lokasi dan Best Use
const acuanS1 = await intelligence.getStationIntelligence(tenant1, S1);
const bestS1 = await intelligence.getBestUse(tenant1, S1);
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}`, 2500);
const barisRadius = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-catchment-table] [data-radius-row]")].map(r => [r.dataset.radiusRow, { total: r.dataset.poiTotal, band: r.dataset.poiBand, cakupan: r.dataset.poiCoverage, penduduk: r.dataset.populationCoverage, jumlahPenduduk: r.dataset.populationTotal, teks: r.innerText.replace(/\\s+/g, " ") }]))`);
cek("analisis S1: empat radius 500 m, 1 km, 3 km, 5 km", ["500", "1000", "3000", "5000"].every((r) => barisRadius[r]), JSON.stringify(Object.keys(barisRadius)));
cek("analisis S1: jumlah tempat, pita jarak dan cakupan sama dengan read model", acuanS1.radii.every((r) => { const x = barisRadius[String(r.radius)]; return x && x.total === String(r.poi.total ?? "") && x.band === String(r.poi.band ?? "") && x.cakupan === r.poi.coverage && x.penduduk === r.population.coverage; }), JSON.stringify(Object.fromEntries(Object.entries(barisRadius).map(([k, v]) => [k, [v.total, v.band, v.cakupan, v.penduduk]]))));
cek("contoh hitung pita jarak: 20 tempat dalam 500 m dan 65 dalam 1 km berarti 45 di pita kedua", barisRadius["500"]?.total === "20" && barisRadius["1000"]?.total === "65" && barisRadius["1000"]?.band === "45", JSON.stringify([barisRadius["500"]?.total, barisRadius["1000"]?.total, barisRadius["1000"]?.band]));
cek("analisis S1: radius dengan cakupan sebagian diberi tanda, bukan ditampilkan sebagai angka pasti", acuanS1.radii.filter((r) => r.poi.coverage === "partial").every((r) => barisRadius[String(r.radius)].teks.includes(kamus["geo.coverage.partial"])), JSON.stringify(acuanS1.radii.map((r) => r.poi.coverage)));
cek("analisis S1: angka penduduk dinyatakan bukan jumlah pengunjung", (await b.nilai(teks(kamus["geo.reason.population_is_residents_not_footfall"]))) && (await data("[data-limitations]", "limitations")).split(",").includes("population_is_residents_not_footfall"), await data("[data-limitations]", "limitations"));
cek("analisis S1: arketipe lokasi sama dengan read model", (await data("[data-archetype]", "archetype")) === acuanS1.profile?.archetype, `${await data("[data-archetype]", "archetype")} vs ${acuanS1.profile?.archetype}`);
const tabelBest = await b.nilai(`[...document.querySelectorAll("[data-best-use-table] tr[data-category]")].map(r => ({ k: r.dataset.category, kuadran: r.dataset.quadrant, permintaan: r.dataset.demand, pasokan: r.dataset.supply, gap: r.dataset.gap, saran: r.dataset.recommended, teks: r.innerText.replace(/\\s+/g, " ") }))`);
cek("Best Use S1: satu baris per kategori dengan kuadran permintaan dan pasokan dari read model", tabelBest.length === bestS1.categories.length && bestS1.categories.every((c) => { const x = tabelBest.find((y) => y.k === c.category); return x && x.kuadran === c.quadrant && x.saran === String(c.recommended); }), JSON.stringify(tabelBest.map((x) => [x.k, x.kuadran])));
cek("Best Use S1: kategori yang disarankan sama dengan read model", (await data("[data-best-use]", "recommended")) === bestS1.recommended.join(","), `${await data("[data-best-use]", "recommended")} vs ${bestS1.recommended.join(",")}`);
const tanpaBacaan = tabelBest.filter((x) => x.kuadran === "insufficient_data");
cek("Best Use S1: kategori tanpa data cukup tidak diberi angka nol", tanpaBacaan.every((x) => x.permintaan === "" || x.pasokan === "" || x.gap === "" || x.gap === "undefined"), JSON.stringify(tanpaBacaan.map((x) => [x.k, x.permintaan, x.pasokan, x.gap])));
cek("Best Use S1: matriks permintaan dan pasokan memuat titik kategori yang terbaca", Number(await data("[data-matrix]", "matrixPoints")) === bestS1.categories.filter((c) => c.demand !== null && c.supply !== null).length, `${await data("[data-matrix]", "matrixPoints")}`);
const tautanLama = await b.nilai(`document.querySelector("[data-legacy-benchmark]")?.getAttribute("href")`);
cek("Best Use S1: patokan lama (Blue Ocean dan Red Ocean) tetap ada sebagai halaman terpisah", !!tautanLama && tautanLama.startsWith("/detail/spbu") && (await fetch(ASAL + tautanLama)).status === 200, tautanLama);
cek("analisis S1: sumber data dan keterbatasan disebut", await b.nilai(`!!document.querySelector("[data-limitations]") && document.querySelector("main").innerText.includes("Overture") || document.querySelector("main").innerText.includes(${JSON.stringify(acuanS1.source?.label ?? "simulasi")})`), JSON.stringify(acuanS1.source?.label));
await b.potretPenuh(`${KELUAR}/m3-analisis-s1.png`, 5200);
await halamanBersih("analisis S1");
await setel("#competition-category", "food_beverage");
await kirimForm("#competition-category");
const pesaing = await intelligence.getCompetition(tenant1, S1, "food_beverage", acuanS1.analysisRadius);
cek("persaingan S1: pesaing langsung, tidak langsung dan usaha pelengkap dipisah, jumlahnya dari read model", (await tungguSampai(`location.search.includes("category=food_beverage") && !!document.querySelector("[data-competition]")`)) && JSON.stringify(await b.nilai(`[...document.querySelectorAll("[data-competition] [data-competition-total]")].map(e => Number(e.dataset.competitionTotal))`)) === JSON.stringify([pesaing.direct.total, pesaing.indirect.total, pesaing.complementary.total]), JSON.stringify([pesaing.direct.total, pesaing.indirect.total, pesaing.complementary.total]));

const acuanS3 = await intelligence.getStationIntelligence(tenant1, S3);
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s3.key)}`, 2500);
const barisS3 = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-catchment-table] [data-radius-row]")].map(r => [r.dataset.radiusRow, { total: r.dataset.poiTotal, cakupan: r.dataset.poiCoverage, penduduk: r.dataset.populationCoverage, jumlahPenduduk: r.dataset.populationTotal, teks: r.innerText.replace(/\\s+/g, " ") }]))`);
const r500 = acuanS3.radii.find((r) => r.radius === 500);
cek("analisis S3: penduduk yang tidak diketahui ditampilkan sebagai belum diketahui, bukan nol", r500.population.coverage === "unknown" && barisS3["500"]?.penduduk === "unknown" && barisS3["500"].jumlahPenduduk === "" && barisS3["500"].teks.includes(kamus["common.unknown"]), JSON.stringify(barisS3["500"]));
cek("analisis S3: nol tempat pada area yang tercakup adalah nol sungguhan dan diberi tanda tercakup", r500.poi.coverage !== "covered" || (barisS3["500"].total === String(r500.poi.total) && barisS3["500"].cakupan === "covered"), JSON.stringify([r500.poi.total, r500.poi.coverage]));
await b.potretPenuh(`${KELUAR}/m3-analisis-s3.png`, 5200);

// =========================================================== tenant: outlet, kanibalisasi, celah ekspansi
await b.ke(ASAL + "/dashboard/brands", 2000);
cek("daftar merek: tautan kelola outlet dan pencocokan per format", await b.nilai(`!!document.querySelector('[data-open-outlets][href="/dashboard/brands/${merekBooth.id}/outlets"]') && !!document.querySelector('[data-open-matching][href="/dashboard/matching/formats/${FORMAT.booth}"]')`));
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}?brand=${merekBooth.id}`, 2500);
cek("kanibalisasi tanpa outlet yang dinyatakan: dinyatakan belum dapat dihitung, bukan nol", (await data("[data-cannibalization]", "cannibalization")) === "no_outlets_declared" && (await data("[data-cannibalization]", "highestShare")) === "", await data("[data-cannibalization]", "cannibalization"));
await b.ke(ASAL + `/dashboard/brands/${merekBooth.id}/outlets`, 2200);
cek("outlet: halaman terbuka tanpa outlet", (await data("[data-outlets]", "outlets")) === "0", await alamat());
await setel("#outlet-name", "Outlet Uji M3");
await setel("#outlet-latitude", "95");
await setel("#outlet-longitude", String(s1.lng));
await kirimForm("#outlet-name");
cek("outlet: lintang di luar rentang ditolak pada isiannya", (await tungguSampai(`document.querySelector("#outlet-latitude")?.getAttribute("aria-invalid") === "true"`)) && (await data("[data-outlets]", "outlets")) === "0", await pesanGalat());
// Sekitar 280 m di timur S1: di dalam radius analisis.
await setel("#outlet-latitude", String(s1.lat));
await setel("#outlet-longitude", String(Number(s1.lng) + 0.0025));
await kirimForm("#outlet-name");
cek("outlet: outlet dengan koordinat tersimpan", await tungguSampai(`document.querySelector("[data-outlets]")?.dataset.outlets === "1" && !!document.querySelector('[data-outlet="Outlet Uji M3"]')`), await pesanGalat());
const celah = await intelligence.getExpansionGap(tenant1, merekBooth.id);
cek("celah ekspansi: jangkauan merek dihitung dari outlet yang dinyatakan", (await data("[data-expansion-gap]", "reached")) === String(celah.totals.reached) && celah.totals.reached >= 1 && (await data("[data-expansion-gap]", "penetration")) === celah.totals.penetration.toFixed(4), `${await data("[data-expansion-gap]", "reached")} dari ${celah.totals.stations}`);
cek("celah ekspansi: keterbatasan disebut (kehadiran dari pernyataan sendiri, preferensi tidak disimpulkan)", await b.nilai(`[...document.querySelectorAll("[data-expansion-gap] [data-reason]")].map(e => e.dataset.reason).includes("no_preference_inferred")`));
await b.potretPenuh(`${KELUAR}/m3-outlet.png`, 4200);
await halamanBersih("outlet");
const kanibal = await intelligence.getCannibalization(tenant1, merekBooth.id, S1, acuanS1.analysisRadius);
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}?brand=${merekBooth.id}`, 2500);
cek("kanibalisasi: tumpang tindih area dengan outlet sendiri dihitung dan sama dengan read model", (await data("[data-cannibalization]", "cannibalization")) === "computed" && kanibal.state === "computed" && dekat(await data("[data-cannibalization]", "highestShare"), kanibal.highestShare, 0.0001) && kanibal.highestShare > 0 && (await b.nilai(`!!document.querySelector('[data-overlap="Outlet Uji M3"]')`)), `${await data("[data-cannibalization]", "highestShare")} vs ${kanibal.highestShare}`);

// =========================================================== tenant: pencocokan
await b.ke(ASAL + "/dashboard/matching", 2000);
cek("pencocokan: daftar format milik sendiri", await b.nilai(`!!document.querySelector("[data-matchable]") && !!document.querySelector('a[href="/dashboard/matching/formats/${FORMAT.booth}"]')`), await alamat());
await halamanBersih("daftar pencocokan");
const dasar = await intelligence.getFormatMatching(tenant1, FORMAT.booth);
await b.ke(ASAL + `/dashboard/matching/formats/${FORMAT.booth}`, 2200);
const kriteriaTampil = await b.nilai(`[...document.querySelectorAll("[data-brief-basis] [data-criterion]")].map(e => e.dataset.criterion + ":" + e.dataset.kind)`);
cek("format Booth: dasar pencocokan adalah brief terkonfirmasi dengan syarat yang dinyatakan saja", (await data("[data-format-matching]", "hold")) === "" && (await data("[data-format-matching]", "side")) === "tenant" && (await data("[data-brief-basis]", "briefBasis")) === String(dasar.brief.version) && JSON.stringify(kriteriaTampil) === JSON.stringify(dasar.brief.criteria.map((c) => `${c.criterion}:${c.kind}`)), JSON.stringify(kriteriaTampil));
const bobotTampil = await b.nilai(`[...document.querySelectorAll("[data-weight-set] [data-weight]")].map(e => e.innerText.replace(/\\s+/g, " "))`);
cek("format Booth: bobot kategori lima indikator berjumlah 100 dan berlabel bukan kebijakan resmi", bobotTampil.length === 5 && dekat(Object.values(dasar.weightSet.weights).reduce((a, x) => a + x, 0), 100, 1e-9) && (await b.nilai(`!!document.querySelector("[data-weight-set] [data-policy-label]")`)), JSON.stringify(dasar.weightSet.weights));
await halamanBersih("format pencocokan");
await b.nilai(`document.querySelector("[data-run-official] button").click()`);
cek("pencocokan resmi: dijalankan dan hasilnya terbuka", await tungguSampai(`location.pathname.startsWith("/dashboard/matching/runs/") && !!document.querySelector("[data-run]")`, 30000), await alamat());
const idRun = (await alamat()).split("/").pop().split("?")[0];
const run = await intelligence.getRun(tenant1, idRun);
const ubin = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-run-summary] [data-summary]")].map(e => [e.dataset.summary, Number(e.dataset.value)]))`);
cek("hasil: ringkasan sama dengan run tersimpan dan jumlahnya cocok", (await data("[data-run]", "runMode")) === "official" && (await data("[data-run]", "runSide")) === "tenant" && ubin.candidates === Number(run.summary.candidates) && ubin.candidates === ubin.eligible + ubin.conditionally_eligible + ubin.ineligible + ubin.insufficient_data, JSON.stringify(ubin));
cek("hasil: masukan yang dipakai tercatat (bobot, parameter, versi data sekitar, versi katalog)", (await data("[data-run-inputs]", "catalogVersion")) === String(run.inputs.catalogVersion) && (await data("[data-run-inputs]", "parameters")) === run.inputs.parameters && run.inputs.parameters.length > 5, await data("[data-run-inputs]", "parameters"));
const kunciKota = (await intelligence.runCities(tenant1, idRun)).find((c) => c.city === s1.city)?.cityKey ?? kotaFixture?.city_key;
await b.ke(ASAL + `/dashboard/matching/runs/${idRun}?city=${encodeURIComponent(kunciKota ?? "")}`, 2500);
const bacaHasil = () => b.nilai(`[...document.querySelectorAll("[data-results] > [data-result]")].map(li => ({ kode: li.dataset.result, id: li.dataset.resultId, layak: li.dataset.eligibility, skor: li.dataset.score, peringkat: li.dataset.rank, rincian: [...li.querySelectorAll("[data-breakdown] [data-indicator]")].map(r => ({ k: r.dataset.indicator, nilai: r.dataset.value, andil: r.dataset.contribution })), alasan: [...li.querySelectorAll("[data-reason]")].map(r => ({ kode: r.dataset.reason, syarat: r.dataset.reasonCriterion, teks: r.innerText.trim() })), rencana: !!li.querySelector("[data-add-to-plan]") }))`);
const hasilKota = await bacaHasil();
const acuanHasil = (await intelligence.listRunResults(tenant1, idRun, { city: kunciKota, limit: 20 })).items;
cek("hasil kota fixture: kelayakan, skor dan urutan sama dengan hasil tersimpan", hasilKota.length === acuanHasil.length && hasilKota.length >= 3 && acuanHasil.every((r, i) => hasilKota[i].kode === r.unit.code && hasilKota[i].layak === r.eligibility && hasilKota[i].skor === dua(r.score)), JSON.stringify(hasilKota.map((h) => [h.kode, h.layak, h.skor])));
const tidakLayak = hasilKota.filter((h) => h.layak === "ineligible");
cek("syarat wajib yang gagal: tidak diberi skor sama sekali, alasannya menyebut syaratnya", tidakLayak.length >= 1 && tidakLayak.every((h) => h.skor === "" && h.rincian.length === 0 && h.peringkat === "" && h.alasan.some((a) => a.syarat !== "")), JSON.stringify(tidakLayak.map((h) => [h.kode, h.alasan.map((a) => a.kode + ":" + a.syarat)])));
const berskor = hasilKota.filter((h) => h.skor !== "");
cek("rincian skor: jumlah andil indikator sama dengan skor, andil = nilai kali bobot", berskor.length >= 1 && berskor.every((h) => dekat(h.rincian.reduce((a, r) => a + Number(r.andil), 0), h.skor, 0.03) && h.rincian.every((r) => dekat(Number(r.nilai) * run.weightSet.weights[r.k] / 100, r.andil, 0.006))), JSON.stringify(berskor.map((h) => [h.kode, h.skor, h.rincian.map((r) => r.andil)])));
cek("hasil: hanya yang memenuhi atau memenuhi bersyarat yang diberi peringkat, skor tidak naik ke bawah", berskor.every((h) => h.layak === "eligible" || h.layak === "conditionally_eligible") && berskor.every((h, i) => i === 0 || Number(berskor[i - 1].skor) >= Number(h.skor)), JSON.stringify(berskor.map((h) => [h.peringkat, h.skor])));
cek("hasil: setiap alasan tampil sebagai kalimat, bukan kode", hasilKota.every((h) => h.alasan.every((a) => a.teks.length > 8 && !a.teks.startsWith(a.kode))), JSON.stringify(hasilKota.flatMap((h) => h.alasan).filter((a) => a.teks.startsWith(a.kode)).slice(0, 3)));
await b.potretPenuh(`${KELUAR}/m3-hasil-pencocokan.png`, 6000);
await halamanBersih("hasil pencocokan");
await setel("#fb-0-useful", "true");
await setel("#fb-0-reason", "Uji: ukuran dan posisinya sesuai kebutuhan.");
await kirimForm("#fb-0-reason");
cek("umpan balik: tersimpan pada hasilnya", await tungguSampai(`document.querySelector('[data-result-id="${hasilKota[0].id}"] [data-feedback]')?.dataset.feedback === "true"`), await pesanGalat());

// Simulasi: brief tidak berubah.
await b.ke(ASAL + `/dashboard/matching/formats/${FORMAT.booth}`, 2200);
await setel("#whatif-cities", "");
await kirimForm("#whatif-minSize");
cek("simulasi tanpa perubahan: ditolak dengan pesan pada isian", await tungguSampai(`document.body.innerText.includes(${JSON.stringify(kamus["validation.what_if_empty"])})`), await pesanGalat());
await setel("#whatif-maxAnnualRent", "200.000.000");
await kirimForm("#whatif-minSize");
cek("simulasi: hasil dibuka dan diberi label simulasi", (await tungguSampai(`location.pathname.startsWith("/dashboard/matching/runs/") && document.querySelector("[data-run]")?.dataset.runMode === "what_if"`, 30000)) && (await data("[data-overrides]", "overrides")).includes("annual_rent"), await alamat());
const idSimulasi = (await alamat()).split("/").pop().split("?")[0];
const sesudah = await intelligence.getFormatMatching(tenant1, FORMAT.booth);
cek("simulasi: brief terkonfirmasi tidak berubah", sesudah.brief.id === dasar.brief.id && sesudah.brief.version === dasar.brief.version && JSON.stringify(sesudah.brief.criteria) === JSON.stringify(dasar.brief.criteria), `v${sesudah.brief.version}`);
cek("simulasi: hasil simulasi tidak dapat dimasukkan ke rencana", !(await b.nilai(`!!document.querySelector("[data-add-to-plan]")`)));
await b.ke(ASAL + `/dashboard/matching/formats/${FORMAT.booth}`, 2200);
const riwayat = await b.nilai(`[...document.querySelectorAll("[data-run-history] tr[data-run]")].map(r => [r.dataset.run, r.dataset.mode, r.dataset.stale])`);
cek("riwayat: run resmi dan simulasi tercatat terpisah", riwayat.some((r) => r[0] === idRun && r[1] === "official" && r[2] === "") && riwayat.some((r) => r[0] === idSimulasi && r[1] === "what_if"), JSON.stringify(riwayat.map((r) => r.slice(1))));

// =========================================================== tenant: rencana ekspansi
await b.ke(ASAL + "/dashboard/plans", 2000);
await setel("#plan-brand", merekBooth.id);
await setel("#plan-name", "Rencana Uji M3");
await setel("#plan-region", "Jakarta Selatan");
await kirimForm("#plan-name");
cek("rencana: dibuat dan terbuka", await tungguSampai(`location.pathname.startsWith("/dashboard/plans/") && !!document.querySelector("[data-plan]")`, 12000), await pesanGalat());
const jalurRencana = (await alamat()).split("?")[0];
const idRencana = jalurRencana.split("/").pop();
cek("rencana baru: kosong, dapat dikelola pemiliknya, tanpa simulasi fee (hanya untuk NFR)", (await data("[data-plan]", "planItems")) === "0" && (await data("[data-plan]", "canManage")) === "true" && !(await b.nilai(`!!document.querySelector("[data-fee-simulations]")`)));
// Kandidat dari hasil pencocokan resmi.
await b.ke(ASAL + `/dashboard/matching/runs/${idRun}?city=${encodeURIComponent(kunciKota ?? "")}`, 2500);
const bisaRencana = (await bacaHasil()).map((h, i) => ({ ...h, i })).filter((h) => h.rencana);
cek("hasil resmi: kandidat yang memenuhi dapat dimasukkan ke rencana merek yang sama", bisaRencana.length >= 1 && bisaRencana.every((h) => h.layak === "eligible" || h.layak === "conditionally_eligible"), JSON.stringify(bisaRencana.map((h) => h.kode)));
for (const h of bisaRencana) {
  await b.ke(ASAL + `/dashboard/matching/runs/${idRun}?city=${encodeURIComponent(kunciKota ?? "")}`, 2200);
  await setel(`#plan-${h.i}-planId`, idRencana);
  await kirimForm(`#plan-${h.i}-planId`);
  await berhasil();
}
// FX-C adalah gabungan ruang FX-A dan FX-B. Tenant menyimpannya di shortlist (alur M2), lalu menambahkannya ke rencana dari formulir.
const kodeC = katalog.lahan.find((l) => l.uuid === UNIT.C).id;
await inventory.addToShortlist(tenant1, kodeC);
await b.ke(ASAL + jalurRencana, 2500);
await setel("#manual-unit", kodeC);
await setel("#manual-format", FORMAT.booth);
await kirimForm("#manual-unit");
cek("rencana: unit dari shortlist ditambahkan lewat formulir", await tungguSampai(`!!document.querySelector('[data-plan-item="FX-C"]')`, 10000), await pesanGalat());
const rencana = await strategy.getPlan(tenant1, idRencana);
await b.ke(ASAL + jalurRencana, 2500);
const butir = await b.nilai(`[...document.querySelectorAll("[data-plan-item]")].map(r => ({ kode: r.dataset.planItem, dihitung: r.dataset.counted, asal: r.dataset.origin }))`);
cek("rencana: kandidat dari hasil pencocokan dan dari tambah langsung tampil dengan asalnya", butir.length === rencana.items.length && butir.length >= 3 && butir.some((x) => x.asal === "matching") && butir.find((x) => x.kode === "FX-C")?.asal === "shortlist", JSON.stringify(butir));
cek("rencana: FX-C berbagi ruang dengan FX-A dan FX-B, dilaporkan sebagai konflik", Number(await data("[data-plan]", "planConflicts")) === rencana.conflicts.length && rencana.conflicts.some((c) => c.reason === "shared_cell") && (await b.nilai(`!!document.querySelector('[data-conflicts] [data-conflict="shared_cell"]')`)), JSON.stringify(rencana.conflicts.map((c) => c.reason)));
const hitungA = butir.find((x) => x.kode === "FX-A")?.dihitung, hitungC = butir.find((x) => x.kode === "FX-C")?.dihitung;
cek("rencana: unit yang saling eksklusif tidak dihitung dua kali", (hitungA === "true") !== (hitungC === "true") && Number(await data("[data-plan-excluded]", "planExcluded")) === rencana.totals.excluded.length && rencana.totals.excluded.length >= 1 && Number(await data("[data-plan]", "planCounted")) === rencana.totals.counted.length && rencana.totals.counted.length < rencana.items.length, `FX-A ${hitungA}, FX-C ${hitungC}, dihitung ${await data("[data-plan]", "planCounted")} dari ${butir.length}`);
const kelompok = await b.nilai(`[...document.querySelectorAll("[data-plan-group]")].map(g => [Number(g.dataset.groupCounted), Number(g.dataset.groupRent)])`);
cek("rencana: subtotal per kota juga hanya menjumlah kandidat yang dihitung", kelompok.reduce((a, g) => a + g[0], 0) === rencana.totals.counted.length && kelompok.reduce((a, g) => a + g[1], 0) === rencana.totals.annualRent.known, JSON.stringify(kelompok));
const totalTahunan = await b.nilai(`(() => { const e = document.querySelector('[data-total="annual"] [data-known]'); return e ? [Number(e.dataset.known), Number(e.dataset.unknown)] : null; })()`);
cek("rencana: total sewa hanya menjumlah yang dihitung; tarif yang tidak diketahui dihitung jumlahnya, bukan dianggap nol", !!totalTahunan && totalTahunan[0] === rencana.totals.annualRent.known && totalTahunan[1] === rencana.totals.annualRent.unknown, JSON.stringify(totalTahunan));
await setel("#scenario-name", "Semua kandidat");
await kirimForm("#scenario-name");
await tungguSampai(`!!document.querySelector('[data-plan-scenarios] [data-scenario="Semua kandidat"]')`);
await setel("#scenario-name", "Batas sewa 40 juta");
await setel("#scenario-maxAnnualRent", "40.000.000");
await kirimForm("#scenario-name");
cek("skenario: dua skenario tersimpan dengan anggotanya masing-masing", await tungguSampai(`document.querySelectorAll("[data-plan-scenarios] [data-scenario]").length === 2`), JSON.stringify(await b.nilai(`[...document.querySelectorAll("[data-plan-scenarios] [data-scenario]")].map(e => [e.dataset.scenario, e.dataset.members, e.dataset.selected])`)));
const skenario = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-plan-scenarios] [data-scenario]")].map(e => [e.dataset.scenario, { anggota: Number(e.dataset.members), dihitung: Number(e.dataset.counted) }]))`);
cek("skenario: batas sewa menyaring anggota; unit eksklusif masuk sebagai kandidat tetapi dihitung satu kali", skenario["Batas sewa 40 juta"].anggota < skenario["Semua kandidat"].anggota && skenario["Semua kandidat"].anggota === rencana.items.length && skenario["Semua kandidat"].dihitung === rencana.totals.counted.length && skenario["Semua kandidat"].dihitung < skenario["Semua kandidat"].anggota, JSON.stringify(skenario));
cek("skenario: perbedaan dua skenario terakhir ditampilkan", await b.nilai(`!!document.querySelector("[data-scenario-diff]")`), JSON.stringify(await b.nilai(`({ ...document.querySelector("[data-scenario-diff]")?.dataset })`)));
await b.potretPenuh(`${KELUAR}/m3-rencana.png`, 6000);
await halamanBersih("rencana ekspansi");
await b.ke(ASAL + "/dashboard/plans", 2000);
cek("daftar rencana: rencana baru tercantum", await b.nilai(`!!document.querySelector('[data-plan-list] [data-plan="Rencana Uji M3"]')`));

// Ponsel 375 untuk halaman tenant.
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["peta", `/dashboard/geo?lat=${s1.lat}&lng=${s1.lng}&zoom=15`], ["analisis-lokasi", `/dashboard/geo/stations/${encodeURIComponent(s1.key)}`], ["format-pencocokan", `/dashboard/matching/formats/${FORMAT.booth}`], ["hasil-pencocokan", `/dashboard/matching/runs/${idRun}?city=${encodeURIComponent(kunciKota ?? "")}`], ["rencana", jalurRencana], ["outlet", `/dashboard/brands/${merekBooth.id}/outlets`]]) {
  await b.ke(ASAL + jalur, 2500);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
  await b.potretPenuh(`${KELUAR}/m3-ponsel-${nama}.png`, 4200);
}
await b.ukuran(1440, 900);

// Dua bahasa.
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}`, 2500);
await klik('header button[name=locale][value=en]');
cek("bahasa Inggris: analisis lokasi berganti bahasa tanpa kunci kamus tampil mentah", (await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true" && document.body.innerText.includes("Best Use")`, 8000)) && (await kunciMentah()).length === 0 && !(await b.nilai(teks(kamus["geo.reason.population_is_residents_not_footfall"]))), JSON.stringify(await kunciMentah()));
await b.ke(ASAL + `/dashboard/matching/runs/${idRun}?city=${encodeURIComponent(kunciKota ?? "")}`, 2500);
cek("bahasa Inggris: hasil pencocokan tanpa kunci kamus tampil mentah", (await kunciMentah()).length === 0 && (await b.nilai(`[...document.querySelectorAll("[data-reason]")].every(r => !r.innerText.trim().startsWith(r.dataset.reason))`)), JSON.stringify(await kunciMentah()));
await klik('header button[name=locale][value=id]');
cek("bahasa Indonesia: kembali ke bahasa semula", await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 8000));
await keluar();

// =========================================================== tenant lain dan dealer
cek("login tenant lain", await masuk(TENANT2), await alamat());
cek("tenant lain: rencana tenant pertama tertutup", await tanpaAkses(jalurRencana));
cek("tenant lain: hasil pencocokan tenant pertama tertutup", await tanpaAkses(`/dashboard/matching/runs/${idRun}`));
cek("tenant lain: format tenant pertama tertutup", await tanpaAkses(`/dashboard/matching/formats/${FORMAT.booth}`));
cek("tenant lain: outlet merek tenant pertama tertutup", await tanpaAkses(`/dashboard/brands/${merekBooth.id}/outlets`));
await keluar();
cek("login dealer", await masuk(DEALER1), await alamat());
const menuDealer = await menuDasbor();
cek("menu dealer: Peta & Analisis ada; Pencocokan, Rencana, Portfolio dan Pengaturan Analisis tidak", menuDealer.includes("/dashboard/geo") && ["/dashboard/matching", "/dashboard/plans", "/dashboard/portfolio", "/dashboard/analysis"].every((h) => !menuDealer.includes(h)), JSON.stringify(menuDealer));
await b.ke(ASAL + `/dashboard/geo/stations/${encodeURIComponent(s1.key)}`, 2500);
cek("dealer: analisis lokasi terbuka, tanpa bagian kanibalisasi merek", await b.nilai(`!!document.querySelector("[data-catchment-table]") && !document.querySelector("#cannibal-brand")`));
cek("dealer: pencocokan tertutup", await tanpaAkses("/dashboard/matching"), await alamat());
cek("dealer: rencana ekspansi tertutup", await tanpaAkses("/dashboard/plans"), await alamat());
cek("dealer: Portfolio Optimization tertutup", await tanpaAkses("/dashboard/portfolio"), await alamat());
await keluar();

// =========================================================== officer: sisi NFR, Portfolio Optimization
cek("login officer", await masuk(OFFICER), await alamat());
// Format Gerai (merek tenant kedua) belum punya brief terkonfirmasi. Dibuka oleh Officer karena pada alur penuh uji kontrak
// transfer PIC (CT-015, CT-016) sudah mengakhiri keanggotaan tenant02 di organisasinya, sehingga akun itu memang tidak boleh membukanya.
const [tanpaBrief] = await db.query("SELECT f.id FROM business_format f WHERE f.id = $1 AND NOT EXISTS (SELECT 1 FROM brief r WHERE r.format_id = f.id AND r.status = 'confirmed')", [FORMAT.gerai]);
await b.ke(ASAL + `/dashboard/matching/formats/${FORMAT.gerai}`, 2200);
await tungguSampai(`!!document.querySelector("[data-format-matching]")`, 15000);
cek("format tanpa brief terkonfirmasi: pencocokan ditahan, tombol jalankan tidak ada, tautan ke brief tersedia", !!tanpaBrief && (await data("[data-format-matching]", "hold")) !== "" && !(await b.nilai(`!!document.querySelector("[data-run-official]")`)) && (await b.nilai(`!!document.querySelector('a[href="/dashboard/brands/formats/${FORMAT.gerai}"]')`)), await data("[data-format-matching]", "hold"));
await b.ke(ASAL + "/dashboard/analysis", 2500);
cek("pengaturan analisis: officer membaca tanpa formulir terbit", (await data("[data-analysis]", "canPublish")) === "false" && (await b.nilai(`!document.querySelector("#weights-category") && !document.querySelector("#rubric-partner-reason") && !document.querySelector("#param-market-reason")`)) && (await b.nilai(teks(kamus["analysis.publish_manager_only"]))));
cek("officer: rencana tenant aktif tertutup untuk NFR", await tanpaAkses(jalurRencana));
cek("officer: hasil pencocokan sisi tenant tertutup untuk NFR", await tanpaAkses(`/dashboard/matching/runs/${idRun}`));
await b.ke(ASAL + `/dashboard/matching/formats/${FORMAT.booth}`, 2200);
const privat = dasar.brief.criteria.filter((c) => c.private).map((c) => c.criterion);
cek("format dilihat NFR: sisi NFR, syarat privat tenant ditandai tidak dipakai, nilainya tidak tampil", (await data("[data-format-matching]", "side")) === "nfr" && privat.length >= 1 && (await b.nilai(`!document.body.innerText.includes("54.321.000") && !document.querySelector("#whatif-maxAnnualRent")`)) && (await b.nilai(`[...document.querySelectorAll("[data-brief-basis] [data-criterion]")].filter(e => ${JSON.stringify(privat)}.includes(e.dataset.criterion)).every(e => e.innerText.includes(${JSON.stringify(kamus["matching.private_excluded"])}))`)), JSON.stringify(privat));
cek("format dilihat NFR: run resmi tenant sudah usang karena bobot diterbitkan ulang tidak tampak di riwayat NFR", await b.nilai(`!document.querySelector('[data-run-history] tr[data-run="${idRun}"]')`));
await b.nilai(`document.querySelector("[data-run-official] button").click()`);
cek("pencocokan oleh NFR: dijalankan pada sisi NFR", (await tungguSampai(`location.pathname.startsWith("/dashboard/matching/runs/") && !!document.querySelector("[data-run]")`, 30000)) && (await data("[data-run]", "runSide")) === "nfr", await alamat());
const idRunNfr = (await alamat()).split("/").pop().split("?")[0];
await b.ke(ASAL + `/dashboard/matching/runs/${idRunNfr}?city=${encodeURIComponent(kunciKota ?? "")}`, 2500);
const hasilNfr = await bacaHasil();
cek("pencocokan oleh NFR: syarat privat tenant tidak dipakai dan tidak muncul sebagai alasan", (await b.nilai(teks(kamus["matching.private_excluded_text"]))) && hasilNfr.length >= 3 && hasilNfr.every((h) => h.alasan.every((a) => !privat.includes(a.syarat))) && !(await b.nilai(`document.body.innerText.includes("54.321.000")`)), JSON.stringify(hasilNfr.map((h) => [h.kode, h.layak])));
await b.potretPenuh(`${KELUAR}/m3-hasil-nfr.png`, 6000);

await b.ke(ASAL + "/dashboard/portfolio", 2500);
const tingkat = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-levels] [data-level]")].map(e => [e.dataset.level, e.dataset.available]))`);
// Sejak M4 tingkat Commercial Opportunity ikut aktif (OPT-02); penilaiannya dibuat dari halaman peluang. Tingkat penawaran belum.
// Sejak M5 tingkat Commercial Offer ikut aktif (OPT-03, DEC-410): sasarannya satu versi penawaran nyata. Sampai M4 tingkat ini belum tersedia.
cek("Portfolio Optimization: tiga tingkat disebut dan ketiganya aktif (tingkat penawaran sejak M5)", Object.keys(tingkat).length === 3 && tingkat.partner === "true" && tingkat.opportunity === "true" && tingkat.offer === "true", JSON.stringify(tingkat));
cek("Portfolio Optimization: dinyatakan terpisah dari Matching Score", await b.nilai(teks(kamus["portfolio.not_matching_score"])));
await halamanBersih("Portfolio Optimization");
// Masukan contoh hitung Paket 4: X = 80, 65, 90 dan Y = 100, 50, 0 dengan bobot 4/7, 2/7, 1/7.
const isiFaktor = async (awalan, nilai, jenis = "reported") => {
  // Nama isian memuat titik ("x.net_contribution"), jadi dipilih lewat atribut id, bukan "#id".
  for (const [nama, v] of Object.entries(nilai)) { await setel(`[id="${awalan}-${nama}"]`, v === null ? "" : String(v)); await setel(`[id="${awalan}-${nama}.kind"]`, jenis); await setel(`[id="${awalan}-${nama}.evidence"]`, v === null ? "" : "Uji: dokumen contoh hitung Paket 4."); }
};
const contoh = { "x.net_contribution": 80, "x.expansion_value": 65, "x.separate_savings": 90, "y.readiness": 100, "y.operational_resilience": 50, "y.strategic_fit": 0 };
await setel("#assessment-brandId", merekBooth.id);
await isiFaktor("assessment", contoh);
await kirimForm("#assessment-brandId");
cek("penilaian: dibuat oleh officer dan terbuka", await tungguSampai(`location.pathname.startsWith("/dashboard/portfolio/") && !!document.querySelector("[data-assessment]")`, 12000), await pesanGalat());
const jalurNilai = (await alamat()).split("?")[0];
const nilai = await b.nilai(`({ ...document.querySelector("[data-assessment]").dataset })`);
cek("contoh hitung: Economic Contribution 77,14 dan Partnership Viability 71,43, kuadran Prioritaskan", nilai.x === "77.14" && nilai.y === "71.43" && nilai.quadrant === "prioritize" && (await b.nilai(`document.querySelector("[data-score-x]").innerText.trim() === "77,14" && document.querySelector("[data-score-y]").innerText.trim() === "71,43"`)), JSON.stringify(nilai));
const sens = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-sensitivity] [data-sensitivity-row]")].map(r => [r.dataset.sensitivityRow, [r.dataset.score, r.dataset.shifted, r.querySelector("[data-quadrant]")?.dataset.quadrant]]))`);
cek("contoh hitung sensitivitas: bobot Y pertama turun 10% memberi 69,70 dan kuadran bergeser", sens["y.0.down"]?.[0] === "69.70" && sens["y.0.down"][1] === "true" && sens["y.0.down"][2] === "resolve_barriers" && Number(nilai.shifts) >= 1, JSON.stringify(sens["y.0.down"]));
const faktor = await b.nilai(`[...document.querySelectorAll("[data-factors] [data-factor]")].map(r => ({ k: r.dataset.factor, bobot: Number(r.dataset.weight), nilai: Number(r.dataset.value), andil: Number(r.dataset.contribution) }))`);
cek("penilaian: tiap faktor menampilkan bobot, nilai dan andil; jumlah andil sama dengan skor sumbu", faktor.length === 6 && dekat(faktor.filter((f) => f.k.startsWith("x.")).reduce((a, f) => a + f.andil, 0), 77.142857, 0.001) && dekat(faktor.filter((f) => f.k.startsWith("y.")).reduce((a, f) => a + f.andil, 0), 71.428571, 0.001), JSON.stringify(faktor.map((f) => [f.k, f.andil])));
cek("penilaian: tahap awal, pembuat tidak dapat memvalidasi sendiri", nilai.stage === "preliminary" && (await data("[data-blockers]", "canValidate")) === "false" && !(await b.nilai(`!!document.querySelector("#validate-reason")`)), await data("[data-blockers]", "blockers"));
await setel("#scenario-name", "Tiga outlet tahun pertama");
await setel("#scenario-outlets", "3");
await setel("#scenario-annualRentPerOutlet", "60.000.000");
await kirimForm("#scenario-name");
cek("skenario ekonomi: tersimpan berlabel simulasi", await tungguSampai(`!!document.querySelector('[data-scenarios] [data-scenario="Tiga outlet tahun pertama"]')`, 10000), await pesanGalat());
const acuanNilai = await strategy.getAssessment(officer, jalurNilai.split("/").pop());
const keluaran = acuanNilai.scenarios.find((s) => s.name === "Tiga outlet tahun pertama")?.output;
const garis = await b.nilai(`(() => { const s = document.querySelector('[data-scenarios] [data-scenario="Tiga outlet tahun pertama"]'); const p = s.querySelector("[data-pertamina] [data-known]"), d = s.querySelector("[data-dealer] [data-known]"); return { pertamina: p && Number(p.dataset.known), dealer: d && Number(d.dataset.known), teks: s.innerText }; })()`);
cek("skenario ekonomi: kontribusi Pertamina dan pendapatan sewa dealer adalah dua baris terpisah dari read model", garis.pertamina === keluaran.pertaminaContribution.known && garis.dealer === keluaran.dealerRentalIncome.known && garis.pertamina !== garis.dealer && garis.dealer > 0, JSON.stringify([garis.pertamina, garis.dealer]));
cek("skenario ekonomi: skenario fee disebut dengan versi parameternya dan diberi label simulasi", garis.teks.includes(keluaran.feeScenario.label) && garis.teks.includes(keluaran.feeScenario.parameters) && garis.teks.includes(kamus["portfolio.value_kind.simulated"]) && (await b.nilai(teks(kamus["portfolio.simulation_title"]))), keluaran.feeScenario.parameters);
await b.potretPenuh(`${KELUAR}/m3-penilaian.png`, 7000);
await halamanBersih("penilaian");
// Faktor wajib kosong: skor ditahan, bukan dihitung dengan nol.
const merekLain = (await intelligence.listReaderBrands(officer)).find((x) => x.id !== merekBooth.id);
await b.ke(ASAL + "/dashboard/portfolio", 2500);
await setel("#assessment-brandId", merekLain.id);
await isiFaktor("assessment", { ...contoh, "x.net_contribution": null }, "estimated");
await kirimForm("#assessment-brandId");
await tungguSampai(`location.pathname.startsWith("/dashboard/portfolio/") && location.pathname !== ${JSON.stringify(jalurNilai)} && !!document.querySelector("[data-assessment]")`, 12000);
const ditahan = await b.nilai(`({ ...document.querySelector("[data-assessment]")?.dataset })`);
cek("faktor wajib kosong: skor ditahan dan sumbu itu tanpa angka, bukan nol", ditahan.quadrant === "withheld" && ditahan.x === "" && (await b.nilai(`!!document.querySelector('[data-factor="x.net_contribution"][data-value=""]')`)) && (await b.nilai(`document.querySelectorAll("[data-assessment] [data-reason]").length >= 1`)), JSON.stringify(ditahan));
cek("faktor perkiraan tanpa bukti: validasi terhalang dengan alasannya", (await data("[data-blockers]", "blockers")) !== "", await data("[data-blockers]", "blockers"));
await b.ke(ASAL + "/dashboard/portfolio", 2500);
const titik = await b.nilai(`({ grafik: document.querySelector("[data-quadrant-chart]")?.dataset.points, ambang: document.querySelector("[data-quadrant-chart]")?.dataset.threshold, baris: [...document.querySelectorAll("[data-assessments] tr[data-assessment]")].map(r => [r.dataset.quadrant, r.dataset.stage, r.dataset.x]) })`);
cek("kuadran: grafik memuat penilaian yang berskor, yang ditahan tercantum di tabel tanpa titik berangka", titik.baris.length >= 2 && titik.ambang === "70" && titik.baris.some((r) => r[0] === "prioritize") && titik.baris.some((r) => r[0] === "withheld" && r[2] === ""), JSON.stringify(titik));
await b.potretPenuh(`${KELUAR}/m3-portfolio.png`, 5200);
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["portfolio", "/dashboard/portfolio"], ["penilaian", jalurNilai], ["pengaturan-analisis", "/dashboard/analysis"]]) {
  await b.ke(ASAL + jalur, 2500);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
  await b.potretPenuh(`${KELUAR}/m3-ponsel-${nama}.png`, 4200);
}
await b.ukuran(1440, 900);
await keluar();

// =========================================================== manager: validasi oleh orang lain
cek("login manager kedua", await masuk(MANAGER), await alamat());
await b.ke(ASAL + "/dashboard/analysis", 2500);
const versiBobot = Number(await data(`[data-weight-category="${merekBooth.category}"]`, "weightVersion"));
const isiBobot = async (angka) => { await setel("#weights-category", merekBooth.category); for (const [i, k] of intelligence.INDICATORS.entries()) await setel(`#weights-${k}`, String(angka[i])); await setel("#weights-label", "approved"); await setel("#weights-reason", "Uji: bobot dari lokakarya kategori."); await kirimForm("#weights-reason"); };
await isiBobot([30, 20, 30, 10, 5]);
cek("bobot berjumlah 95: ditolak dan versi tidak berubah", (await tungguSampai(`[...document.querySelectorAll("[role=alert]")].some(e => e.textContent.trim().length > 0)`)) && (await db.query("SELECT max(version_no)::int AS v FROM weight_set WHERE category = $1", [merekBooth.category]))[0].v === versiBobot, await pesanGalat());
await b.ke(ASAL + "/dashboard/analysis", 2500);
await isiBobot([30, 20, 30, 10, 10]);
cek("bobot berjumlah 100: versi baru terbit dan tidak lagi berlabel contoh", await tungguSampai(`document.querySelector('[data-weight-category="${merekBooth.category}"]')?.dataset.weightVersion === "${versiBobot + 1}" && document.querySelector('[data-weight-category="${merekBooth.category}"]').dataset.weightLabel === "approved"`, 10000), await pesanGalat());
await b.ke(ASAL + jalurNilai, 2500);
cek("validasi: manager yang bukan pembuat dapat memvalidasi penilaian tanpa penghalang", (await data("[data-blockers]", "canValidate")) === "true" && (await data("[data-blockers]", "blockers")) === "");
await setel("#validate-reason", "Uji: bukti tiap faktor sudah diperiksa.");
await kirimForm("#validate-reason");
cek("validasi: tahap menjadi tervalidasi dengan nama pemvalidasi", await tungguSampai(`document.querySelector("[data-assessment]")?.dataset.stage === "validated"`, 10000), await pesanGalat());
await keluar();

// =========================================================== tenant: run lama menjadi usang
cek("login tenant kembali", await masuk(TENANT1), await alamat());
await b.ke(ASAL + `/dashboard/matching/runs/${idRun}`, 2500);
cek("run resmi lama ditandai usang setelah bobot kategori diterbitkan ulang; hasilnya tetap tersimpan", (await data("[data-run]", "runStale")) === "weights_changed" && (await b.nilai(teks(kamus["matching.stale_title"]))) && Number(await data("[data-run]", "runTotal")) === Number(run.summary.candidates), await data("[data-run]", "runStale"));
cek("tenant: hasil pencocokan sisi NFR tertutup", await tanpaAkses(`/dashboard/matching/runs/${idRunNfr}`));
cek("tenant: penilaian Portfolio Optimization tertutup", await tanpaAkses(jalurNilai));
await keluar();

console.log("\nGALAT KONSOL:", b.galat.length ? "\n  " + [...new Set(b.galat)].join("\n  ") : "tidak ada");
console.log(`\nM3: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || b.galat.length ? 1 : 0;
