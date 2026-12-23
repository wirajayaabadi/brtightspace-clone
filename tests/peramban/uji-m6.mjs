// Uji peramban M6: pemantauan outlet, kontribusi ekonomi, laporan, atribusi dan dashboard per peran, dengan berpindah peran lewat login manual.
//  1 Manager: dashboard peran, laporan portofolio dengan rincian yang jumlahnya cocok, tanggal sebelum catatan pertama
//  2 Tenant 01: persiapan outlet, pembukaan, pengamatan tanpa omzet dan dengan omzet privat, isu, rencana perpanjangan, ponsel, dua bahasa
//  3 Dealer: outlet di SPBU-nya tanpa omzet tenant dan tanpa catatan ekonomi; laporan tertutup
//  4 Officer: isu ditangani, atribusi (yang tidak didukung jejak ditolak), hak Pertamina, penerimaan dari dua sumber dihitung satu kali, penerimaan ditahan
//  5 Manager: rekonsiliasi, pengingat kontrak, laporan ekonomi, pipeline dan atribusi
//  6 Pihak luar dan administrator: outlet, laporan dan API laporan tertutup
// Dijalankan oleh jalankan.mjs sesudah uji-m5.mjs pada instans uji yang sama (database brightspace_test, fixture
// sintetis berlabel). Pakai: npm run uji-peramban   (hanya berkas ini di atas keadaan M5: PAKAI_DB=1 HANYA=m6)
// Password akun sintetis dibaca dari var/akun-sintetis-uji.txt dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";
import { BRAND } from "../../scripts/db/seed.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const { db, closePool } = await import("../../src/shared/db.ts");
const { dictionaries } = await import("../../src/shared/i18n/index.ts");
const { actorOf, station } = await import("../integration/helpers.mjs");
const { briefFor, makeUnit, smallMarketGroup } = await import("../integration/m5-helpers.mjs");
const { contractFromLead, shift, year } = await import("../integration/m6-helpers.mjs");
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
/** Mengisi isian formulir (input, select, textarea, kotak centang) dan membuka lipatan yang memuatnya. */
const setel = (sel, nilai) => b.nilai(`(() => { const el = ${q(sel)}; if (!el) throw new Error("isian tidak ada: " + ${JSON.stringify(sel)}); let d = el.closest("details"); while (d) { d.open = true; d = d.parentElement?.closest("details"); } el.scrollIntoView({ block: "center" }); if (el.type === "checkbox") { if (el.checked !== ${JSON.stringify(nilai === true)}) el.click(); return true; } const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(String(nilai))}); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
const kirimForm = (sel) => b.nilai(`${q(sel)}.form.requestSubmit()`);
/** Menekan tombol kirim formulir yang memuat isian tersembunyi tertentu (tindakan satu tombol). */
const tekanAksi = (lingkup, nama, nilai) => b.nilai(`(() => { const f = [...document.querySelectorAll(${JSON.stringify(lingkup + " form")})].find(f => f.querySelector('input[type=hidden][name="${nama}"]')?.value === ${JSON.stringify(String(nilai))}); if (!f) throw new Error("tindakan tidak ada: ${nama}=" + ${JSON.stringify(String(nilai))}); f.requestSubmit(); return true; })()`);
const pesanGalat = () => b.nilai(`[...document.querySelectorAll("[role=alert]")].map(e => e.textContent.trim()).filter(Boolean).join(" | ").slice(0, 300)`);
const pesanStatus = () => b.nilai(`[...document.querySelectorAll("[role=status]")].map(e => e.textContent.trim()).filter(Boolean).join(" | ").slice(0, 400)`);
const masuk = async (email, sandi) => {
  await b.ke(ASAL + "/?masuk=1", 1500);
  if (!(await tungguSampai(`document.querySelector("dialog")?.open === true && !!document.querySelector("#masuk-email")`, 15000))) throw new Error(`masuk ${email}: dialog login tidak terbuka (sesi sebelumnya masih aktif?)`);
  await ketik("#masuk-email", email);
  await ketik("#masuk-password", sandi ?? sandiUji(email));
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
const tanpaMelebar = async (lebar = 375) => {
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-auto, .overflow-hidden, .tanpa-batang-gulir, .leaflet-container"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 40))`);
  return [lebarDok <= lebar && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`];
};
/** Kunci kamus yang tampil mentah pada halaman (seharusnya tidak ada). */
const kunciMentah = () => b.nilai(`(document.querySelector("main")?.innerText.match(/\\b(?:bi|outlets|monitoring|watch|renewal|retention|expansion|issues|economics|reports|measures|attribution|contracts|pipeline|offers|validation|error|notification|common|role|workspace)\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*\\b/gi) ?? []).filter(k => !/\\.(test|pdf|csv|png|id|com)$/i.test(k)).slice(0, 6)`);
const halamanBersih = async (nama) => { const k = await kunciMentah(); cek(`${nama}: tidak ada kunci kamus tampil mentah`, k.length === 0, JSON.stringify(k)); };
/** Aksesibilitas: setiap isian yang terlihat pengguna punya label, dan setiap tombol punya nama. */
const berlabel = async (nama) => {
  const tanpa = await b.nilai(`[...document.querySelectorAll("main input:not([type=hidden]), main select, main textarea")].filter(el => !(el.labels?.length > 0) && !el.getAttribute("aria-label") && !el.closest("label")).map(el => el.name || el.id).slice(0, 5)`);
  const tombolKosong = await b.nilai(`[...document.querySelectorAll("main button, main a[href]")].filter(el => !(el.textContent.trim() || el.getAttribute("aria-label"))).length`);
  cek(`aksesibilitas ${nama}: setiap isian berlabel dan setiap tombol atau tautan bernama`, tanpa.length === 0 && tombolKosong === 0, `${JSON.stringify(tanpa)} tombol tanpa nama ${tombolKosong}`);
};
const data = (sel, nama) => b.nilai(`${q(sel)}?.dataset.${nama}`);
// Alamat yang sengaja diminta lewat `ambil`. Penolakan atas alamat ini adalah hasil yang diperiksa uji,
// jadi catatan "Failed to load resource" Chrome untuk alamat itu tidak dihitung sebagai galat konsol.
const diminta = new Set();
const ambil = (jalur) => diminta.add(ASAL + jalur) && b.nilai(`fetch(${JSON.stringify(jalur)}, { credentials: "same-origin" }).then(async r => ({ status: r.status, isi: (await r.text()).slice(0, 2000) }))`);
const jumlah = async (sql, nilai = []) => Number((await db.query(sql, nilai))[0].n);
const rp = (n) => new Intl.NumberFormat("id-ID").format(n);
const HARI_INI = new Date().toISOString().slice(0, 10);
const tile = (kunci) => b.nilai(`${q(`[data-role-dashboard] [data-tile="${kunci}"]`)}?.dataset.tileValue`);
const bagian = () => b.nilai(`[...document.querySelectorAll("[data-role-dashboard] [data-bi-section]")].map(s => s.dataset.biSection)`);
const dasborSiap = (peran) => tungguSampai(`!!document.querySelector('[data-role-dashboard="${peran}"]')`, 30000);

// Persiapan lewat lapisan aplikasi (fixture sintetis berlabel): tiga unit di SPBU Simulasi S1 dan dua kontrak aktif
// tenant 01 yang ditandatangani lewat use case M5. Kontrak A berasal dari lead luar platform (nfr_outbound) yang
// proposalnya diterima tenant di platform; kontrak C berakhir 25 hari lagi.
const tenant1 = await actorOf(TENANT1), dealer1 = await actorOf(DEALER1);
const s1 = await station("S1");
await smallMarketGroup();
const unitA = await makeUnit(s1.id, "M6-A", 48_000_000);
const unitC = await makeUnit(s1.id, "M6-C", 48_000_000);
const brief = (await briefFor(tenant1, BRAND.uji, "Kios Peramban M6", [unitA, unitC])).briefId;
const A = await contractFromLead(tenant1, brief, unitA, "nfr_outbound");
const C = await contractFromLead(tenant1, brief, unitC, undefined, { period: { start: year(0), end: shift(25) }, rent: 54_000_000 });
// Dua unit itu diverifikasi NFR dan okupansinya diamati dealer, supaya penyebut okupansi punya isi: unit hasil
// impor belum terverifikasi, jadi pada database uji yang baru penyebutnya kosong dan okupansi belum dapat diukur.
const inventory = await import("../../src/modules/inventory/index.ts");
const officerAktor = await actorOf(OFFICER);
for (const u of [unitA, unitC]) await inventory.verifyUnit(officerAktor, u, { note: "Uji peramban M6: diperiksa di lokasi (sintetis)." });
await inventory.recordOccupancy(dealer1, unitA, { state: "occupied", occupantLabel: "Tenant uji M6" });
await inventory.recordOccupancy(dealer1, unitC, { state: "vacant" });
const [{ number: nomorA }] = await db.query("SELECT number FROM contract WHERE id = $1", [A.id]);
const [{ number: nomorC }] = await db.query("SELECT number FROM contract WHERE id = $1", [C.id]);
const jalurA = `/dashboard/contracts/${A.id}`, jalurC = `/dashboard/contracts/${C.id}`;
const OMZET = 27_350_000;

// =========================================================== 1. Manager: dashboard peran dan laporan
cek("login manager", await masuk(MANAGER), await alamat());
const menuManager = await menuDasbor();
cek("menu NFR Manager memuat Outlet & pemantauan dan Laporan & BI", ["/dashboard/outlets", "/dashboard/reports"].every((h) => menuManager.includes(h)), JSON.stringify(menuManager));
cek("BI: dashboard NFR Manager tampil setelah angkanya selesai disusun", await dasborSiap("manager"), await isiHalaman().then((x) => x.slice(0, 200)));
cek("BI: sepuluh bagian NFR Manager tampil", JSON.stringify(await bagian()) === JSON.stringify(["portfolio", "strategic", "economic", "matrix", "occupancy", "tenant_mix", "expansion", "exposure", "conversion", "data_quality"]), JSON.stringify(await bagian()));
cek("BI: catatan empat jenis nilai dan dasar okupansi tampil bersama angkanya", (await ada('[data-bi-section="economic"] [data-bi-note="four_values"]')) && (await ada('[data-bi-section="occupancy"] [data-bi-note="occupancy_basis"]')) && (await ada('[data-bi-section="expansion"] [data-bi-note="since_first_record"]')));
cek("BI: kontrak berjalan terhitung dan retensi yang belum punya penyebut tidak ditulis 0", Number(await tile("contracts_in_force")) >= 2 && (await b.nilai(`${q('[data-bi-section="expansion"] [data-tile="retention"]')}?.dataset.tileValue`)) !== "0");
await halamanBersih("dashboard NFR Manager");
await berlabel("dashboard NFR Manager");
await b.potretPenuh(`${KELUAR}/m6-01-dashboard-manager.png`, 9000);

await b.ke(ASAL + "/dashboard/reports", 4000);
cek("BI-01: laporan portofolio tampil dengan hari baca", (await tungguSampai(`!!document.querySelector("[data-portfolio]")`, 30000)) && (await data("[data-reports-page]", "asOf")) === HARI_INI, await pesanGalat());
const angka = async (sel, nama) => Number(await data(sel, nama));
const total = { eligible: await angka("[data-portfolio]", "eligible"), occupied: await angka("[data-portfolio]", "occupied"), excluded: await angka("[data-portfolio]", "excluded"), units: await angka("[data-portfolio]", "units") };
const jumlahBaris = (nama) => b.nilai(`[...document.querySelectorAll("[data-drill] [data-drill-row]")].reduce((a, r) => a + Number(r.dataset.${nama}), 0)`);
cek("BI-02, G07: penyebut okupansi dan unit di luar penyebut ditampilkan terpisah", total.eligible >= 2 && total.occupied >= 1 && total.occupied < total.eligible && total.eligible + total.excluded === total.units && (await ada("[data-outside-denominator] [data-excluded-conflict]")) && (await ada("[data-outside-denominator] [data-excluded-unverified]")) && (await ada("[data-outside-denominator] [data-excluded-parent]")) && (await b.nilai(`${q("[data-occupancy-basis]")}?.dataset.occupancyBasis.startsWith("occupied_units / verified_eligible_units")`)), JSON.stringify(total));
cek("G07: rincian per kota berjumlah sama dengan angka portofolio", (await data("[data-drill]", "drill")) === "city" && (await data("[data-drill]", "drillTruncated")) === "false" && (await jumlahBaris("drillEligible")) === total.eligible && (await jumlahBaris("drillOccupied")) === total.occupied && (await jumlahBaris("drillExcluded")) === total.excluded && (await jumlahBaris("drillUnits")) === total.units, `${await jumlahBaris("drillEligible")}/${total.eligible} ${await jumlahBaris("drillUnits")}/${total.units}`);
cek("BI-06: tren historis tidak ditampilkan dan inkremen dinyatakan belum dapat diestimasi", (await data("[data-no-trend]", "noTrend")) === "not_available" && (await data("[data-incremental]", "estimable")) === "false" && (await b.nilai(teks(kamus["measures.incremental_title"]))));
await halamanBersih("laporan");
await berlabel("laporan");
await b.potretPenuh(`${KELUAR}/m6-02-laporan.png`, 16000);
await b.nilai(`${q('[data-drill] [data-drill-row="kota-simulasi"] a')}?.click()`);
cek("G07: rincian turun dari kota ke SPBU lewat tautan", await tungguSampai(`document.querySelector("[data-portfolio]")?.dataset.region === "kota-simulasi" && document.querySelector("[data-drill]")?.dataset.drill === "station"`, 30000), await alamat());
const wilayah = { eligible: await angka("[data-portfolio]", "eligible"), units: await angka("[data-portfolio]", "units") };
cek("G07: rincian per SPBU berjumlah sama dengan angka wilayahnya", (await jumlahBaris("drillEligible")) === wilayah.eligible && (await jumlahBaris("drillUnits")) === wilayah.units && wilayah.units > 0 && wilayah.units < total.units, JSON.stringify(wilayah));
await b.ke(ASAL + "/dashboard/reports?asOf=2000-01-01", 3500);
cek("BI-06, AC-090: tanggal sebelum catatan pertama dijawab data belum tersedia, bukan nol", (await data("[data-portfolio-refusal]", "portfolioRefusal")) === "history_unavailable" && !(await ada("[data-portfolio]")) && !(await ada("[data-drill]")), await isiHalaman().then((x) => x.slice(0, 200)));
await b.ke(ASAL + `/dashboard/reports?asOf=${shift(3)}`, 3500);
cek("tanggal di masa depan ditolak dengan pesan, tanpa angka", (await data("[data-portfolio-refusal]", "portfolioRefusal")) === "invalid_input" && !(await ada("[data-portfolio]")));
await keluar();

// =========================================================== 2. Tenant 01: outlet, pengamatan, isu, perpanjangan
cek("login tenant 01", await masuk(TENANT1), await alamat());
cek("BI: dashboard Corporate Tenant dengan sembilan bagiannya", (await dasborSiap("tenant")) && JSON.stringify(await bagian()) === JSON.stringify(["brands", "recommended", "plans", "finance", "opportunities", "proposals", "bidding", "outlets", "contracts"]), JSON.stringify(await bagian()));
cek("menu tenant memuat Outlet & pemantauan tetapi tidak memuat Laporan", (await menuDasbor()).includes("/dashboard/outlets") && !(await menuDasbor()).includes("/dashboard/reports"));
await halamanBersih("dashboard tenant");
await b.ke(ASAL + jalurA, 2800);
cek("kontrak aktif: bagian pemantauan tampil, catatan ekonomi tidak tampil untuk tenant", (await ada("[data-monitoring]")) && !(await ada("[data-contract-economics]")) && (await data("[data-contract-outlet]", "contractOutlet")) === "");
cek("AC-085: kontrak aktif belum berarti outlet beroperasi", (await b.nilai(`[...document.querySelectorAll("[data-milestones] [data-milestone]")].map(m => m.dataset.milestoneDone).join(",")`)) === "true,true,true,false,false");
await setel("#onboard-plannedOpenOn", shift(14));
await kirimForm("#onboard-plannedOpenOn");
cek("onboarding: tenant memulai persiapan outlet dari kontraknya", await tungguSampai(`(document.querySelector("[data-contract-outlet]")?.dataset.contractOutlet ?? "").length === 36`, 15000), await pesanGalat());
const idOutlet = await data("[data-contract-outlet]", "contractOutlet");
const jalurOutlet = `/dashboard/outlets/${idOutlet}`;
await b.ke(ASAL + jalurOutlet, 2800);
cek("halaman outlet: status persiapan, belum ada pembukaan", (await data("[data-outlet-page]", "outletState")) === "onboarding" && (await data("[data-opening]", "opening")) === "" && (await data("[data-outlet-page]", "side")) === "tenant");
await setel("#step-step", "handover");
await setel("#step-doneOn", HARI_INI);
await kirimForm("#step-doneOn");
cek("langkah persiapan dicatat dan tidak membuka outlet", (await tungguSampai(`document.querySelector('[data-step="handover"]')?.dataset.stepDone === "true"`, 15000)) && (await jumlah("SELECT count(*) AS n FROM outlet WHERE id = $1 AND status = 'onboarding' AND opened_on IS NULL", [idOutlet])) === 1, await pesanGalat());
await b.ke(ASAL + jalurOutlet, 2800);
// Sebelum pembukaan, pengamatan hanya dapat berbunyi belum buka.
cek("sebelum pembukaan, pilihan keadaan pengamatan hanya belum buka", JSON.stringify(await b.nilai(`[...document.querySelectorAll("#observation-status option")].map(o => o.value).filter(Boolean)`)) === JSON.stringify(["not_open"]));
await setel("#outlet-opening-opened", HARI_INI);
await kirimForm("#outlet-opening-opened");
cek("pembukaan aktual dicatat tersendiri oleh tenant", await tungguSampai(`document.querySelector("[data-outlet-page]")?.dataset.outletState === "operating"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurOutlet, 2800);
cek("pembukaan tercatat satu kali dan formulirnya hilang", (await data("[data-opening]", "openingDay")) === HARI_INI && !(await ada("[data-record-opening]")) && (await jumlah("SELECT count(*) AS n FROM opening WHERE outlet_id = $1", [idOutlet])) === 1);
// Pengamatan tanpa omzet: tersimpan, dan omzet kosong tidak menjadi nol.
await setel("#observation-observed", HARI_INI);
await setel("#observation-status", "operating");
await setel("#observation-note", "Uji peramban M6: outlet ramai pada jam makan siang.");
await kirimForm("#observation-observed");
cek("AC-089: pengamatan tersimpan tanpa omzet", await tungguSampai(`document.querySelectorAll("[data-observations] [data-observation]").length === 1`, 15000), await pesanGalat());
cek("AC-089: omzet yang tidak diisi tersimpan sebagai tidak ada, bukan nol", (await data("[data-observations] [data-observation]", "turnover")) === "none" && (await jumlah("SELECT count(*) AS n FROM outlet_observation WHERE outlet_id = $1 AND turnover IS NULL", [idOutlet])) === 1 && (await jumlah("SELECT count(*) AS n FROM outlet_observation WHERE outlet_id = $1 AND turnover = 0", [idOutlet])) === 0);
await b.ke(ASAL + jalurOutlet, 2800);
await setel("#observation-observed", HARI_INI);
await setel("#observation-status", "operating");
await setel("#observation-turnover", String(OMZET));
await setel("#observation-turnoverPeriod", "month");
await kirimForm("#observation-observed");
cek("tenant boleh menambahkan omzet secara sukarela dan tetap privat", (await tungguSampai(`document.querySelectorAll("[data-observations] [data-observation]").length === 2`, 15000)) && (await jumlah("SELECT count(*) AS n FROM outlet_observation WHERE outlet_id = $1 AND turnover = $2 AND NOT turnover_shared", [idOutlet, OMZET])) === 1, await pesanGalat());
await b.ke(ASAL + jalurOutlet, 2800);
cek("tenant melihat omzetnya sendiri dengan keterangan hanya organisasi tenant", (await b.nilai(teks(rp(OMZET)))) && (await b.nilai(teks(kamus["outlets.turnover_private"]))));
cek("audit pengamatan mencatat bahwa omzet diberikan, bukan angkanya", (await jumlah("SELECT count(*) AS n FROM audit_event WHERE action = 'outlet.observation' AND object_id = $1 AND metadata::text LIKE $2", [idOutlet, `%${OMZET}%`])) === 0 && (await jumlah("SELECT count(*) AS n FROM audit_event WHERE action = 'outlet.observation' AND object_id = $1 AND (metadata->>'turnoverGiven')::boolean", [idOutlet])) === 1);
await setel("#issue-new-kind", "space_condition");
await setel("#issue-new-severity", "high");
await setel("#issue-new-title", "Atap kanopi bocor di area outlet");
await setel("#issue-new-description", "Uji peramban M6: air masuk ke area pelanggan saat hujan deras sejak dua hari lalu.");
await kirimForm("#issue-new-title");
cek("isu komersial dicatat tenant pada kontraknya", await tungguSampai(`document.querySelectorAll('[data-issue-list] [data-issue-state="open"]').length === 1`, 15000), await pesanGalat());
cek("tenant tidak dapat menangani isu dan tidak melihat atribusi", !(await ada("[data-issue-actions]")) && !(await ada("[data-attribution]")));
await halamanBersih("outlet sisi tenant");
await berlabel("outlet sisi tenant");
await b.potretPenuh(`${KELUAR}/m6-03-outlet-tenant.png`, 14000);
// Rencana perpanjangan pada kontrak yang berakhir 25 hari lagi.
await b.ke(ASAL + jalurC, 2800);
cek("kontrak yang akan berakhir: perpanjangan belum diputuskan dan tenant dapat menyatakan rencananya", (await data("[data-monitoring] [data-renewal]", "renewal")) === "pending" && (await ada("[data-renewal-intent]")));
await tekanAksi("[data-renewal-intent]", "intent", "renew");
cek("rencana memperpanjang dicatat tanpa membuat kontrak baru", (await tungguSampai(`!!document.querySelector('[data-monitoring] [data-intent="tenant:renew"]')`, 15000)) && (await jumlah("SELECT count(*) AS n FROM contract WHERE predecessor_id = $1", [C.id])) === 0, await pesanGalat());
await b.ke(ASAL + "/dashboard/outlets", 2800);
cek("daftar outlet tenant memuat outletnya; pemantauan kontrak memuat kedua kontraknya", (await data(`[data-outlet-list] [data-outlet="${idOutlet}"]`, "outletState")) === "operating" && (await data(`[data-contract-watch] [data-watch=${JSON.stringify(nomorC)}]`, "renewal")) === "pending" && Number(await data(`[data-contract-watch] [data-watch=${JSON.stringify(nomorC)}]`, "daysLeft")) === 25 && (await ada(`[data-contract-watch] [data-watch=${JSON.stringify(nomorA)}]`)));
cek("retensi tanpa kontrak yang sampai akhir masa ditulis belum dapat diukur", (await data("[data-retention]", "retentionRate")) === "" && (await b.nilai(teks(kamus["bi.not_measurable"]))));
cek("riwayat ekspansi memuat penandatanganan dan pembukaan outlet", (await b.nilai(`[...document.querySelectorAll("[data-expansion-history] [data-expansion]")].map(e => e.dataset.expansion)`)).includes("outlet_opened"));
await halamanBersih("daftar outlet tenant");
await b.ukuran(360, 800, true);
for (const [nama, jalur] of [["daftar outlet", "/dashboard/outlets"], ["outlet", jalurOutlet], ["kontrak dengan pemantauan", jalurA], ["dashboard tenant", "/dashboard"]]) {
  await b.ke(ASAL + jalur, 2800);
  if (jalur === "/dashboard") await dasborSiap("tenant");
  const [ok, ket] = await tanpaMelebar(360);
  cek(`ponsel 360 ${nama}: tidak melebar ke samping`, ok, ket);
}
await b.potretPenuh(`${KELUAR}/m6-04-ponsel-dashboard-tenant.png`, 12000);
await b.ukuran(1366, 768);
await b.ke(ASAL + jalurOutlet, 2800);
const [okLaptop, ketLaptop] = await tanpaMelebar(1366);
cek("laptop 1366 outlet: tidak melebar ke samping", okLaptop, ketLaptop);
await b.ukuran(1440, 900);
await b.nilai(`document.querySelector('header button[name=locale][value=en]').click()`);
cek("bahasa Inggris: halaman outlet berganti bahasa tanpa kunci kamus tampil mentah", (await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true" && ${teks(dictionaries.en["outlets.opening_title"])}`, 8000)) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.ke(ASAL + "/dashboard", 2500);
await dasborSiap("tenant");
// Angkanya dibandingkan dengan catatan di database, bukan dengan angka tetap: bila rangkaian ini berjalan sesudah
// uji M5, tenant 01 sudah punya outlet dari pembukaan yang dicatat di sana.
const dasborEn = { judulBagian: await b.nilai(teks(dictionaries.en["bi.section.outlets"])), kunciMentah: await kunciMentah(), outletBeroperasi: await tile("outlets_operating"),
  tercatat: await jumlah("SELECT count(*) AS n FROM outlet WHERE organization_id = $1 AND status = 'operating'", [tenant1.organizationId]) };
cek("bahasa Inggris: dashboard tenant tanpa kunci kamus tampil mentah, angkanya tidak berubah", dasborEn.judulBagian && dasborEn.kunciMentah.length === 0 && dasborEn.tercatat >= 1 && dasborEn.outletBeroperasi === String(dasborEn.tercatat), JSON.stringify(dasborEn));
await b.nilai(`document.querySelector('header button[name=locale][value=id]').click()`);
await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 8000);
cek("tenant tidak dapat membuka laporan NFR", await tanpaAkses("/dashboard/reports"));
cek("API laporan menolak tenant", [(await ambil("/api/v1/reports/portfolio")).status, (await ambil("/api/v1/reports/pipeline")).status].every((s) => s === 403));
await keluar();

// =========================================================== 3. Dealer: outlet di SPBU-nya, tanpa omzet dan tanpa catatan ekonomi
cek("login dealer", await masuk(DEALER1), await alamat());
cek("BI: dashboard Dealer Owner dengan tujuh bagiannya", (await dasborSiap("dealer")) && JSON.stringify(await bagian()) === JSON.stringify(["stations", "inventory", "availability", "interest", "negotiation", "rental", "contracts"]), JSON.stringify(await bagian()));
cek("BI dealer: sewa adalah sewa ruangnya dan omzet tenant tidak ditampilkan", (await ada('[data-bi-section="rental"] [data-bi-note="rent_is_yours"]')) && (await ada('[data-bi-section="rental"] [data-bi-note="no_turnover"]')) && Number(await tile("stations_managed")) >= 1);
await halamanBersih("dashboard dealer");
await b.ke(ASAL + jalurOutlet, 2800);
const isiDealer = await isiHalaman();
cek("AC-089, privasi: dealer melihat pengamatan tetapi tidak melihat omzet tenant maupun kolomnya", (await data("[data-outlet-page]", "side")) === "dealer" && (await b.nilai(`document.querySelectorAll("[data-observations] thead th").length`)) === 3 && !isiDealer.includes(rp(OMZET)) && !(await ada("#observation-turnover")) && (await b.nilai(`[...document.querySelectorAll("[data-observations] [data-observation]")].every(r => r.dataset.turnover === "hidden")`)), isiDealer.slice(0, 200));
await setel("#observation-observed", HARI_INI);
await setel("#observation-status", "paused");
await setel("#observation-note", "Uji peramban M6: outlet tutup sementara untuk perbaikan atap.");
await kirimForm("#observation-observed");
cek("status operasional mengikuti pengamatan terbaru dari pemegang mandat", await tungguSampai(`document.querySelector("[data-outlet-page]")?.dataset.outletState === "paused"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurA, 2800);
cek("dealer melihat pemantauan kontraknya tetapi tidak melihat catatan ekonomi, hak Pertamina atau fee", (await ada("[data-monitoring]")) && !(await ada("[data-contract-economics]")) && !(await ada("[data-entitlements]")));
cek("dealer tidak dapat membuka laporan NFR", await tanpaAkses("/dashboard/reports"));
await keluar();

// =========================================================== 4. Officer: isu, atribusi, hak Pertamina dan penerimaan
cek("login officer", await masuk(OFFICER), await alamat());
cek("BI: dashboard NFR Officer dengan enam bagiannya", (await dasborSiap("officer")) && JSON.stringify(await bagian()) === JSON.stringify(["pipeline", "follow_up", "partners", "verification", "recommendations", "expiring"]), JSON.stringify(await bagian()));
cek("BI officer: isu komersial terbuka dan pembukaan yang belum diklasifikasi terhitung", Number(await tile("commercial_issues_open")) >= 1 && Number(await tile("openings_unclassified")) >= 1 && Number(await tile("expiring_30")) >= 1);
await halamanBersih("dashboard officer");
await b.potretPenuh(`${KELUAR}/m6-05-dashboard-officer.png`, 9000);
await b.ke(ASAL + jalurOutlet, 2800);
const isiOfficer = await isiHalaman();
cek("privasi: NFR tahu omzet diberikan tetapi tidak melihat angkanya karena tidak dibagikan", (await b.nilai(`[...document.querySelectorAll("[data-observations] [data-observation]")].some(r => r.dataset.turnover === "given_not_shared")`)) && !isiOfficer.includes(rp(OMZET)));
const idIsu = await data('[data-issue-list] [data-issue-state="open"]', "issue");
await tekanAksi("[data-issue-actions]", "status", "in_progress");
cek("isu komersial ditangani NFR", await tungguSampai(`document.querySelector('[data-issue="${idIsu}"]')?.dataset.issueState === "in_progress"`, 15000), await pesanGalat());
// Atribusi: lead dicatat dari luar platform dan proposalnya diterima tenant di platform.
cek("BA: jejak mendukung BrightMatch Assisted, dan Generated tidak didukung", (await data("[data-attribution]", "attributionSuggested")) === "assisted" && (await data("[data-attribution]", "attributionSupported")) === "assisted,unknown" && (await data("[data-attribution]", "attributionCurrent")) === "" && (await ada('[data-attribution-missing] [data-missing="generated:lead_not_platform"]')));
const ditolakSebelum = await jumlah("SELECT count(*) AS n FROM audit_event WHERE action = 'attribution.decide' AND outcome = 'denied'");
await setel("#attribution-channel", "generated");
await setel("#attribution-reason", "Uji peramban M6: mencoba klasifikasi yang tidak didukung jejak.");
await kirimForm("#attribution-reason");
await tungguSampai(`[...document.querySelectorAll("[data-decide-attribution] [role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("AC-088: klasifikasi yang tidak didukung jejak ditolak dan penolakannya tercatat", (await pesanGalat()).includes(kamus["validation.attribution_lead_not_platform"]) && (await jumlah("SELECT count(*) AS n FROM attribution")) === (await jumlah("SELECT count(*) AS n FROM attribution WHERE opening_id NOT IN (SELECT id FROM opening WHERE outlet_id = $1)", [idOutlet])) && (await jumlah("SELECT count(*) AS n FROM audit_event WHERE action = 'attribution.decide' AND outcome = 'denied'")) === ditolakSebelum + 1, await pesanGalat());
await b.ke(ASAL + jalurOutlet, 2800);
await setel("#attribution-channel", "assisted");
await setel("#attribution-reason", "Lead dari kunjungan NFR; proposal dikirim lewat platform dan diterima tenant di sana.");
await kirimForm("#attribution-reason");
cek("BA: klasifikasi Assisted dicatat dengan alasannya", await tungguSampai(`document.querySelector("[data-attribution]")?.dataset.attributionCurrent === "assisted"`, 15000), await pesanGalat());
await halamanBersih("outlet sisi NFR");
await berlabel("outlet sisi NFR");
await b.potretPenuh(`${KELUAR}/m6-06-outlet-atribusi.png`, 14000);

await b.ke(ASAL + jalurA, 3000);
cek("NFR melihat catatan ekonomi kontrak; sewa terkontrak seluruhnya untuk pemegang mandat selama belum ada hak Pertamina", (await ada("[data-contract-economics]")) && (await data("[data-contracted-holder]", "contractedHolder")) === "60000000" && (await data("[data-contracted-pertamina]", "contractedPertamina")) === "0" && (await ada("[data-simulated] [data-scenario]")) && (await b.nilai(teks(kamus["economics.no_entitlement"]))));
await setel("#entitlement-kind", "management_fee");
await setel("#entitlement-basis", "fixed_per_year");
await setel("#entitlement-amount", "6000000");
await setel("#entitlement-beneficiary", "pertamina_retail");
await setel("#entitlement-evidence", "Perjanjian pengelolaan NFR sintetis uji M6, pasal 4 ayat 2.");
await kirimForm("#entitlement-evidence");
cek("hak Pertamina dicatat dengan buktinya", await tungguSampai(`document.querySelector('[data-entitlements] [data-entitlement="management_fee"]')?.dataset.entitlementState === "current"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurA, 3000);
cek("business rule 21: hak fee Rp6 juta menjadi nilai terkontrak Pertamina, sewa tetap milik pemegang mandat, simulasi tidak lagi dipakai", (await data("[data-contracted-pertamina]", "contractedPertamina")) === "6000000" && (await data("[data-contracted-holder]", "contractedHolder")) === "60000000" && !(await ada("[data-simulated]")));
const catat = async (jenis, jumlahRp, sumber, rujukan) => {
  await b.ke(ASAL + jalurA, 3000);
  await setel("#event-kind", jenis);
  await setel("#event-booked", HARI_INI);
  await setel("#event-amount", String(jumlahRp));
  await setel("#event-source", sumber);
  await setel("#event-reference", rujukan);
  await kirimForm("#event-reference");
  await tungguSampai(`[...document.querySelectorAll("[data-record-event] [role=status], [data-record-event] [role=alert]")].some(e => e.textContent.trim().length > 0)`, 15000);
  return `${await pesanStatus()} ${await pesanGalat()}`;
};
const p1 = await catat("management_fee", 6_000_000, "pertamina_retail", "PR-M6-0001");
cek("penerimaan fee dari Pertamina Retail dicatat dan terkonfirmasi", p1.includes(kamus["economics.done.created"]), p1);
const p2 = await catat("management_fee", 6_000_000, "ppn", "PPN-M6-0001");
cek("AC-087: laporan kedua atas fee yang sama dari PPN dilampirkan, bukan dihitung lagi", p2.includes(kamus["economics.done.attached"]), p2);
await b.ke(ASAL + jalurA, 3000);
cek("AC-087: satu peristiwa dengan dua rujukan, total Pertamina tetap Rp6 juta", (await data("[data-contract-economics]", "realizedPertamina")) === "6000000" && (await b.nilai(`document.querySelectorAll('[data-economic-events] [data-event-kind="management_fee"]').length`)) === 1 && (await data('[data-economic-events] [data-event-kind="management_fee"]', "eventReferences")) === "2");
const p3 = await catat("rent", 60_000_000, "dealer", "DLR-M6-0001");
await b.ke(ASAL + jalurA, 3000);
cek("business rule 21: penerimaan sewa DODO masuk ke pemegang mandat, bukan ke total Pertamina", p3.includes(kamus["economics.done.created"]) && (await data("[data-contract-economics]", "realizedHolder")) === "60000000" && (await data("[data-contract-economics]", "realizedPertamina")) === "6000000" && (await data('[data-economic-events] [data-event-kind="rent"]', "eventBeneficiary")) === "mandate_holder", p3);
cek("tonggak Revenue Realized tercapai dari penerimaan terkonfirmasi", (await data('[data-milestones] [data-milestone="revenue_realized"]', "milestoneDone")) === "true");
await catat("revenue_share", 2_000_000, "pertamina_retail", "PR-M6-RS-01");
const p5 = await catat("revenue_share", 2_500_000, "ppn", "PPN-M6-RS-01");
await b.ke(ASAL + jalurA, 3000);
cek("U08: dua sumber dengan jumlah berbeda menahan peristiwa di luar total", p5.includes(kamus["economics.done.held"]) && (await data("[data-contract-economics]", "held")) === "1" && (await data("[data-contract-economics]", "realizedPertamina")) === "6000000" && (await data('[data-economic-events] [data-event-kind="revenue_share"]', "eventState")) === "held" && (await ada('[data-hold-reason="amount_mismatch"]')), p5);
cek("Officer tidak dapat memutuskan rekonsiliasi: itu wewenang Manager", !(await ada('[id^="resolve-"]')) && (await b.nilai(teks(kamus["economics.resolve_manager"]))));
cek("penerimaan yang ditahan membuka isu rekonsiliasi pada kontrak", (await b.nilai(`[...document.querySelectorAll("[data-contract-issues] [data-issue]")].some(i => i.dataset.issueKind === "reconciliation")`)));
await halamanBersih("kontrak dengan catatan ekonomi");
await berlabel("kontrak dengan catatan ekonomi");
await b.potretPenuh(`${KELUAR}/m6-07-ekonomi-kontrak.png`, 16000);
// Pengingat kontrak: pemeriksaan berkala mengirim pengingat satu kali per ambang.
await b.ke(ASAL + "/dashboard/data", 3000);
await b.nilai(`${q("[data-expiry-check] form")}.requestSubmit()`);
cek("pemeriksaan berkala berjalan dan melaporkan pengingat", await tungguSampai(`[...document.querySelectorAll("[data-expiry-check] [role=status]")].some(e => e.textContent.trim().length > 0)`, 30000), await pesanGalat());
const pengingat1 = await jumlah("SELECT count(*) AS n FROM contract_reminder WHERE contract_id = $1", [C.id]);
await b.ke(ASAL + "/dashboard/data", 3000);
await b.nilai(`${q("[data-expiry-check] form")}.requestSubmit()`);
await tungguSampai(`[...document.querySelectorAll("[data-expiry-check] [role=status]")].some(e => e.textContent.trim().length > 0)`, 30000);
cek("pengingat kontrak dikirim sekali per ambang walaupun pemeriksaan diulang", pengingat1 >= 1 && (await jumlah("SELECT count(*) AS n FROM contract_reminder WHERE contract_id = $1", [C.id])) === pengingat1 && (await jumlah("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = 'notification.contract_expiring' AND link = $2", [tenant1.accountId, jalurC])) === 1 && (await jumlah("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = 'notification.contract_expiring' AND link = $2", [dealer1.accountId, jalurC])) === 1, `pengingat ${pengingat1}`);
await keluar();

// =========================================================== 5. Manager: rekonsiliasi, laporan ekonomi, pipeline dan atribusi
cek("login manager kedua", await masuk(MANAGER), await alamat());
await b.ke(ASAL + jalurA, 3000);
const idTahan = await data('[data-economic-events] [data-event-state="held"]', "eventId");
const awalan = `#resolve-${idTahan.slice(0, 8)}`;
await setel(`${awalan}-resolution`, "separate_payments");
await setel(`${awalan}-reason`, "Uji peramban M6: mencoba memisah dua laporan dari entitas berbeda.");
await kirimForm(`${awalan}-reason`);
await tungguSampai(`[...document.querySelectorAll("[data-economic-events] [role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("AC-087: dua laporan dari entitas berbeda tidak dapat dipisah menjadi dua pembayaran", (await pesanGalat()).includes(kamus["validation.resolution_sources_differ"]) && (await jumlah("SELECT count(*) AS n FROM economic_event WHERE id = $1 AND state = 'held'", [idTahan])) === 1, await pesanGalat());
await b.ke(ASAL + jalurA, 3000);
await setel(`${awalan}-resolution`, "same_payment");
await setel(`${awalan}-amount`, "2500000");
await setel(`${awalan}-reason`, "Uji peramban M6: bukti transfer menunjukkan Rp2.500.000; laporan pertama salah ketik.");
await kirimForm(`${awalan}-reason`);
cek("U08: Manager memutuskan rekonsiliasi dan peristiwa masuk total satu kali", await tungguSampai(`document.querySelector("[data-contract-economics]")?.dataset.realizedPertamina === "8500000" && document.querySelector("[data-contract-economics]")?.dataset.held === "0"`, 15000), await pesanGalat());
await b.ke(ASAL + "/dashboard/reports", 4000);
await tungguSampai(`!!document.querySelector("[data-economics]")`, 30000);
const [nyata] = await db.query("SELECT coalesce(sum(amount) FILTER (WHERE beneficiary = 'pertamina'), 0)::bigint AS p, coalesce(sum(amount) FILTER (WHERE beneficiary = 'mandate_holder'), 0)::bigint AS h FROM economic_event WHERE state = 'confirmed'");
cek("laporan ekonomi: realisasi Pertamina dan pemegang mandat sama dengan peristiwa terkonfirmasi di database, dipisah", (await data("[data-economics]", "realizedPertamina")) === String(nyata.p) && (await data("[data-economics]", "realizedHolder")) === String(nyata.h) && Number(nyata.p) >= 8_500_000 && Number(nyata.h) >= 60_000_000, `${await data("[data-economics]", "realizedPertamina")} / ${nyata.p}`);
cek("empat jenis nilai tampil berdampingan dengan labelnya dan tanpa total gabungan", (await b.nilai(`[...document.querySelectorAll("[data-economics] [data-value-class]")].map(e => e.dataset.valueClass).join(",")`)) === "estimated,simulated,contracted,realized" && (await b.nilai(teks(kamus["economics.never_summed"]))));
cek("BI-03: pipeline kohort memuat peluang, kontrak dan outlet buka; outlet buka tidak melebihi kontrak yang ditandatangani", Number(await data("[data-pipeline]", "created")) >= 2 && Number(await data("[data-pipeline]", "won")) >= 2 && Number(await data("[data-pipeline]", "opened")) >= 1 && Number(await data("[data-pipeline]", "opened")) <= Number(await data("[data-pipeline]", "won")), `${await data("[data-pipeline]", "created")}/${await data("[data-pipeline]", "won")}/${await data("[data-pipeline]", "opened")}`);
cek("BA: daftar atribusi memuat pembukaan kontrak A sebagai Assisted; ukuran per klasifikasi menghitungnya", (await data(`[data-attribution-list] [data-attribution-row=${JSON.stringify(nomorA)}]`, "attributionCurrent")) === "assisted" && Number(await data('[data-by-channel] [data-channel="assisted"]', "channelOutlets")) >= 1);
await halamanBersih("laporan setelah transaksi");
await b.potretPenuh(`${KELUAR}/m6-08-laporan-ekonomi.png`, 18000);
await b.ke(ASAL + "/dashboard/outlets", 3000);
cek("pemantauan kontrak NFR: kontrak C dengan pengingat terkirim dan rencana tenant", (await data(`[data-contract-watch] [data-watch=${JSON.stringify(nomorC)}]`, "reminders")).split(",").includes("30") && (await ada(`[data-contract-watch] [data-watch=${JSON.stringify(nomorC)}] [data-intent="tenant:renew"]`)) && (await data(`[data-outlet-list] [data-outlet="${idOutlet}"]`, "outletState")) === "paused");
await setel(`#issue-${idIsu.slice(0, 8)}-resolution`, "Uji peramban M6: atap diperbaiki dealer dan diperiksa bersama tenant.");
await kirimForm(`#issue-${idIsu.slice(0, 8)}-resolution`);
cek("isu komersial ditutup NFR dengan catatan penyelesaian", await tungguSampai(`document.querySelector('[data-issue="${idIsu}"]')?.dataset.issueState === "resolved"`, 15000), await pesanGalat());
await halamanBersih("pemantauan NFR");
await b.potretPenuh(`${KELUAR}/m6-09-pemantauan-nfr.png`, 16000);
await keluar();

// =========================================================== 6. Pihak luar dan administrator
cek("login dealer lain (bukan pemegang mandat)", await masuk(DEALER2), await alamat());
cek("NFR-03: dealer lain tidak dapat membuka outlet maupun kontraknya", (await tanpaAkses(jalurOutlet)) && (await tanpaAkses(jalurA)));
await b.ke(ASAL + "/dashboard/outlets", 2800);
cek("NFR-03: daftar outlet, pemantauan kontrak dan isu dealer lain tidak memuat data SPBU lain", !(await ada(`[data-outlet="${idOutlet}"]`)) && !(await ada(`[data-watch=${JSON.stringify(nomorA)}]`)) && !(await ada(`[data-issue="${idIsu}"]`)));
cek("NFR-03: API pengamatan dan laporan menolak pihak luar", (await b.nilai(`fetch(${JSON.stringify(`/api/v1/outlets/${idOutlet}/observations`)}, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID(), "if-match": '"1"' }, body: JSON.stringify({ observed: ${JSON.stringify(HARI_INI)}, status: "operating" }) }).then(r => r.status)`).then((s) => { diminta.add(`${ASAL}/api/v1/outlets/${idOutlet}/observations`); return s === 403 || s === 404; })) && (await ambil("/api/v1/reports/portfolio")).status === 403);
await keluar();
cek("login administrator", await masuk(ADMIN), await alamat());
await b.jeda(2500);
cek("AC-091: administrator teknis tidak punya dashboard bisnis, menu outlet atau laporan", !(await ada("[data-role-dashboard]")) && !(await ada("[data-bi-loading]")) && !(await menuDasbor()).some((h) => h === "/dashboard/outlets" || h === "/dashboard/reports") && (await tanpaAkses("/dashboard/outlets")) && (await tanpaAkses("/dashboard/reports")));
cek("AC-091: API laporan menolak administrator", (await ambil("/api/v1/reports/portfolio")).status === 403);
await keluar();
cek("integritas: satu pembukaan per outlet dan tidak ada peristiwa ekonomi ganda untuk identitas yang sama", (await jumlah("SELECT count(*) AS n FROM (SELECT outlet_id FROM opening GROUP BY outlet_id HAVING count(*) > 1) x")) === 0 && (await jumlah("SELECT count(*) AS n FROM (SELECT contract_id, kind, booked_on, seq FROM economic_event WHERE state <> 'void' GROUP BY 1, 2, 3, 4 HAVING count(*) > 1) x")) === 0);

const galat = b.galat.filter((g) => !(/Failed to load resource: the server responded with a status of 40[134]/.test(g) && [...diminta].some((u) => g.trim().endsWith(u))));
console.log("\nGALAT KONSOL:", galat.length ? "\n  " + [...new Set(galat)].join("\n  ") : "tidak ada");
console.log(`\nM6: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
for (const h of hasil.filter((x) => x[0] === "GAGAL")) console.log("  GAGAL", h[1], h[2]);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || galat.length ? 1 : 0;
