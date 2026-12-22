import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buatGaram, buatSandi, emailDariNamaPengguna, emailSah, hashSandi, rapikanEmail } from "./sandi";

/**
 * Akun replika. Ini BUKAN akun Brightspace atau Pertamina: akunnya dibuat admin replika (atau skrip akun uji) dan
 * disimpan di data/akun.json di komputer ini saja.
 *
 * Masuk memakai email dan password. Password dibuat sistem, tidak dipilih pengguna, supaya tidak ada yang mengetik
 * kata sandi Pertamina-nya di halaman yang tampilannya mirip Brightspace. Yang disimpan hanya hash scrypt-nya.
 */
export type Peran = "admin" | "tenant" | "spbu";
export const PERAN: Record<Peran, string> = { admin: "Admin", tenant: "Tenant", spbu: "Pengelola SPBU" };
export const peranSah = (v: string): Peran | undefined => (Object.hasOwn(PERAN, v) ? (v as Peran) : undefined);

export type Akun = {
  id: string; nama: string; email: string; peran: Peran; aktif: boolean; dibuat: string; garam: string; hash: string;
  /** Hanya akun pengelola SPBU: SPBU yang dikelolanya. */
  spbuId?: string;
};
export type AkunPublik = Pick<Akun, "id" | "nama" | "email" | "peran" | "aktif" | "dibuat" | "spbuId">;

const DIR = path.join(process.cwd(), "data");
const BERKAS_AKUN = path.join(DIR, "akun.json");
const BERKAS_SESI = path.join(DIR, "sesi.json");
const BERKAS_AWAL = path.join(DIR, "akun-awal.txt");
export const LAMA_SESI_JAM = 12;

const tulis = (berkas: string, isi: unknown) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(berkas, JSON.stringify(isi, null, 1), { encoding: "utf-8", mode: 0o600 });
};
const baca = <T,>(berkas: string, kosong: T): T => {
  try {
    return JSON.parse(fs.readFileSync(berkas, "utf-8")) as T;
  } catch {
    return kosong;
  }
};

const publik = ({ id, nama, email, peran, aktif, dibuat, spbuId }: Akun): AkunPublik => ({ id, nama, email, peran, aktif, dibuat, spbuId });

function semuaAkun(): Akun[] {
  const daftar = baca<Akun[]>(BERKAS_AKUN, []);
  if (daftar.length > 0) return daftar;
  // Pertama kali dijalankan: buat satu admin dan tulis password-nya ke berkas, bukan ke layar atau log.
  const sandi = buatSandi();
  const garam = buatGaram();
  const admin: Akun = { id: crypto.randomUUID(), nama: "Admin replika", email: emailDariNamaPengguna("admin"), peran: "admin", aktif: true, dibuat: new Date().toISOString(), garam, hash: hashSandi(sandi, garam) };
  tulis(BERKAS_AKUN, [admin]);
  fs.writeFileSync(BERKAS_AWAL, `Akun admin pertama replika Brightspace (bukan akun Pertamina)\n\nEmail    : ${admin.email}\nPassword : ${sandi}\n\nHapus berkas ini setelah password dicatat. Password bisa diganti dari Dashboard > Kelola akun.\n`, { encoding: "utf-8", mode: 0o600 });
  return [admin];
}

/** Membuat admin pertama dan berkas password-nya bila belum ada akun sama sekali. */
export const pastikanAdmin = (): void => void semuaAkun();

export const daftarAkun = (): AkunPublik[] => semuaAkun().map(publik);
export const akunById = (id: string): AkunPublik | null => {
  const a = semuaAkun().find((x) => x.id === id);
  return a ? publik(a) : null;
};

/** Memeriksa email dan password. Perbandingan hash memakai waktu tetap. */
export function periksaMasuk(email: string, sandi: string): AkunPublik | null {
  const a = semuaAkun().find((x) => x.email === rapikanEmail(email));
  const garam = a?.garam ?? "00";
  const hitung = Buffer.from(hashSandi(sandi, garam), "hex");
  const simpan = Buffer.from(a?.hash ?? "00".repeat(64), "hex");
  const cocok = hitung.length === simpan.length && crypto.timingSafeEqual(hitung, simpan);
  return a && a.aktif && cocok ? publik(a) : null;
}

/** Membuat akun baru. Mengembalikan password yang hanya ditampilkan sekali, atau pesan galat. */
export function buatAkun(nama: string, email: string, peran: Peran, lain: { spbuId?: string } = {}): { sandi: string; akun: AkunPublik } | { galat: string } {
  const e = rapikanEmail(email);
  const n = nama.trim().slice(0, 60);
  if (n.length < 2) return { galat: "Isi nama, paling sedikit 2 huruf." };
  if (!emailSah(e)) return { galat: "Isi alamat email yang benar, misalnya nama@brightspace.test." };
  if (peran === "spbu" && !lain.spbuId) return { galat: "Akun pengelola SPBU perlu nomor SPBU yang ada di replika." };
  const daftar = semuaAkun();
  if (daftar.some((a) => a.email === e)) return { galat: `Email "${e}" sudah dipakai.` };
  const sandi = buatSandi();
  const garam = buatGaram();
  const akun: Akun = {
    id: crypto.randomUUID(), nama: n, email: e, peran, aktif: true, dibuat: new Date().toISOString(), garam, hash: hashSandi(sandi, garam),
    ...(peran === "spbu" ? { spbuId: lain.spbuId } : {}),
  };
  tulis(BERKAS_AKUN, [...daftar, akun]);
  return { sandi, akun: publik(akun) };
}

export function gantiSandi(id: string): { sandi: string; akun: AkunPublik } | null {
  const daftar = semuaAkun();
  const a = daftar.find((x) => x.id === id);
  if (!a) return null;
  const sandi = buatSandi();
  a.garam = buatGaram();
  a.hash = hashSandi(sandi, a.garam);
  tulis(BERKAS_AKUN, daftar);
  hapusSesiAkun(id);
  return { sandi, akun: publik(a) };
}

/** Mengaktifkan atau menonaktifkan akun. Admin terakhir yang aktif tidak bisa dinonaktifkan. */
export function ubahAktif(id: string, aktif: boolean): string | null {
  const daftar = semuaAkun();
  const a = daftar.find((x) => x.id === id);
  if (!a) return "Akun tidak ditemukan.";
  if (!aktif && a.peran === "admin" && daftar.filter((x) => x.peran === "admin" && x.aktif).length <= 1) return "Admin terakhir yang aktif tidak bisa dinonaktifkan.";
  a.aktif = aktif;
  tulis(BERKAS_AKUN, daftar);
  if (!aktif) hapusSesiAkun(id);
  return null;
}

// ------------------------------------------------------------------ sesi

type Sesi = Record<string, { akunId: string; sampai: number }>;
const sidik = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
const sesiHidup = (): Sesi => Object.fromEntries(Object.entries(baca<Sesi>(BERKAS_SESI, {})).filter(([, s]) => s.sampai > Date.now()));

/** Membuat sesi dan mengembalikan tokennya. Yang disimpan di berkas hanya sidik token. */
export function buatSesi(akunId: string): string {
  const token = crypto.randomBytes(32).toString("hex");
  tulis(BERKAS_SESI, { ...sesiHidup(), [sidik(token)]: { akunId, sampai: Date.now() + LAMA_SESI_JAM * 3600_000 } });
  return token;
}

export function akunDariToken(token: string | undefined): AkunPublik | null {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const s = baca<Sesi>(BERKAS_SESI, {})[sidik(token)];
  if (!s || s.sampai <= Date.now()) return null;
  const a = akunById(s.akunId);
  return a?.aktif ? a : null;
}

export function hapusSesi(token: string | undefined) {
  if (!token) return;
  const semua = sesiHidup();
  delete semua[sidik(token)];
  tulis(BERKAS_SESI, semua);
}

function hapusSesiAkun(akunId: string) {
  tulis(BERKAS_SESI, Object.fromEntries(Object.entries(sesiHidup()).filter(([, s]) => s.akunId !== akunId)));
}

// ------------------------------------------------------------------ rem percobaan masuk

const coba = new Map<string, { n: number; mulai: number }>();
const JENDELA_MS = 5 * 60_000;
const BATAS_COBA = 5;

/** true bila email ini masih boleh mencoba masuk (paling banyak lima kali gagal per lima menit). */
export function bolehCoba(email: string): boolean {
  const c = coba.get(email);
  return !c || Date.now() - c.mulai > JENDELA_MS || c.n < BATAS_COBA;
}
export function catatGagal(email: string) {
  const c = coba.get(email);
  if (!c || Date.now() - c.mulai > JENDELA_MS) coba.set(email, { n: 1, mulai: Date.now() });
  else c.n += 1;
}
export const hapusCatatan = (email: string) => coba.delete(email);
