// Uji peramban M2: data komersial di marketplace (label status, tarif, nilai kosong, chip saringan, asal data),
// shortlist dan perbandingan, brief kebutuhan, kelola aset menurut mandat, tata kelola data (isu, laporan migrasi),
// basis data mitra, navigasi per peran dan tampilan ponsel. Dijalankan oleh jalankan.mjs sesudah uji.mjs pada
// instans uji yang sama (database brightspace_test, fixture sintetis berlabel). Pakai: npm run uji-peramban
// Password akun sintetis dibaca dari var/akun-sintetis-uji.txt dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";
import { FORMAT, UNIT } from "../../scripts/db/seed.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const { loadCatalog } = await import("../../src/modules/inventory/index.ts");
const { db, closePool } = await import("../../src/shared/db.ts");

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
const S3 = "00000000-0000-4000-8000-000000000103";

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
const berhasil = (ms = 8000) => tungguSampai(`[...document.querySelectorAll("[role=status]")].some(e => e.textContent.trim().length > 0)`, ms);
const pesanGalat = () => b.nilai(`[...document.querySelectorAll("[role=alert]")].map(e => e.textContent.trim()).filter(Boolean).join(" | ").slice(0, 200)`);
const masuk = async (email) => {
  await b.ke(ASAL + "/?masuk=1", 1500);
  // Tanpa dialog login berarti sesi sebelumnya masih aktif: berhenti dengan pesan jelas, bukan galat "null".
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
  // Menu akun datang lewat streaming: tunggu sampai tombolnya ada sebelum diklik.
  if (!(await tungguSampai(`!!(${tombol}) || (${sudahKeluar})`, 15000))) throw new Error("keluar: menu akun tidak muncul");
  await b.nilai(`${tombol}?.click()`);
  const ok = await tungguSampai(sudahKeluar, 15000);
  if (!ok) throw new Error("keluar: sesi masih aktif setelah Logout");
  return ok;
};
const menuDasbor = () => b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].map(a => a.getAttribute("href"))`);
const tanpaAkses = async (jalur) => { await b.ke(ASAL + jalur, 1800); return b.nilai(`!!document.querySelector("[data-no-access]")`); };
const tanpaMelebar = async () => {
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden, .tanpa-batang-gulir, .leaflet-container, .animate-geser-kiri, .animate-geser-kanan"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 40))`);
  return [lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`];
};
const hari = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// Angka acuan dihitung dari database uji lewat read model yang sama, bukan ditulis tetap di sini.
const katalog = await loadCatalog();
const idAngka = (n) => n.toLocaleString("id-ID");

// =========================================================== marketplace tanpa login
await b.ke(ASAL + "/", 2500);
cek("beranda: tiga jalur cari (lahan, SPBU, peta)", await b.nilai(`(() => { const a = [...document.querySelectorAll("[data-jalur-cari] a")].map(x => x.getAttribute("href")); return a.length === 3 && a.includes("/list/lahan") && a.includes("/list/spbu") && a.some(h => h.startsWith("/map/lahan")); })()`), JSON.stringify(await b.nilai(`[...document.querySelectorAll("[data-jalur-cari] a")].map(x => x.getAttribute("href"))`)));
const ringkasan = await b.nilai(`document.querySelector("[data-ringkasan-data]")?.dataset.ringkasanData`);
cek("beranda: ringkasan data sama dengan isi database (SPBU|lahan|tersedia)", ringkasan === `${katalog.meta.spbu}|${katalog.meta.lahan}|${katalog.meta.lahanTersedia}`, `${ringkasan} vs ${katalog.meta.spbu}|${katalog.meta.lahan}|${katalog.meta.lahanTersedia}`);
cek("beranda: jalur ruang kerja untuk tenant dan dealer", await b.nilai(`document.querySelectorAll("[data-jalur-pengguna] a, [data-jalur-pengguna] button").length >= 2`));
cek("beranda: pita replika prototipe tetap tampil", await b.nilai(teks("Replika prototipe")));
await b.potretPenuh(`${KELUAR}/m2-beranda.png`, 5200);

await b.ke(ASAL + "/list/lahan", 1800);
const jumlahDaftar = await b.nilai(`document.body.innerText.match(/([\\d.]+) lahan ditemukan/)?.[1]`);
cek("daftar lahan: jumlah sama dengan beranda dan database", jumlahDaftar === idAngka(katalog.meta.lahan), `${jumlahDaftar} vs ${idAngka(katalog.meta.lahan)}`);
await b.ke(ASAL + "/list/spbu", 1800);
const jumlahSpbu = await b.nilai(`document.body.innerText.match(/([\\d.]+) SPBU ditemukan/i)?.[1]`);
cek("daftar SPBU: jumlah sama dengan database", jumlahSpbu === idAngka(katalog.meta.spbu), `${jumlahSpbu} vs ${idAngka(katalog.meta.spbu)}`);

// Alamat lama tetap berlaku: pengenal publik dari sumber dipertahankan.
const contoh = katalog.lahan.find((l) => !l.simulasi && l.label === "available" && l.tarif);
const spbuContoh = katalog.spbuById.get(contoh.spbuId);
for (const [nama, jalur, tanda] of [
  ["detail SPBU", `/detail/spbu?id=${spbuContoh.id}`, spbuContoh.nomor],
  ["detail lahan", `/detail/lahan?id=${spbuContoh.id}&lahanId=${contoh.id}`, contoh.kode],
  ["daftar lahan dengan saringan lama", `/list/lahan?NoSPBU=${spbuContoh.nomor}&IdTersewa=2`, "lahan ditemukan"],
  ["peta", `/map/lahan?NoSPBU=${spbuContoh.nomor}`, ""],
]) {
  const r = await fetch(ASAL + jalur);
  const html = await r.text();
  cek(`alamat lama ${nama}: 200 dan memuat datanya`, r.status === 200 && html.includes(tanda), `${r.status} ${jalur.slice(0, 70)}`);
}

// Fixture S1: tiga unit, label simulasi, tiga cara menyatakan tarif.
await b.ke(ASAL + "/list/lahan?NoSPBU=9900001", 2000);
const kartuS1 = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-kartu-lahan]")].map(a => [a.dataset.kartuLahan, { label: a.querySelector("[data-label]")?.dataset.label, mode: a.querySelector("[data-tarif-mode]")?.dataset.tarifMode, sim: !!a.querySelector("[data-simulasi]"), href: a.querySelector('a[href^="/detail/lahan"]')?.getAttribute("href") }]))`);
cek("daftar lahan S1: FX-A, FX-B, FX-C tampil berlabel data simulasi", ["FX-A", "FX-B", "FX-C"].every((k) => kartuS1[k]?.sim === true), JSON.stringify(Object.keys(kartuS1)));
cek("daftar lahan S1: cara tarif tampil apa adanya (tetap, mulai dari)", kartuS1["FX-A"]?.mode === "fixed" && kartuS1["FX-C"]?.mode === "starting_from", JSON.stringify([kartuS1["FX-A"]?.mode, kartuS1["FX-B"]?.mode, kartuS1["FX-C"]?.mode]));
await b.ke(ASAL + "/list/lahan?NoSPBU=9900002", 2000);
const kartuS2 = await b.nilai(`Object.fromEntries([...document.querySelectorAll("[data-kartu-lahan]")].map(a => [a.dataset.kartuLahan, { mode: a.querySelector("[data-tarif-mode]")?.dataset.tarifMode, teks: a.innerText, href: a.querySelector('a[href^="/detail/lahan"]')?.getAttribute("href") }]))`);
cek("daftar lahan S2: unit tanpa tarif menampilkan Belum tersedia, bukan Rp 0", kartuS2["FX-X"]?.mode === "none" && kartuS2["FX-X"].teks.includes("Belum tersedia") && !/Rp\s?0\b/.test(kartuS2["FX-X"].teks), JSON.stringify(kartuS2["FX-X"]?.teks?.replace(/\s+/g, " ").slice(0, 120)));
cek("daftar lahan S2: tarif atas permintaan tidak menampilkan angka", kartuS2["FX-Y"]?.mode === "on_request" && !/Rp\s?\d/.test(kartuS2["FX-Y"].teks), JSON.stringify(kartuS2["FX-Y"]?.teks?.replace(/\s+/g, " ").slice(0, 120)));
await b.ke(ASAL + "/list/lahan?NoSPBU=9900002&MinHarga=0&MaxHarga=1000000000", 2000);
cek("saringan harga: unit tanpa angka tarif tidak ikut cocok (kosong bukan nol)", await b.nilai(`!document.querySelector('[data-kartu-lahan="FX-X"]') && !document.querySelector('[data-kartu-lahan="FX-Y"]')`), await alamat());

// AC-013: chip saringan aktif, dilepas satu per satu, juga dari keadaan kosong.
await b.ke(ASAL + "/list/lahan?NoSPBU=9900003&IdTersewa=3", 2000);
cek("saringan Akan Tersedia: hanya FX-U", await b.nilai(`(() => { const k = [...document.querySelectorAll("[data-kartu-lahan]")].map(a => a.dataset.kartuLahan); return k.length === 1 && k[0] === "FX-U" && document.querySelector('[data-kartu-lahan="FX-U"] [data-label]').dataset.label === "upcoming"; })()`));
cek("chip saringan: dua saringan aktif tampil", await b.nilai(`document.querySelector("[data-saring-aktif]")?.dataset.saringAktif === "2" && !!document.querySelector('[data-lepas-saring="IdTersewa"]') && !!document.querySelector('[data-lepas-saring="NoSPBU"]')`));
await klik('[data-lepas-saring="IdTersewa"]');
cek("chip saringan: melepas status mempertahankan nomor SPBU", await tungguSampai(`location.search.includes("NoSPBU=9900003") && !location.search.includes("IdTersewa") && document.querySelectorAll("[data-kartu-lahan]").length > 1`), await alamat());
await b.ke(ASAL + "/list/lahan?NoSPBU=9900002&IdTersewa=3", 2000);
cek("hasil kosong: pesan, chip saringan dan tombol hapus semua tersedia", await b.nilai(`(() => { const k = document.querySelector("[data-hasil-kosong]"); return !!k && !!k.querySelector('[data-lepas-saring="IdTersewa"]') && k.innerText.includes("Hapus semua saringan"); })()`));
await b.potret(`${KELUAR}/m2-hasil-kosong.png`);
await b.nilai(`document.querySelector('[data-hasil-kosong] [data-lepas-saring="IdTersewa"]').click()`);
cek("hasil kosong: melepas satu saringan memunculkan hasil lagi", await tungguSampai(`!document.querySelector("[data-hasil-kosong]") && document.querySelectorAll("[data-kartu-lahan]").length >= 2`), await alamat());

// Rincian lahan: tarif, asal data, perkiraan ketersediaan, unit yang sedang diperiksa.
await b.ke(ASAL + kartuS1["FX-B"].href, 2500);
cek("detail FX-B: tarif bulanan dengan setara tahunan dan asal data", await b.nilai(`document.querySelector("[data-tarif]")?.dataset.tarif === "fixed" && document.querySelector("[data-setara-tahunan]")?.dataset.setaraTahunan === "60000000" && !!document.querySelector("[data-asal-data]")`), await b.nilai(`document.querySelector("[data-tarif]")?.innerText.replace(/\\s+/g, " ").slice(0, 160)`));
cek("detail lahan tamu: ajakan masuk untuk menyimpan lokasi", await b.nilai(`!!document.querySelector('[data-aksi-lahan="tamu"] [data-buka-login]')`));
await b.ke(ASAL + kartuS1["FX-C"].href, 2500);
cek("detail FX-C: tarif mulai dari ditandai bukan harga final", await b.nilai(`document.querySelector("[data-tarif]")?.dataset.tarif === "starting_from" && !!document.querySelector("[data-bukan-final]")`));
await b.ke(ASAL + "/list/lahan?NoSPBU=9900003", 2000);
const kartuS3 = await b.nilai(`[...document.querySelectorAll("[data-kartu-lahan]")].map(a => ({ kode: a.dataset.kartuLahan, label: a.querySelector("[data-label]")?.dataset.label, href: a.querySelector('a[href^="/detail/lahan"]')?.getAttribute("href") }))`);
cek("daftar lahan S3: FX-K (masih ditempati, tidak ditawarkan) berlabel Tersewa, tidak pernah Tersedia", kartuS3.find((k) => k.kode === "FX-K")?.label === "occupied", JSON.stringify(kartuS3.map((k) => `${k.kode}:${k.label}`)));
cek("daftar lahan S3: dua unit berkode sama tetap dua kartu terpisah", kartuS3.filter((k) => k.kode === "FX-D").length === 2);
await b.ke(ASAL + kartuS3.find((k) => k.kode === "FX-U").href, 2500);
cek("detail FX-U: Akan tersedia dengan tanggal indikatif, belum terverifikasi (AC-016)", await b.nilai(`document.querySelector("[data-akan-tersedia]")?.dataset.akanTersedia === "indicative" && document.querySelector("[data-label]")?.dataset.label === "upcoming"`), await b.nilai(`document.querySelector("[data-akan-tersedia]")?.innerText.replace(/\\s+/g, " ").slice(0, 140)`));
await b.ke(ASAL + kartuS3.find((k) => k.kode === "FX-D").href, 2500);
// Unit berkode ganda ditahan untuk transaksi, tetapi label publiknya tetap label dari sumber: pemeriksaan data bukan status komersial.
cek("detail FX-D: keterangan data sedang diperiksa tampil, label sumber tidak diubah", await b.nilai(`!!document.querySelector("[data-sedang-diperiksa]") && document.querySelector("[data-label]")?.dataset.label === "available"`), await b.nilai(`document.querySelector("[data-sedang-diperiksa]")?.innerText.slice(0, 90)`));
await b.potretPenuh(`${KELUAR}/m2-detail-diperiksa.png`, 2600);
await b.ke(`${ASAL}/detail/spbu?id=${S1}`, 2500);
const inventori = await b.nilai(`document.querySelector("[data-inventori]")?.dataset.inventori`);
const hitungS1 = Object.fromEntries(["available", "upcoming", "needs_confirmation", "occupied"].map((k) => [k, katalog.lahan.filter((l) => l.spbuId === S1 && l.label === k).length]));
cek("detail SPBU S1: ringkasan inventori per status sama dengan database", inventori === Object.entries(hitungS1).map(([k, n]) => `${k}:${n}`).join("|"), `${inventori} vs ${JSON.stringify(hitungS1)}`);
cek("detail SPBU tamu: tidak ada aksi kelola (hanya untuk pemegang mandat dan NFR)", !(await b.nilai(`!!document.querySelector("[data-aksi-lahan]")`)));
await b.potretPenuh(`${KELUAR}/m2-detail-spbu.png`, 3600);

// =========================================================== tenant: shortlist, banding, brand dan brief
await db.query("DELETE FROM shortlist_item WHERE account_id = (SELECT id FROM account WHERE email = 'tenant01@brightspace.test')").catch(() => undefined);
cek("login tenant01", await masuk("tenant01@brightspace.test"), await alamat());
const menuTenant = await menuDasbor();
cek("menu tenant: Brand dan Shortlist ada, tanpa menu aset, mitra dan kualitas data", ["/dashboard/brands", "/dashboard/shortlist"].every((h) => menuTenant.includes(h)) && !menuTenant.some((h) => ["/dashboard/assets", "/dashboard/partners", "/dashboard/data"].includes(h)), JSON.stringify(menuTenant));
cek("ringkasan: kartu Pekerjaan Anda menaut ke ruang kerja M2", await b.nilai(`[...document.querySelectorAll("[data-work-links] a")].some(a => a.getAttribute("href") === "/dashboard/shortlist")`));
for (const jalur of ["/dashboard/assets", "/dashboard/partners", "/dashboard/data"]) {
  await b.ke(ASAL + jalur, 1500);
  cek(`tenant membuka ${jalur}: dialihkan ke /dashboard`, await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
}
for (const kode of ["FX-A", "FX-B"]) {
  await b.ke(ASAL + kartuS1[kode].href, 2500);
  await tungguSampai(`!!document.querySelector('[data-simpan-lokasi="belum"] button')`);
  await klik('[data-simpan-lokasi="belum"] button');
  cek(`tenant: ${kode} tersimpan dari halaman rincian`, await tungguSampai(`!!document.querySelector('[data-simpan-lokasi="tersimpan"]')`), await pesanGalat());
}
await b.ke(ASAL + kartuS1["FX-A"].href, 2500);
cek("tenant: tanda tersimpan tetap ada setelah dimuat ulang", await tungguSampai(`!!document.querySelector('[data-simpan-lokasi="tersimpan"]')`, 4000));
await b.ke(ASAL + "/dashboard/shortlist", 2000);
cek("shortlist: dua lokasi tersimpan tampil", await b.nilai(`["FX-A", "FX-B"].every(k => !!document.querySelector('[data-shortlist-unit="' + k + '"]'))`));
await b.nilai(`document.querySelectorAll('#compare-form input[name=banding]').forEach(c => { c.checked = true; })`);
await b.nilai(`document.querySelector("#compare-form").requestSubmit()`);
cek("banding lokasi: tabel memakai basis tahunan untuk tarif bulanan (AC-015)", await tungguSampai(`(() => { const t = document.querySelector("[data-compare-table]"); if (!t) return false; const sel = [...t.querySelectorAll('[data-compare-row="annual"] td')].map(td => td.innerText.replace(/[^0-9]/g, "")); return sel.length === 2 && sel.every(v => v.startsWith("60000000")); })()`), await b.nilai(`[...document.querySelectorAll('[data-compare-row="annual"] td')].map(td => td.innerText.replace(/\\s+/g, " ")).join(" | ")`));
await b.potretPenuh(`${KELUAR}/m2-shortlist.png`, 2600);
await b.ke(ASAL + "/dashboard/brands", 2000);
cek("brand tenant: dua brand dengan format usaha masing-masing", await b.nilai(`!!document.querySelector('[data-brand="Brand Uji"] [data-format="Booth"]') && !!document.querySelector('[data-brand="Brand Uji"] [data-format="Café"]') && !!document.querySelector('[data-brand="Brand Uji Express"] [data-format="Kios"]') && !${teks("Brand Uji Dua")}`));
await b.potretPenuh(`${KELUAR}/m2-brand.png`, 2600);
await b.ke(`${ASAL}/dashboard/brands/formats/${FORMAT.kios}`, 2200);
cek("brief: formulir kebutuhan tampil dengan kriteria privat untuk tenant sendiri", await b.nilai(`!!document.querySelector("[data-brief-form]") && !!document.querySelector('fieldset[data-criterion="annual_rent"]') && !!document.querySelector('fieldset[data-criterion="size_m2"]')`));
await setel("#brief-size_m2-min", "30");
await setel("#brief-size_m2-max", "10");
await kirimForm("#brief-title");
cek("brief: rentang terbalik ditolak pada kriterianya, tidak ditukar diam-diam", await tungguSampai(`!!document.querySelector('fieldset[data-criterion="size_m2"] [role=alert]')`), await pesanGalat());
await setel("#brief-size_m2-min", "8");
await setel("#brief-size_m2-max", "20");
await setel("#brief-size_m2-kind", "mandatory");
await setel("#brief-electricity_w-value", "");
await setel("#brief-annual_rent-min", "");
await setel("#brief-annual_rent-max", "54321000");
await kirimForm("#brief-title");
cek("brief: draf tersimpan, listrik yang dikosongkan dicatat belum dinyatakan", await tungguSampai(`(() => { const d = document.querySelector("[data-draft-brief]"); return !!d && !!d.querySelector('tr[data-criterion="size_m2"]') && !d.querySelector('tr[data-criterion="electricity_w"]'); })()`), await pesanGalat());
await b.nilai(`[...document.querySelectorAll("[data-draft-brief] button")].find(x => x.type === "submit").click()`);
cek("brief: konfirmasi PIC menjadikan draf versi yang berlaku", await tungguSampai(`(() => { const c = document.querySelector("[data-confirmed-brief]"); return !!c && !document.querySelector("[data-draft-brief]") && c.querySelector('tr[data-criterion="size_m2"]')?.innerText.includes("8") && c.querySelector('tr[data-criterion="size_m2"]')?.innerText.includes("20"); })()`), await pesanGalat());
cek("brief tenant sendiri: batas sewa privat terlihat oleh pemiliknya", await b.nilai(`document.querySelector('[data-confirmed-brief] tr[data-criterion="annual_rent"]')?.innerText.includes("54.321.000")`));
await b.potretPenuh(`${KELUAR}/m2-brief.png`, 4200);
cek("brief organisasi lain: tenant01 tidak dapat membuka format tenant lain", await tanpaAkses(`/dashboard/brands/formats/${FORMAT.gerai}`));
await keluar();

// =========================================================== dealer: aset menurut mandat
cek("login dealer01", await masuk("dealer01@brightspace.test"), await alamat());
await b.ke(ASAL + "/dashboard/stations", 2000);
const kelola = await b.nilai(`document.querySelector("[data-manage-assets]")?.getAttribute("href")`);
cek("dealer: tautan Kelola aset pada mandat aktif", kelola === `/dashboard/stations/${S1}`, String(kelola));
await b.ke(ASAL + kelola, 2200);
cek("dealer: ruang kerja SPBU S1 memuat unit dan area fisiknya", await b.nilai(`["FX-A", "FX-B", "FX-C"].every(k => !!document.querySelector('tr[data-unit-code="' + k + '"]')) && document.querySelectorAll("[data-area]").length >= 1`));
await b.potretPenuh(`${KELUAR}/m2-aset-spbu.png`, 4200);
cek("dealer tanpa mandat: SPBU S3 ditolak dengan keterangan (AC-003)", await tanpaAkses(`/dashboard/stations/${S3}`));
cek("dealer tanpa mandat: unit FX-U di S3 ditolak", await tanpaAkses(`/dashboard/units/${UNIT.U}`));
await b.ke(`${ASAL}/dashboard/units/${UNIT.B}`, 2200);
cek("dealer: halaman unit memisahkan okupansi, kontrak, ketersediaan dan reservasi", await b.nilai(`(document.querySelector("[data-unit-facts]")?.dataset.unitFacts ?? "").split("|").length === 4`), await b.nilai(`document.querySelector("[data-unit-facts]")?.dataset.unitFacts`));
const mulai = hari(30);
await setel("#availability-availability", "upcoming");
await setel("#availability-availableFrom", mulai);
await kirimForm("#availability-availability");
cek("dealer: ketersediaan diubah menjadi Akan tersedia", await berhasil() && await tungguSampai(`(document.querySelector("[data-unit-facts]")?.dataset.unitFacts ?? "").includes("upcoming")`), `${await pesanGalat()} ${await b.nilai(`document.querySelector("[data-unit-facts]")?.dataset.unitFacts`)}`);
await b.potretPenuh(`${KELUAR}/m2-unit.png`, 5200);
await b.ke(ASAL + kartuS1["FX-B"].href, 2500);
cek("marketplace mengikuti ruang kerja: FX-B kini Akan tersedia dari pihak berwenang", await b.nilai(`document.querySelector("[data-label]")?.dataset.label === "upcoming" && document.querySelector("[data-akan-tersedia]")?.dataset.akanTersedia === "verified"`), await b.nilai(`document.querySelector("[data-akan-tersedia]")?.innerText.replace(/\\s+/g, " ").slice(0, 120)`));
cek("detail lahan dealer bermandat: tautan kelola unit di ruang kerja", await tungguSampai(`document.querySelector('[data-aksi-lahan="dealer"] a')?.getAttribute("href") === "/dashboard/units/${UNIT.B}"`, 4000));
await b.ke(`${ASAL}/dashboard/units/${UNIT.B}`, 2200);
await setel("#availability-availability", "available");
await setel("#availability-availableFrom", "");
await kirimForm("#availability-availability");
cek("dealer: ketersediaan dikembalikan menjadi Tersedia", await berhasil() && await tungguSampai(`(document.querySelector("[data-unit-facts]")?.dataset.unitFacts ?? "").includes("|available")`), await pesanGalat());
cek("riwayat unit: dua perubahan ketersediaan tercatat", await b.nilai(`document.querySelectorAll('[data-history-field="availability"], [data-history-kind="availability"]').length >= 2`), `${await b.nilai(`document.querySelectorAll("[data-history-kind]").length`)} baris riwayat`);
for (const jalur of ["/dashboard/assets", "/dashboard/partners", "/dashboard/data", "/dashboard/shortlist"]) {
  await b.ke(ASAL + jalur, 1500);
  cek(`dealer membuka ${jalur}: dialihkan ke /dashboard`, await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
}
await keluar();
cek("login dealer02", await masuk("dealer02@brightspace.test"), await alamat());
cek("dealer lain: ruang kerja SPBU S1 ditolak", await tanpaAkses(`/dashboard/stations/${S1}`));
cek("dealer lain: unit FX-A ditolak", await tanpaAkses(`/dashboard/units/${UNIT.A}`));
await keluar();

// =========================================================== NFR Officer: aset, kualitas data, mitra
cek("login officer", await masuk("officer.uji@brightspace.test"), await alamat());
const menuOfficer = await menuDasbor();
cek("menu officer: Aset, Mitra dan Kualitas data", ["/dashboard/assets", "/dashboard/partners", "/dashboard/data"].every((h) => menuOfficer.includes(h)), JSON.stringify(menuOfficer));
await b.ke(ASAL + "/dashboard/assets?cari=9900001", 2000);
cek("aset NFR: pencarian nomor menemukan SPBU simulasi", await b.nilai(`!!document.querySelector('tr[data-station-number="9900001"] a[href="/dashboard/stations/${S1}"]')`));
await b.ke(ASAL + "/dashboard/data", 2500);
cek("kualitas data: tabel kelengkapan, batch sumber dan antrean isu tampil", await b.nilai(`!!document.querySelector("[data-quality-table]") && document.querySelectorAll("[data-batch-source]").length >= 1 && document.querySelectorAll("tr[data-issue-kind]").length >= 1`));
cek("kualitas data: tanpa skor keyakinan numerik", !(await b.nilai(`/confidence score|skor keyakinan|skor kepercayaan/i.test(document.body.innerText)`)));
// AST-04: pemeriksaan kontrak berakhir dijalankan Officer. FX-K (kontrak fixture berakhir, masih ditempati) tidak dibuka kembali.
await b.nilai(`document.querySelector("[data-expiry-check] button").click()`);
cek("pemeriksaan kontrak berakhir: Officer menjalankannya dan hasilnya dilaporkan", await tungguSampai(`/Pemeriksaan selesai: \\d+ kontrak berakhir/.test(document.querySelector("[data-expiry-check] [role=status]")?.textContent ?? "")`), `${await b.nilai(`document.querySelector("[data-expiry-check] [role=status]")?.textContent`)} ${await pesanGalat()}`);
const unitK = (await db.query("SELECT availability, reconciliation_hold FROM unit WHERE id = $1", [UNIT.K]))[0];
const isuK = Number((await db.query("SELECT count(*) AS n FROM data_issue WHERE kind = 'occupancy_after_expiry' AND object_id = $1 AND status = 'open'", [UNIT.K]))[0].n);
cek("pemeriksaan kontrak berakhir: FX-K menjadi Perlu konfirmasi, ditahan, dengan satu tugas pengecekan fisik", unitK.availability === "needs_confirmation" && unitK.reconciliation_hold === true && isuK === 1, JSON.stringify({ ...unitK, isuK }));
await b.ke(ASAL + "/list/lahan?NoSPBU=9900003", 2000);
cek("marketplace setelah pemeriksaan: FX-K tidak pernah tampil Tersedia", await b.nilai(`["needs_confirmation", "occupied"].includes(document.querySelector('[data-kartu-lahan="FX-K"] [data-label]')?.dataset.label)`), await b.nilai(`document.querySelector('[data-kartu-lahan="FX-K"] [data-label]')?.dataset.label`));
await b.ke(ASAL + "/dashboard/data", 2500);
await b.potretPenuh(`${KELUAR}/m2-kualitas-data.png`, 5200);
await b.ke(ASAL + "/dashboard/data?jenis=duplicate_code", 2500);
cek("antrean isu: saringan jenis hanya menampilkan kode ganda", await b.nilai(`(() => { const r = [...document.querySelectorAll("tr[data-issue-kind]")]; return r.length > 0 && r.every(x => x.dataset.issueKind === "duplicate_code" && x.dataset.issueStatus === "open"); })()`));
const jalurIsu = await b.nilai(`document.querySelector('tr[data-issue-kind] a[href^="/dashboard/data/issues/"]')?.getAttribute("href")`);
await b.ke(ASAL + jalurIsu, 2200);
cek("isu kode ganda: semua unit terkait dan baris sumbernya dapat ditelusuri", await b.nilai(`document.querySelectorAll("[data-subject]").length >= 2 && !!document.querySelector("#resolve-resolution, form [name=resolution]")`), `${await b.nilai(`document.querySelectorAll("[data-subject]").length`)} subjek`);
await b.potretPenuh(`${KELUAR}/m2-isu.png`, 4200);
await b.ke(ASAL + "/dashboard/data", 2000);
const sumberBatch = await b.nilai(`[...document.querySelectorAll("tr[data-batch-source]")].map(r => [r.dataset.batchSource, r.querySelector("a")?.getAttribute("href")])`);
const batchPotret = sumberBatch.find(([s]) => /snapshot/.test(s)) ?? sumberBatch[0];
await b.ke(ASAL + batchPotret[1], 2500);
const setara = await b.nilai(`[...document.querySelectorAll("[data-aggregate-table] [data-equal]")].map(e => e.dataset.equal)`);
cek("laporan migrasi: hasil per baris dan agregat sebelum–sesudah tampil, semua agregat sama", await b.nilai(`!!document.querySelector("[data-outcome-table]") && !!document.querySelector("[data-reconciliation-table], [data-aggregate-table]")`) && setara.length > 0 && setara.every((x) => x === "true"), `${batchPotret[0]} ${JSON.stringify(setara)}`);
await b.potretPenuh(`${KELUAR}/m2-laporan-migrasi.png`, 6000);
await b.ke(ASAL + batchPotret[1] + "?hasil=duplicate", 2500);
cek("laporan migrasi: baris duplikat dapat ditelusuri satu per satu", await b.nilai(`document.querySelectorAll('[data-trace-outcome="duplicate"] > li').length === 4`), `${await b.nilai(`document.querySelectorAll("[data-trace-outcome] > li").length`)} baris`);

const namaMitra = `PT Mitra Peramban ${Date.now().toString(36)} (simulasi)`;
await b.ke(ASAL + "/dashboard/partners", 2200);
await setel("#prospect-name", namaMitra);
await kirimForm("#prospect-name");
cek("mitra: prospek baru tercatat dan rinciannya terbuka", await tungguSampai(`/^\\/dashboard\\/partners\\/[0-9a-f-]{36}$/.test(location.pathname) && document.querySelector("main h1")?.innerText.includes(${JSON.stringify(namaMitra)})`), `${await alamat()} ${await pesanGalat()}`);
await b.ke(ASAL + "/dashboard/partners", 2200);
await setel("#prospect-name", namaMitra.toUpperCase());
await kirimForm("#prospect-name");
cek("mitra: nama yang sama tidak dibuat dua kali tanpa pernyataan berbeda", await tungguSampai(`[...document.querySelectorAll("[role=alert]")].some(e => e.textContent.trim().length > 0)`) && Number((await db.query("SELECT count(*) AS n FROM organization WHERE lower(name) = lower($1)", [namaMitra]))[0].n) === 1, await pesanGalat());
await b.ke(ASAL + "/dashboard/partners?cari=" + encodeURIComponent("Mitra Peramban"), 2200);
const jalurMitra = await b.nilai(`document.querySelector('[data-partner=${JSON.stringify(namaMitra)}] a[href^="/dashboard/partners/"]')?.getAttribute("href")`);
cek("mitra: pencarian menemukan prospek dengan tahap siklusnya", !!jalurMitra && await b.nilai(`document.querySelector('[data-partner=${JSON.stringify(namaMitra)}]').dataset.lifecycle === "prospect"`), String(jalurMitra));
await b.ke(ASAL + jalurMitra, 2200);
await setel("#brand-new-name", "Brand Peramban");
await setel("#brand-new-category", "food_beverage");
await kirimForm("#brand-new-name");
cek("mitra: brand ditambahkan untuk prospek", await tungguSampai(`!!document.querySelector('[data-brand="Brand Peramban"]')`), await pesanGalat());
const idBrand = (await db.query("SELECT b.id FROM brand b JOIN organization o ON o.id = b.organization_id WHERE o.name = $1 AND b.name = 'Brand Peramban'", [namaMitra]))[0]?.id;
for (const nama of ["Kios", "Drive Thru"]) {
  await b.ke(ASAL + jalurMitra, 2000);
  await setel(`#format-new-${idBrand}-name`, nama);
  await kirimForm(`#format-new-${idBrand}-name`);
  await tungguSampai(`!!document.querySelector('[data-brand="Brand Peramban"] [data-format=${JSON.stringify(nama)}]')`);
}
cek("mitra: satu brand memiliki dua format usaha", await b.nilai(`document.querySelectorAll('[data-brand="Brand Peramban"] [data-format]').length === 2`), await pesanGalat());
await b.potretPenuh(`${KELUAR}/m2-mitra.png`, 5200);
await b.ke(`${ASAL}/dashboard/brands/formats/${FORMAT.kios}`, 2200);
// Officer mengetahui bahwa tenant menyatakan batas sewa, tetapi tidak pernah melihat nilainya dan tidak dapat mengisinya.
const barisPrivat = await b.nilai(`(() => { const r = document.querySelector('[data-confirmed-brief] tr[data-criterion="annual_rent"]'); return r ? { privat: r.dataset.private, teks: r.innerText.replace(/\\s+/g, " ") } : null; })()`);
cek("brief tenant dilihat officer: nilai privat tidak ditampilkan dan tidak ada isian privat", !!barisPrivat && barisPrivat.privat === "true" && !/\d/.test(barisPrivat.teks) && !(await b.nilai(`document.body.innerText.includes("54.321.000") || document.body.innerText.includes("54321000") || !!document.querySelector('fieldset[data-criterion="annual_rent"]')`)), JSON.stringify(barisPrivat));
cek("brief tenant dilihat officer: officer tidak dapat mengonfirmasi atau mencabut", await b.nilai(`!document.querySelector("#brief-revoke-reason") && ![...document.querySelectorAll("[data-draft-brief] button")].length`));
await keluar();

// =========================================================== manager
cek("login manager", await masuk("manager.uji@brightspace.test"), await alamat());
await b.ke(ASAL + jalurIsu, 2200);
cek("manager: melihat isu tetapi tanpa formulir penyelesaian (tugas officer)", await b.nilai(`document.querySelectorAll("[data-subject]").length >= 2 && !document.querySelector("#resolve-resolution, form [name=resolution]")`));
await b.ke(ASAL + "/dashboard/partners", 2200);
cek("manager: tidak ada tombol pemeriksaan kontrak berakhir (tugas officer)", await (async () => { await b.ke(ASAL + "/dashboard/data", 2200); return b.nilai(`!!document.querySelector("[data-quality-table]") && !document.querySelector("[data-expiry-check]")`); })());
await b.ke(ASAL + "/dashboard/partners", 2200);
cek("manager: basis data mitra terbuka tanpa formulir tambah prospek", await b.nilai(`document.querySelectorAll("[data-partner]").length >= 1 && !document.querySelector("#prospect-name")`));

// =========================================================== ponsel 375
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["aset", "/dashboard/assets"], ["kualitas-data", "/dashboard/data"], ["laporan-migrasi", batchPotret[1]], ["isu", jalurIsu], ["mitra", "/dashboard/partners"], ["rincian-mitra", jalurMitra], ["aset-spbu", `/dashboard/stations/${S1}`], ["unit", `/dashboard/units/${UNIT.A}`], ["brief", `/dashboard/brands/formats/${FORMAT.booth}`]]) {
  await b.ke(ASAL + jalur, 2000);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
  await b.potretPenuh(`${KELUAR}/m2-ponsel-${nama}.png`, 4200);
}
await b.ukuran(1440, 900);
await keluar();
await masuk("tenant01@brightspace.test");
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["brand", "/dashboard/brands"], ["shortlist", "/dashboard/shortlist"], ["detail-lahan-fixture", kartuS1["FX-A"].href], ["daftar-lahan-chip", "/list/lahan?NoSPBU=9900003&IdTersewa=3"]]) {
  await b.ke(ASAL + jalur, 2000);
  const [ok, ket] = await tanpaMelebar();
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, ok, ket);
  await b.potretPenuh(`${KELUAR}/m2-ponsel-${nama}.png`, 4200);
}
await b.ukuran(1440, 900);

// =========================================================== dua bahasa pada halaman M2
await b.ke(ASAL + "/dashboard/shortlist", 2000);
await klik('header button[name=locale][value=en]');
cek("bahasa Inggris: halaman shortlist berganti bahasa tanpa kunci kamus tampil mentah", await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true" && document.querySelector("main h1")?.innerText === "Saved locations"`, 6000) && !(await b.nilai(`/\\b(shortlist|briefs|units|common)\\.[a-z_]+\\b/.test(document.querySelector("main").innerText)`)), await b.nilai(`document.querySelector("main h1")?.innerText`));
await klik('header button[name=locale][value=id]');
cek("bahasa Indonesia: kembali ke bahasa semula", await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 6000));
await keluar();

console.log("\nGALAT KONSOL:", b.galat.length ? "\n  " + [...new Set(b.galat)].join("\n  ") : "tidak ada");
console.log(`\nM2: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || b.galat.length ? 1 : 0;
