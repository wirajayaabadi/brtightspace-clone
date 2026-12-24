// Uji peramban: proposal untuk perusahaan yang belum memiliki akun (DEC-429).
//  1 Officer: brief prospek diberlakukan sebagai catatan NFR dengan sumbernya; halaman peluang dan proposal memberi tahu bahwa penerima belum berakun
//  2 Officer: PDF versi terkirim dapat diunduh; jawaban perusahaan dicatat per lokasi dengan sumber dan bukti, lalu tampil bertanda "Dicatat NFR"
//  3 Manager dan dealer: tidak dapat mencatat atas nama perusahaan; perusahaan lain tidak melihat apa pun
//  4 Perusahaan mendaftar: PIC-nya melihat jawaban yang dicatat NFR (tanpa catatan bukti NFR), mengonfirmasi kebutuhannya sendiri; NFR tidak lagi dapat mencatat
// Dijalankan oleh jalankan.mjs pada instans uji (database brightspace_test, fixture sintetis berlabel). Menyiapkan datanya sendiri
// lewat use case, jadi dapat dijalankan sendiri di atas database uji yang baru: HANYA=prospek npm run uji-peramban
// Password akun sintetis dibaca dari var/akun-sintetis-uji.txt dan tidak pernah dicetak.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";

assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "uji peramban harus memakai database uji (npm run uji-peramban)");
const { db, closePool } = await import("../../src/shared/db.ts");
const { dictionaries } = await import("../../src/shared/i18n/index.ts");
const { actorOf, station } = await import("../integration/helpers.mjs");
const { makeUnit, smallMarketGroup } = await import("../integration/m5-helpers.mjs");
const { year } = await import("../integration/m6-helpers.mjs");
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
const kunciMentah = () => b.nilai(`(document.querySelector("main")?.innerText.match(/\\b(?:bi|briefs|proposals|outlets|monitoring|watch|renewal|retention|expansion|issues|economics|reports|measures|attribution|contracts|pipeline|offers|validation|error|notification|common|role|workspace)\\.[a-z0-9_]+(?:\\.[a-z0-9_]+)*\\b/gi) ?? []).filter(k => !/\\.(test|pdf|csv|png|id|com)$/i.test(k)).slice(0, 6)`);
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
const HARI_INI = new Date().toISOString().slice(0, 10);


// Persiapan lewat lapisan aplikasi (fixture sintetis berlabel): tiga unit di SPBU Simulasi S1, satu perusahaan prospek
// tanpa akun dengan brand, format dan draf brief yang ditulis Officer. Pencatatan atas nama perusahaan dilakukan lewat layar.
const partner = await import("../../src/modules/partner/index.ts");
const pipeline = await import("../../src/modules/pipeline/index.ts");
const intelligence = await import("../../src/modules/intelligence/index.ts");
const { platform, newVerifiedAccount, PASSWORD } = await import("../integration/helpers.mjs");
const P = { start: year(0), end: year(2) };
const NAMA = "PT Rasa Baru Nusantara (simulasi)";
const PENYAMPAI = "Rina Wijaya, Head of Expansion";
const BUKTI_BRIEF = "Email Rina Wijaya, subjek kebutuhan lokasi kios, uji peramban (sintetis).";
const BUKTI_JAWABAN = "Email balasan Rina Wijaya atas proposal lokasi, uji peramban (sintetis).";

const officer = await actorOf(OFFICER), dealer = await actorOf(DEALER1);
const s1 = await station("S1");
await smallMarketGroup();
const unit = {};
for (const k of ["A", "B", "C"]) unit[k] = await makeUnit(s1.id, `R4-${k}`, 48_000_000);
const org = (await partner.createProspect(officer, { name: NAMA, kind: "corporate_tenant", note: "Uji peramban: brand baru, belum punya gerai di SPBU.", confirmDistinct: true })).id;
const brand = (await partner.createBrand(officer, org, { name: "Rasa Baru Uji", category: "food_beverage" })).id;
// Hanya untuk uji: perusahaan dan brand ini fixture sintetis, dan diberi label demikian.
await db.query("UPDATE organization SET is_synthetic = true, origin = 'fixture' WHERE id = $1", [org]);
await db.query("UPDATE brand SET is_synthetic = true WHERE id = $1", [brand]);
const format = (await partner.createFormat(officer, brand, { name: "Kios Rasa Baru Uji" })).id;
const brief = (await partner.saveBriefDraft(officer, format, { title: "Kebutuhan Kios Rasa Baru", requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] })).id;
const jalurBrief = `/dashboard/brands/formats/${format}`;

// ------------------------------------------------------------------ 1 Officer: brief prospek
cek("masuk sebagai officer", await masuk(OFFICER));
await b.ke(ASAL + jalurBrief, 2500);
cek("brief prospek: draf tidak dapat dikonfirmasi Officer, formulir pencatatan atas nama perusahaan tampil", (await ada("[data-record-brief]")) && !(await b.nilai(`[...document.querySelectorAll("[data-draft-brief] button")].some(x => x.textContent.trim() === ${JSON.stringify(kamus["briefs.confirm"])})`)));
await berlabel("brief prospek");
await setel("#brief-record-conveyedBy", PENYAMPAI);
await setel("#brief-record-conveyedOn", HARI_INI);
await setel("#brief-record-evidence", BUKTI_BRIEF);
await kirimForm("#brief-record-evidence");
cek("brief prospek diberlakukan sebagai catatan NFR beserta sumbernya", (await tungguSampai(`document.querySelector("[data-brief-basis]")?.dataset.briefBasis === "recorded_by_nfr"`, 15000))
  && (await jumlah("SELECT count(*) AS n FROM brief WHERE id = $1 AND status = 'confirmed' AND basis = 'recorded_by_nfr' AND confirmed_by IS NULL AND recorded_by = $2 AND evidence = $3", [brief, officer.accountId, BUKTI_BRIEF])) === 1, await pesanGalat());
await b.ke(ASAL + jalurBrief, 2500);
const isiBrief = await isiHalaman();
cek("halaman brief menyebut versi itu dicatat NFR dan belum dikonfirmasi perusahaan, dengan penyampai dan dasarnya", isiBrief.includes(kamus["briefs.recorded_badge"]) && isiBrief.includes(PENYAMPAI) && isiBrief.includes(BUKTI_BRIEF) && !(await ada("[data-record-brief]")));
await halamanBersih("brief prospek");
await b.potret(path.join(KELUAR, "prospek-1-brief.png"));

// Pencocokan, promosi, konfirmasi dealer dan draf proposal: layar-layarnya diuji pada berkas M3 sampai M5.
await intelligence.runMatching(officer, { brief, mode: "official", units: Object.values(unit) });
const opp = (await pipeline.promote(officer, { brief, units: [unit.A, unit.B], ...P, owner: officer.accountId, action: "Uji peramban: tawarkan dua lokasi kepada Rasa Baru", leadSource: "nfr_outbound" })).id;
const opp2 = (await pipeline.promote(officer, { brief, units: [unit.C], ...P, owner: officer.accountId, action: "Uji peramban: lokasi ketiga", leadSource: "nfr_outbound" })).id;
for (const [o, u] of [[opp, unit.A], [opp, unit.B], [opp2, unit.C]]) await pipeline.decideUnit(dealer, o, u, { decision: "confirm" });
const prop = (await pipeline.createProposal(officer, { opportunities: [opp], recipient: org })).id;
const prop2 = (await pipeline.createProposal(officer, { opportunities: [opp2], recipient: org })).id;
const jalurProp = `/dashboard/proposals/${prop}`;

// ------------------------------------------------------------------ 2 Officer: proposal tanpa akun
await b.ke(ASAL + `/dashboard/pipeline/${opp}`, 2800);
cek("halaman peluang memberi tahu NFR bahwa mitra belum memiliki akun dan apa yang tetap membutuhkannya", (await ada("[data-tenant-no-account]")) && (await isiHalaman()).includes(kamus["pipeline.no_account_title"]));
await b.ke(ASAL + jalurProp, 2800);
cek("draf proposal: peringatan penerima tanpa akun tampil, formulir jawaban belum ada", (await ada("[data-recipient-no-account]")) && !(await ada("[data-record-answers]")) && (await data("[data-proposal-page]", "proposalState")) === "draft");
await tekanAksi("[data-proposal-actions]", "version", (await db.query("SELECT row_version FROM proposal WHERE id = $1", [prop]))[0].row_version);
cek("proposal terkirim lewat layar walau penerima tanpa akun, tanpa notifikasi kepada siapa pun", (await tungguSampai(`document.querySelector("[data-proposal-page]")?.dataset.proposalState === "sent"`, 20000))
  && (await jumlah("SELECT count(*) AS n FROM notification n JOIN membership m ON m.account_id = n.account_id WHERE m.organization_id = $1", [org])) === 0, await pesanGalat());
await pipeline.sendProposal(officer, prop2);
await b.ke(ASAL + jalurProp, 2800);
const pdf = await b.nilai(`fetch(document.querySelector('[data-pdf="preview"]').getAttribute("href"), { credentials: "same-origin" }).then(async r => ({ status: r.status, jenis: r.headers.get("content-type"), awal: new TextDecoder("latin1").decode((await r.arrayBuffer()).slice(0, 5)) }))`);
cek("PDF versi terkirim dapat diunduh Officer untuk disampaikan di luar aplikasi", pdf.status === 200 && /application\/pdf/.test(pdf.jenis ?? "") && pdf.awal === "%PDF-", JSON.stringify(pdf));
const butir = Object.fromEntries((await db.query("SELECT i.id, u.space_code FROM proposal_item i JOIN unit u ON u.id = i.unit_id WHERE i.proposal_id = $1", [prop])).map((r) => [r.space_code, r.id]));
cek("formulir catat jawaban tampil untuk tiap lokasi yang belum dijawab", (await b.nilai(`[...document.querySelectorAll("[data-record-answer]")].map(e => e.dataset.recordAnswer).sort().join(",")`)) === "R4-A,R4-B");
await berlabel("proposal tanpa akun");
const isi = async (id, nilai) => { for (const [k, v] of Object.entries(nilai)) await setel(`#record-${id}-${k}`, v); };
await isi(butir["R4-A"], { decision: "accept", channel: "email", conveyedBy: PENYAMPAI, conveyedOn: HARI_INI, evidence: BUKTI_JAWABAN });
await kirimForm(`#record-${butir["R4-A"]}-evidence`);
cek("jawaban terima dicatat atas nama perusahaan dengan sumbernya, dan peluang masuk pembahasan", (await tungguSampai(`document.querySelector('[data-item="R4-A"]')?.dataset.response === "accepted" && !!document.querySelector('[data-recorded="R4-A"]')`, 20000))
  && (await jumlah("SELECT count(*) AS n FROM proposal_item WHERE id = $1 AND response = 'accepted' AND response_basis = 'recorded_by_nfr' AND responded_by = $2 AND response_channel = 'email' AND response_evidence = $3", [butir["R4-A"], officer.accountId, BUKTI_JAWABAN])) === 1
  && (await jumlah("SELECT count(*) AS n FROM opportunity WHERE id = $1 AND status = 'negotiating'", [opp])) === 1, await pesanGalat());
await b.ke(ASAL + jalurProp, 2800);
await isi(butir["R4-B"], { decision: "reject", channel: "meeting", conveyedBy: PENYAMPAI, conveyedOn: HARI_INI, evidence: BUKTI_JAWABAN, reason: "Uji peramban: ukuran tidak cocok menurut perusahaan." });
await kirimForm(`#record-${butir["R4-B"]}-evidence`);
cek("jawaban tolak dicatat untuk satu lokasi saja, lokasi lain tidak berubah", (await tungguSampai(`document.querySelector('[data-item="R4-B"]')?.dataset.response === "rejected"`, 20000))
  && (await jumlah("SELECT count(*) AS n FROM proposal_item WHERE proposal_id = $1 AND response_basis = 'recorded_by_nfr'", [prop])) === 2 && (await jumlah("SELECT count(*) AS n FROM opportunity WHERE id = $1 AND status = 'negotiating'", [opp])) === 1, await pesanGalat());
await b.ke(ASAL + jalurProp, 2800);
const isiProp = await isiHalaman();
cek("halaman proposal menandai kedua jawaban sebagai dicatat NFR dengan penjawab, saluran dan buktinya; formulir hilang", isiProp.includes(kamus["proposals.recorded_by_nfr"]) && isiProp.includes(PENYAMPAI) && isiProp.includes(kamus["proposals.channel.meeting"]) && isiProp.includes(BUKTI_JAWABAN) && !(await ada("[data-record-answers]")));
await halamanBersih("proposal tanpa akun");
await b.potret(path.join(KELUAR, "prospek-2-proposal.png"));
await b.ukuran(360, 800, true);
await b.ke(ASAL + `/dashboard/proposals/${prop2}`, 2800);
const [okPonsel, ketPonsel] = await tanpaMelebar(360);
cek("ponsel 360 proposal tanpa akun dengan formulir jawaban: tidak melebar ke samping", okPonsel && (await ada("[data-record-answers]")), ketPonsel);
await b.ukuran(1440, 900);
await b.ke(ASAL + `/dashboard/pipeline/${opp}`, 2800);
cek("riwayat peluang menandai tanggapan proposal sebagai dicatat NFR", await b.nilai(`[...document.querySelectorAll('[data-timeline] [data-event="proposal_response"]')].length >= 2 && [...document.querySelectorAll('[data-timeline] [data-event="proposal_response"]')].every(e => e.innerText.includes(${JSON.stringify(kamus["proposals.recorded_by_nfr"])}))`));
await b.nilai(`document.querySelector('header button[name=locale][value=en]').click()`);
await tungguSampai(`document.querySelector('header button[name=locale][value=en]')?.getAttribute("aria-pressed") === "true"`, 8000);
await b.ke(ASAL + jalurProp, 2800);
cek("bahasa Inggris: halaman proposal tanpa akun berganti bahasa tanpa kunci kamus tampil mentah", (await isiHalaman()).includes(dictionaries.en["proposals.recorded_by_nfr"]) && (await isiHalaman()).includes(dictionaries.en["proposals.no_account_title"]) && (await kunciMentah()).length === 0, JSON.stringify(await kunciMentah()));
await b.nilai(`document.querySelector('header button[name=locale][value=id]').click()`);
await tungguSampai(`document.querySelector('header button[name=locale][value=id]')?.getAttribute("aria-pressed") === "true"`, 8000);
await keluar();

// ------------------------------------------------------------------ 3 Peran lain
cek("masuk sebagai manager", await masuk(MANAGER));
await b.ke(ASAL + `/dashboard/proposals/${prop2}`, 2800);
cek("manager membaca proposal dan peringatannya, tetapi tidak dapat mencatat jawaban atas nama perusahaan", (await ada("[data-recipient-no-account]")) && !(await ada("[data-record-answers]")));
await b.ke(ASAL + jalurBrief, 2500);
cek("manager tidak mendapat tindakan apa pun atas brief prospek", !(await ada("[data-record-brief]")) && !(await ada("[data-confirm-recorded]")));
await keluar();
cek("masuk sebagai dealer", await masuk(DEALER1));
await b.ke(ASAL + `/dashboard/pipeline/${opp}`, 2800);
cek("dealer membaca peluang di SPBU-nya tanpa keterangan tentang akun tenant", (await ada("[data-timeline]")) && !(await ada("[data-tenant-no-account]")));
cek("dealer tidak dapat membuka proposal", await tanpaAkses(jalurProp));
await keluar();
cek("masuk sebagai tenant lain", await masuk(TENANT1));
cek("perusahaan lain tidak melihat proposal maupun brief prospek", (await tanpaAkses(jalurProp)) && (await tanpaAkses(jalurBrief)));
await keluar();

// ------------------------------------------------------------------ 4 Perusahaan mendaftar dan mengambil alih
// Pendaftaran, klaim keanggotaan dan penerimaannya oleh Officer diuji lewat layar pada berkas M1 dan M2.
const baru = await newVerifiedAccount("tenant", "rasabaru");
await platform.saveOrganizationStep(baru.actor, { mode: "existing", organizationId: org, evidenceNote: "Uji peramban: surat penunjukan dari direksi (sintetis)." });
await platform.saveProfileStep(baru.actor, { businessType: "food_beverage", scale: "umkm", contactPhone: "+62 21 5550 0888", primaryBrand: "Rasa Baru Uji" });
await platform.completeOnboarding(baru.actor);
const klaim = (await db.query("SELECT id FROM claim WHERE organization_id = $1 AND status = 'submitted'", [org]))[0].id;
await platform.reviewClaim(officer, klaim, { decision: "accept", reason: "Uji peramban: surat penunjukan sesuai." });
cek("masuk sebagai PIC perusahaan yang baru mendaftar", await masuk(baru.email, PASSWORD));
await b.ke(ASAL + jalurProp, 2800);
const isiPic = await isiHalaman();
cek("PIC membaca proposal yang dikirim sebelum perusahaannya berakun, dengan jawaban bertanda dicatat NFR dan tanpa catatan bukti NFR",
  (await data("[data-proposal-page]", "side")) === "recipient" && (await ada('[data-recorded-note="R4-A"]')) && isiPic.includes(PENYAMPAI) && !isiPic.includes(BUKTI_JAWABAN) && !(await ada("[data-respond]")));
await b.ke(ASAL + `/dashboard/proposals/${prop2}`, 2800);
cek("PIC menjawab sendiri proposal yang belum dijawab", await ada('[data-respond="R4-C"]'));
await tekanAksi('[data-respond="R4-C"]', "decision", "accept");
cek("jawaban PIC tercatat sebagai jawaban perusahaan sendiri", (await tungguSampai(`!document.querySelector('[data-respond="R4-C"]')`, 20000)) && (await jumlah("SELECT count(*) AS n FROM proposal_item WHERE proposal_id = $1 AND response = 'accepted' AND response_basis = 'recipient' AND responded_by = $2", [prop2, baru.actor.accountId])) === 1, await pesanGalat());
await b.ke(ASAL + "/dashboard/brands", 2500);
cek("daftar brand menyebut brief itu dicatat NFR, bukan dikonfirmasi", (await ada('[data-format-brief-basis="recorded_by_nfr"]')) && (await isiHalaman()).includes(kamus["briefs.recorded_tree_line"].split("{date}")[1].trim()));
await b.ke(ASAL + jalurBrief, 2500);
cek("PIC melihat kebutuhannya masih bertanda dicatat NFR dan dapat mengonfirmasinya", (await data("[data-brief-basis]", "briefBasis")) === "recorded_by_nfr" && (await ada("[data-confirm-recorded]")));
await tekanAksi("[data-confirm-recorded]", "briefId", brief);
cek("PIC mengonfirmasi versi yang sama sebagai pernyataan perusahaan sendiri", (await tungguSampai(`document.querySelector("[data-brief-basis]")?.dataset.briefBasis === "tenant"`, 20000))
  && (await jumlah("SELECT count(*) AS n FROM brief WHERE id = $1 AND status = 'confirmed' AND basis = 'tenant' AND confirmed_by = $2 AND recorded_by = $3 AND version_no = 1", [brief, baru.actor.accountId, officer.accountId])) === 1, await pesanGalat());
await halamanBersih("brief setelah dikonfirmasi PIC");
await b.ke(ASAL + "/dashboard/brands", 2500);
cek("daftar brand: setelah dikonfirmasi PIC, tanda dicatat NFR pada daftar berganti menjadi dikonfirmasi", (await ada('[data-format-brief-basis="tenant"]')) && !(await ada('[data-format-brief-basis="recorded_by_nfr"]')));
await b.potret(path.join(KELUAR, "prospek-3-pic.png"));
await keluar();
cek("masuk kembali sebagai officer", await masuk(OFFICER));
await b.ke(ASAL + `/dashboard/pipeline/${opp}`, 2800);
cek("setelah perusahaan berakun: peringatan tanpa akun hilang dari peluang, dasar brief tetap berlaku", !(await ada("[data-tenant-no-account]")) && !(await isiHalaman()).includes(kamus["pipeline.brief_changed"]));
await b.ke(ASAL + jalurProp, 2800);
cek("setelah perusahaan berakun: NFR tidak lagi ditawari mencatat jawaban, tanda dicatat NFR tetap pada riwayat", !(await ada("[data-recipient-no-account]")) && !(await ada("[data-record-answers]")) && (await ada('[data-recorded="R4-A"]')));
await keluar();
cek("integritas: setiap jawaban yang dicatat NFR punya penjawab, tanggal, saluran dan bukti", (await jumlah("SELECT count(*) AS n FROM proposal_item WHERE response_basis = 'recorded_by_nfr' AND (response_conveyed_by IS NULL OR response_conveyed_on IS NULL OR response_channel IS NULL OR response_evidence IS NULL)")) === 0);

const galat = b.galat.filter((g) => !(/Failed to load resource: the server responded with a status of 40[134]/.test(g) && [...diminta].some((u) => g.trim().endsWith(u))));
console.log("\nGALAT KONSOL:", galat.length ? "\n  " + [...new Set(galat)].join("\n  ") : "tidak ada");
console.log(`\nProspek: ${hasil.filter((h) => h[0] === "LOLOS").length} lolos, ${hasil.filter((h) => h[0] === "GAGAL").length} gagal`);
for (const h of hasil.filter((x) => x[0] === "GAGAL")) console.log("  GAGAL", h[1], h[2]);
await b.tutup();
await closePool();
process.exitCode = hasil.some((h) => h[0] === "GAGAL") || galat.length ? 1 : 0;
