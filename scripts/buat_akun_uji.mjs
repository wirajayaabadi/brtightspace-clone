// Membuat akun uji replika: 1 admin uji, 10 akun tenant, dan 10 akun pengelola SPBU.
// Jalankan: npm run akun-uji
//
// Akun ini akun replika, bukan akun Brightspace atau Pertamina. Emailnya memakai domain brightspace.test, yang tidak
// bisa menerima surat. Password dibuat acak per akun dan ditulis ke data/akun-uji.txt (tidak ikut repositori),
// tidak pernah ke layar. Skrip aman dijalankan ulang: email yang sudah ada dilewati dan password-nya tidak diubah.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buatGaram, buatSandi, DOMAIN_REPLIKA, hashSandi } from "../src/lib/sandi.ts";

const DIR = path.join(import.meta.dirname, "..", "data");
const BERKAS_AKUN = path.join(DIR, "akun.json");
const BERKAS_UJI = path.join(DIR, "akun-uji.txt");
const JUMLAH_TENANT = 10;
// Delapan SPBU di Jakarta Timur (termasuk 31.137.01 Gandaria) dan dua SPBU di Kota Medan.
const SPBU = ["3113701", "3413419", "3413706", "3313402", "3413704", "3413703", "3413505", "3413709", "14202141", "11201101"];

if (!fs.existsSync(BERKAS_AKUN)) {
  console.error("data/akun.json belum ada. Jalankan replika (npm run dev) dan buka satu halaman dulu, supaya akun admin pertama dibuat.");
  process.exit(1);
}
if (!fs.existsSync(path.join(DIR, "spbu.json"))) {
  console.error("data/spbu.json belum ada. Jalankan dulu: npm run data");
  process.exit(1);
}
const spbu = new Map(JSON.parse(fs.readFileSync(path.join(DIR, "spbu.json"), "utf-8")).map((s) => [s.nomor, s]));
const akun = JSON.parse(fs.readFileSync(BERKAS_AKUN, "utf-8"));
const dua = (n) => String(n).padStart(2, "0");

const rencana = [
  { nama: "Admin Uji", email: `admin.uji@${DOMAIN_REPLIKA}`, peran: "admin", ket: "admin uji (kelola akun)" },
  ...Array.from({ length: JUMLAH_TENANT }, (_, i) => ({ nama: `Tenant Uji ${dua(i + 1)}`, email: `tenant${dua(i + 1)}@${DOMAIN_REPLIKA}`, peran: "tenant", ket: "tenant" })),
  ...SPBU.map((nomor) => {
    const s = spbu.get(nomor);
    if (!s) throw new Error(`SPBU ${nomor} tidak ada di data/spbu.json`);
    return { nama: `Pengelola ${s.nama}`, email: `spbu.${nomor}@${DOMAIN_REPLIKA}`, peran: "spbu", spbuId: s.id, ket: `${s.nama}, ${s.kota}` };
  }),
];

const baru = [];
const lewat = [];
for (const { ket, ...r } of rencana) {
  if (akun.some((a) => a.email === r.email)) {
    lewat.push(r.email);
    continue;
  }
  const sandi = buatSandi();
  const garam = buatGaram();
  akun.push({ id: crypto.randomUUID(), ...r, aktif: true, dibuat: new Date().toISOString(), garam, hash: hashSandi(sandi, garam) });
  baru.push({ ...r, sandi, ket });
}

fs.writeFileSync(BERKAS_AKUN, JSON.stringify(akun, null, 1), { encoding: "utf-8", mode: 0o600 });
if (baru.length > 0) {
  const baris = (b) => `${b.email.padEnd(32)} ${b.sandi}   ${b.peran.padEnd(6)}   ${b.ket}`;
  const kepala = fs.existsSync(BERKAS_UJI) ? "" :
    "Akun uji replika Brightspace (bukan akun Pertamina). Berkas ini hanya ada di komputer ini; jangan dibagikan di luar tim.\n" +
    "Masuk lewat tombol Login di replika. Huruf besar-kecil dan tanda hubung pada password tidak dibedakan.\n" +
    "Password bisa diganti admin di Dashboard > Kelola akun; berkas ini tidak ikut berubah.\n\n" +
    `${"Email".padEnd(32)} ${"Password".padEnd(14)}   Peran    Keterangan\n`;
  fs.appendFileSync(BERKAS_UJI, `${kepala}${baru.map(baris).join("\n")}\n`, { encoding: "utf-8", mode: 0o600 });
  fs.chmodSync(BERKAS_UJI, 0o600);
}
const hitung = (peran) => baru.filter((b) => b.peran === peran).length;
console.log(`${baru.length} akun dibuat (${hitung("admin")} admin, ${hitung("tenant")} tenant, ${hitung("spbu")} pengelola SPBU); ${lewat.length} sudah ada dan dilewati.`);
for (const b of baru) console.log(`  ${b.email}  ${b.peran}  ${b.ket}`);
if (baru.length > 0) console.log("Password ada di data/akun-uji.txt.");
