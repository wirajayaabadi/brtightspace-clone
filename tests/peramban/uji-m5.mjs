// Uji peramban M5: transaksi komersial dari penawaran sampai kontrak, dengan berpindah peran lewat login manual.
//  1 Dealer membuka penawaran awal dan menyiapkan putaran bidding      2 Tenant B (organisasi lain) mengirim bid tertutup
//  3 Tenant 01 mengajukan penawaran balik, mengirim bid, dan bid terlambat ditolak
//  4 Dealer: versi usang ditolak, kesepakatan, reservasi, evaluasi dan penetapan pemenang
//  5 Tenant B menerima penetapan; reservasi yang bertabrakan ditolak   6 Officer membandingkan penawaran dan menyusun kontrak
//  7 Tenant 01 menyetujui kontrak (ponsel, dua bahasa)                 8 Dealer menyetujui kontrak
//  9 Manager: persetujuan, tanda tangan, aktivasi, pembukaan outlet, renewal, pengakhiran
// 10 Pihak luar: kontrak, dokumen dan putaran tertutup
// Dijalankan oleh jalankan.mjs sesudah uji-m4.mjs pada instans uji yang sama (database brightspace_test, fixture
// sintetis berlabel). Pakai: npm run uji-peramban   (hanya berkas ini di atas keadaan M4: PAKAI_DB=1 HANYA=m5)
// Bidding memakai dua akun Corporate Tenant dari organisasi berbeda: tenant01 dan PIC organisasi sintetis kedua
// yang dibuat dan diverifikasi lewat use case. Password akun sintetis dibaca dari var/akun-sintetis-uji.txt atau
// dari konstanta fixture uji, dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";
import { BRAND } from "../../scripts/db/seed.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const pipeline = await import("../../src/modules/pipeline/index.ts");
const { db, closePool } = await import("../../src/shared/db.ts");
const { dictionaries } = await import("../../src/shared/i18n/index.ts");
const { pdfText } = await import("../../src/shared/pdf.ts");
const { actorOf, PASSWORD: SANDI_FIXTURE, station } = await import("../integration/helpers.mjs");
const { briefFor, caseOf, makeUnit, smallMarketGroup, terms, verifiedTenant } = await import("../integration/m5-helpers.mjs");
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
const tanpaMelebar = async () => {
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden, .tanpa-batang-gulir, .leaflet-container"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 40))`);
  return [lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`];
};
/** Kunci kamus yang tampil mentah pada halaman (seharusnya tidak ada). */
const kunciMentah = () => b.nilai(`(document.querySelector("main")?.innerText.match(/\\b(?:pipeline|offers|bidding|reservation|contracts|finance|proposals|inbox|portfolio|matching|validation|error|notification|common|role)\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*\\b/gi) ?? []).filter(k => !/\\.(test|pdf|csv|png|id|com)$/i.test(k)).slice(0, 5)`);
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

/** Memasang berkas PDF sintetis pada isian berkas (membuka lipatan yang memuatnya). */
const pasangBerkas = (sel, nama, isi) => b.nilai(`(() => { const el = ${q(sel)}; if (!el) throw new Error("isian berkas tidak ada: " + ${JSON.stringify(sel)}); let d = el.closest("details"); while (d) { d.open = true; d = d.parentElement?.closest("details"); } const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(isi)}], ${JSON.stringify(nama)}, { type: "application/pdf" })); el.files = dt.files; el.dispatchEvent(new Event("change", { bubbles: true })); return el.files.length; })()`);
const PDF = (teks) => `%PDF-1.4\n% ${teks}\n%%EOF\n`;
const rp = (n) => new Intl.NumberFormat("id-ID").format(n);
const kini = new Date();
const awalBulan = (tahun) => `${kini.getUTCFullYear() + tahun}-${String(kini.getUTCMonth() + 1).padStart(2, "0")}-01`;
// Periode yang sudah berjalan, supaya kontrak yang ditandatangani dapat aktif hari ini.
const P = { start: awalBulan(0), end: awalBulan(2) };
const HARI_INI = kini.toISOString().slice(0, 10);
/** Hanya untuk uji: batas waktu putaran tercapai sekarang. Semua use case membandingkannya dengan jam server database. */
const capaiBatasWaktu = (id) => db.query("UPDATE bid_round SET opens_at = now() - interval '1 hour', deadline = clock_timestamp() WHERE id = $1", [id]);
const gandaAlokasi = () => jumlah("SELECT count(*) AS n FROM allocation a JOIN allocation b ON a.cell_id = b.cell_id AND a.id < b.id AND a.span && b.span WHERE a.active AND b.active");

// Persiapan lewat lapisan aplikasi (fixture sintetis berlabel): dua unit di SPBU Simulasi S1, brief terkonfirmasi,
// dan organisasi tenant kedua dari perusahaan lain yang diverifikasi lewat tinjauan klaim sungguhan.
const tenant1 = await actorOf(TENANT1), dealer1 = await actorOf(DEALER1), officer = await actorOf(OFFICER), manager = await actorOf(MANAGER);
const s1 = await station("S1");
await smallMarketGroup();
const unitN = await makeUnit(s1.id, "M5-N", 48_000_000);
const unitB = await makeUnit(s1.id, "M5-B", 48_000_000);
const B = await verifiedTenant("PT Peserta Peramban B (simulasi)");
const [org1] = await db.query("SELECT name FROM organization WHERE id = $1", [tenant1.organizationId]);
const [orgB] = await db.query("SELECT name FROM organization WHERE id = $1", [B.actor.organizationId]);
const brief1 = (await briefFor(tenant1, BRAND.uji, "Kios Peramban M5", [unitN, unitB])).briefId;
const briefB = (await briefFor(B.actor, B.brandId, "Gerai Peramban B", [unitN, unitB])).briefId;
const kasusN = await caseOf(tenant1, brief1, [unitN], P);
const kasusNB = await caseOf(B.actor, briefB, [unitN], P);
const kasusB1 = await caseOf(tenant1, brief1, [unitB], P, "confirmed");
const kasusBB = await caseOf(B.actor, briefB, [unitB], P, "confirmed");
const jalurN = `/dashboard/pipeline/${kasusN}`;
const versi = () => b.nilai(`[...document.querySelectorAll("[data-offers] [data-version]")].map(r => r.dataset.version + ":" + r.dataset.versionState)`);

// =========================================================== 1. Dealer: penawaran awal dan persiapan bidding
cek("login dealer", await masuk(DEALER1), await alamat());
const menuDealer = await menuDasbor();
cek("menu dealer: Bidding undangan dan Kontrak ada", ["/dashboard/bidding", "/dashboard/contracts"].every((h) => menuDealer.includes(h)), JSON.stringify(menuDealer));
await b.ke(ASAL + jalurN, 2500);
cek("NEG-01: bagian negosiasi tampil pada peluang tahap Negotiating, belum ada penawaran", (await ada("#negosiasi")) && (await ada("[data-open-offer]")) && !(await ada("[data-offers]")), await isiHalaman().then((x) => x.slice(0, 200)));
await setel(`[data-open-offer] [name="rent.${unitN}"]`, "60000000");
await setel(`[data-open-offer] [name="deposit"]`, "5000000");
await kirimForm(`[data-open-offer] [name="rent.${unitN}"]`);
cek("NEG-01: dealer membuka penawaran awal", await tungguSampai(`!!document.querySelector('[data-offers] [data-version="1"]')`, 12000), await pesanGalat());
await b.ke(ASAL + jalurN, 2500);
cek("penawaran awal tercatat sebagai versi 1 yang berlaku dengan masa berlaku", JSON.stringify(await versi()) === JSON.stringify(["1:current"]) && (await data("[data-offers] [data-offer]", "offerState")) === "open" && (await b.nilai(`${q('[data-version="1"] [data-rent]')}?.dataset.rent`)) === "60000000", JSON.stringify(await versi()));
cek("persetujuan pembuat versi tercatat, persetujuan tenant masih ditunggu", (await ada('[data-version="1"] [data-approval="dealer:approve"]')) && (await ada('[data-version="1"] [data-missing]')));
cek("pembuat versi tidak menyetujui versinya sendiri untuk pihak lain: tidak ada tombol setuju bagi dealer", !(await b.nilai(`!!document.querySelector('[data-offer-actions] input[name=decision][value=approve]')`)));
await halamanBersih("negosiasi sisi dealer");
await b.potretPenuh(`${KELUAR}/m5-01-penawaran-awal.png`, 9000);

// Bidding: putaran disiapkan dari peluang yang objeknya akan dikompetisikan.
await b.ke(ASAL + `/dashboard/pipeline/${kasusB1}`, 2500);
cek("NEG-02: formulir persiapan putaran tersedia pada peluang tanpa penawaran berjalan", await ada("[data-prepare-round]"));
const batas = new Date(Date.now() + 49 * 3600_000 + 7 * 3600_000).toISOString().slice(0, 16); // 49 jam dari sekarang, ditulis sebagai WIB
await setel("#round-title", "Bidding Unit M5-B (uji peramban)");
await setel("#round-deadline", batas);
await setel("#round-minAnnualRent", "50000000");
await setel("#round-selectionCriteria", "Tarif sewa tahunan tertinggi di antara bid yang sah. Syarat lain sama bagi semua peserta.");
await kirimForm("#round-title");
cek("NEG-02: putaran dibuat sebagai persiapan dan dealer diarahkan ke halamannya", await tungguSampai(`/^\\/dashboard\\/bidding\\/[0-9a-f-]{36}$/.test(location.pathname) && !!document.querySelector("[data-round-page]")`, 15000), `${await alamat()} ${await pesanGalat()}`);
const idPutaran = await data("[data-round-page]", "roundPage");
const jalurPutaran = `/dashboard/bidding/${idPutaran}`;
cek("putaran berstatus persiapan, bid tertutup, dan hanya tarif sewa yang dikompetisikan", (await data("[data-round-page]", "roundState")) === "draft" && (await b.nilai(teks(kamus["bidding.sealed"]))) && (await b.nilai(teks(kamus["bidding.competed_value"]))));
cek("batas waktu ditampilkan sebagai WIB sesuai yang diketik", Math.abs(Date.parse(await data("[data-deadline]", "deadline")) - Date.parse(batas + ":00+07:00")) < 1000, await data("[data-deadline]", "deadline"));
const calon = await b.nilai(`[...document.querySelectorAll("[data-candidates] [data-candidate]")].map(c => c.dataset.candidate + ":" + c.dataset.candidateProblem)`);
cek("calon peserta: dua organisasi tenant berbeda dengan peluang atas objek yang sama", calon.includes(`${org1.name}:`) && calon.includes(`${orgB.name}:`), JSON.stringify(calon));
cek("putaran belum dapat dibuka sebelum dua peserta diundang", (await ada("[data-open-blocked]")) && !(await b.nilai(`!!document.querySelector('[data-open-round] form')`)));
for (const kasus of [kasusB1, kasusBB]) {
  await tekanAksi("[data-candidates]", "opportunity", kasus);
  await tungguSampai(`!!document.querySelector('[data-invitations] a[href="/dashboard/pipeline/${kasus}"]')`, 15000);
  await b.ke(ASAL + jalurPutaran, 2200);
}
const undangan = await b.nilai(`[...document.querySelectorAll("[data-invitations] [data-invitation]")].map(i => i.dataset.invitation)`);
cek("NEG-02: dua peserta dari organisasi berbeda masuk daftar undangan", undangan.length === 2 && undangan.includes(org1.name) && undangan.includes(orgB.name), JSON.stringify(undangan));
await tekanAksi("[data-open-round]", "roundId", idPutaran);
await tungguSampai(`document.querySelector("[data-round-page]")?.dataset.roundState === "open"`, 15000);
await b.ke(ASAL + jalurPutaran, 2500);
cek("NEG-02: putaran dibuka; sebelum batas waktu penyelenggara hanya melihat jumlah bid", (await data("[data-round-page]", "roundState")) === "open" && (await ada("[data-sealed]")) && (await data("[data-bid-count]", "bidCount")) === "0" && !(await ada("[data-bid-comparison]")), `${await data("[data-round-page]", "roundState")} ${await pesanGalat()}`);
await halamanBersih("putaran sisi penyelenggara");
await b.potretPenuh(`${KELUAR}/m5-02-putaran-dibuka.png`, 9000);
await keluar();

// =========================================================== 2. Tenant B (organisasi lain): bid tertutup
cek("login tenant B (organisasi kedua)", await masuk(B.email, SANDI_FIXTURE), await alamat());
await b.ke(ASAL + "/dashboard/bidding", 2200);
cek("NEG-03: undangan tampil pada daftar bidding tenant B", (await data('[data-round="Bidding Unit M5-B (uji peramban)"]', "roundState")) === "open");
await b.ke(ASAL + jalurPutaran, 2500);
cek("tenant melihat putaran sebagai peserta dengan hasil belum ada", (await data("[data-round-page]", "viewer")) === "participant" && (await data("[data-result]", "result")) === "pending" && (await ada("[data-bid-form]")));
await setel(`[data-bid-form] [name="rent.${unitB}"]`, "40000000");
await kirimForm(`[data-bid-form] [name="rent.${unitB}"]`);
await tungguSampai(`[...document.querySelectorAll("[role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("bid di bawah sewa minimum ditolak dengan pesan pada isian", (await pesanGalat()).includes(kamus["validation.bid_below_minimum"]), await pesanGalat());
await b.ke(ASAL + jalurPutaran, 2200);
await setel(`[data-bid-form] [name="rent.${unitB}"]`, "72000000");
await kirimForm(`[data-bid-form] [name="rent.${unitB}"]`);
cek("NEG-03: bid tenant B diterima", await tungguSampai(`!!document.querySelector('[data-bid-version="1"]')`, 15000), await pesanGalat());
await b.ke(ASAL + jalurPutaran, 2200);
cek("bid sendiri tampil sebagai versi 1", (await data("[data-own-bid]", "ownBid")) === "open" && (await b.nilai(`${q('[data-bid-version="1"] [data-bid-rent]')}?.dataset.bidRent`)) === "72000000", JSON.stringify([await data("[data-own-bid]", "ownBid"), await b.nilai(`[...document.querySelectorAll("[data-bid-version]")].map(r => r.outerHTML.slice(0, 300))`)]));
await halamanBersih("putaran sisi peserta");
await keluar();

// =========================================================== 3. Tenant 01: penawaran balik, bid, dan bid terlambat
cek("login tenant 01", await masuk(TENANT1), await alamat());
await b.ke(ASAL + jalurN, 2500);
cek("tenant melihat versi 1 dan dapat menyetujui, menolak atau mengajukan penawaran balik", (await data("[data-offer-actions]", "currentVersion")) === "1" && (await b.nilai(`!!document.querySelector('[data-offer-actions] input[name=decision][value=approve]')`)) && (await ada("#offer-reject-reason")) && (await b.nilai(teks(kamus["offers.counter"]))));
await setel(`[data-offer-actions] [name="rent.${unitN}"]`, "54000000");
await setel("#offer-revise-note", "Mohon penyesuaian sewa tahun pertama.");
await kirimForm(`[data-offer-actions] [name="rent.${unitN}"]`);
cek("NEG-01: penawaran balik tenant tersimpan", await tungguSampai(`!!document.querySelector('[data-offers] [data-version="2"]')`, 15000), await pesanGalat());
await b.ke(ASAL + jalurN, 2500);
cek("riwayat versi: versi 1 digantikan, versi 2 berlaku, dan perubahan sewa disebutkan", JSON.stringify(await versi()) === JSON.stringify(["2:current", "1:superseded"]) && /annualRent|unitRents/.test((await data('[data-version="2"] [data-changes]', "changes")) ?? "") && (await data('[data-version="2"] [data-rent-delta]', "rentDelta")) === "-6000000", JSON.stringify([await versi(), await data('[data-version="2"] [data-changes]', "changes")]));
await b.potretPenuh(`${KELUAR}/m5-03-penawaran-balik.png`, 9000);

await b.ke(ASAL + jalurPutaran, 2500);
const isiPeserta = await isiHalaman();
cek("kerahasiaan bid: tenant 01 tidak melihat nama maupun nilai bid peserta lain", !isiPeserta.includes(orgB.name) && !isiPeserta.includes(rp(72_000_000)), isiPeserta.slice(0, 200));
await setel(`[data-bid-form] [name="rent.${unitB}"]`, "60000000");
await kirimForm(`[data-bid-form] [name="rent.${unitB}"]`);
cek("NEG-03: bid tenant 01 diterima", await tungguSampai(`!!document.querySelector('[data-bid-version="1"]')`, 15000), await pesanGalat());
await b.ke(ASAL + jalurPutaran, 2200);
const sisiDealer = await pipeline.getRound(dealer1, idPutaran);
cek("bid tertutup: sebelum batas waktu penyelenggara hanya memperoleh jumlah bid, tanpa perbandingan", sisiDealer.bidCount === 2 && sisiDealer.comparison === null && sisiDealer.recommendation === null, JSON.stringify([sisiDealer.bidCount, sisiDealer.comparison]));
// Formulir masih terbuka di layar ketika batas waktu tercapai: bid yang dikirim sesudahnya ditolak oleh jam server.
await setel(`[data-bid-form] [name="rent.${unitB}"]`, "99000000");
await capaiBatasWaktu(idPutaran);
await kirimForm(`[data-bid-form] [name="rent.${unitB}"]`);
await tungguSampai(`[...document.querySelectorAll("[role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("NEG-03: bid setelah batas waktu ditolak berdasarkan waktu server", (await pesanGalat()).includes(kamus["error.bid_late"]), await pesanGalat());
cek("penolakan bid terlambat dicatat tanpa menyimpan nilainya", (await jumlah("SELECT count(*) AS n FROM bid_refusal WHERE round_id = $1 AND reason = 'late'", [idPutaran])) === 1 && (await jumlah("SELECT count(*) AS n FROM offer_version v JOIN offer f ON f.id = v.offer_id WHERE f.round_id = $1 AND v.annual_rent = 99000000", [idPutaran])) === 0);
await b.ke(ASAL + jalurPutaran, 2200);
cek("setelah batas waktu formulir bid tidak lagi tersedia dan bid versi 1 tetap berlaku", !(await ada("[data-bid-form]")) && (await b.nilai(`document.querySelectorAll("[data-bid-version]").length`)) === 1);
await keluar();

// =========================================================== 4. Dealer: versi usang, kesepakatan, reservasi, evaluasi dan penetapan
cek("login dealer kedua", await masuk(DEALER1), await alamat());
await b.ke(ASAL + jalurN, 2500);
const [tawaran] = await db.query("SELECT id, current_version_id FROM offer WHERE opportunity_id = $1 AND kind = 'direct'", [kasusN]);
// Sementara halaman dealer masih menampilkan versi 2, tenant merevisinya menjadi versi 3.
await pipeline.reviseOffer(tenant1, tawaran.id, { ...terms({ [unitN]: 57_000_000 }, { deposit: 5_000_000 }), basedOn: tawaran.current_version_id });
await tekanAksi("[data-offer-actions]", "decision", "approve");
await tungguSampai(`[...document.querySelectorAll("[data-offer-actions] [role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("AC-076: persetujuan atas versi yang sudah digantikan ditolak", (await pesanGalat()).includes(kamus["error.offer_version_stale"]) && (await jumlah("SELECT count(*) AS n FROM offer WHERE id = $1 AND status = 'open'", [tawaran.id])) === 1, await pesanGalat());
await b.ke(ASAL + jalurN, 2500);
cek("setelah dimuat ulang versi 3 yang berlaku", (await data("[data-offer-actions]", "currentVersion")) === "3");
await tekanAksi("[data-offer-actions]", "decision", "approve");
await tungguSampai(`document.querySelector("[data-offers] [data-offer]")?.dataset.offerState === "agreed"`, 15000);
await b.ke(ASAL + jalurN, 2500);
cek("NEG-01: versi 3 disepakati kedua pihak dan peluang menjadi Selected", (await data("[data-offers] [data-offer]", "offerState")) === "agreed" && (await data("[data-opportunity-page]", "state")) === "selected" && JSON.stringify(await versi()) === JSON.stringify(["3:agreed", "2:superseded", "1:superseded"]), JSON.stringify([await versi(), await data("[data-opportunity-page]", "state"), await pesanGalat()]));
cek("AST-05: sebelum reservasi ruang belum ditahan dan tombol tahan tersedia", (await ada("#reservasi")) && (await ada("[data-make-hold]")) && (await ada('[data-hold-state="none"]')));
await tekanAksi("[data-make-hold]", "opportunityId", kasusN);
await tungguSampai(`!!document.querySelector('[data-hold-state="held"]')`, 15000);
await b.ke(ASAL + jalurN, 2500);
cek("AST-05: ruang ditahan dengan batas waktu, peluang menjadi Reserved", (await ada('[data-hold-state="held"]')) && (await ada("[data-hold-expires]")) && (await data("[data-opportunity-page]", "state")) === "reserved", `${await data("[data-opportunity-page]", "state")} ${await pesanGalat()}`);
const [tahan] = await db.query("SELECT r.hold_expires_at, r.created_at, r.parameter_ref FROM reservation r WHERE r.opportunity_id = $1 AND r.status = 'held'", [kasusN]);
const parameter = await pipeline.transactionParameters();
cek("durasi penahanan mengikuti parameter transaksi yang berlaku, bukan angka pada kode halaman", Math.round((tahan.hold_expires_at - tahan.created_at) / 3600_000) === parameter.holdHours && (await b.nilai(teks(String(parameter.holdHours)))), `${(tahan.hold_expires_at - tahan.created_at) / 3600_000} ${parameter.holdHours}`);
await halamanBersih("reservasi sisi dealer");
await b.potretPenuh(`${KELUAR}/m5-04-kesepakatan-dan-reservasi.png`, 12000);

await b.ke(ASAL + jalurPutaran, 2500);
cek("NEG-04: setelah batas waktu putaran ditutup dan nilai bid dapat dibaca penyelenggara", (await data("[data-round-page]", "roundState")) === "closed" && (await b.nilai(`document.querySelectorAll("[data-bid-comparison] [data-bid]").length`)) === 2, await data("[data-round-page]", "roundState"));
await tekanAksi("[data-evaluate]", "roundId", idPutaran);
await tungguSampai(`!!document.querySelector("[data-recommendation]")`, 15000);
await b.ke(ASAL + jalurPutaran, 2500);
cek("NEG-04: evaluasi merekomendasikan bid sah bersewa tertinggi, tanpa mengikat siapa pun", (await data("[data-recommendation]", "recommendation")) === "winner" && (await data(`[data-bid=${JSON.stringify(orgB.name)}]`, "bidRecommended")) === "true" && (await data(`[data-bid=${JSON.stringify(orgB.name)}]`, "bidRank")) === "1" && (await data(`[data-bid=${JSON.stringify(org1.name)}]`, "bidRank")) === "2" && (await jumlah("SELECT count(*) AS n FROM award WHERE round_id = $1", [idPutaran])) === 0, JSON.stringify([await data("[data-recommendation]", "recommendation"), await pesanGalat()]));
const [bidB] = await db.query("SELECT f.current_version_id AS id FROM offer f WHERE f.round_id = $1 AND f.organization_id = $2", [idPutaran, B.actor.organizationId]);
const idPilih = `#select-${bidB.id.slice(0, 8)}-reason`;
await setel(idPilih, "Bid sah dengan tarif sewa tertinggi sesuai kriteria yang diumumkan.");
await kirimForm(idPilih);
cek("NEG-05: pemegang mandat menetapkan pemenang dengan alasan tertulis", await tungguSampai(`document.querySelector("[data-round-page]")?.dataset.roundState === "awarded"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurPutaran, 2500);
cek("penetapan tercatat dengan alasan dan menunggu penerimaan pemenang", (await data("[data-round-page]", "roundState")) === "awarded" && (await data(`[data-awards] [data-award=${JSON.stringify(orgB.name)}]`, "awardState")) === "selected" && (await b.nilai(`${q("[data-award-reason]")}?.innerText.includes("tarif sewa tertinggi")`)), JSON.stringify([await data("[data-round-page]", "roundState"), await b.nilai(`${q("[data-awards]")}?.innerText.slice(0, 300)`)]));
await b.potretPenuh(`${KELUAR}/m5-05-evaluasi-dan-penetapan.png`, 12000);
await keluar();

// =========================================================== 5. Tenant B: menerima penetapan; reservasi yang bertabrakan ditolak
cek("login tenant B kedua", await masuk(B.email, SANDI_FIXTURE), await alamat());
await b.ke(ASAL + jalurPutaran, 2500);
cek("NEG-05: pemenang diberi tahu dan dapat menerima atau mengundurkan diri", (await data("[data-result]", "result")) === "selected" && (await ada("[data-award-actions]")) && (await ada("#step-back-reason")));
await tekanAksi("[data-award-actions]", "bid", bidB.id);
const diterima = await tungguSampai(`document.querySelector("[data-result]")?.dataset.result === "won"`, 12000);
if (!diterima) console.log("  catatan penerimaan:", await pesanGalat());
await b.ke(ASAL + jalurPutaran, 2500);
cek("NEG-05: penetapan diterima; bid menjadi kesepakatan pada peluang pemenang", (await data("[data-result]", "result")) === "won" && (await jumlah("SELECT count(*) AS n FROM opportunity WHERE id = $1 AND status = 'selected'", [kasusBB])) === 1, `${await data("[data-result]", "result")} ${await pesanGalat()}`);
cek("NEG-05: pemberitahuan hasil terkirim kepada peserta yang tidak terpilih setelah pemenang menerima", (await jumlah("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = 'notification.bid_not_selected'", [tenant1.accountId])) >= 1);
// Unit M5-N sudah ditahan untuk tenant 01. Tenant B menyepakati peluang atas unit dan periode yang sama, lalu mencoba menahannya.
const tawaranNB = await pipeline.openOffer(dealer1, kasusNB, terms({ [unitN]: 66_000_000 }));
await pipeline.decideOfferVersion(B.actor, tawaranNB.versionId, { decision: "approve" });
await b.ke(ASAL + `/dashboard/pipeline/${kasusNB}`, 2500);
cek("AST-06: bentrokan alokasi ditampilkan sebelum tombol ditekan", (await data("[data-conflicts] [data-conflict]", "conflict")) === "M5-N" && (await data("[data-conflicts] [data-conflict]", "conflictKind")) === "hold", await isiHalaman().then((x) => x.slice(-400)));
await tekanAksi("[data-make-hold]", "opportunityId", kasusNB);
await tungguSampai(`[...document.querySelectorAll("[data-make-hold] [role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("AST-06: reservasi kedua atas unit dan periode yang sama ditolak; tidak ada alokasi ganda", (await pesanGalat()).includes(kamus["error.allocation_conflict"]) && (await jumlah("SELECT count(*) AS n FROM reservation WHERE opportunity_id = $1", [kasusNB])) === 0 && (await gandaAlokasi()) === 0, await pesanGalat());
await b.potretPenuh(`${KELUAR}/m5-06-bentrokan-reservasi.png`, 12000);
await keluar();

// =========================================================== 6. Officer: perbandingan penawaran dan penyusunan kontrak
cek("login officer", await masuk(OFFICER), await alamat());
await b.ke(ASAL + jalurN, 2800);
const barisBanding = await b.nilai(`[...document.querySelectorAll("[data-offer-comparison] [data-compare-version]")].map(r => r.dataset.compareVersion + ":" + r.dataset.compareCurrent + ":" + r.dataset.highestRent)`);
const alasanAwal = (await data("[data-comparison-reasons]", "comparisonReasons")) ?? "";
cek("OPT-03: tiga versi penawaran dibandingkan; sewa tertinggi ditandai pada versi 1, bukan pada versi yang disepakati", barisBanding.length === 3 && barisBanding.includes("1:false:true") && barisBanding.includes("3:true:false"), JSON.stringify(barisBanding));
cek("OPT-03: tanpa penilaian tidak ada rekomendasi, dan sewa saja tidak dijadikan dasar", alasanAwal.includes("no_assessment") && (await data("[data-offer-comparison]", "recommended")) === "" && (await b.nilai(teks(kamus["offers.reason.no_assessment"]))), alasanAwal);
cek("OPT-03: kontribusi Pertamina berlabel simulasi dan dipisahkan dari pendapatan sewa dealer", (await b.nilai(`document.querySelectorAll("[data-offer-comparison] [data-contribution]").length`)) >= 3 && (await isiHalaman()).toLowerCase().includes(kamus["offers.cmp_dealer"].toLowerCase()) && (await b.nilai(teks(kamus["pipeline.simulation"] ?? kamus["offers.cmp_basis"].split("{")[0]))));
for (const c of pipeline.DEMO_OFFER_CRITERIA) await setel(`[data-assess-offer] [name="${c.axis}.${c.key}"]`, "80");
await kirimForm(`[data-assess-offer] [name="note"]`);
cek("OPT-03: Officer menilai versi penawaran yang disepakati", await tungguSampai(`!!document.querySelector('[data-compare-version="3"] [data-assessment]')`, 15000), await pesanGalat());
await b.ke(ASAL + jalurN, 2800);
const alasanAkhir = (await data("[data-comparison-reasons]", "comparisonReasons")) ?? "";
cek("OPT-03: rekomendasi mengikuti penilaian dan alasannya ditampilkan; yang direkomendasikan bukan sewa tertinggi", (await data('[data-compare-version="3"]', "recommended")) === "true" && alasanAkhir.includes("prioritized_by_assessment") && alasanAkhir.includes("recommended_is_not_highest_rent") && (await b.nilai(teks(kamus["offers.reason.recommended_is_not_highest_rent"]))), alasanAkhir);
await halamanBersih("perbandingan penawaran");
await b.potretPenuh(`${KELUAR}/m5-07-perbandingan-penawaran.png`, 14000);

cek("CTR-01: formulir penyusunan kontrak tersedia pada peluang yang direservasi", await ada("[data-draft-contract]"));
await setel("#contract-draft-clauses", "Pasal tambahan uji: jam operasional mengikuti jam SPBU.");
await kirimForm("#contract-draft-clauses");
cek("CTR-01: kontrak disusun dari templat dan Officer diarahkan ke halamannya", await tungguSampai(`/^\\/dashboard\\/contracts\\/[0-9a-f-]{36}$/.test(location.pathname) && !!document.querySelector("[data-contract-page]")`, 15000), `${await alamat()} ${await pesanGalat()}`);
const jalurKontrak = await alamat();
const idKontrak = jalurKontrak.split("/").pop();
const nomorKontrak = await data("[data-contract-page]", "contractPage");
cek("kontrak berstatus draf dengan syarat dari versi yang disepakati dan alokasi belum ada", (await data("[data-contract-page]", "contractState")) === "draft" && (await data("[data-annual-rent]", "annualRent")) === "57000000" && (await data("[data-period]", "period")) === `${P.start}/${P.end}` && (await data("[data-allocation-state]", "allocationState")) === "none");
const hrefDok1 = await b.nilai(`${q('[data-document="1"] [data-download]')}?.getAttribute("href")`);
const pdf1 = hrefDok1 ? await unduh(hrefDok1) : { status: 0, isi: "" };
cek("CTR-01: dokumen versi 1 berupa PDF privat yang dapat diunduh pihak berwenang", pdf1.status === 200 && pdf1.isi.startsWith("%PDF-") && /application\/pdf/.test(pdf1.jenis ?? "application/pdf"), `${pdf1.status} ${hrefDok1}`);
await setel("#contract-revise-clauses", "Pasal tambahan uji: jam operasional mengikuti jam SPBU. Kebersihan area menjadi tanggung jawab tenant.");
await kirimForm("#contract-revise-clauses");
await tungguSampai(`!!document.querySelector('[data-document="2"]')`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-02: perubahan naskah menjadi dokumen versi 2; versi 1 tetap tersimpan sebagai digantikan", (await data('[data-document="2"]', "documentState")) === "current" && (await data('[data-document="1"]', "documentState")) === "superseded");
await tekanAksi("[data-document-actions]", "contractId", idKontrak);
await tungguSampai(`document.querySelector("[data-contract-page]")?.dataset.contractState === "in_review"`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-02: kontrak diajukan untuk ditinjau dan menunggu tiga pihak", (await data("[data-contract-page]", "contractState")) === "in_review" && (await data("[data-missing-approvals]", "missingApprovals")) === "tenant,dealer,nfr", `${await data("[data-contract-page]", "contractState")} ${await data("[data-missing-approvals]", "missingApprovals")}`);
cek("Officer tidak dapat menyetujui kontrak: tidak ada tombol persetujuan", !(await ada("[data-decide]")));
await halamanBersih("kontrak sisi Officer");
await b.potretPenuh(`${KELUAR}/m5-08-kontrak-ditinjau.png`, 14000);
await b.ke(ASAL + jalurPutaran, 2800);
cek("OPT-03: Officer membaca perbandingan bid putaran sebagai masukan internal", (await data("[data-round-page]", "viewer")) === "organizer" && (await b.nilai(`document.querySelectorAll("[data-offer-comparison] [data-compare-organization]").length`)) === 2 && !(await b.nilai(`!!document.querySelector('[data-bid-comparison] details')`)), await pesanGalat());
await keluar();

// =========================================================== 7. Tenant 01: hasil bidding, persetujuan kontrak, ponsel
cek("login tenant 01 kedua", await masuk(TENANT1), await alamat());
await b.ke(ASAL + jalurPutaran, 2500);
const isiKalah = await isiHalaman();
cek("NEG-05: peserta yang tidak terpilih melihat hasilnya tanpa nama dan nilai pemenang", (await data("[data-result]", "result")) === "not_selected" && !isiKalah.includes(orgB.name) && !isiKalah.includes(rp(72_000_000)), isiKalah.slice(0, 200));
await b.ke(ASAL + "/dashboard/contracts", 2200);
cek("CTR-02: kontrak tampil pada daftar kontrak tenant", (await data(`[data-contract=${JSON.stringify(nomorKontrak)}]`, "contractState")) === "in_review" && !(await ada("[data-templates]")));
await b.ke(ASAL + jalurKontrak, 2500);
const hrefDok2 = await b.nilai(`${q('[data-document="2"] [data-download]')}?.getAttribute("href")`);
cek("tenant sebagai pihak kontrak dapat mengunduh dokumen yang ditinjau", hrefDok2 ? (await unduh(hrefDok2)).status === 200 : false);
cek("tenant tidak dapat mengubah naskah, menandatangani atau mengakhiri kontrak", !(await ada("[data-document-actions]")) && !(await ada("[data-contract-actions]")) && (await data("[data-decide]", "decideVersion")) === "2");
await tekanAksi("[data-decide]", "decision", "approve");
await tungguSampai(`!!document.querySelector('[data-approvals] [data-approval="tenant:approve"]')`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-02: persetujuan tenant tercatat untuk dokumen versi 2", (await data('[data-approvals] [data-approval="tenant:approve"]', "approvalCurrent")) === "true" && (await data("[data-missing-approvals]", "missingApprovals")) === "dealer,nfr");
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["kontrak", jalurKontrak], ["putaran bidding", jalurPutaran], ["peluang dengan negosiasi", jalurN]]) {
  await b.ke(ASAL + jalur, 2500);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
}
await b.potretPenuh(`${KELUAR}/m5-09-ponsel-kontrak.png`, 9000);
await b.ukuran(1440, 900);
await b.ke(ASAL + jalurKontrak, 2500);
await b.nilai(`document.querySelector('header button[name=locale][value=en]').click()`);
cek("bahasa Inggris: halaman kontrak berganti bahasa tanpa kunci kamus tampil mentah", (await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true" && ${teks(dictionaries.en["contracts.milestones_title"])}`, 8000)) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.ke(ASAL + jalurPutaran, 2500);
cek("bahasa Inggris: halaman putaran tanpa kunci kamus tampil mentah", (await b.nilai(teks(dictionaries.en["bidding.terms_title"]))) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.nilai(`document.querySelector('header button[name=locale][value=id]').click()`);
await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 8000);
await keluar();

// =========================================================== 8. Dealer: persetujuan kontrak
cek("login dealer ketiga", await masuk(DEALER1), await alamat());
await b.ke(ASAL + jalurKontrak, 2500);
await tekanAksi("[data-decide]", "decision", "approve");
await tungguSampai(`!!document.querySelector('[data-approvals] [data-approval="dealer:approve"]')`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-02: persetujuan dealer pemegang mandat tercatat; tinggal NFR Manager", (await data("[data-missing-approvals]", "missingApprovals")) === "nfr" && (await data("[data-contract-page]", "contractState")) === "in_review");
await keluar();

// =========================================================== 9. Manager: persetujuan, tanda tangan, aktivasi, pembukaan, renewal, pengakhiran
cek("login manager", await masuk(MANAGER), await alamat());
await b.ke(ASAL + jalurKontrak, 2500);
await tekanAksi("[data-decide]", "decision", "approve");
await tungguSampai(`document.querySelector("[data-contract-page]")?.dataset.contractState === "approved"`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-02: tiga persetujuan lengkap, kontrak disetujui; ruang masih berupa reservasi", (await data("[data-contract-page]", "contractState")) === "approved" && (await data("[data-contract-page]", "allocation")) === "none" && (await jumlah("SELECT count(*) AS n FROM allocation WHERE active AND unit_id = $1 AND kind = 'hold'", [unitN])) >= 1);
cek("lima tonggak terpisah: belum ada yang tercapai sebelum tanda tangan", (await b.nilai(`[...document.querySelectorAll("[data-milestones] [data-milestone]")].map(m => m.dataset.milestone + ":" + m.dataset.milestoneDone).join(",")`)) === "opportunity_won:false,contract_signed:false,contract_active:false,outlet_operational:false,revenue_realized:false");
// Unggahan yang bukan PDF ditolak; kontrak tetap belum ditandatangani.
await pasangBerkas("#contract-sign-signedCopy", "bukan-pdf.pdf", "ini bukan berkas PDF");
await kirimForm("#contract-sign-signedOn");
await tungguSampai(`[...document.querySelectorAll("[role=alert]")].some(e => e.textContent.trim().length > 0)`, 12000);
cek("G08: berkas yang isinya bukan PDF ditolak dan tanda tangan tidak dicatat", (await pesanGalat()).length > 0 && (await jumlah("SELECT count(*) AS n FROM contract WHERE id = $1 AND status = 'approved'", [idKontrak])) === 1, await pesanGalat());
await b.ke(ASAL + jalurKontrak, 2500);
await pasangBerkas("#contract-sign-signedCopy", "salinan-bertanda-tangan.pdf", PDF("salinan bertanda tangan sintetis uji peramban M5"));
await setel("#contract-sign-signedOn", HARI_INI);
await kirimForm("#contract-sign-signedOn");
cek("CTR-03: tanda tangan dicatat dengan salinan bertanda tangan", await tungguSampai(`document.querySelector("[data-contract-page]")?.dataset.contractState === "signed"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurKontrak, 2500);
const alokasiUnit = await db.query("SELECT kind, commitment_kind FROM allocation WHERE active AND unit_id = $1", [unitN]);
cek("CTR-03, G06: reservasi berubah menjadi alokasi kontrak tanpa celah dan tanpa alokasi ganda; peluang menjadi Won", (await data("[data-contract-page]", "contractState")) === "signed" && (await data("[data-contract-page]", "allocation")) === "secured" && alokasiUnit.length >= 1 && alokasiUnit.every((a) => a.commitment_kind === "contract") && (await gandaAlokasi()) === 0 && (await jumlah("SELECT count(*) AS n FROM opportunity WHERE id = $1 AND status = 'won'", [kasusN])) === 1 && (await jumlah("SELECT count(*) AS n FROM reservation WHERE opportunity_id = $1 AND status = 'converted'", [kasusN])) === 1, JSON.stringify([await data("[data-contract-page]", "contractState"), await data("[data-contract-page]", "allocation"), alokasiUnit]));
cek("tonggak: Won dan Signed tercapai, Active belum; kontrak yang ditandatangani tidak otomatis aktif", (await b.nilai(`[...document.querySelectorAll("[data-milestones] [data-milestone]")].map(m => m.dataset.milestoneDone).join(",")`)) === "true,true,false,false,false");
cek("salinan bertanda tangan tersimpan sebagai dokumen tersendiri", (await ada('[data-documents] [data-document-kind="signed"]')));
await tekanAksi("[data-activate]", "contractId", idKontrak);
await tungguSampai(`document.querySelector("[data-contract-page]")?.dataset.contractState === "active"`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("CTR-03: kontrak aktif; outlet belum tentu beroperasi dan pendapatan belum dicatat", (await data("[data-contract-page]", "contractState")) === "active" && (await b.nilai(`[...document.querySelectorAll("[data-milestones] [data-milestone]")].map(m => m.dataset.milestoneDone).join(",")`)) === "true,true,true,false,false" && (await b.nilai(teks(kamus["contracts.milestone_not_recorded"]))), `${await data("[data-contract-page]", "contractState")} ${await pesanGalat()}`);
await setel("#opening-openedOn", HARI_INI);
await kirimForm("#opening-openedOn");
await tungguSampai(`!!document.querySelector('[data-milestone="outlet_operational"][data-milestone-done="true"]')`, 15000);
await b.ke(ASAL + jalurKontrak, 2500);
cek("tonggak Outlet Operational dicatat tersendiri; Revenue Realized tetap belum dicatat", (await b.nilai(`[...document.querySelectorAll("[data-milestones] [data-milestone]")].map(m => m.dataset.milestoneDone).join(",")`)) === "true,true,true,true,false");
const riwayat = await b.nilai(`[...document.querySelectorAll("[data-contract-history] [data-event]")].map(e => e.dataset.event)`);
cek("riwayat kontrak memuat penyusunan, revisi, pengajuan, persetujuan, tanda tangan, alokasi, aktivasi dan pembukaan", ["drafted", "revised", "submitted", "approved", "fully_approved", "signed", "allocation_secured", "activated", "outlet_opened"].every((k) => riwayat.includes(k)), JSON.stringify(riwayat));
await halamanBersih("kontrak aktif");
await b.potretPenuh(`${KELUAR}/m5-10-kontrak-aktif.png`, 16000);

const akhirRenewal = awalBulan(3);
await setel("#contract-renew-end", akhirRenewal);
await kirimForm("#contract-renew-end");
cek("CTR-04: renewal disusun sebagai kontrak baru dan Manager diarahkan ke halamannya", await tungguSampai(`/^\\/dashboard\\/contracts\\/[0-9a-f-]{36}$/.test(location.pathname) && location.pathname !== ${JSON.stringify(jalurKontrak)} && !!document.querySelector("[data-contract-page]")`, 15000), `${await alamat()} ${await pesanGalat()}`);
const jalurRenewal = await alamat();
cek("CTR-04: renewal dimulai tepat pada akhir kontrak sebelumnya, berstatus draf, dan belum mengalokasikan ruang", (await data("[data-period]", "period")) === `${P.end}/${akhirRenewal}` && (await data("[data-contract-page]", "contractState")) === "draft" && (await data("[data-predecessor]", "predecessor")) === nomorKontrak && (await gandaAlokasi()) === 0, `${await data("[data-period]", "period")}`);
await b.ke(ASAL + jalurKontrak, 2500);
cek("kontrak asal menunjuk renewal-nya dan tidak dapat direnewal dua kali", (await ada("[data-renewal]")) && !(await ada("#contract-renew-end")));
const akhirDini = hari(30);
await setel("#contract-end-endsOn", akhirDini);
await setel("#contract-end-reason", "Uji peramban M5: pengakhiran lebih awal atas kesepakatan para pihak.");
await pasangBerkas("#contract-end-evidence", "surat-pengakhiran.pdf", PDF("surat pengakhiran sintetis uji peramban M5"));
await kirimForm("#contract-end-endsOn");
cek("CTR-04: Manager mengakhiri kontrak lebih awal dengan alasan dan bukti", await tungguSampai(`document.querySelector("[data-contract-page]")?.dataset.contractState === "terminated"`, 15000), await pesanGalat());
await b.ke(ASAL + jalurKontrak, 2500);
const [buku] = await db.query("SELECT to_char(max(upper(span)), 'YYYY-MM-DD') AS sampai FROM allocation WHERE active AND unit_id = $1 AND commitment_kind = 'contract' AND commitment_ref = $2", [unitN, idKontrak]);
cek("CTR-04: kontrak berstatus diakhiri dan alokasinya dipendekkan sampai tanggal berakhir", (await data("[data-contract-page]", "contractState")) === "terminated" && (await ada("[data-end-reason]")) && (buku?.sampai ?? akhirDini) === akhirDini, `${await data("[data-contract-page]", "contractState")} ${buku?.sampai}`);
await b.ke(ASAL + "/dashboard/contracts", 2500);
cek("daftar kontrak NFR memuat kontrak asal dan renewal, serta templat dengan label demo", (await data(`[data-contract=${JSON.stringify(nomorKontrak)}]`, "contractState")) === "terminated" && (await b.nilai(`document.querySelectorAll("[data-contract-list] [data-contract]").length`)) >= 2 && (await data("[data-templates] [data-template]", "templateState")) === "published" && (await ada("[data-publish-template]")));
await halamanBersih("daftar kontrak");
await b.potretPenuh(`${KELUAR}/m5-11-daftar-kontrak.png`, 12000);
await keluar();

// =========================================================== 10. Pihak luar: dokumen dan putaran tertutup
cek("login dealer lain (bukan pemegang mandat)", await masuk(DEALER2), await alamat());
cek("G08: dealer lain tidak dapat membuka kontrak, putaran, maupun peluangnya", (await tanpaAkses(jalurKontrak)) && (await tanpaAkses(jalurRenewal)) && (await tanpaAkses(jalurPutaran)) && (await tanpaAkses(jalurN)));
const tolak = [hrefDok1, hrefDok2].filter(Boolean);
const statusTolak = [];
for (const h of tolak) statusTolak.push((await unduh(h)).status);
cek("G08: dokumen kontrak tidak dapat diunduh pihak luar walaupun alamatnya diketahui", tolak.length === 2 && statusTolak.every((s) => s === 403 || s === 404), JSON.stringify(statusTolak));
await b.ke(ASAL + "/dashboard/contracts", 2200);
cek("daftar kontrak dan bidding dealer lain kosong", (await b.nilai(`document.querySelectorAll("[data-contract-list] [data-contract]").length`)) === 0);
await keluar();
const idBerkas = [hrefDok1, hrefDok2].filter(Boolean).map((h) => h.split("/").at(-2));
cek("riwayat akses dokumen: unduhan yang diizinkan dan yang ditolak tercatat per berkas", (await jumlah("SELECT count(*) AS n FROM file_access WHERE file_id = ANY($1::uuid[]) AND outcome = 'granted'", [idBerkas])) >= 2 && (await jumlah("SELECT count(*) AS n FROM file_access WHERE file_id = ANY($1::uuid[]) AND outcome = 'denied'", [idBerkas])) >= 2);
cek("integritas: tidak ada alokasi ganda setelah seluruh skenario", (await gandaAlokasi()) === 0);

const galat = b.galat.filter((g) => !(/Failed to load resource: the server responded with a status of 40[134]/.test(g) && [...diminta].some((u) => g.trim().endsWith(u))));
console.log("\nGALAT KONSOL:", galat.length ? "\n  " + [...new Set(galat)].join("\n  ") : "tidak ada");
console.log(`\nM5: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
for (const h of hasil.filter((x) => x[0] === "GAGAL")) console.log("  GAGAL", h[1], h[2]);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || galat.length ? 1 : 0;
