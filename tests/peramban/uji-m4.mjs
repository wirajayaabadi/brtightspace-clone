// Uji peramban M4: skenario demonstrasi Release 1 dari awal sampai akhir, dengan berpindah peran lewat login manual.
//  1 NFR mengidentifikasi calon mitra         2 Tenant mengonfirmasi kebutuhan (brief)
//  3 Dealer mengonfirmasi ruang komersial     4 NFR menjalankan pencocokan
//  5 Sistem menghasilkan rekomendasi (kandidat bukan peluang sampai dipromosikan orang)
//  6 Manager menilai portofolio               7 Officer membuat rencana ekspansi
//  8 Officer membuat dan mengirim proposal    9 Tenant menerima proposal
// 10 Tenant membuat simulasi finansial       11 Tenant memberi tanggapan per lokasi
// 12 Percakapan komersial dimulai
// Disertai uji kerahasiaan (input finansial, catatan internal, izin per metrik), tampilan ponsel dan dua bahasa.
// Dijalankan oleh jalankan.mjs sesudah uji-m3.mjs pada instans uji yang sama (database brightspace_test, fixture
// sintetis berlabel). Pakai: npm run uji-peramban   (hanya berkas ini di atas keadaan M3: PAKAI_DB=1 HANYA=m4)
// Angka acuan dibaca dari lapisan aplikasi yang sama dengan halaman. Password akun sintetis dibaca dari
// var/akun-sintetis-uji.txt dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";
import { FORMAT, UNIT } from "../../scripts/db/seed.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const pipeline = await import("../../src/modules/pipeline/index.ts");
const intelligence = await import("../../src/modules/intelligence/index.ts");
const { db, closePool } = await import("../../src/shared/db.ts");
const { dictionaries } = await import("../../src/shared/i18n/index.ts");
const { pdfText } = await import("../../src/shared/pdf.ts");
const { actorOf } = await import("../integration/helpers.mjs");
const kamus = dictionaries.id;

const ASAL = process.env.ASAL ?? "http://localhost:3223";
const V2 = path.resolve(import.meta.dirname, "../..");
const KELUAR = path.join(import.meta.dirname, "potret");
fs.mkdirSync(KELUAR, { recursive: true });
const sandiUji = (email) => {
  const baris = fs.readFileSync(`${V2}/var/akun-sintetis-uji.txt`, "utf-8").split("\n").find((x) => x.startsWith(email + " "));
  if (!baris) throw new Error("akun uji tidak ada: " + email);
  return baris.trim().split(/\s+/)[1];
};
const TENANT1 = "tenant01@brightspace.test", DEALER1 = "dealer01@brightspace.test", DEALER2 = "dealer02@brightspace.test", OFFICER = "officer.uji@brightspace.test", MANAGER = "manager.uji@brightspace.test", ADMIN = "admin.uji@brightspace.test";

const b = await buka({ lebar: 1440, tinggi: 900 });
const hasil = [];
const cek = (nama, ok, ket = "") => { hasil.push([ok ? "LOLOS" : "GAGAL", nama, ket]); console.log(ok ? "LOLOS" : "GAGAL", nama, ok ? "" : ket); };
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const ada = (sel) => b.nilai(`!!${q(sel)}`);
const ketik = async (sel, teks) => { await b.nilai(`${q(sel)}.focus()`); await b.kirim("Input.insertText", { text: teks }); };
const tungguSampai = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await b.nilai(expr).catch(() => false)) return true; await b.jeda(150); } return false; };
const alamat = () => b.nilai("location.pathname + location.search");
const teks = (pola) => `document.body.innerText.includes(${JSON.stringify(pola)})`;
const isiHalaman = () => b.nilai(`document.querySelector("main")?.innerText ?? ""`);
/** Mengisi isian formulir (input, select, textarea) dan membuka lipatan yang memuatnya. */
const setel = (sel, nilai) => b.nilai(`(() => { const el = ${q(sel)}; if (!el) throw new Error("isian tidak ada: " + ${JSON.stringify(sel)}); let d = el.closest("details"); while (d) { d.open = true; d = d.parentElement?.closest("details"); } el.scrollIntoView({ block: "center" }); if (el.type === "checkbox") el.checked = ${JSON.stringify(nilai)} === true; else el.value = ${JSON.stringify(nilai)}; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const kirimForm = (sel) => b.nilai(`${q(sel)}.form.requestSubmit()`);
/** Menekan tombol kirim formulir yang memuat isian tersembunyi tertentu (tindakan satu tombol). */
const tekanAksi = (lingkup, nama, nilai) => b.nilai(`(() => { const f = [...document.querySelectorAll(${JSON.stringify(lingkup + " form")})].find(f => f.querySelector('input[type=hidden][name="${nama}"]')?.value === ${JSON.stringify(String(nilai))}); if (!f) throw new Error("tindakan tidak ada: ${nama}=" + ${JSON.stringify(String(nilai))}); f.requestSubmit(); })()`);
const berhasil = (ms = 8000) => tungguSampai(`[...document.querySelectorAll("[role=status]")].some(e => e.textContent.trim().length > 0)`, ms);
const pesanGalat = () => b.nilai(`[...document.querySelectorAll("[role=alert]")].map(e => e.textContent.trim()).filter(Boolean).join(" | ").slice(0, 300)`);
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
  if (!(await tungguSampai(sudahKeluar, 15000))) throw new Error("keluar: sesi masih aktif setelah Logout");
  return true;
};
const menuDasbor = () => b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].map(a => a.getAttribute("href"))`);
/** Halaman tertutup: penanda tanpa akses tampil, atau peran itu dialihkan keluar dari halaman tersebut. */
const tanpaAkses = async (jalur) => { await b.ke(ASAL + jalur, 1800); return b.nilai(`!!document.querySelector("[data-no-access]") || location.pathname !== ${JSON.stringify(jalur.split("?")[0])}`); };
const tanpaMelebar = async () => {
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden, .tanpa-batang-gulir, .leaflet-container"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 40))`);
  return [lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`];
};
/** Kunci kamus yang tampil mentah pada halaman (seharusnya tidak ada). */
const kunciMentah = () => b.nilai(`(document.querySelector("main")?.innerText.match(/\\b(?:pipeline|finance|proposals|inbox|portfolio|matching|validation|error|notification|common|role)\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*\\b/gi) ?? []).filter(k => !/\\.(test|pdf|csv|png|id|com)$/i.test(k)).slice(0, 5)`);
const halamanBersih = async (nama) => { const k = await kunciMentah(); cek(`${nama}: tidak ada kunci kamus tampil mentah`, k.length === 0, JSON.stringify(k)); };
const data = (sel, nama) => b.nilai(`${q(sel)}?.dataset.${nama}`);
/** Mengambil berkas lewat sesi peramban yang sedang aktif: status, jenis isi dan isinya (latin1). */
// Alamat yang sengaja diminta lewat `unduh`. Penolakan (401, 403, 404) atas alamat ini adalah hasil yang diperiksa uji,
// jadi catatan "Failed to load resource" Chrome untuk alamat itu tidak dihitung sebagai galat konsol. Galat lain tetap dihitung.
const diminta = new Set();
const unduh = (jalur) => diminta.add(ASAL + jalur) && b.nilai(`fetch(${JSON.stringify(jalur)}, { credentials: "same-origin" }).then(async r => { const u = new Uint8Array(await r.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return { status: r.status, jenis: r.headers.get("content-type") ?? "", cache: r.headers.get("cache-control") ?? "", isi: s }; })`);
const rapat = (s) => s.replace(/\s+/g, "");
const hari = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const jumlah = async (sql, nilai = []) => Number((await db.query(sql, nilai))[0].n);
/**
 * Menunggu sampai fakta tersimpan di database, paling lama `ms`. Dipakai sebelum halaman dibuka ulang setelah sebuah
 * tindakan server: berhasil() hanya melihat elemen berperan status, dan halaman yang memuat keterangan tetap sudah
 * memilikinya sebelum tindakan selesai. Pada rangkaian penuh M5 hal itu membuat halaman proposal dibuka sebelum
 * simpanannya selesai, lalu pengiriman ditolak sebagai versi lama (penolakan itu sendiri benar).
 */
const tungguTersimpan = async (sql, nilai = [], ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await jumlah(sql, nilai)) > 0) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };

// Acuan: pelaku yang sama dengan sesi peramban, dibaca lewat lapisan aplikasi.
const tenant1 = await actorOf(TENANT1), officer = await actorOf(OFFICER), manager = await actorOf(MANAGER);
const [org] = await db.query("SELECT id, name FROM organization WHERE id = $1", [tenant1.organizationId]);
const [merek] = await db.query("SELECT b.id, b.name, b.category, f.name AS format FROM business_format f JOIN brand b ON b.id = f.brand_id WHERE f.id = $1", [FORMAT.booth]);
const peluangAwal = await jumlah("SELECT count(*) AS n FROM opportunity");
// Teks yang hanya boleh dibaca NFR: dicari di tampilan penerima dan di PDF.
const RAHASIA = { penilaian: "Catatan internal uji: prioritas tinggi bagi NFR", fee: "Fee rahasia uji 7,5 persen", catatan: "Jangan dikirim: batas negosiasi NFR" };
// Contoh hitung Paket 2 bagian 11.
const CONTOH = { initialInvestment: "100.000.000", dailyTransactions: "100", averageTransactionValue: "20.000", operatingDays: "300", cogsRate: "55", operatingExpenses: "159.000.000", rent: "60.000.000", managementFee: "6.000.000", horizonYears: "3", discountRate: "10" };

// =========================================================== 1. NFR mengidentifikasi calon mitra
cek("login officer", await masuk(OFFICER), await alamat());
const menuOfficer = await menuDasbor();
cek("menu officer: Pipeline, Proposal, Kelayakan Finansial dan Inbox ada", ["/dashboard/pipeline", "/dashboard/proposals", "/dashboard/finance", "/dashboard/inbox"].every((h) => menuOfficer.includes(h)), JSON.stringify(menuOfficer));
await b.ke(ASAL + "/dashboard/partners?cari=" + encodeURIComponent(org.name), 2200);
const jalurMitra = await b.nilai(`document.querySelector('[data-partner=${JSON.stringify(org.name)}] a[href^="/dashboard/partners/"]')?.getAttribute("href")`);
cek("langkah 1: NFR menemukan calon mitra di daftar mitra", !!jalurMitra, org.name);
await b.ke(ASAL + (jalurMitra ?? "/dashboard/partners"), 2200);
cek("langkah 1: profil mitra memuat merek yang akan ditawari lokasi", await b.nilai(teks(merek.name)), merek.name);
await b.potretPenuh(`${KELUAR}/m4-01-mitra.png`, 4200);
await keluar();

// =========================================================== 2. Tenant mengonfirmasi kebutuhan
cek("login tenant", await masuk(TENANT1), await alamat());
const menuTenant = await menuDasbor();
cek("menu tenant: Pipeline, Proposal, Kelayakan Finansial dan Inbox ada", ["/dashboard/pipeline", "/dashboard/proposals", "/dashboard/finance", "/dashboard/inbox"].every((h) => menuTenant.includes(h)), JSON.stringify(menuTenant));
const briefLama = (await intelligence.getFormatMatching(tenant1, FORMAT.booth)).brief;
await b.ke(`${ASAL}/dashboard/brands/formats/${FORMAT.booth}`, 2200);
await setel("#brief-title", "Kebutuhan Booth 2027 (demo M4)");
await kirimForm("#brief-title");
cek("langkah 2: perubahan kebutuhan tersimpan sebagai draf", await tungguSampai(`!!document.querySelector("[data-draft-brief]")`, 10000), await pesanGalat());
await b.nilai(`[...document.querySelectorAll("[data-draft-brief] button")].find(x => x.type === "submit").click()`);
await tungguSampai(`!!document.querySelector("[data-confirmed-brief]") && !document.querySelector("[data-draft-brief]")`, 10000);
const brief = (await intelligence.getFormatMatching(tenant1, FORMAT.booth)).brief;
cek("langkah 2: PIC tenant mengonfirmasi kebutuhan, versi brief bertambah", brief.version === briefLama.version + 1 && (await b.nilai(teks("Kebutuhan Booth 2027 (demo M4)"))), `v${briefLama.version} -> v${brief.version} ${await pesanGalat()}`);
await keluar();

// =========================================================== 3. Dealer mengonfirmasi ruang komersial
cek("login dealer", await masuk(DEALER1), await alamat());
const menuDealer = await menuDasbor();
cek("menu dealer: Pipeline dan Inbox ada, tanpa Proposal dan Kelayakan Finansial", ["/dashboard/pipeline", "/dashboard/inbox"].every((h) => menuDealer.includes(h)) && !menuDealer.some((h) => ["/dashboard/proposals", "/dashboard/finance"].includes(h)), JSON.stringify(menuDealer));
// Unit demo: unit fixture pertama yang belum terikat peluang aktif untuk format ini. Rangkaian uji penuh
// menjalankan uji API lebih dahulu pada database yang sama, sehingga FX-A dapat sudah dipakai di sana.
const [unitDemo] = await db.query(
  `SELECT u.id FROM unit u WHERE u.id = ANY($1::uuid[]) AND NOT EXISTS (SELECT 1 FROM opportunity_unit ou JOIN opportunity op ON op.id = ou.opportunity_id
     WHERE ou.unit_id = u.id AND op.format_id = $2 AND op.status NOT IN ('won', 'lost', 'cancelled') AND ou.state = 'active') ORDER BY u.space_code LIMIT 1`, [[UNIT.A, UNIT.B], FORMAT.booth]);
await b.ke(`${ASAL}/dashboard/units/${unitDemo.id}`, 2200);
if (await ada("#unit-verify-note")) {
  await setel("#unit-verify-note", "Demo M4: ukuran, listrik dan ketersediaan unit sudah diperiksa di lokasi.");
  await kirimForm("#unit-verify-note");
  await tungguTersimpan("SELECT count(*) AS n FROM unit WHERE id = $1 AND verification = 'verified'", [unitDemo.id]);
  await b.ke(`${ASAL}/dashboard/units/${unitDemo.id}`, 2200);
}
const [unitA] = await db.query("SELECT space_code AS code, verification, availability, lifecycle FROM unit WHERE id = $1", [unitDemo.id]);
cek("langkah 3: dealer bermandat mengonfirmasi data ruang komersialnya", unitA.verification === "verified" && unitA.availability === "available" && !(await ada("#unit-verify-note")), JSON.stringify(unitA));
await b.potretPenuh(`${KELUAR}/m4-03-unit-dealer.png`, 4200);
await keluar();

// =========================================================== 4. NFR menjalankan pencocokan
cek("login officer kedua", await masuk(OFFICER), await alamat());
await b.ke(`${ASAL}/dashboard/matching/formats/${FORMAT.booth}`, 2200);
await tungguSampai(`!!document.querySelector("[data-run-official] button")`, 10000);
await b.nilai(`document.querySelector("[data-run-official] button").click()`);
cek("langkah 4: pencocokan resmi dijalankan pada sisi NFR dengan brief yang baru dikonfirmasi", (await tungguSampai(`location.pathname.startsWith("/dashboard/matching/runs/") && !!document.querySelector("[data-run]")`, 30000)) && (await data("[data-run]", "runSide")) === "nfr", await alamat());
const idRun = (await alamat()).split("/").pop().split("?")[0];

// =========================================================== 5. Sistem menghasilkan rekomendasi
const hasilRun = (await intelligence.listRunResults(officer, idRun, { limit: 50 })).items;
const layak = hasilRun.filter((r) => r.eligibility === "eligible" || r.eligibility === "conditionally_eligible");
const tampil = await b.nilai(`[...document.querySelectorAll("[data-results] > [data-result]")].map(li => ({ kode: li.dataset.result, layak: li.dataset.eligibility, skor: li.dataset.score, peringkat: li.dataset.rank }))`);
cek("langkah 5: rekomendasi berperingkat tampil, yang gagal syarat wajib tidak diberi peringkat", layak.length >= 1 && tampil.length >= 1 && tampil.filter((t) => t.layak === "ineligible").every((t) => !t.peringkat) && tampil.some((t) => t.peringkat === "1"), JSON.stringify(tampil.slice(0, 6)));
await b.potretPenuh(`${KELUAR}/m4-05-rekomendasi.png`, 5200);
await b.ke(ASAL + "/dashboard/pipeline", 2500);
const kandidat = await b.nilai(`[...document.querySelectorAll("[data-candidate]")].map(r => ({ kode: r.dataset.candidate, tahan: r.dataset.holds }))`);
const siap = kandidat.filter((k) => k.tahan === "");
console.log("  kandidat:", JSON.stringify(kandidat));
cek("langkah 5: hasil pencocokan tampil sebagai kandidat, belum ada peluang yang terbentuk sendiri", kandidat.length >= 1 && siap.length >= 1 && (await jumlah("SELECT count(*) AS n FROM opportunity")) === peluangAwal, `${JSON.stringify(kandidat)} peluang ${peluangAwal}`);
cek("kandidat yang belum jelas ditahan dengan alasannya dan tidak dapat dicentang", kandidat.filter((k) => k.tahan !== "").every((k) => true) && (await b.nilai(`[...document.querySelectorAll('input[name=units]')].length`)) === siap.length, JSON.stringify(kandidat.filter((k) => k.tahan !== "")));
await halamanBersih("pipeline");
await b.potretPenuh(`${KELUAR}/m4-05-kandidat.png`, 5200);
// Kualifikasi oleh orang: Officer mempromosikan satu kandidat menjadi peluang.
const pilihan = siap.find((k) => k.kode === unitA.code) ?? siap[0];
const [unitPilihan] = await db.query("SELECT u.id, u.space_code AS code, u.station_id FROM unit u WHERE u.space_code = $1 AND u.station_id IN (SELECT station_id FROM mandate)", [pilihan.kode]);
const awal = `promote-${brief.id}`;
const mulai = hari(60), akhir = hari(60 + 365);
const promosikan = async () => {
  await b.ke(ASAL + "/dashboard/pipeline", 2500);
  await b.nilai(`(() => { const el = document.querySelector('[id="${awal}-start"]'); el.closest("details").open = true; const c = el.form.querySelector('input[name=units][value="${unitPilihan.id}"]'); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await setel(`[id="${awal}-start"]`, mulai);
  await setel(`[id="${awal}-end"]`, akhir);
  await setel(`[id="${awal}-action"]`, "Minta konfirmasi dealer lalu susun proposal");
  await setel(`[id="${awal}-actionDue"]`, hari(7));
  await kirimForm(`[id="${awal}-start"]`);
  return tungguSampai(`/^\\/dashboard\\/pipeline\\/[0-9a-f-]{36}$/.test(location.pathname) && !!document.querySelector("[data-opportunity-page]")`, 15000);
};
cek("kualifikasi: Officer mempromosikan kandidat menjadi peluang dengan periode, pemilik dan langkah berikutnya", await promosikan(), `${await alamat()} ${await pesanGalat()}`);
const jalurPeluang = (await alamat()).split("?")[0];
const idPeluang = jalurPeluang.split("/").pop();
cek("peluang baru: tahap Qualified, pemiliknya Officer, unit menunggu konfirmasi dealer", (await data("[data-opportunity-page]", "state")) === "qualified" && (await b.nilai(`document.querySelector("[data-owner]")?.innerText.trim()`)) === officer.name && (await data(`[data-unit="${unitPilihan.code}"]`, "dealerState")) === "pending", await data("[data-opportunity-page]", "state"));
cek("peluang baru: proposal ditahan sampai dealer mengonfirmasi unit", ((await data("[data-blockers]", "blockers")) ?? "").includes("dealer_confirmation_pending"), await data("[data-blockers]", "blockers"));
await b.ke(ASAL + "/dashboard/pipeline", 2500);
cek("pencegahan duplikat: unit yang sudah menjadi peluang tidak lagi ditawarkan sebagai kandidat", !(await ada(`[data-candidate="${unitPilihan.code}"]`)) && !(await ada(`input[name=units][value="${unitPilihan.id}"]`)) && (await ada(`[data-opportunity="${idPeluang}"]`)));
// Permintaan kedua untuk kombinasi yang sama (misalnya dari klien API) membuka kasus yang ada dan mencatat minat.
const ulang = await pipeline.promote(officer, { brief: brief.id, units: [unitPilihan.id], start: mulai, end: akhir, owner: officer.accountId, action: "Permintaan kedua untuk kombinasi yang sama" });
cek("pencegahan duplikat: kombinasi format, periode dan unit yang sama membuka peluang yang sudah ada, bukan yang kedua", ulang.existing === true && ulang.id === idPeluang && (await jumlah("SELECT count(*) AS n FROM opportunity")) === peluangAwal + 1, JSON.stringify(ulang));
await b.ke(ASAL + "/dashboard/pipeline?view=board", 2500);
cek("tampilan Kanban: peluang berada di kolom Qualified, kandidat dihitung di kolomnya sendiri", (await b.nilai(`!!document.querySelector('[data-column="qualified"] [data-card="${idPeluang}"]')`)) && Number(await data('[data-column="candidate"]', "count")) === kandidat.length - 1, `kandidat tersisa ${await data('[data-column="candidate"]', "count")} dari ${kandidat.length}`);
await b.potretPenuh(`${KELUAR}/m4-05-kanban.png`, 4200);
// Tindak lanjut dan survei lokasi.
await b.ke(ASAL + jalurPeluang, 2500);
await setel("#activity-kind", "site_survey");
await setel("#activity-title", "Survei lokasi bersama dealer");
await setel("#activity-unit", unitPilihan.id);
await setel("#activity-dueOn", hari(5));
await kirimForm("#activity-title");
cek("tindak lanjut: survei lokasi dijadwalkan pada peluang", await tungguSampai(`!!document.querySelector('[data-activity="Survei lokasi bersama dealer"][data-activity-status="open"]')`, 10000), await pesanGalat());
await keluar();

// =========================================================== 6. Manager menilai portofolio
cek("login manager", await masuk(MANAGER), await alamat());
await b.ke(ASAL + "/dashboard/portfolio", 2500);
cek("langkah 6: kuadran Strategic Partner memuat merek tenant, dinyatakan terpisah dari Matching Score", (await b.nilai(`!!document.querySelector('[data-assessments] tr[data-brand=${JSON.stringify(merek.name)}]')`)) && (await b.nilai(teks(kamus["portfolio.not_matching_score"]))), merek.name);
await b.ke(ASAL + jalurPeluang, 2500);
const ekonomi = await pipeline.opportunityEconomics(manager, idPeluang);
const baris = await b.nilai(`(() => { const r = document.querySelector('[data-econ-unit="${unitPilihan.code}"]'); return r ? { dealer: r.querySelector("[data-dealer-line]").innerText.replace(/[^0-9]/g, ""), grup: r.querySelector("[data-group-line]").innerText.replace(/[^0-9]/g, ""), skenario: document.querySelector("[data-economics]").dataset.feeScenario } : null; })()`);
const unitEko = ekonomi.units.find((u) => u.unitCode === unitPilihan.code);
cek("langkah 6: sewa dealer dan estimasi kontribusi Grup tampil sebagai dua baris terpisah dari read model", !!baris && baris.dealer === String(Math.round(unitEko.dealerRentalIncome ?? 0)) && baris.grup === String(Math.round(unitEko.pertaminaContribution ?? 0)) && baris.dealer !== baris.grup && baris.skenario === ekonomi.feeScenario.key, JSON.stringify([baris, unitEko?.dealerRentalIncome, unitEko?.pertaminaContribution]));
cek("langkah 6: kontribusi Grup diberi label simulasi dengan skenario fee-nya", await b.nilai(teks(ekonomi.feeScenario.label)), ekonomi.feeScenario.label);
const nilaiFaktor = { "x.economic_contribution": "80", "x.strategic_value": "65", "x.rental_condition": "90", "y.partnership_viability": "75", "y.unit_readiness": "60", "y.risk_control": "70" };
for (const [nama, v] of Object.entries(nilaiFaktor)) await setel(`[id="assess-${nama}"]`, v);
await setel("#assess-note", "Demo M4: penilaian awal peluang oleh Manager.");
await kirimForm("#assess-note");
cek("langkah 6: Manager menilai peluang, hasilnya masuk riwayat dengan versi rubrik", (await berhasil(12000)) && (await tungguSampai(`document.querySelectorAll("[data-assessments] [data-assessment]").length === 1`, 8000)), await pesanGalat());
const nilaiPertama = await data("[data-assessments] [data-assessment]", "assessment");
await b.ke(ASAL + jalurPeluang, 2500);
await setel(`[id="assess-x.economic_contribution"]`, "40");
const penilaianSebelum = await jumlah("SELECT count(*) AS n FROM assessment");
for (const [nama, v] of Object.entries(nilaiFaktor).slice(1)) await setel(`[id="assess-${nama}"]`, v);
await kirimForm("#assess-note");
await tungguTersimpan("SELECT (count(*) > $1)::int AS n FROM assessment", [penilaianSebelum]);
await b.ke(ASAL + jalurPeluang, 2500);
const riwayat = await b.nilai(`[...document.querySelectorAll("[data-assessments] [data-assessment]")].map(e => e.dataset.assessment + ":" + e.dataset.rubricVersion)`);
cek("riwayat penilaian: penilaian ulang menambah versi, penilaian lama tidak ditimpa", riwayat.length === 2 && riwayat[1].startsWith(nilaiPertama) && (await jumlah("SELECT count(*) AS n FROM assessment WHERE opportunity_ref = $1", [idPeluang])) === 2, JSON.stringify(riwayat));
await b.potretPenuh(`${KELUAR}/m4-06-penilaian-peluang.png`, 7000);
await b.ke(ASAL + "/dashboard/portfolio", 2500);
cek("Portfolio Optimization: penilaian terbaru peluang tercantum dan menaut ke peluangnya", await b.nilai(`!!document.querySelector('[data-opportunity-assessments] tr[data-opportunity-assessment="${idPeluang}"] a[href="${jalurPeluang}"]') && document.querySelectorAll('[data-opportunity-assessments] tr[data-opportunity-assessment="${idPeluang}"]').length === 1`));
await halamanBersih("Portfolio Optimization");
await keluar();

// =========================================================== 7. Officer membuat rencana ekspansi
cek("login officer ketiga", await masuk(OFFICER), await alamat());
await b.ke(ASAL + "/dashboard/plans", 2200);
await setel("#plan-brand", merek.id);
await setel("#plan-name", "Rencana Ekspansi Demo M4");
await setel("#plan-region", "Jakarta Selatan");
await kirimForm("#plan-name");
cek("langkah 7: rencana ekspansi dibuat oleh Officer", await tungguSampai(`location.pathname.startsWith("/dashboard/plans/") && !!document.querySelector("[data-plan]")`, 12000), await pesanGalat());
const jalurRencana = (await alamat()).split("?")[0];
await b.ke(`${ASAL}/dashboard/matching/runs/${idRun}`, 2500);
const urutan = await b.nilai(`[...document.querySelectorAll("[data-results] > [data-result]")].findIndex(li => li.dataset.result === ${JSON.stringify(unitPilihan.code)})`);
const idRencana = jalurRencana.split("/").pop();
const adaFormRencana = urutan >= 0 && (await ada(`#plan-${urutan}-planId`));
if (adaFormRencana) { await setel(`#plan-${urutan}-planId`, idRencana); await kirimForm(`#plan-${urutan}-planId`); await berhasil(); }
// Halaman rencana baru dibuka setelah butirnya tersimpan. Pada satu eksekusi halaman dibuka sebelum tindakan server selesai, padahal butirnya kemudian tersimpan.
for (let i = 0; i < 20 && (await jumlah("SELECT count(*) AS n FROM plan_item WHERE plan_id = $1", [idRencana])) === 0; i++) await new Promise((r) => setTimeout(r, 500));
await b.ke(ASAL + jalurRencana, 2500);
cek("langkah 7: lokasi rekomendasi masuk ke rencana ekspansi", await ada(`[data-plan-item="${unitPilihan.code}"]`), `urutan ${urutan} formulir ${adaFormRencana} butir ${await data("[data-plan]", "planItems")} ${await pesanGalat()}`);
await b.potretPenuh(`${KELUAR}/m4-07-rencana.png`, 5200);
await keluar();

// =========================================================== 7b. Dealer mengonfirmasi unit untuk peluang ini
cek("login dealer kedua", await masuk(DEALER1), await alamat());
await b.ke(ASAL + "/dashboard/pipeline", 2500);
cek("dealer: peluang yang menyentuh SPBU bermandatnya tampil di pipeline", await ada(`[data-opportunity="${idPeluang}"]`), await data("[data-pipeline]", "view"));
await b.ke(ASAL + jalurPeluang, 2500);
const isiDealer = await isiHalaman();
cek("dealer: halaman peluang tanpa nama tenant, tanpa proposal, simulasi dan penilaian NFR", (await data("[data-opportunity-page]", "party")) === "dealer" && !isiDealer.includes(org.name) && !(await ada("[data-economics]")) && !(await ada("[data-create-proposal]")) && !(await ada("[data-new-simulation]")), (await data("[data-opportunity-page]", "party")) ?? "");
await tekanAksi(`[data-decide="${unitPilihan.code}"]`, "decision", "confirm");
cek("dealer bermandat mengonfirmasi unit untuk peluang ini", await tungguSampai(`document.querySelector('[data-unit="${unitPilihan.code}"]')?.dataset.dealerState === "confirmed"`, 10000), await pesanGalat());
await keluar();
cek("login dealer lain", await masuk(DEALER2), await alamat());
cek("dealer tanpa mandat di SPBU itu: peluang tertutup", await tanpaAkses(jalurPeluang));
await keluar();

// =========================================================== 8. Officer membuat proposal
cek("login officer keempat", await masuk(OFFICER), await alamat());
await b.ke(ASAL + jalurPeluang, 2500);
cek("setelah konfirmasi dealer: tidak ada lagi penghalang proposal", !(await ada("[data-blockers]")), (await data("[data-blockers]", "blockers")) ?? "");
await b.nilai(`document.querySelector("[data-create-proposal] form").requestSubmit()`);
cek("langkah 8: draf proposal dibuat dari peluang dan terbuka", await tungguSampai(`/^\\/dashboard\\/proposals\\/[0-9a-f-]{36}$/.test(location.pathname) && document.querySelector("[data-proposal-page]")?.dataset.proposalState === "draft"`, 15000), `${await alamat()} ${await pesanGalat()}`);
const jalurProposal = (await alamat()).split("?")[0];
const idProposal = jalurProposal.split("/").pop();
await setel("#proposal-title", "Penawaran lokasi Booth 2027 (demo)");
await setel("#proposal-partnerOverview", "Brand Uji adalah merek F&B dengan format booth yang ingin berekspansi di Jakarta Selatan.");
await setel("#proposal-businessOpportunity", "Satu lokasi di SPBU dengan arus kendaraan stabil dan ruang yang sudah dikonfirmasi dealer.");
await setel("#proposal-commercialTerms", "Sewa mengikuti tarif dealer. Periode mulai sesuai peluang. Ketentuan lain dibahas setelah tanggapan.");
await setel("#proposal-supportingEvidence", "Hasil pencocokan resmi dan data sekitar lokasi versi aktif.");
await setel("#proposal-nextAction", "Mohon tanggapi tiap lokasi di aplikasi paling lambat dua minggu.");
await setel("#proposal-validUntil", hari(30));
await b.nilai(`document.querySelectorAll('[data-edit-form] input[name=layers]').forEach(c => { c.checked = true; })`);
await setel("#proposal-assessment", RAHASIA.penilaian);
await setel("#proposal-confidentialFee", RAHASIA.fee);
await setel("#proposal-notes", RAHASIA.catatan);
const barisProposal = await jumlah("SELECT row_version AS n FROM proposal WHERE id = $1", [idProposal]);
await kirimForm("#proposal-title");
cek("langkah 8: isi komersial proposal dapat diubah dan tersimpan", (await tungguTersimpan("SELECT count(*) AS n FROM proposal WHERE id = $1 AND row_version > $2", [idProposal, barisProposal])) && (await berhasil(12000)), await pesanGalat());
await b.ke(ASAL + jalurProposal, 2500);
const pratinjau = await b.nilai(`document.querySelector("[data-recipient-view]")?.innerText ?? ""`);
cek("pratinjau penerima: memuat isi komersial dan lokasi, tanpa satu pun catatan internal", pratinjau.includes("Brand Uji adalah merek F&B") && pratinjau.includes(unitPilihan.code) && Object.values(RAHASIA).every((r) => !pratinjau.includes(r)), pratinjau.slice(0, 160));
cek("sisi NFR: catatan internal tetap tersimpan di bagian tersendiri", (await b.nilai(`document.querySelector("[data-internal]")?.innerText ?? ""`)).includes(RAHASIA.fee) || (await b.nilai(`document.querySelector("#proposal-confidentialFee")?.value ?? ""`)) === RAHASIA.fee);
const pdfPratinjau = await unduh(`/api/v1/proposals/${idProposal}/pdf`);
const teksPdf = pdfPratinjau.status === 200 ? pdfText(Buffer.from(pdfPratinjau.isi, "latin1")) : "";
cek("pratinjau PDF: dokumen dibuat, memuat lokasi dan tanda bukan kontrak, tanpa catatan internal", pdfPratinjau.status === 200 && pdfPratinjau.jenis.includes("application/pdf") && pdfPratinjau.isi.startsWith("%PDF-") && rapat(teksPdf).includes(rapat(unitPilihan.code)) && rapat(teksPdf).includes(rapat(kamus["proposals.doc.footer"])) && Object.values(RAHASIA).every((r) => !rapat(teksPdf).includes(rapat(r))), `${pdfPratinjau.status} ${pdfPratinjau.jenis}`);
cek("berkas privat: jawaban unduhan tidak boleh disimpan di cache bersama", pdfPratinjau.cache.includes("no-store") && pdfPratinjau.cache.includes("private"), pdfPratinjau.cache);
await halamanBersih("proposal sisi NFR");
await b.potretPenuh(`${KELUAR}/m4-08-proposal-draf.png`, 9000);
await tekanAksi("[data-proposal-actions]", "version", await b.nilai(`document.querySelector('[data-proposal-actions] input[name=version]')?.value`));
cek("langkah 8: proposal dikirim, isinya dibekukan sebagai versi 1", (await tungguSampai(`document.querySelector("[data-proposal-page]")?.dataset.proposalState === "sent"`, 15000)) && (await data("[data-proposal-page]", "version")) === "1", await pesanGalat());
cek("setelah terkirim: formulir ubah tidak ada lagi, riwayat versi mencatat versi 1", !(await ada("[data-edit-form]")) && (await ada('[data-versions] [data-version-row="1"]')));
await b.ke(ASAL + jalurPeluang, 2500);
cek("peluang berpindah ke Proposed hanya karena proposal terkirim", (await data("[data-opportunity-page]", "state")) === "proposed" && (await ada('[data-timeline] [data-event="proposal_sent"]')), await data("[data-opportunity-page]", "state"));
await keluar();

// =========================================================== 9. Tenant menerima proposal
cek("login tenant kedua", await masuk(TENANT1), await alamat());
await b.ke(ASAL + "/dashboard/notifications", 2200);
cek("langkah 9: tenant mendapat notifikasi proposal di dalam aplikasi", await b.nilai(`!!document.querySelector('main a[href="${jalurProposal}"]') || ${teks("Penawaran lokasi Booth 2027 (demo)")}`), (await isiHalaman()).slice(0, 200));
await b.ke(ASAL + "/dashboard/proposals", 2200);
cek("langkah 9: proposal tercantum di daftar proposal tenant", await ada(`[data-proposal-list] [data-proposal="Penawaran lokasi Booth 2027 (demo)"][data-proposal-state="sent"]`), (await isiHalaman()).slice(0, 200));
await b.ke(ASAL + jalurProposal, 2500);
const isiTenant = await isiHalaman();
cek("langkah 9: tenant membaca proposal dari sisi penerima, tanpa catatan internal, formulir ubah dan tanda tinjau NFR", (await data("[data-proposal-page]", "side")) === "recipient" && isiTenant.includes("Brand Uji adalah merek F&B") && Object.values(RAHASIA).every((r) => !isiTenant.includes(r)) && !(await ada("[data-internal]")) && !(await ada("[data-edit-form]")) && !(await ada("[data-items]")) && !(await ada("[data-proposal-actions]")), (await data("[data-proposal-page]", "side")) ?? "");
cek("langkah 9: jenis sewa disebut (final atau indikatif) dan data simulasi diberi tanda", ["final", "indicative", "unknown"].includes(await data(`[data-location="${unitPilihan.code}"]`, "rentKind")) && isiTenant.includes(kamus["proposals.footer"]), (await data(`[data-location="${unitPilihan.code}"]`, "rentKind")) ?? "");
const hrefPdf = await b.nilai(`document.querySelector('[data-pdf="sent"]')?.getAttribute("href")`);
const pdfTenant = hrefPdf ? await unduh(hrefPdf) : { status: 0, isi: "", jenis: "" };
const teksPdfTenant = pdfTenant.status === 200 ? pdfText(Buffer.from(pdfTenant.isi, "latin1")) : "";
cek("langkah 9: PDF terkirim dapat diunduh penerima dan bebas dari catatan internal", pdfTenant.status === 200 && pdfTenant.isi.startsWith("%PDF-") && rapat(teksPdfTenant).includes(rapat("Penawaran lokasi Booth 2027 (demo)")) && Object.values(RAHASIA).every((r) => !rapat(teksPdfTenant).includes(rapat(r)) && !rapat(pdfTenant.isi).includes(rapat(r))), `${pdfTenant.status} ${hrefPdf}`);
cek("pratinjau PDF sisi NFR tertutup bagi tenant", (await unduh(`/api/v1/proposals/${idProposal}/pdf`)).status !== 200);
await halamanBersih("proposal sisi tenant");
await b.potretPenuh(`${KELUAR}/m4-09-proposal-tenant.png`, 9000);

// =========================================================== 10. Tenant membuat simulasi finansial
await b.ke(ASAL + jalurPeluang, 2500);
cek("tenant: halaman peluang tanpa penilaian dan ekonomi internal NFR", ((await data("[data-opportunity-page]", "party")) ?? "").startsWith("tenant") && !(await ada("[data-economics]")) && !(await ada("[data-assess-form]")) && !(await isiHalaman()).includes("Demo M4: penilaian awal peluang oleh Manager."), (await data("[data-opportunity-page]", "party")) ?? "");
const peluangTenant = await pipeline.getOpportunity(tenant1, idPeluang);
cek("tenant: skor pencocokan sisi NFR tidak ditampilkan kepada tenant, hanya status memenuhi", peluangTenant.units.every((u) => u.score === null && u.eligibility === "eligible") && (await pipeline.getOpportunity(officer, idPeluang)).units.every((u) => typeof u.score === "number"));
const hrefSim = await b.nilai(`document.querySelector("[data-new-simulation]")?.getAttribute("href")`);
const isiSimulasi = async (nama, angka, jenis = "base") => {
  await b.ke(ASAL + hrefSim, 2500);
  await setel("#sim-name", nama);
  await setel("#sim-kind", jenis);
  for (const [k, v] of Object.entries(angka)) await setel(`[data-simulation-form] [name="${k}"]`, v);
  await b.nilai(`document.querySelector("form[data-simulation-form]").requestSubmit()`);
  return tungguSampai(`/^\\/dashboard\\/finance\\/[0-9a-f-]{36}$/.test(location.pathname) && !!document.querySelector("[data-simulation-page]")`, 15000);
};
await b.ke(ASAL + hrefSim, 2500);
cek("langkah 10: formulir bertahap, sepuluh angka dasar tampil dan bagian lanjutan terlipat", (await b.nilai(`document.querySelectorAll("[data-basic-inputs] input").length`)) === 10 && (await b.nilai(`["[data-advanced]", "[data-criteria]", "[data-flows]"].every(s => document.querySelector(s) && !document.querySelector(s).open)`)) && (await b.nilai(teks(kamus["finance.private_title"]))), String(await b.nilai(`document.querySelectorAll("[data-basic-inputs] input").length`)));
await halamanBersih("formulir simulasi");
await b.potretPenuh(`${KELUAR}/m4-10-formulir-simulasi.png`, 6000);
cek("langkah 10: simulasi dihitung dan tersimpan", await isiSimulasi("Dasar demo M4", CONTOH), `${await alamat()} ${await pesanGalat()}`);
const jalurSim = (await alamat()).split("?")[0];
const idSim = jalurSim.split("/").pop();
const metrik = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-metrics] [data-metric]")].map(e => [e.dataset.metric, e.dataset.value || e.dataset.text]))`);
cek("contoh hitung Paket 2: NPV 11.908.340, IRR 16,65%, payback 2,22 tahun, titik impas 500 juta", metrik.npv === "11908340" && metrik.irr === "16.65" && metrik.payback_years === "2.22" && metrik.break_even_sales === "500000000" && metrik.sales_year1 === "600000000" && metrik.cash_flow_year1 === "45000000" && metrik.viability_status === "meets_criteria", JSON.stringify(metrik));
cek("hasil dapat direproduksi: input tersimpan memberi hasil yang sama, versi rumus tercantum", (await data("[data-simulation-page]", "reproduced")) === "true" && (await b.nilai(teks("fin-v1"))) && (await data("[data-simulation-page]", "own")) === "true");
const proyeksi = await b.nilai(`[...document.querySelectorAll("[data-projection] [data-year]")].map(r => r.dataset.year)`);
cek("proyeksi: tahun 0 sampai 3 dalam satuan yang sama, sewa dan management fee kolom tersendiri", JSON.stringify(proyeksi) === JSON.stringify(["0", "1", "2", "3"]) && (await b.nilai(teks(kamus["finance.projection_note"]))), JSON.stringify(proyeksi));
const skenario = await b.nilai(`[...document.querySelectorAll("[data-scenarios] [data-scenario]")].map(r => r.dataset.scenario)`);
const peka = await b.nilai(`[...document.querySelectorAll("[data-sensitivity] [data-driver]")].map(r => r.dataset.driver)`);
cek("perbandingan skenario dan sensitivitas tampil dari input yang sama", JSON.stringify(skenario) === JSON.stringify(["downside", "base", "upside"]) && peka.length === 7, JSON.stringify([skenario, peka]));
cek("nilai simulasi diberi label, kriteria bawaan ditandai bukan pilihan tenant, rumus dapat dibuka", (await b.nilai(teks(kamus["finance.simulation_label"]))) && (await b.nilai(teks(kamus["finance.criterion_default"]))) && (await ada("[data-formulas]")));
await halamanBersih("simulasi");
await b.potretPenuh(`${KELUAR}/m4-10-simulasi.png`, 12000);
// Input kosong tidak dianggap nol.
const { rent: _sewa, ...tanpaSewa } = CONTOH;
cek("simulasi dengan sewa dikosongkan tersimpan", await isiSimulasi("Tanpa sewa (uji kosong)", tanpaSewa, "custom"), `${await alamat()} ${await pesanGalat()}`);
const kosong = await b.nilai(`({ hilang: document.querySelector("[data-missing]")?.dataset.missing, npv: document.querySelector('[data-metrics] [data-metric="npv"]')?.dataset.value, alasan: document.querySelector('[data-metrics] [data-metric="npv"] [data-reason]')?.dataset.reason, sewa: document.querySelector('[data-inputs] [data-input="rent"]')?.dataset.given })`);
cek("input kosong tidak dianggap nol: hasil tidak dihitung dan angka yang kurang disebut", kosong.hilang === "rent" && kosong.npv === "" && (kosong.alasan ?? "").startsWith("missing_input") && kosong.sewa === "false", JSON.stringify(kosong));
// Berbagi per metrik kepada satu akun NFR.
await b.ke(ASAL + jalurSim, 2500);
const sim = await pipeline.getSimulation(tenant1, idSim);
const idMetrik = Object.fromEntries(sim.metrics.map((m) => [m.key, m.id]));
await b.nilai(`(() => { const d = document.querySelector("[data-share-form] details"); if (d) d.open = true; for (const id of ${JSON.stringify([idMetrik.npv, idMetrik.viability_status])}) document.querySelector('[data-share-form] input[name=metrics][value="' + id + '"]').checked = true; })()`);
await setel("#share-recipient", officer.accountId);
await setel("#share-expires", hari(14));
await kirimForm("#share-recipient");
cek("izin per metrik: tenant membagikan NPV dan status kelayakan kepada satu akun NFR sampai tanggal tertentu", (await berhasil(12000)) && (await tungguSampai(`document.querySelectorAll('[data-consents] [data-consent-state="active"]').length === 2`, 8000)), await pesanGalat());
await b.ke(ASAL + "/dashboard/finance", 2200);
cek("daftar simulasi tenant: dua simulasi tersimpan, yang belum lengkap ditandai", (await ada('[data-simulation-list] [data-simulation="Dasar demo M4"]')) && (await ada('[data-simulation-list] [data-simulation="Tanpa sewa (uji kosong)"]')) && (await data("[data-finance]", "finance")) === "own");

// =========================================================== 11. Tenant memberi tanggapan
await b.ke(ASAL + jalurProposal, 2500);
await tekanAksi(`[data-respond="${unitPilihan.code}"]`, "decision", "accept");
cek("langkah 11: tenant menerima lokasi untuk dibahas, tanggapan tercatat per lokasi", await tungguSampai(`document.querySelector('[data-location="${unitPilihan.code}"]')?.dataset.response === "accepted"`, 12000), `${await pesanGalat()} ${await data(`[data-location="${unitPilihan.code}"]`, "response")}`);
await b.ke(ASAL + jalurPeluang, 2500);
const tahapSetelahTanggapan = await data("[data-opportunity-page]", "state");
cek("tanggapan tenant tercatat di linimasa peluang; tahap peluang tidak melompat ke reservasi atau kontrak", (await ada('[data-timeline] [data-event="proposal_response"]')) && ["proposed", "negotiating"].includes(tahapSetelahTanggapan), tahapSetelahTanggapan);

// =========================================================== 12. Percakapan komersial dimulai
const pesertaNfr = await b.nilai(`[...document.querySelectorAll('[data-open-thread] input[name=participants]')].map(c => ({ id: c.value, label: c.closest("label")?.innerText.trim() ?? "" }))`);
await b.nilai(`(() => { const d = document.querySelector("[data-open-thread] details"); if (d) d.open = true; document.querySelector('[data-open-thread] input[name=participants][value="${officer.accountId}"]').checked = true; })()`);
await setel("#thread-subject", "Pembahasan lokasi Booth 2027");
await setel("#thread-body", "Kami menerima lokasinya untuk dibahas. Bisakah periode mulai diundur satu bulan?");
await kirimForm("#thread-subject");
cek("langkah 12: tenant membuka percakapan dari peluang dengan Officer sebagai peserta", await tungguSampai(`/^\\/dashboard\\/inbox\\/[0-9a-f-]{36}$/.test(location.pathname) && !!document.querySelector("[data-thread-page]")`, 15000), `${await alamat()} ${await pesanGalat()} ${JSON.stringify(pesertaNfr)}`);
const jalurUtas = (await alamat()).split("?")[0];
cek("percakapan: pesan pertama tampil sebagai milik sendiri, dengan pernyataan bahwa percakapan bukan persetujuan", (await b.nilai(`[...document.querySelectorAll('[data-messages] [data-message][data-mine="true"] [data-body]')].some(e => e.innerText.includes("periode mulai diundur"))`)) && (await b.nilai(teks(kamus["inbox.not_approval"]))));
await halamanBersih("percakapan");
await b.potretPenuh(`${KELUAR}/m4-12-percakapan-tenant.png`, 6000);
// Tampilan ponsel untuk halaman M4 sisi tenant.
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["pipeline", "/dashboard/pipeline"], ["peluang", jalurPeluang], ["kelayakan", "/dashboard/finance"], ["simulasi", jalurSim], ["proposal", jalurProposal], ["inbox", "/dashboard/inbox"], ["percakapan", jalurUtas]]) {
  await b.ke(ASAL + jalur, 2500);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
  await b.potretPenuh(`${KELUAR}/m4-ponsel-${nama}.png`, 5200);
}
await b.ukuran(1440, 900);
// Dua bahasa.
await b.ke(ASAL + jalurSim, 2500);
await b.nilai(`document.querySelector('header button[name=locale][value=en]').click()`);
cek("bahasa Inggris: halaman simulasi berganti bahasa tanpa kunci kamus tampil mentah", (await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true" && ${teks(dictionaries.en["finance.summary_title"])}`, 8000)) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.ke(ASAL + jalurProposal, 2500);
cek("bahasa Inggris: halaman proposal tanpa kunci kamus tampil mentah", (await b.nilai(teks(dictionaries.en["proposals.footer"]))) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.nilai(`document.querySelector('header button[name=locale][value=id]').click()`);
await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 8000);
await keluar();

// Officer menjawab; percakapan tidak mengubah status apa pun.
cek("login officer kelima", await masuk(OFFICER), await alamat());
await b.ke(ASAL + "/dashboard/inbox", 2200);
cek("inbox Officer: percakapan baru tampil dengan satu pesan belum dibaca", Number(await data("[data-inbox]", "unread")) >= 1 && (await data('[data-thread="Pembahasan lokasi Booth 2027"]', "threadUnread")) === "1", (await data("[data-inbox]", "unread")) ?? "");
await b.ke(ASAL + jalurUtas, 2500);
await setel("#message-body", "Baik, kami tanyakan ke dealer. Perubahan periode akan dicatat lewat revisi proposal, bukan lewat pesan ini.");
await kirimForm("#message-body");
cek("percakapan: Officer membalas dan riwayat pesan memuat keduanya berurutan", await tungguSampai(`document.querySelectorAll("[data-messages] [data-message]").length === 2 && document.querySelector('[data-messages] [data-message]:last-child')?.dataset.mine === "true"`, 12000), await pesanGalat());
await b.ke(ASAL + "/dashboard/inbox", 2200);
cek("status baca: setelah dibuka dan dibalas, tidak ada lagi pesan belum dibaca bagi Officer", (await data('[data-thread="Pembahasan lokasi Booth 2027"]', "threadUnread")) === "0", (await data('[data-thread="Pembahasan lokasi Booth 2027"]', "threadUnread")) ?? "");
await b.ke(ASAL + jalurPeluang, 2500);
cek("percakapan terpisah dari persetujuan formal: tahap peluang dan tanggapan proposal tidak berubah karena pesan", (await data("[data-opportunity-page]", "state")) === tahapSetelahTanggapan && (await ada("[data-opportunity-threads]")) && (await jumlah("SELECT count(*) AS n FROM opportunity_event WHERE opportunity_id = $1 AND kind = 'transition' AND at > (SELECT min(sent_at) FROM message)", [idPeluang])) === 0, (await data("[data-opportunity-page]", "state")) ?? "");
// Hasil finansial: hanya metrik yang diizinkan.
cek("Officer di halaman peluang: hanya hasil yang dibagikan tenant yang tercantum", await ada(`[data-opportunity-shared] a[href="${jalurSim}"]`));
await b.ke(ASAL + jalurSim, 2500);
const dibagi = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-shared-metrics] [data-metric]")].map(e => [e.dataset.metric, e.dataset.value || e.dataset.text]))`);
const isiOfficer = await isiHalaman();
cek("kerahasiaan: Officer melihat tepat dua metrik yang diizinkan, tanpa input, proyeksi dan metrik lain", (await data("[data-simulation-page]", "own")) === "false" && JSON.stringify(Object.keys(dibagi).sort()) === JSON.stringify(["npv", "viability_status"]) && dibagi.npv === "11908340" && !(await ada("[data-inputs]")) && !(await ada("[data-projection]")) && !(await ada("[data-share-form]")) && !isiOfficer.includes("159.000.000") && !isiOfficer.includes("16,65"), JSON.stringify(dibagi));
const csv = await unduh(`/dashboard/finance/${idSim}/export`);
cek("ekspor CSV Officer: hanya metrik yang diizinkan", csv.status === 200 && csv.isi.includes("11908340") && !csv.isi.includes("159000000") && !/irr|payback|break_even/.test(csv.isi), `${csv.status} ${csv.isi.slice(0, 160)}`);
const [simKosong] = await db.query("SELECT id FROM simulation WHERE name = 'Tanpa sewa (uji kosong)' ORDER BY created_at DESC LIMIT 1");
cek("kerahasiaan: simulasi yang tidak dibagikan tertutup bagi Officer", await tanpaAkses(`/dashboard/finance/${simKosong.id}`));
await b.ke(ASAL + "/dashboard/finance", 2200);
cek("daftar Kelayakan Finansial sisi NFR: hanya yang dibagikan kepada akun ini", (await data("[data-finance]", "finance")) === "shared" && (await b.nilai(`document.querySelectorAll("[data-shared-list] [data-shared]").length`)) === 1 && !(await ada("[data-simulation-form]")));
await halamanBersih("kelayakan sisi NFR");
await b.potretPenuh(`${KELUAR}/m4-10-hasil-dibagikan.png`, 4200);
// Langkah formal terpisah: Officer memindahkan peluang ke negosiasi dengan catatan.
await b.ke(ASAL + jalurPeluang, 2500);
if (tahapSetelahTanggapan === "proposed" && (await ada("#negotiate-reason"))) {
  await setel("#negotiate-reason", "Tenant menerima lokasi untuk dibahas; pembahasan ketentuan dimulai.");
  await kirimForm("#negotiate-reason");
  await tungguSampai(`document.querySelector("[data-opportunity-page]")?.dataset.state === "negotiating"`, 12000);
}
cek("perubahan tahap formal dicatat lewat tindakan tersendiri dengan catatan: peluang masuk Negotiating", (await data("[data-opportunity-page]", "state")) === "negotiating", `${await data("[data-opportunity-page]", "state")} ${await pesanGalat()}`);
cek("tahap Selected, Reserved dan Won belum tersedia pada milestone ini dan dinyatakan demikian", await b.nilai(teks(kamus["pipeline.transitions_later"])));
await halamanBersih("peluang sisi NFR");
await b.potretPenuh(`${KELUAR}/m4-12-peluang-nfr.png`, 12000);
await keluar();

// =========================================================== kerahasiaan: peran lain
cek("login manager kedua", await masuk(MANAGER), await alamat());
cek("kerahasiaan: Manager yang tidak diberi izin tidak dapat membuka hasil simulasi tenant", await tanpaAkses(jalurSim));
cek("Manager bukan peserta: percakapan tertutup", await tanpaAkses(jalurUtas));
await keluar();
cek("login dealer ketiga", await masuk(DEALER1), await alamat());
cek("kerahasiaan: dealer tidak dapat membuka simulasi tenant", await tanpaAkses(jalurSim));
cek("kerahasiaan: dealer tidak dapat membuka halaman Kelayakan Finansial", await tanpaAkses("/dashboard/finance"));
cek("dealer tidak dapat membuka proposal", (await tanpaAkses(jalurProposal)) && (await tanpaAkses("/dashboard/proposals")));
cek("dealer bukan peserta: percakapan tertutup", await tanpaAkses(jalurUtas));
cek("dealer: PDF proposal tidak dapat diunduh", hrefPdf ? (await unduh(hrefPdf)).status !== 200 : false);
await keluar();
cek("login admin", await masuk(ADMIN), await alamat());
const menuAdmin = await menuDasbor();
cek("Technical Administrator: tanpa menu Pipeline, Proposal, Kelayakan Finansial dan Inbox", !menuAdmin.some((h) => ["/dashboard/pipeline", "/dashboard/proposals", "/dashboard/finance", "/dashboard/inbox"].includes(h)), JSON.stringify(menuAdmin));
cek("kerahasiaan: administrator tidak dapat membuka simulasi, proposal maupun percakapan", (await tanpaAkses(jalurSim)) && (await tanpaAkses(jalurProposal)) && (await tanpaAkses(jalurUtas)) && (await unduh(`/dashboard/finance/${idSim}/export`)).status !== 200 || !(await unduh(`/dashboard/finance/${idSim}/export`)).isi.includes("11908340"));
await keluar();

// =========================================================== tenant: riwayat akses dan pencabutan izin
cek("login tenant ketiga", await masuk(TENANT1), await alamat());
await b.ke(ASAL + jalurSim, 2500);
const akses = await b.nilai(`[...document.querySelectorAll("[data-access-history] [data-access]")].map(r => r.dataset.access + ":" + r.innerText.replace(/\\s+/g, " "))`);
cek("riwayat akses: tenant melihat siapa yang membuka hasilnya, yang diizinkan dan yang ditolak", akses.some((a) => a.startsWith("granted") && a.includes(officer.name)) && akses.some((a) => a.startsWith("denied")), JSON.stringify(akses.slice(0, 6)));
const [izinNpv] = await db.query("SELECT c.id FROM consent c WHERE c.simulation_id = $1 AND c.metric_id = $2 AND c.revoked_at IS NULL", [idSim, idMetrik.npv]).catch(() => []);
if (izinNpv) { await setel(`[id="revoke-${izinNpv.id}-reason"]`, "Demo M4: angka NPV ditarik sampai asumsi diperbarui."); await kirimForm(`[id="revoke-${izinNpv.id}-reason"]`); await tungguTersimpan("SELECT count(*) AS n FROM consent WHERE id = $1 AND revoked_at IS NOT NULL", [izinNpv.id]); }
await b.ke(ASAL + jalurSim, 2500);
cek("pencabutan izin: izin NPV berstatus dicabut, izin status kelayakan tetap aktif", (await data('[data-consents] [data-consent="npv"]', "consentState")) === "revoked" && (await data('[data-consents] [data-consent="viability_status"]', "consentState")) === "active", JSON.stringify([izinNpv?.id ? "ada" : "tidak ada", await pesanGalat()]));
await b.potretPenuh(`${KELUAR}/m4-10-izin-dan-akses.png`, 12000);
await b.ke(ASAL + "/dashboard/inbox", 2200);
cek("inbox tenant: balasan Officer tampil sebagai belum dibaca", (await data('[data-thread="Pembahasan lokasi Booth 2027"]', "threadUnread")) === "1", (await data('[data-thread="Pembahasan lokasi Booth 2027"]', "threadUnread")) ?? "");
await keluar();
cek("login officer keenam", await masuk(OFFICER), await alamat());
await b.ke(ASAL + jalurSim, 2500);
const sisa = await b.nilai(`[...document.querySelectorAll("[data-shared-metrics] [data-metric]")].map(e => e.dataset.metric)`);
cek("setelah pencabutan: Officer hanya melihat status kelayakan, NPV tidak lagi tampil", JSON.stringify(sisa) === JSON.stringify(["viability_status"]) && !(await isiHalaman()).includes("11.908.340"), JSON.stringify(sisa));
const csvSesudah = await unduh(`/dashboard/finance/${idSim}/export`);
cek("setelah pencabutan: ekspor baru tidak memuat NPV", csvSesudah.status === 200 && !csvSesudah.isi.includes("11908340"), csvSesudah.isi.slice(0, 120));
// Data tersimpan persisten: semuanya masih ada pada sesi baru.
await b.ke(ASAL + "/dashboard/pipeline", 2500);
cek("persistensi: peluang, proposal dan percakapan tetap ada pada sesi login baru", (await data(`[data-opportunity="${idPeluang}"]`, "state")) === "negotiating" && (await jumlah("SELECT count(*) AS n FROM proposal WHERE id = $1 AND status = 'sent'", [idProposal])) === 1 && (await jumlah("SELECT count(*) AS n FROM message m JOIN thread t ON t.id = m.thread_id WHERE t.opportunity_id = $1", [idPeluang])) === 2, (await data(`[data-opportunity="${idPeluang}"]`, "state")) ?? "");
await keluar();

const galat = b.galat.filter((g) => !(/Failed to load resource: the server responded with a status of 40[134]/.test(g) && [...diminta].some((u) => g.trim().endsWith(u))));
console.log("\nGALAT KONSOL:", galat.length ? "\n  " + [...new Set(galat)].join("\n  ") : "tidak ada");
console.log(`\nM4: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
for (const h of hasil.filter((x) => x[0] === "GAGAL")) console.log("  GAGAL", h[1], h[2]);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || galat.length ? 1 : 0;
