// Uji interaksi lewat Chrome headless: cari, saring, urutkan, paginasi, detail, peta jelajah, login, Best Use, dashboard, tampilan ponsel.
// Syarat: server berjalan (npm run dev) dan akun uji sudah dibuat (npm run akun-uji).
// Password akun uji dibaca dari data/akun-uji.txt dan tidak pernah dicetak.
// Pakai: npm run uji-peramban   (alamat lain: ASAL=http://localhost:3000 npm run uji-peramban)
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";

const ASAL = process.env.ASAL ?? "http://localhost:3220";
const V2 = path.resolve(import.meta.dirname, "../..");
const KELUAR = path.join(import.meta.dirname, "potret");
fs.mkdirSync(KELUAR, { recursive: true });
const sandiUji = (email) => {
  const baris = fs.readFileSync(`${V2}/data/akun-uji.txt`, "utf-8").split("\n").find((b) => b.startsWith(email + " "));
  if (!baris) throw new Error("akun uji tidak ada: " + email);
  return baris.trim().split(/\s+/)[1];
};
const u = JSON.parse(fs.readFileSync(`${V2}/src/lib/unggulan.json`, "utf-8"));

const b = await buka({ lebar: 1440, tinggi: 900, port: 9335 });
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

// ---------- login
await b.ke(ASAL + "/dashboard", 2000);
cek("dashboard tanpa login: dialihkan ke /?masuk=1 dan modal terbuka", await tungguSampai(`location.pathname === "/" && location.search.includes("masuk=1") && document.querySelector("dialog")?.open === true`), await alamat());
await b.potret(`${KELUAR}/modal-login.png`);
await ketik("#masuk-email", "tenant01@brightspace.test");
await ketik("#masuk-password", "SALAH-SALAH-SALAH");
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
cek("login: password salah menampilkan pesan", await tungguSampai(`document.querySelector('dialog [role=alert]')?.textContent.includes("tidak cocok")`));
cek("login: email tetap terisi setelah gagal", await tungguSampai(`document.querySelector("#masuk-email").value === "tenant01@brightspace.test"`, 3000));
cek("login: password dikosongkan setelah gagal", (await b.nilai(`document.querySelector("#masuk-password").value`)) === "");
await ketik("#masuk-password", sandiUji("tenant01@brightspace.test"));
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
cek("login tenant: masuk ke /dashboard", await tungguSampai(`location.pathname === "/dashboard" && document.body.innerText.includes("Halo, Tenant Uji 01")`), await alamat());
cek("login tenant: navbar berganti sapaan dengan menu Dashboard dan Logout", await b.nilai(`(() => { const n = document.querySelector("nav[aria-label='Menu utama']"); return n.innerText.includes("Selamat Datang") && n.innerText.includes("Tenant Uji 01") && !n.innerText.includes("Login") && !!n.querySelector('a[href="/dashboard"]') && [...n.querySelectorAll("button")].some(x => x.textContent.trim() === "Logout"); })()`));
cek("login tenant: modal tertutup", await b.nilai(`document.querySelector("dialog")?.open === false`));
await b.potret(`${KELUAR}/dasbor-tenant.png`);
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
await b.ke(ASAL + "/dashboard/admin", 2000);
cek("tenant membuka /dashboard/admin: dialihkan ke /dashboard", await tungguSampai(`location.pathname === "/dashboard"`), await alamat());
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu utama'] button")].find(x => x.textContent.trim() === "Logout").click()`);
cek("keluar: kembali ke beranda dengan tombol Login", await tungguSampai(`location.pathname === "/" && document.querySelector("nav[aria-label='Menu utama']").innerText.includes("Login")`), await alamat());

// ---------- admin uji
await klik("nav[aria-label='Menu utama'] [data-buka-login]");
await b.jeda(300);
cek("tombol Login membuka modal", await b.nilai(`document.querySelector("dialog").open`));
await ketik("#masuk-email", "admin.uji@brightspace.test");
await ketik("#masuk-password", sandiUji("admin.uji@brightspace.test"));
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
cek("login admin uji: masuk ke /dashboard", await tungguSampai(`location.pathname === "/dashboard" && document.body.innerText.includes("Halo, Admin Uji")`), await alamat());
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu dashboard'] a")].find(a => a.textContent.includes("Kelola akun")).click()`);
cek("admin: halaman Kelola akun menampilkan daftar akun", await tungguSampai(`location.pathname === "/dashboard/admin" && document.querySelectorAll("tbody tr").length >= 22`), await alamat());
await ketik("#akun-nama", "Tenant Kembar");
await ketik("#akun-email", "tenant01@brightspace.test");
await b.nilai(`document.querySelector("#akun-nama").form.requestSubmit()`);
cek("admin: email yang sudah dipakai ditolak dengan pesan", await tungguSampai(`document.querySelector('section [role=alert]')?.textContent.includes("sudah dipakai")`));
await b.potretPenuh(`${KELUAR}/dasbor-admin.png`, 1500);
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu utama'] button")].find(x => x.textContent.trim() === "Logout").click()`);
await tungguSampai(`location.pathname === "/" && document.querySelector("nav[aria-label='Menu utama']").innerText.includes("Login")`);

// ---------- pengelola SPBU: Best Use terkunci sebagian
await klik("nav[aria-label='Menu utama'] [data-buka-login]");
await b.jeda(300);
await ketik("#masuk-email", "spbu.3113701@brightspace.test");
await ketik("#masuk-password", sandiUji("spbu.3113701@brightspace.test"));
await b.nilai(`document.querySelector("dialog form").requestSubmit()`);
await tungguSampai(`location.pathname === "/dashboard"`);
await b.ke(`${ASAL}/detail/spbu?id=${u.spbu[0]}`, 2500);
await tungguSampai(`document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]").length > 0`);
const ambilMerah = () => b.nilai(`[...document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]")].map(r => r.children[1].textContent).join("|")`);
const kunci = await b.nilai(`({ merah: document.querySelectorAll("#panel-bestuse-merah tbody tr[data-baris]").length, taut: [...document.querySelectorAll("a")].filter(a => a.textContent.includes("Become Tenant to See More")).map(a => a.getAttribute("href")) })`);
cek("pengelola SPBU: pratinjau tiga baris dan tombol Become Tenant di kedua tab", kunci.merah === 3 && kunci.taut.length === 2 && kunci.taut.every((h) => h === "/mitra"), JSON.stringify(kunci));
const susunan = new Set([await ambilMerah()]);
for (let i = 0; i < 6; i++) { await klik("#tab-bestuse-biru"); await b.jeda(80); await klik("#tab-bestuse-merah"); await b.jeda(80); susunan.add(await ambilMerah()); }
cek("pengelola SPBU: baris pratinjau diacak ulang saat tab dibuka", susunan.size > 1 && (await b.nilai(`document.querySelectorAll("#panel-bestuse-biru tbody tr[data-baris]").length`)) <= 3, `${susunan.size} susunan berbeda`);
await b.nilai(`document.querySelector("#tab-bestuse-merah").scrollIntoView({ block: "center" })`);
await b.jeda(200);
await b.potret(`${KELUAR}/best-use-terkunci.png`);
const jalurLahanSpbu = await b.nilai(`document.querySelector('article a[href^="/detail/lahan"]').getAttribute("href")`);
await b.ke(ASAL + jalurLahanSpbu, 2500);
cek("detail lahan: tanpa Best Use, formulir kontak tanpa pilihan lahan", await b.nilai(`!document.body.innerText.includes("Best Use Recommendation") && !!${q("#kontak-pesan")} && !${q("#kontak-lahan")}`));
await b.nilai(`[...document.querySelectorAll("nav[aria-label='Menu utama'] button")].find(x => x.textContent.trim() === "Logout").click()`);
await tungguSampai(`location.pathname === "/" && document.querySelector("nav[aria-label='Menu utama']").innerText.includes("Login")`);

// ---------- ponsel 375
await b.ke(ASAL + "/list/lahan", 1500);
const jalurLahan = await b.nilai(`(() => { const a = document.querySelector('a[href^="/detail/lahan"]'); return a ? a.getAttribute("href") : null; })()`);
cek("daftar lahan: kartu menaut ke detail lahan", !!jalurLahan, String(jalurLahan).slice(0, 60));
await b.ukuran(375, 812, true);
for (const [nama, jalur] of [["beranda", "/"], ["jelajah", "/explore"], ["daftar-lahan", "/list/lahan"], ["daftar-spbu", "/list/spbu"], ["detail-lahan", jalurLahan], ["detail-spbu", `/detail/spbu?id=${u.spbu[0]}`], ["mitra", "/mitra"], ["tentang", "/about"]]) {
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
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || b.galat.length ? 1 : 0;
