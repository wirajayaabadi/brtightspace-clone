// Uji interaksi lewat Chrome headless: marketplace (cari, saring, urutkan, paginasi, detail, peta jelajah, Best Use, tampilan ponsel)
// dan fondasi platform M1 (registrasi, verifikasi email, onboarding, login dan jalur kembali, lupa password, navigasi per peran,
// isolasi peran dan organisasi, transfer PIC, nonaktivasi akun, dua bahasa).
// Dijalankan oleh jalankan.mjs pada instans uji (database brightspace_test, akun sintetis). Pakai: npm run uji-peramban
// Password akun sintetis dibaca dari var/akun-sintetis-uji.txt dan tidak pernah dicetak. Email dibaca dari outbox sandbox di database uji.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const { listSandboxMail } = await import("../../src/modules/platform/index.ts");
const { closePool } = await import("../../src/shared/db.ts");
/** Token dari email sandbox terbaru untuk satu alamat. */
const tokenSurat = async (kepada, jenis) => {
  const surat = (await listSandboxMail(kepada)).find((m) => m.kind === jenis);
  if (!surat?.link) throw new Error(`email ${jenis} untuk ${kepada} tidak ada di outbox`);
  return encodeURIComponent(new URL(surat.link).searchParams.get("token"));
};

const ASAL = process.env.ASAL ?? "http://localhost:3223";
const V2 = path.resolve(import.meta.dirname, "../..");
const KELUAR = path.join(import.meta.dirname, "potret");
fs.mkdirSync(KELUAR, { recursive: true });
const sandiUji = (email) => {
  const baris = fs.readFileSync(`${V2}/var/akun-sintetis-uji.txt`, "utf-8").split("\n").find((b) => b.startsWith(email + " "));
  if (!baris) throw new Error("akun uji tidak ada: " + email);
  return baris.trim().split(/\s+/)[1];
};
const u = JSON.parse(fs.readFileSync(`${V2}/src/lib/unggulan.json`, "utf-8"));

const b = await buka({ lebar: 1440, tinggi: 900 });
const hasil = [];
const cek = (nama, ok, ket = "") => { hasil.push([ok ? "LOLOS" : "GAGAL", nama, ket]); console.log(ok ? "LOLOS" : "GAGAL", nama, ket); };
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const klik = (sel) => b.nilai(`${q(sel)}.click()`);
const ketik = async (sel, teks) => { await b.nilai(`${q(sel)}.focus()`); await b.kirim("Input.insertText", { text: teks }); };
const pilih = (sel, nilai) => b.nilai(`(() => { const el = ${q(sel)}; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(el, ${JSON.stringify(nilai)}); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const tungguSampai = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await b.nilai(expr).catch(() => false)) return true; await b.jeda(150); } return false; };
const alamat = () => b.nilai("location.pathname + location.search");

// ---------- beranda: tab cari dan kirim
await b.ke(ASAL + "/", 2500);
cek("beranda: tombol Tampilkan mati sebelum diisi", await b.nilai(`${q("#panel-kota button[type=submit]")}.disabled`));
await pilih("#panel-kota select", "kodya-jakarta-selatan");
await b.jeda(200);
cek("beranda: tombol Tampilkan aktif setelah kota dipilih", !(await b.nilai(`${q("#panel-kota button[type=submit]")}.disabled`)));
await klik("#tab-kode");
await b.jeda(200);
cek("beranda: tab Cari Kode menampilkan panel kode", await b.nilai(`!${q("#panel-kode")}.hidden && ${q("#panel-kota")}.hidden`));
await ketik("#panel-kode input", "3113701");
await b.jeda(200);
await klik("#panel-kode button[type=submit]");
cek("beranda: cari kode membuka daftar lahan", await tungguSampai(`location.pathname === "/list/lahan" && location.search.includes("NoSPBU=3113701") && document.body.innerText.includes("lahan ditemukan")`), await alamat());
const jumlahKode = await b.nilai(`document.body.innerText.match(/([\\d.]+) lahan ditemukan/)?.[1]`);
cek("daftar lahan: hasil tersaring menurut kode", Number(String(jumlahKode).replace(/\./g, "")) < 100, `${jumlahKode} lahan`);
cek("daftar lahan: isian terisi dari alamat", (await b.nilai(`${q("#NoSPBU")}.value`)) === "3113701");

// ---------- daftar lahan: urutkan, reset
await b.nilai(`[...document.querySelectorAll("button")].find(x => x.textContent.includes("Urutkan")).click()`);
await b.jeda(200);
cek("daftar lahan: menu Urutkan terbuka", await b.nilai(`[...document.querySelectorAll("button")].find(x => x.textContent.includes("Urutkan")).getAttribute("aria-expanded") === "true"`));
await b.potret(`${KELUAR}/urutkan.png`);
await b.nilai(`document.querySelector('input[name=urutan][value="2"]').click()`);
cek("daftar lahan: memilih urutan mengirim formulir", await tungguSampai(`location.search.includes("urutan=2") && location.search.includes("NoSPBU=3113701")`), await alamat());
await b.jeda(600);
const hargaUrut = await b.nilai(`[...document.querySelectorAll("article h6")].map(h => Number(h.textContent.replace(/[^0-9]/g, "")) || Infinity).slice(0, 8)`);
cek("daftar lahan: harga terendah lebih dulu", hargaUrut.every((v, i) => i === 0 || hargaUrut[i - 1] <= v), JSON.stringify(hargaUrut));
await b.nilai(`[...document.querySelectorAll("a")].find(x => x.textContent.includes("Reset")).click()`);
cek("daftar lahan: Reset mengosongkan saringan dan isian", await tungguSampai(`location.pathname === "/list/lahan" && location.search === "" && ${q("#NoSPBU")}?.value === ""`), await alamat());
await b.nilai(`[...document.querySelectorAll("button")].find(x => x.textContent.includes("Filter")).click()`);
await b.jeda(150);
cek("daftar lahan: tombol Filter melipat saringan lanjutan", await b.nilai(`${q("#periode")}.closest("[hidden]") !== null`));

// ---------- paginasi
await b.ke(ASAL + "/list/spbu", 1500);
await b.nilai(`[...document.querySelectorAll('nav[aria-label="Halaman"] a')].find(a => a.textContent.trim() === "2").click()`);
cek("daftar SPBU: paginasi ke halaman 2", await tungguSampai(`location.search.includes("Page=2") && document.querySelector('nav[aria-label="Halaman"] a[aria-current=page]')?.textContent.trim() === "2"`), await alamat());

// ---------- detail SPBU: galeri, spesifikasi, bagikan, korsel
await b.ke(`${ASAL}/detail/spbu?id=${u.spbu[0]}`, 2500);
const fotoAwal = await b.nilai(`document.querySelector('a[aria-label^="Buka foto"] img').src`);
await klik('button[aria-label="Foto berikutnya"]');
await b.jeda(200);
cek("detail SPBU: tombol galeri mengganti foto", (await b.nilai(`document.querySelector('a[aria-label^="Buka foto"] img').src`)) !== fotoAwal);
await b.nilai(`document.querySelector("details summary").click()`);
await b.jeda(200);
cek("detail SPBU: Detail Spesifikasi terbuka", await b.nilai(`document.querySelector("details").open`));
await b.nilai(`[...document.querySelectorAll("article button")].find(x => x.textContent.includes("Share")).click()`);
await b.jeda(200);
cek("detail SPBU: menu Share terbuka", await b.nilai(`[...document.querySelectorAll("article button")].find(x => x.textContent.includes("Share")).getAttribute("aria-expanded") === "true"`));
await b.potret(`${KELUAR}/share.png`);
await b.kirim("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await b.jeda(200);
cek("detail SPBU: Escape menutup menu Share", await b.nilai(`[...document.querySelectorAll("article button")].find(x => x.textContent.includes("Share")).getAttribute("aria-expanded") === "false"`));
cek("detail SPBU: peta Leaflet termuat", await tungguSampai(`document.querySelectorAll(".leaflet-tile-loaded").length > 0`, 10000));
cek("detail SPBU tanpa login: Best Use Recommendation tidak tampil", !(await b.nilai(`document.body.innerText.includes("Best Use Recommendation")`)));
cek("detail tidak dikenal: pesan tidak ditemukan", await (async () => { await b.ke(`${ASAL}/detail/spbu?id=tidak-ada`, 1500); return b.nilai(`document.body.innerText.includes("Halaman tidak ditemukan")`); })());

cek("halaman tidak ditemukan: navbar dan footer tampil satu kali", await b.nilai(`document.querySelectorAll("nav[aria-label='Menu utama']").length === 1 && document.querySelectorAll("footer").length === 1`));

// ---------- peta jelajah
await b.ke(ASAL + "/list/lahan?NoSPBU=3113701", 1500);
const tautPeta = await b.nilai(`[...document.querySelectorAll("a")].find(a => a.textContent.includes("Explor di Peta"))?.getAttribute("href")`);
cek("daftar lahan: Explor di Peta membawa saringan", tautPeta === "/map/lahan?NoSPBU=3113701", String(tautPeta));
await b.ke(ASAL + tautPeta, 2500);
cek("peta (cari kode): hasil pencarian tampil dan peta dipaskan", await tungguSampai(`${q("#ringkasan-peta")}?.textContent.includes("lahan sesuai pencarian") && document.querySelectorAll(".pj-penanda, .pj-gugus").length >= 1`), await b.nilai(`${q("#ringkasan-peta")}?.textContent`));
cek("peta (cari kode): isian terisi dari alamat", (await b.nilai(`document.querySelector("#daftar-peta input[name=NoSPBU]").value`)) === "3113701");
await b.ke(ASAL + "/map/lahan?Lat=-6.13131&Long=106.792&Radius=2900&Zoom=15", 2500);
cek("peta: layar penuh tanpa navbar dan footer", await b.nilai(`!document.querySelector("nav[aria-label='Menu utama']") && !document.querySelector("footer")`));
cek("peta: ubin Leaflet termuat", await tungguSampai(`document.querySelectorAll(".leaflet-tile-loaded").length > 0`, 10000));
cek("peta: penanda SPBU dengan label harga", await tungguSampai(`document.querySelectorAll(".pj-penanda").length >= 5 && [...document.querySelectorAll(".pj-label")].some(e => e.textContent.includes("Rp "))`), `${await b.nilai(`document.querySelectorAll(".pj-penanda").length`)} penanda`);
const ringkasAwal = await b.nilai(`${q("#ringkasan-peta")}.textContent`);
cek("peta: ringkasan jumlah lahan di area", /lahan di area ini/.test(ringkasAwal), ringkasAwal);
cek("peta: daftar berisi 20 kartu pertama", (await b.nilai(`document.querySelectorAll("#daftar-peta article").length`)) === 20);
await b.nilai(`[...document.querySelectorAll("#daftar-peta button")].find(x => x.textContent.includes("berikutnya")).click()`);
await b.jeda(200);
cek("peta: tombol berikutnya menambah kartu", (await b.nilai(`document.querySelectorAll("#daftar-peta article").length`)) > 20);
await b.potret(`${KELUAR}/peta.png`);
const spbuKe2 = await b.nilai(`[...new Set([...document.querySelectorAll("#daftar-peta article")].map(a => a.dataset.spbu))][1]`);
await b.nilai(`document.querySelector('#daftar-peta article[data-spbu="${spbuKe2}"] h2 button').click()`);
cek("peta: memilih kartu membuka jendela Daftar Lahan", await tungguSampai(`document.querySelector(".pj-jendela")?.textContent.includes("Daftar Lahan") && document.querySelector(".pj-jendela a[href^='/detail/lahan']") !== null`), await alamat());
cek("peta: penanda terpilih ditandai dan zoom naik ke 16", await b.nilai(`document.querySelectorAll(".pj-terpilih").length === 1 && location.search.includes("Zoom=16")`), await alamat());
await b.potret(`${KELUAR}/peta-jendela.png`);
await klik(".leaflet-popup-close-button");
await b.jeda(300);
await klik(".leaflet-control-zoom-out");
await b.jeda(500);
await klik(".leaflet-control-zoom-out");
await b.jeda(500);
await klik(".leaflet-control-zoom-out");
cek("peta: memperkecil memuat area lebih luas dan alamat ikut berubah", await tungguSampai(`location.search.includes("Zoom=13") && location.search.includes("Radius=12000") && Number(${q("#ringkasan-peta")}.textContent.replace(/\\./g, "").match(/(\\d+) lahan di area/)?.[1] ?? 0) > 100`, 8000), `${await alamat()} | ${await b.nilai(`${q("#ringkasan-peta")}.textContent`)}`);
cek("peta: SPBU berdekatan digabung menjadi gugus", await tungguSampai(`document.querySelectorAll(".pj-gugus").length > 0`, 3000));
await pilih("#daftar-peta select[name=IdTersewa]", "2");
await b.nilai(`document.querySelector("#daftar-peta form").requestSubmit()`);
cek("peta: Apply Filters hanya tersedia", await tungguSampai(`location.search.includes("IdTersewa=2") && document.querySelectorAll("#daftar-peta article").length > 0 && [...document.querySelectorAll("#daftar-peta article")].every(a => a.textContent.includes("Tersedia") && !a.textContent.includes("Tersewa"))`, 8000), await alamat());
await b.nilai(`[...document.querySelectorAll("#daftar-peta button")].find(x => x.textContent.trim() === "Reset").click()`);
cek("peta: Reset mengosongkan saringan", await tungguSampai(`!location.search.includes("IdTersewa") && document.querySelector("#daftar-peta select[name=IdTersewa]").value === "" && [...document.querySelectorAll("#daftar-peta article")].some(a => a.textContent.includes("Tersewa"))`, 8000), await alamat());
await pilih("#daftar-peta select[name=IdKota]", "kodya-jakarta-selatan");
await b.nilai(`document.querySelector("#daftar-peta form").requestSubmit()`);
cek("peta: memilih wilayah menampilkan semua lahan kota itu", await tungguSampai(`location.search.includes("IdKota=kodya-jakarta-selatan") && ${q("#ringkasan-peta")}.textContent.includes("lahan sesuai pencarian")`, 8000), await b.nilai(`${q("#ringkasan-peta")}.textContent`));
await klik('button[aria-controls="daftar-peta"][aria-label="Sembunyikan daftar"]');
await b.jeda(500);
cek("peta: daftar bisa dilipat", await b.nilai(`${q("#daftar-peta")}.inert === true && ${q("#daftar-peta")}.getBoundingClientRect().right <= 1`));
await b.nilai(`document.querySelector('#daftar-peta a[aria-label="Kembali ke daftar lahan"]').click()`);
cek("peta: tombol kembali membawa saringan ke daftar lahan", await tungguSampai(`location.pathname === "/list/lahan" && location.search.includes("IdKota=kodya-jakarta-selatan")`), await alamat());

// ---------- login, jalur kembali, navigasi per peran
const masuk = async (email, sandi) => {
  // Menunggu dialog dan kedua isiannya benar-benar ada. Jeda tetap 300 ms pernah kurang setelah logout pada mesin yang
  // sedang sibuk: isian belum ada, dan pengisian berhenti dengan "Illegal invocation" (RUN-20261223-07).
  const dialogSiap = `document.querySelector("dialog")?.open === true && !!document.querySelector("#masuk-email") && !!document.querySelector("#masuk-password")`;
  if (!(await b.nilai(dialogSiap))) {
    let siap = false;
    for (let i = 0; i < 3 && !siap; i++) { await klik("[data-buka-login]").catch(() => {}); siap = await tungguSampai(dialogSiap, 5000); }
    if (!siap) throw new Error(`masuk ${email}: dialog login tidak terbuka`);
  }
  await b.nilai(`(() => { for (const s of ["#masuk-email", "#masuk-password"]) { const el = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true })); } })()`);
  await ketik("#masuk-email", email);
  await ketik("#masuk-password", sandi);
  await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
};
const keluar = async () => {
  await b.ke(ASAL + "/", 1200);
  await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu utama'] button, nav[aria-label='Main menu'] button")].find(x => x.textContent.trim() === "Logout")?.click()`);
  return tungguSampai(`location.pathname === "/" && !!document.querySelector("[data-buka-login]")`);
};
const menuDasbor = () => b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].map(a => a.textContent.trim().replace(/\\s+/g, " "))`);
const isi = async (sel, teks) => { await b.nilai(`(() => { const el = ${q(sel)}; const d = el.closest("details"); if (d) d.open = true; el.scrollIntoView({ block: "center" }); })()`); await ketik(sel, teks); };
const kirimForm = (sel) => b.nilai(`${q(sel)}.form.requestSubmit()`);
const teks = (pola) => `document.body.innerText.includes(${JSON.stringify(pola)})`;

await b.ke(ASAL + "/dashboard", 2000);
cek("dashboard tanpa login: dialihkan ke /?masuk=1 dan modal terbuka", await tungguSampai(`location.pathname === "/" && location.search.includes("masuk=1") && document.querySelector("dialog")?.open === true`), await alamat());
await b.potret(`${KELUAR}/modal-login.png`);
await b.ke(ASAL + "/dashboard/organization", 2000);
cek("halaman workspace tanpa login: alamat asal dibawa sebagai jalur kembali", await tungguSampai(`location.pathname === "/" && new URLSearchParams(location.search).get("kembali") === "/dashboard/organization" && document.querySelector("dialog")?.open === true`), await alamat());
await b.ke(ASAL + "/dashboard", 2000);
await ketik("#masuk-email", "tenant01@brightspace.test");
await ketik("#masuk-password", "SALAH-SALAH-SALAH");
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
cek("login: password salah menampilkan pesan", await tungguSampai(`document.querySelector('dialog [role=alert]')?.textContent.includes("tidak cocok")`));
cek("login: email tetap terisi setelah gagal", await tungguSampai(`document.querySelector("#masuk-email").value === "tenant01@brightspace.test"`, 3000));
cek("login: password dikosongkan setelah gagal", (await b.nilai(`document.querySelector("#masuk-password").value`)) === "");
cek("login: peringatan bukan password Pertamina tetap ada", await b.nilai(`document.querySelector("dialog").innerText.includes("Jangan gunakan password Pertamina")`));
await ketik("#masuk-password", sandiUji("tenant01@brightspace.test"));
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
cek("login tenant: masuk ke /dashboard", await tungguSampai(`location.pathname === "/dashboard" && document.body.innerText.includes("Halo, Tenant Uji 01")`), await alamat());
const menuTenant = await menuDasbor();
cek("workspace tenant: menu sesuai peran", ["Ringkasan", "Organisasi", "Notifikasi", "Profil akun", "Keamanan", "Jelajahi lokasi", "Peta lahan"].every((m) => menuTenant.some((x) => x.startsWith(m))) && !menuTenant.some((x) => /Kelola akun|Tinjauan|SPBU dan mandat|Jejak audit/.test(x)), JSON.stringify(menuTenant));
cek("workspace: breadcrumb, pemilih bahasa, lonceng notifikasi dan menu akun tampil", await b.nilai(`!!document.querySelector("nav[aria-label='Jejak halaman']") && !!document.querySelector("header [role=group][aria-label='Bahasa']") && !!document.querySelector('header a[href="/dashboard/notifications"]') && !!document.querySelector("button[aria-label='Menu akun']")`));
cek("workspace: pita replika prototipe tetap tampil", await b.nilai(teks("Replika prototipe.")));
await b.potret(`${KELUAR}/dasbor-tenant.png`);
for (const jalur of ["/dashboard/admin", "/dashboard/reviews", "/dashboard/stations", "/dashboard/audit"]) {
  await b.ke(ASAL + jalur, 1500);
  cek(`tenant membuka ${jalur}: dialihkan ke /dashboard`, await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
}
await b.nilai(`document.querySelector("nav[aria-label='Menu dashboard'] a[href='/dashboard/organization']").click()`);
cek("navigasi: Organisasi terbuka dengan breadcrumb dan penanda halaman aktif", await tungguSampai(`location.pathname === "/dashboard/organization" && document.querySelector("nav[aria-label='Jejak halaman']").innerText.includes("Organisasi") && document.querySelector("nav[aria-label='Menu dashboard'] a[aria-current=page]")?.getAttribute("href") === "/dashboard/organization"`), await alamat());
cek("organisasi tenant: organisasi sendiri terverifikasi, organisasi lain tidak tampil", await tungguSampai(`document.querySelector("main h1")?.innerText.includes("PT Brand Uji Satu (simulasi)") && !!${q("#outletCount")} && ${teks("Terverifikasi")} && !${teks("PT Brand Uji Dua")} && !${teks("Dealer Uji")}`));
await isi("#outletCount", "12");
await kirimForm("#outletCount");
cek("profil usaha Level 2: tersimpan dengan pesan berhasil", await tungguSampai(`[...document.querySelectorAll("[role=status]")].some(e => e.textContent.includes("Profil usaha disimpan."))`));
await b.ke(ASAL + "/dashboard/organization", 1800);
cek("profil usaha Level 2: nilai tetap ada setelah dimuat ulang; isian kosong tidak menjadi nol", await b.nilai(`${q("#outletCount")}.value === "12" && ${q("#website")}.value === ""`));
await b.potretPenuh(`${KELUAR}/organisasi-tenant.png`, 2600);

// ---------- dua bahasa (CORE-02)
await b.ke(ASAL + "/dashboard", 1500);
await b.nilai(`[...document.querySelectorAll("header [role=group] button")].find(x => x.value === "en").click()`);
cek("bahasa: Inggris mengganti label, peran dan alamat tetap", await tungguSampai(`location.pathname === "/dashboard" && ${teks("Hello, Tenant Uji 01")} && !!document.querySelector("nav[aria-label='Dashboard menu']") && ${teks("Corporate Tenant")}`), await alamat());
await b.ke(ASAL + "/dashboard", 1500);
cek("bahasa: pilihan bertahan setelah halaman dimuat ulang", await b.nilai(teks("Hello, Tenant Uji 01")));
await b.ke(ASAL + "/dashboard/organization", 1500);
cek("bahasa: nilai profil tidak berubah saat bahasa diganti", await b.nilai(`${q("#outletCount")}.value === "12" && ${teks("Verified")}`));
await b.ke(ASAL + "/list/lahan", 2500);
// Lahan dengan harga terisi: sebagian lahan di data sumber tidak berharga, dan yang kosong tidak boleh tampil sebagai nol.
const jalurLahanUji = await b.nilai(`[...document.querySelectorAll("article")].find(a => Number(a.querySelector("h6")?.textContent.replace(/\\D/g, "")) > 0)?.querySelector('a[href^="/detail/lahan"]')?.getAttribute("href")`);
cek("daftar lahan: ada lahan berharga untuk uji bahasa", !!jalurLahanUji, String(jalurLahanUji).slice(0, 70));
await b.ke(ASAL + jalurLahanUji, 2500);
const bacaHarga = () => b.nilai(`(() => { const e = document.querySelector("[data-harga-sewa]"); return { teks: e.textContent.trim(), nilai: e.dataset.hargaSewa }; })()`);
const hargaEn = await bacaHarga();
cek("bahasa Inggris: harga sewa ditulis IDR dengan nilai yang sama", hargaEn.teks.startsWith("IDR ") && hargaEn.teks.replace(/\D/g, "") === String(Math.round(Number(hargaEn.nilai))), JSON.stringify(hargaEn));
cek("bahasa Inggris: menu marketplace ikut berganti", await b.nilai(`!!document.querySelector("nav[aria-label='Main menu']") && document.querySelector("nav[aria-label='Main menu']").innerText.includes("Explore Locations")`));
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Main menu'] [role=group] button")].find(x => x.value === "id").click()`);
cek("bahasa: kembali ke Indonesia di alamat yang sama", await tungguSampai(`location.pathname + location.search === ${JSON.stringify(jalurLahanUji)} && !!document.querySelector("nav[aria-label='Menu utama']")`), await alamat());
await b.jeda(600);
const hargaId = await bacaHarga();
cek("bahasa Indonesia: harga sewa ditulis Rp dengan nilai dan objek yang sama", hargaId.teks.startsWith("Rp") && hargaId.teks.replace(/\D/g, "") === hargaEn.teks.replace(/\D/g, "") && hargaId.nilai === hargaEn.nilai, JSON.stringify(hargaId));

// ---------- marketplace setelah login: Best Use dan kontak (regresi)
await b.ke(ASAL + "/", 1500);
cek("login tenant: navbar berganti sapaan dengan menu Dashboard dan Logout", await b.nilai(`(() => { const n = document.querySelector("nav[aria-label='Menu utama']"); return n.innerText.includes("Selamat Datang") && n.innerText.includes("Tenant Uji 01") && !n.querySelector("[data-buka-login]") && !!n.querySelector('a[href="/dashboard"]') && [...n.querySelectorAll("button")].some(x => x.textContent.trim() === "Logout"); })()`));
cek("login tenant: modal tertutup", await b.nilai(`document.querySelector("dialog")?.open === false`));
await b.ke(`${ASAL}/detail/spbu?id=${u.spbu[0]}`, 2500);
cek("tenant: Best Use Recommendation tampil dengan tab Red Ocean", await tungguSampai(`document.body.innerText.includes("Best Use Recommendation") && ${q("#tab-bestuse-merah")}?.getAttribute("aria-selected") === "true"`));
const barisMerah = await b.nilai(`[...document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]")].map(r => [...r.children].map(c => c.textContent.trim()))`);
cek("tenant: Red Ocean berisi baris dengan gap positif", barisMerah.length > 0 && barisMerah.every((r) => r.length === 5 && r[4].startsWith("+") && Number(r[2]) > Number(r[3])), JSON.stringify(barisMerah.slice(0, 2)));
await klik("#tab-bestuse-biru");
await b.jeda(200);
const barisBiru = await b.nilai(`[...document.querySelectorAll("#panel-bestuse-biru tbody tr[data-baris]")].map(r => [...r.children].map(c => c.textContent.trim()))`);
cek("tenant: tab Blue Ocean berganti dan berisi gap negatif", (await b.nilai(`!${q("#panel-bestuse-biru")}.hidden && ${q("#panel-bestuse-merah")}.hidden`)) && barisBiru.length > 0 && barisBiru.every((r) => r[4].startsWith("-") && Number(r[2]) < Number(r[3])), JSON.stringify(barisBiru.slice(0, 2)));
cek("tenant: semua baris terbuka, tanpa tombol Become Tenant", (barisMerah.length > 3 || barisBiru.length > 3) && !(await b.nilai(`document.body.innerText.includes("Become Tenant to See More")`)), `${barisMerah.length} merah, ${barisBiru.length} biru`);
await b.nilai(`document.querySelector("#tab-bestuse-biru").scrollIntoView({ block: "center" })`);
await b.jeda(200);
await b.potret(`${KELUAR}/best-use-tenant.png`);
cek("tenant: formulir Kontak SPBU aktif dengan nama dan email akun", await b.nilai(`${q("#kontak-nama")}.value === "Tenant Uji 01" && ${q("#kontak-email")}.value === "tenant01@brightspace.test" && !${q("#kontak-pesan")}.disabled && ${q("#kontak-kategori")}.options.length === 12 && ${q("#kontak-lahan")}.options.length > 1 && !document.body.innerText.includes("Login To Contact")`));
await ketik("#kontak-hp", "81200000000");
await pilih("#kontak-lahan", await b.nilai(`${q("#kontak-lahan")}.options[1].value`));
await pilih("#kontak-kategori", "Auto Care");
await ketik("#kontak-pesan", "abc");
await b.nilai(`${q("#kontak-setuju")}.click()`);
await b.nilai(`${q("#kontak-pesan")}.form.noValidate = true; ${q("#kontak-pesan")}.form.requestSubmit()`);
cek("tenant: pesan terlalu pendek ditolak dan isian lain tetap ada", await tungguSampai(`document.querySelector('form [role=alert]')?.textContent.includes("10 sampai") && ${q("#kontak-hp")}.value === "81200000000" && ${q("#kontak-kategori")}.value === "Auto Care"`));
await ketik("#kontak-pesan", " Apakah lahan ini masih tersedia untuk bengkel motor?");
await b.nilai(`${q("#kontak-pesan")}.form.requestSubmit()`);
cek("tenant: isian lengkap diterima dengan keterangan bahwa pesan tidak dikirim", await tungguSampai(`document.querySelector('[role=status]')?.textContent.includes("pesan tidak dikirim ke SPBU")`));

// ---------- keluar, lalu kembali ke halaman asal setelah login (CORE-01)
await b.ke(ASAL + "/dashboard", 1500);
await klik("button[aria-label='Menu akun']");
await b.jeda(200);
await b.nilai(`[...document.querySelectorAll("[data-account-menu] button")].find(x => x.textContent.trim() === "Logout").click()`);
cek("keluar dari menu akun workspace: kembali ke beranda dengan tombol Login", await tungguSampai(`location.pathname === "/" && !!document.querySelector("nav[aria-label='Menu utama'] [data-buka-login]")`), await alamat());
await b.ke(ASAL + "/dashboard", 1500);
cek("setelah keluar: dashboard tidak dapat dibuka", await tungguSampai(`location.pathname === "/" && location.search.includes("masuk=1")`), await alamat());
await b.ke(ASAL + jalurLahanUji, 2000);
await masuk("tenant01@brightspace.test", sandiUji("tenant01@brightspace.test"));
cek("jalur kembali: login dari detail lahan kembali ke halaman itu", await tungguSampai(`location.pathname + location.search === ${JSON.stringify(jalurLahanUji)} && document.querySelector("nav[aria-label='Menu utama']").innerText.includes("Tenant Uji 01")`), await alamat());
cek("keluar: tombol Login tampil lagi", await keluar(), await alamat());
// AC-001: saringan kota aktif sebelum login, masuk dari daftar, kembali ke hasil pencarian yang sama.
const jalurDaftarKota = "/list/lahan?IdKota=kodya-jakarta-selatan";
await b.ke(ASAL + jalurDaftarKota, 2000);
const hasilSebelumMasuk = await b.nilai(`document.querySelectorAll("a[href^='/detail/lahan']").length`);
await masuk("tenant01@brightspace.test", sandiUji("tenant01@brightspace.test"));
cek("jalur kembali (AC-001): login dari daftar bersaringan kota kembali ke hasil pencarian yang sama", (await tungguSampai(`location.pathname + location.search === ${JSON.stringify(jalurDaftarKota)} && document.querySelector("nav[aria-label='Menu utama']").innerText.includes("Tenant Uji 01")`)) && hasilSebelumMasuk > 0 && (await b.nilai(`document.querySelectorAll("a[href^='/detail/lahan']").length`)) === hasilSebelumMasuk, `${await alamat()} | ${hasilSebelumMasuk} tautan lahan`);
cek("jalur kembali (AC-001): saringan kota tetap terpilih setelah login", await b.nilai(`document.querySelector("select[name=IdKota], input[name=IdKota]")?.value === "kodya-jakarta-selatan"`));
cek("keluar setelah uji jalur kembali", await keluar(), await alamat());

// ---------- registrasi, verifikasi email, onboarding (AUTH-01, AUTH-02)
const acak = Math.random().toString(36).slice(2, 8);
const SANDI_BARU = "Uji-Peramban-2026x";
const SANDI_RESET = "Uji-Peramban-2026y";
const emailBaru = `uji.peramban.${acak}@brightspace.test`;
const emailPengganti = `uji.pengganti.${acak}@brightspace.test`;
const emailUndangan = `uji.officer.${acak}@brightspace.test`;
const orgBaru = `PT Uji Peramban ${acak} (simulasi)`;
const centang = (sel) => b.nilai(`(() => { const el = ${q(sel)}; if (!el.checked) el.click(); })()`);
await b.ke(ASAL + "/register", 2000);
cek("registrasi: hanya Corporate Tenant dan Dealer Owner yang ditawarkan", (await b.nilai(`[...document.querySelectorAll("input[name=role]")].map(r => r.value).join(",")`)) === "tenant,dealer");
await ketik("#name", "Uji Peramban Baru");
await ketik("#email", emailBaru);
await ketik("#password", "pendek1");
await ketik("#passwordConfirm", "pendek1");
await centang("input[name=consent]");
await b.nilai(`${q("#name")}.form.noValidate = true; ${q("#name")}.form.requestSubmit()`);
cek("registrasi: password lemah ditolak di server, nama dan email tetap terisi", await tungguSampai(`${q("#password-error")}?.textContent.includes("minimal 10") && ${q("#name")}.value === "Uji Peramban Baru" && ${q("#email")}.value === ${JSON.stringify(emailBaru)}`));
await ketik("#password", SANDI_BARU);
await ketik("#passwordConfirm", SANDI_BARU);
await centang("input[name=consent]");
await b.nilai(`${q("#name")}.form.requestSubmit()`);
cek("registrasi: berhasil dan meminta verifikasi email", await tungguSampai(teks("Periksa email Anda")));
cek("registrasi: tautan kotak surat sandbox tidak ditawarkan di mode produksi", await b.nilai(`!document.querySelector('a[href^="/dev/mailbox"]')`));
await b.potret(`${KELUAR}/registrasi-terkirim.png`);
await masuk(emailBaru, SANDI_BARU);
cek("verifikasi email: belum bisa login sebelum email diverifikasi", await tungguSampai(`document.querySelector('dialog [role=alert]')?.textContent.includes("belum aktif")`));
const tautanVerifikasi = "/auth/activate?token=" + await tokenSurat(emailBaru, "verify_email");
await b.ke(ASAL + tautanVerifikasi, 2000);
await b.ke(ASAL + tautanVerifikasi, 2000);
cek("verifikasi email: membuka tautan dua kali belum memakainya", await b.nilai(`${teks("Verifikasi email")} && !!document.querySelector("main form button[type=submit]")`));
await klik("main form button[type=submit]");
cek("verifikasi email: akun aktif setelah dikonfirmasi", await tungguSampai(teks("Akun aktif. Silakan masuk.")));
await b.ke(ASAL + tautanVerifikasi, 2000);
cek("verifikasi email: tautan hanya berlaku satu kali", await b.nilai(teks("Tautan tidak berlaku lagi.")));
await masuk(emailBaru, SANDI_BARU);
cek("onboarding: akun baru diarahkan ke langkah Organisasi", await tungguSampai(`location.pathname === "/onboarding" && !!document.querySelector("[data-onboarding-step=organization]")`), await alamat());
await b.ke(ASAL + "/dashboard", 1800);
cek("onboarding: workspace belum terbuka sebelum profil dasar selesai", await tungguSampai(`location.pathname === "/onboarding"`), await alamat());
await ketik("#organizationName", orgBaru);
await kirimForm("#organizationName");
cek("onboarding: langkah Profil usaha", await tungguSampai(`!!document.querySelector("[data-onboarding-step=profile]") && ${teks("Langkah 2 dari 3")}`));
await keluar();
await masuk(emailBaru, SANDI_BARU);
cek("onboarding: setelah login lagi dilanjutkan dari langkah terakhir", await tungguSampai(`location.pathname === "/onboarding" && !!document.querySelector("[data-onboarding-step=profile]")`), await alamat());
await pilih("#businessType", "food_beverage");
await pilih("#scale", "national");
await ketik("#primaryBrand", "Brand Peramban");
await ketik("#contactPhone", "0812 5550 0123");
await kirimForm("#primaryBrand");
cek("onboarding: langkah Tinjau menampilkan isian dan status Belum terverifikasi", await tungguSampai(`!!document.querySelector("[data-onboarding-step=review]") && ${teks(orgBaru)} && ${teks("Belum terverifikasi")} && ${teks("Food & Beverage")}`));
await b.potretPenuh(`${KELUAR}/onboarding-tinjau.png`, 2200);
await b.nilai(`[...document.querySelectorAll("main form button[type=submit]")].find(x => x.textContent.includes("Kirim dan buka workspace")).click()`);
cek("onboarding selesai: workspace terbuka dengan status organisasi belum terverifikasi", await tungguSampai(`location.pathname === "/dashboard" && ${teks("Halo, Uji Peramban Baru")} && ${teks("Organisasi belum terverifikasi.")}`), await alamat());
await b.ke(ASAL + "/onboarding", 1800);
cek("onboarding selesai: wizard tidak dibuka lagi", await tungguSampai(`location.pathname === "/dashboard"`), await alamat());

// ---------- lupa password (AUTH-03)
await keluar();
await b.ke(ASAL + "/auth/recovery", 1800);
await ketik("#email", `tidak.ada.${acak}@brightspace.test`);
await kirimForm("#email");
await tungguSampai(`!!document.querySelector("main [role=status]")`);
const jawabanTakDikenal = await b.nilai(`document.querySelector("main [role=status]").textContent`);
await b.ke(ASAL + "/auth/recovery", 1800);
await ketik("#email", emailBaru);
await kirimForm("#email");
await tungguSampai(`!!document.querySelector("main [role=status]")`);
cek("lupa password: jawaban sama untuk alamat terdaftar dan tidak terdaftar", jawabanTakDikenal.length > 20 && jawabanTakDikenal === await b.nilai(`document.querySelector("main [role=status]").textContent`), jawabanTakDikenal);
await b.ke(ASAL + "/auth/reset?token=" + await tokenSurat(emailBaru, "password_reset"), 2000);
await ketik("#password", SANDI_RESET);
await ketik("#passwordConfirm", SANDI_RESET);
await kirimForm("#password");
cek("atur ulang password: berhasil", await tungguSampai(teks("Password diperbarui.")));
await masuk(emailBaru, SANDI_BARU);
cek("atur ulang password: password lama ditolak", await tungguSampai(`document.querySelector('dialog [role=alert]')?.textContent.includes("tidak cocok")`));
await masuk(emailBaru, SANDI_RESET);
cek("atur ulang password: password baru diterima", await tungguSampai(`location.pathname === "/dashboard" && ${teks("Halo, Uji Peramban Baru")}`), await alamat());

// ---------- NFR Officer: tinjau klaim, verifikasi bertahap (ORG-04, ORG-05)
await keluar();
await masuk("officer.uji@brightspace.test", sandiUji("officer.uji@brightspace.test"));
await tungguSampai(`location.pathname === "/dashboard" && ${teks("Halo, Officer Uji")}`);
const menuOfficer = await menuDasbor();
cek("workspace officer: menu Tinjauan ada, tanpa Kelola akun, Jejak audit, Organisasi", menuOfficer.some((x) => x.startsWith("Tinjauan")) && !menuOfficer.some((x) => /Kelola akun|Jejak audit|Organisasi|SPBU dan mandat/.test(x)), JSON.stringify(menuOfficer));
await b.ke(ASAL + "/dashboard/admin", 1500);
cek("officer membuka /dashboard/admin: dialihkan ke /dashboard", await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
await b.ke(ASAL + "/dashboard/reviews", 2000);
const kartuKlaim = `li[data-claim-organization=${JSON.stringify(orgBaru)}]`;
cek("tinjauan: klaim identitas organisasi baru masuk antrean; transfer PIC tidak tampil untuk officer", await b.nilai(`${q(kartuKlaim)}?.dataset.claimKind === "organization_identity" && !${teks("Transfer PIC (")}`));
await b.nilai(`${q(kartuKlaim + " button[value=accept]")}.form.noValidate = true; ${q(kartuKlaim + " button[value=accept]")}.click()`);
cek("tinjauan: keputusan tanpa alasan ditolak", await tungguSampai(`${q(kartuKlaim + " [role=alert]")}?.textContent.length > 5`));
await isi(kartuKlaim + " textarea[name=reason]", "Identitas organisasi sintetis sesuai.");
await klik(kartuKlaim + " button[value=accept]");
cek("tinjauan: klaim diterima dan keluar dari antrean", await tungguSampai(`!${q(kartuKlaim)}`));
await b.potretPenuh(`${KELUAR}/tinjauan-officer.png`, 2200);

// ---------- transfer PIC (ORG-02, G01)
await keluar();
await masuk(emailBaru, SANDI_RESET);
await tungguSampai(`location.pathname === "/dashboard"`);
await b.ke(ASAL + "/dashboard/notifications", 1800);
cek("notifikasi: keputusan klaim sampai ke pengaju", await b.nilai(`[...document.querySelectorAll("[data-notification=unread]")].some(e => e.innerText.includes("Klaim Anda diterima."))`));
await b.ke(ASAL + "/dashboard/organization", 2000);
cek("verifikasi bertahap: organisasi menjadi Terverifikasi setelah klaim diterima", await b.nilai(`document.querySelector("main h1").innerText.includes(${JSON.stringify(orgBaru)}) && document.querySelector("main header").innerText.includes("Terverifikasi") && !document.querySelector("main header").innerText.includes("Belum")`));
await isi("#successorEmail", emailPengganti);
await isi("#evidenceNote", "Surat penunjukan sintetis nomor 001/UJI/2026.");
await kirimForm("#successorEmail");
cek("transfer PIC: usulan tercatat menunggu kesediaan pengganti", await tungguSampai(`!!document.querySelector("li[data-transfer-status=requested]")`));
await keluar();
await b.ke(ASAL + "/auth/activate?token=" + await tokenSurat(emailPengganti, "pic_transfer"), 2000);
cek("transfer PIC: tautan sekali pakai meminta kesediaan pengganti", await b.nilai(teks("Terima peran PIC")));
await ketik("#name", "Pengganti PIC Uji");
await ketik("#password", SANDI_BARU);
await ketik("#passwordConfirm", SANDI_BARU);
await kirimForm("#name");
cek("transfer PIC: kesediaan pengganti tercatat", await tungguSampai(teks("Kesediaan Anda tercatat.")));
await masuk("manager.uji@brightspace.test", sandiUji("manager.uji@brightspace.test"));
await tungguSampai(`location.pathname === "/dashboard" && ${teks("Halo, Manager Uji")}`);
const menuManager = await menuDasbor();
cek("workspace manager: menu Tinjauan dan Jejak audit, tanpa Kelola akun", menuManager.some((x) => x.startsWith("Tinjauan")) && menuManager.some((x) => x.startsWith("Jejak audit")) && !menuManager.some((x) => /Kelola akun/.test(x)), JSON.stringify(menuManager));
await b.ke(ASAL + "/dashboard/reviews", 2000);
const kartuTransfer = `li[data-transfer-organization=${JSON.stringify(orgBaru)}]`;
cek("transfer PIC: Manager melihat usulan dengan bukti kesediaan pengganti", await b.nilai(`${q(kartuTransfer)}?.dataset.transferStatus === "accepted" && ${q(kartuTransfer)}.innerText.includes("Bersedia,")`));
await isi(kartuTransfer + " textarea[name=reason]", "Bukti penunjukan sintetis lengkap.");
await klik(kartuTransfer + " button[value=approve]");
cek("transfer PIC: disetujui dan keluar dari antrean", await tungguSampai(`!${q(kartuTransfer)}`));
await b.ke(ASAL + "/dashboard/audit", 2000);
cek("jejak audit manager: keputusan transfer tercatat dengan alasan, tanpa peristiwa teknis akun", await b.nilai(`${teks("pic_transfer.approve")} && ${teks("Bukti penunjukan sintetis lengkap.")} && !${teks("auth.login")}`));
await keluar();
await masuk(emailBaru, SANDI_RESET);
await tungguSampai(`location.pathname === "/dashboard"`);
await b.ke(ASAL + "/dashboard/organization", 2000);
cek("transfer PIC: PIC lama kehilangan akses ke organisasi", await b.nilai(`${teks("Anda belum menjadi anggota organisasi.")} && !${q("#businessType")} && !${q("#successorEmail")} && !document.querySelector("main table")`));
await keluar();
await masuk(emailPengganti, SANDI_BARU);
await tungguSampai(`location.pathname === "/dashboard"`);
await b.ke(ASAL + "/dashboard/organization", 2000);
cek("transfer PIC: PIC baru memegang organisasi, PIC lama tidak lagi anggota", await b.nilai(`document.querySelector("main h1").innerText.includes(${JSON.stringify(orgBaru)}) && [...document.querySelectorAll("tbody tr")].some(r => r.innerText.includes("Pengganti PIC Uji") && r.innerText.includes("PIC")) && !${teks(emailBaru)} && !!${q("#successorEmail")}`));

// ---------- Technical Administrator: undangan, nonaktivasi, jejak audit (ADM-01, ADM-02, AUTH-03)
await keluar();
await masuk("admin.uji@brightspace.test", sandiUji("admin.uji@brightspace.test"));
cek("login admin uji: masuk ke /dashboard", await tungguSampai(`location.pathname === "/dashboard" && document.body.innerText.includes("Halo, Admin Uji")`), await alamat());
const menuAdmin = await menuDasbor();
cek("workspace admin: Kelola akun dan Jejak audit, tanpa menu bisnis", menuAdmin.some((x) => x.startsWith("Kelola akun")) && menuAdmin.some((x) => x.startsWith("Jejak audit")) && !menuAdmin.some((x) => /Tinjauan|Organisasi|SPBU dan mandat/.test(x)), JSON.stringify(menuAdmin));
await b.ke(ASAL + "/dashboard/reviews", 1500);
cek("admin membuka /dashboard/reviews: dialihkan ke /dashboard (tanpa hak bisnis)", await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].find(a => a.textContent.includes("Kelola akun")).click()`);
cek("admin: halaman Kelola akun menampilkan daftar akun", await tungguSampai(`location.pathname === "/dashboard/admin" && document.querySelectorAll("tbody tr").length >= 9`), await alamat());
await ketik("#invite-email", "tenant01@brightspace.test");
await pilih("#invite-role", "officer");
await kirimForm("#invite-email");
cek("admin: email yang sudah dipakai ditolak dengan pesan", await tungguSampai(`document.querySelector('section [role=alert]')?.textContent.includes("tidak dapat dipakai")`));
await b.ke(ASAL + "/dashboard/admin", 1800);
await ketik("#invite-email", emailUndangan);
await pilih("#invite-role", "officer");
await kirimForm("#invite-email");
const barisAkun = (email) => `tr[data-account-email=${JSON.stringify(email)}]`;
cek("admin: undangan akun internal tercatat berstatus Diundang", await tungguSampai(`${q(barisAkun(emailUndangan))}?.innerText.includes("Diundang")`));
await isi(barisAkun(emailBaru) + " textarea[name=reason]", "Uji nonaktivasi akun sintetis.");
await kirimForm(barisAkun(emailBaru) + " textarea[name=reason]");
cek("admin: akun dinonaktifkan dengan alasan", await tungguSampai(`${q(barisAkun(emailBaru))}?.innerText.includes("Nonaktif") && ${q(barisAkun(emailBaru))}.innerText.includes("Aktifkan kembali")`));
await b.potretPenuh(`${KELUAR}/dasbor-admin.png`, 2400);
await b.ke(ASAL + "/dashboard/audit", 2000);
cek("jejak audit admin: peristiwa teknis akun tercatat, keputusan bisnis tidak ditampilkan", await b.nilai(`${teks("account.deactivate")} && ${teks("Uji nonaktivasi akun sintetis.")} && !${teks("pic_transfer.approve")}`));
await keluar();
await masuk(emailBaru, SANDI_RESET);
cek("nonaktivasi: akun nonaktif tidak bisa login", await tungguSampai(`document.querySelector('dialog [role=alert]')?.textContent.includes("dinonaktifkan")`));
await b.ke(ASAL + "/auth/activate?token=" + await tokenSurat(emailUndangan, "invitation"), 2000);
cek("undangan: halaman aktivasi menyebut peran yang diundang", await b.nilai(`${teks("Terima undangan")} && ${teks("NFR Officer")}`));
await ketik("#name", "Officer Undangan Uji");
await ketik("#password", SANDI_BARU);
await ketik("#passwordConfirm", SANDI_BARU);
await kirimForm("#name");
await tungguSampai(teks("Akun aktif. Silakan masuk."));
await masuk(emailUndangan, SANDI_BARU);
cek("undangan: akun internal aktif dan masuk sebagai NFR Officer tanpa onboarding", await tungguSampai(`location.pathname === "/dashboard" && ${teks("Halo, Officer Undangan Uji")} && ${teks("NFR Officer")}`), await alamat());
await b.ke(ASAL + "/dashboard/security", 2000);
cek("keamanan: sesi ini tercantum dan formulir ubah password tersedia", await b.nilai(`document.querySelectorAll("tr[data-session=current]").length === 1 && !!${q("#currentPassword")}`));

// ---------- Dealer Owner: mandat, klaim SPBU, Best Use terkunci sebagian (ORG-03)
await keluar();
await masuk("dealer01@brightspace.test", sandiUji("dealer01@brightspace.test"));
await tungguSampai(`location.pathname === "/dashboard"`);
const menuDealer = await menuDasbor();
cek("workspace dealer: menu SPBU dan mandat ada, tanpa menu tata kelola", menuDealer.some((x) => x.startsWith("SPBU dan mandat")) && !menuDealer.some((x) => /Kelola akun|Tinjauan|Jejak audit/.test(x)), JSON.stringify(menuDealer));
await b.ke(ASAL + "/dashboard/stations", 2000);
cek("dealer: mandat aktif SPBU simulasi 9900001 tampil berlabel data simulasi", await b.nilai(`(() => { const m = document.querySelector("li[data-mandate-status=active]"); return !!m && m.innerText.includes("9900001") && m.innerText.includes("Data simulasi"); })()`));
await ketik("#cari", "9900002");
await kirimForm("#cari");
const barisSpbu = `li[data-station-number="9900002"]`;
cek("dealer: pencarian SPBU menemukan 9900002 tanpa memberi hak apa pun", await tungguSampai(`location.search.includes("cari=9900002") && !!${q(barisSpbu)} && ${q(barisSpbu)}.innerText.includes("Ajukan klaim mandat")`), await alamat());
await b.jeda(1000); // halaman hasil pencarian dimuat penuh; tunggu sampai formulirnya aktif
await isi(barisSpbu + " textarea", "Kami pengelola SPBU Simulasi S2 (sintetis).");
await kirimForm(barisSpbu + " textarea");
cek("dealer: klaim SPBU terkirim dan menunggu tinjauan", await tungguSampai(`!!document.querySelector("tr[data-claim-status=submitted]") && ${q(barisSpbu)}.innerText.includes("sedang ditinjau")`));
await b.potretPenuh(`${KELUAR}/spbu-dealer.png`, 2400);
await b.nilai(`[...document.querySelectorAll("tr[data-claim-status=submitted] button")].find(x => x.textContent.includes("Tarik klaim")).click()`);
cek("dealer: klaim dapat ditarik", await tungguSampai(`!!document.querySelector("tr[data-claim-status=withdrawn]") && !document.querySelector("tr[data-claim-status=submitted]")`));
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["dasbor", "/dashboard"], ["spbu-dealer", "/dashboard/stations"], ["keamanan", "/dashboard/security"]]) {
  await b.ke(ASAL + jalur, 2000);
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".overflow-x-auto, .overflow-hidden"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 60))`);
  cek(`ponsel 375 workspace ${nama}: tidak melebar ke samping`, lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`);
  await b.potretPenuh(`${KELUAR}/ponsel-workspace-${nama}.png`, 3200);
}
cek("ponsel workspace: sidebar tersembunyi sebelum dibuka", await b.nilai(`${q("#workspace-sidebar")}.getBoundingClientRect().right <= 0`));
await klik('button[aria-controls="workspace-sidebar"]');
await b.jeda(400);
cek("ponsel workspace: tombol menu membuka laci navigasi", await b.nilai(`${q("#workspace-sidebar")}.getBoundingClientRect().left === 0 && ${q('button[aria-controls="workspace-sidebar"]')}.getAttribute("aria-expanded") === "true"`));
await b.potret(`${KELUAR}/ponsel-workspace-menu.png`);
await b.kirim("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await b.jeda(400);
cek("ponsel workspace: Escape menutup laci", await b.nilai(`${q("#workspace-sidebar")}.getBoundingClientRect().right <= 0`));
await b.ukuran(1440, 900);
await b.ke(`${ASAL}/detail/spbu?id=${u.spbu[0]}`, 2500);
await tungguSampai(`document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]").length > 0`);
const ambilMerah = () => b.nilai(`[...document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]")].map(r => r.children[1].textContent).join("|")`);
const kunci = await b.nilai(`({ merah: document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]").length, taut: [...document.querySelectorAll("a")].filter(a => a.textContent.includes("Become Tenant to See More")).map(a => a.getAttribute("href")) })`);
cek("dealer: Best Use pratinjau tiga baris dan tombol Become Tenant di kedua tab", kunci.merah === 3 && kunci.taut.length === 2 && kunci.taut.every((h) => h === "/mitra"), JSON.stringify(kunci));
const susunan = new Set([await ambilMerah()]);
for (let i = 0; i < 6; i++) { await klik("#tab-bestuse-biru"); await b.jeda(80); await klik("#tab-bestuse-merah"); await b.jeda(80); susunan.add(await ambilMerah()); }
cek("dealer: baris pratinjau diacak ulang saat tab dibuka", susunan.size > 1 && (await b.nilai(`document.querySelectorAll("#panel-bestuse-biru tbody tr[data-baris]").length`)) <= 3, `${susunan.size} susunan berbeda`);
await b.nilai(`document.querySelector("#tab-bestuse-merah").scrollIntoView({ block: "center" })`);
await b.jeda(200);
await b.potret(`${KELUAR}/best-use-terkunci.png`);
const jalurLahanSpbu = await b.nilai(`document.querySelector('article a[href^="/detail/lahan"]').getAttribute("href")`);
await b.ke(ASAL + jalurLahanSpbu, 2500);
cek("detail lahan: tanpa Best Use, formulir kontak tanpa pilihan lahan", await b.nilai(`!document.body.innerText.includes("Best Use Recommendation") && !!${q("#kontak-pesan")} && !${q("#kontak-lahan")}`));
await keluar();

// ---------- mode produksi: kotak surat sandbox tidak ada
await b.ke(ASAL + "/dev/mailbox", 2000);
cek("mode produksi: /dev/mailbox tidak tersedia", await b.nilai(`${teks("Halaman tidak ditemukan")} && !${teks("Kotak surat sandbox")}`));

// ---------- ponsel 375
await b.ke(ASAL + "/list/lahan", 1500);
const jalurLahan = await b.nilai(`(() => { const a = document.querySelector('a[href^="/detail/lahan"]'); return a ? a.getAttribute("href") : null; })()`);
cek("daftar lahan: kartu menaut ke detail lahan", !!jalurLahan, String(jalurLahan).slice(0, 60));
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["beranda", "/"], ["jelajah", "/explore"], ["daftar-lahan", "/list/lahan"], ["daftar-spbu", "/list/spbu"], ["detail-lahan", jalurLahan], ["detail-spbu", `/detail/spbu?id=${u.spbu[0]}`], ["mitra", "/mitra"], ["tentang", "/about"], ["daftar-akun", "/register"], ["lupa-password", "/auth/recovery"]]) {
  await b.ke(ASAL + jalur, 2000);
  await b.nilai("(async () => { for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 5000); y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 100)); } scrollTo(0, 0); await new Promise(r => setTimeout(r, 300)); })()");
  const lebarDok = await b.nilai(`Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)`);
  const melebar = await b.nilai(`[...document.querySelectorAll("main *, footer *")].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest(".tanpa-batang-gulir, .animate-geser-kiri, .animate-geser-kanan, .overflow-x-auto, .leaflet-container, .overflow-hidden"); }).slice(0, 4).map(e => e.tagName + "." + String(e.className).slice(0, 60))`);
  cek(`ponsel 375 ${nama}: tidak melebar ke samping`, lebarDok <= 375 && melebar.length === 0, `lebar ${lebarDok} ${JSON.stringify(melebar)}`);
  await b.potretPenuh(`${KELUAR}/ponsel-${nama}.png`, 4200);
}
await b.ke(ASAL + "/map/lahan?Lat=-6.13131&Long=106.792&Radius=2900&Zoom=15", 2500);
cek("ponsel peta: tidak melebar dan daftar tersembunyi", await b.nilai(`document.documentElement.scrollWidth <= 375 && ${q("#daftar-peta")}.inert === true && ${q("#daftar-peta")}.getBoundingClientRect().right <= 0`));
await b.potret(`${KELUAR}/ponsel-peta.png`);
await b.nilai(`[...document.querySelectorAll("button")].find(x => x.textContent.includes("Lihat Daftar")).click()`);
await b.jeda(450);
cek("ponsel peta: Lihat Daftar membuka laci", await b.nilai(`${q("#daftar-peta")}.inert === false && ${q("#daftar-peta")}.getBoundingClientRect().left === 0 && document.querySelectorAll("#daftar-peta article").length > 0`));
await b.potret(`${KELUAR}/ponsel-peta-daftar.png`);
await b.kirim("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await b.jeda(450);
cek("ponsel peta: Escape menutup laci", await b.nilai(`${q("#daftar-peta")}.inert === true`));
await b.ke(ASAL + "/", 1500);
cek("ponsel: menu tersembunyi sebelum dibuka", await b.nilai(`getComputedStyle(${q("#menu-utama")}).display === "none"`));
await klik('button[aria-controls="menu-utama"]');
await b.jeda(250);
cek("ponsel: tombol menu membuka panel", await b.nilai(`getComputedStyle(${q("#menu-utama")}).display === "flex"`));
await b.potret(`${KELUAR}/ponsel-menu.png`);

console.log("\nGALAT KONSOL:", b.galat.length ? "\n  " + [...new Set(b.galat)].join("\n  ") : "tidak ada");
console.log(`\n${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || b.galat.length ? 1 : 0;
