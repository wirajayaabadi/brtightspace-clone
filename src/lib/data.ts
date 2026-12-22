import "server-only";
import fs from "node:fs";
import path from "node:path";
import unggulan from "./unggulan.json";

export type Spbu = {
  id: string; nomor: string; nama: string; alamat: string; kota: string; kotaId: string;
  lat: number | null; lng: number | null; fasilitas: string[]; punya360: boolean;
  jumlahLahan: number; lahanTersedia: number; hargaMin: number | null; foto: string[];
};
export type Lahan = {
  id: string; spbuId: string; kode: string; status: string; luas: number | null; daya: number | null;
  harga: number | null; periode: string; outlet: string; deskripsi: string; tinggi: number | null;
  panjang: number | null; lebar: number | null; lantai: string; posisi: string; foto: string[]; logo: string | null;
};
export type Sekitar = { nama: string; keterangan: string; kategori: string; jarak: number | null };
export type Kota = { id: string; nama: string; spbu: number };
export type Merek = { logo: string; nama: string; lahan: number };
export type Meta = { sumber: string; tanggal: string; spbu: number; lahan: number; lahanTersedia: number; outlet: number; merek: number; kota: number };

type Basis = {
  spbu: Spbu[]; lahan: Lahan[]; kota: Kota[]; merek: Merek[]; meta: Meta;
  sekitar: Record<string, Sekitar[]>;
  spbuById: Map<string, Spbu>; lahanById: Map<string, Lahan>; lahanPerSpbu: Map<string, Lahan[]>;
};

const DIR = path.join(process.cwd(), "data");
const baca = <T,>(nama: string): T => JSON.parse(fs.readFileSync(path.join(DIR, `${nama}.json`), "utf-8")) as T;

function muat(): Basis {
  if (!fs.existsSync(path.join(DIR, "spbu.json"))) {
    throw new Error("Data replika belum ada. Jalankan: npm run data");
  }
  const spbu = baca<Spbu[]>("spbu");
  const lahan = baca<Lahan[]>("lahan");
  const lahanPerSpbu = new Map<string, Lahan[]>();
  for (const l of lahan) {
    const daftar = lahanPerSpbu.get(l.spbuId);
    if (daftar) daftar.push(l);
    else lahanPerSpbu.set(l.spbuId, [l]);
  }
  return {
    spbu, lahan, kota: baca<Kota[]>("kota"), merek: baca<Merek[]>("merek"), meta: baca<Meta>("meta"),
    sekitar: baca<Record<string, Sekitar[]>>("sekitar"),
    spbuById: new Map(spbu.map((s) => [s.id, s])), lahanById: new Map(lahan.map((l) => [l.id, l])), lahanPerSpbu,
  };
}

// Data dimuat sekali per proses (disimpan di globalThis supaya tidak dimuat ulang saat hot reload).
const g = globalThis as unknown as { __brightspace?: Basis };
export function data(): Basis {
  return (g.__brightspace ??= muat());
}

/** Kategori "Area Sekitar" Brightspace: nomor di URL -> kategori di data hasil scrape. */
export const AREA_SEKITAR: { id: string; nama: string; kategori: string[]; ikon: string }[] = [
  { id: "1", nama: "Pusat Perbelanjaan", kategori: ["mall"], ikon: "mall" },
  { id: "2", nama: "Resedential", kategori: ["home"], ikon: "home" },
  { id: "3", nama: "Food & Baverage", kategori: ["restaurant"], ikon: "restaurant" },
  { id: "4", nama: "Hotel", kategori: ["hotel"], ikon: "hotel" },
  { id: "5", nama: "Business Area", kategori: ["business"], ikon: "business" },
  { id: "9", nama: "Stasiun Kereta", kategori: ["train-station"], ikon: "train-station" },
  { id: "10", nama: "Pusat Bisnis", kategori: ["business"], ikon: "business" },
  { id: "11", nama: "Hiburan", kategori: ["entertainment"], ikon: "entertainment" },
  { id: "12", nama: "Lainnya", kategori: ["other"], ikon: "other" },
];

const cocokTeks = (sumber: string, cari: string) => sumber.toLowerCase().includes(cari.toLowerCase());

export type SaringSpbu = { q?: string; kotaId?: string; area?: string; urutan?: string; lat?: number; lng?: number };
export function cariSpbu(f: SaringSpbu): Spbu[] {
  const d = data();
  const area = AREA_SEKITAR.find((a) => a.id === f.area);
  let hasil = d.spbu.filter((s) => {
    if (f.kotaId && s.kotaId !== f.kotaId) return false;
    if (f.q && !(cocokTeks(s.nomor, f.q) || cocokTeks(s.nama, f.q) || cocokTeks(s.alamat, f.q))) return false;
    if (area && !(d.sekitar[s.id] ?? []).some((x) => area.kategori.includes(x.kategori))) return false;
    return true;
  });
  if (f.lat !== undefined && f.lng !== undefined) {
    hasil = hasil.filter((s) => s.lat !== null && s.lng !== null)
      .sort((a, b) => jarakKm(f.lat!, f.lng!, a.lat!, a.lng!) - jarakKm(f.lat!, f.lng!, b.lat!, b.lng!));
  } else if (f.urutan === "DESC") hasil = [...hasil].sort((a, b) => b.nama.localeCompare(a.nama));
  else if (f.urutan === "ASC") hasil = [...hasil].sort((a, b) => a.nama.localeCompare(b.nama));
  return hasil;
}

export type SaringLahan = {
  q?: string; kotaId?: string; minLuas?: number; maxLuas?: number; minHarga?: number; maxHarga?: number;
  periode?: string; posisi?: string; hanyaTersedia?: boolean; urutan?: string; lat?: number; lng?: number;
};
/** Apakah satu lahan (di SPBU `s`) lolos saringan. Dipakai daftar lahan dan peta jelajah. */
export function lolosSaring(l: Lahan, s: Spbu, f: SaringLahan): boolean {
  if (f.kotaId && s.kotaId !== f.kotaId) return false;
  if (f.q && !(cocokTeks(l.kode, f.q) || cocokTeks(s.nomor, f.q) || cocokTeks(s.nama, f.q))) return false;
  if (f.minLuas !== undefined && !((l.luas ?? -1) >= f.minLuas)) return false;
  if (f.maxLuas !== undefined && !(l.luas !== null && l.luas <= f.maxLuas)) return false;
  if (f.minHarga !== undefined && !((l.harga ?? -1) >= f.minHarga)) return false;
  if (f.maxHarga !== undefined && !(l.harga !== null && l.harga <= f.maxHarga)) return false;
  if (f.periode === "1" && l.periode !== "Tahun") return false;
  if (f.periode === "2" && l.periode !== "Bulan") return false;
  if (f.posisi === "IN" && l.posisi !== "Didalam Bangunan") return false;
  if (f.posisi === "OU" && l.posisi !== "Diluar Bangunan") return false;
  if (f.hanyaTersedia && l.status !== "Tersedia") return false;
  return true;
}

export function cariLahan(f: SaringLahan): Lahan[] {
  const d = data();
  const hasil = d.lahan.filter((l) => {
    const s = d.spbuById.get(l.spbuId);
    return s ? lolosSaring(l, s, f) : false;
  });
  const banding: Record<string, (a: Lahan, b: Lahan) => number> = {
    "1": (a, b) => (b.harga ?? -1) - (a.harga ?? -1),
    "2": (a, b) => (a.harga ?? Infinity) - (b.harga ?? Infinity),
    "3": (a, b) => (b.luas ?? -1) - (a.luas ?? -1),
    "4": (a, b) => (a.luas ?? Infinity) - (b.luas ?? Infinity),
  };
  if (f.lat !== undefined && f.lng !== undefined && !f.urutan) {
    const jarak = (l: Lahan) => {
      const s = d.spbuById.get(l.spbuId)!;
      return s.lat === null || s.lng === null ? Infinity : jarakKm(f.lat!, f.lng!, s.lat, s.lng);
    };
    const cache = new Map(hasil.map((l) => [l.id, jarak(l)]));
    return [...hasil].sort((x, y) => cache.get(x.id)! - cache.get(y.id)!);
  }
  // Tanpa urutan: lahan tersedia lebih dulu, seperti daftar di Brightspace.
  return [...hasil].sort(banding[f.urutan ?? ""] ?? ((a, b) => Number(b.status === "Tersedia") - Number(a.status === "Tersedia")));
}

export function jarakKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lng2 - lng1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** SPBU dan lahan yang tampil di beranda Brightspace saat halaman acuan diambil. */
export function rekomendasiSpbu(): Spbu[] {
  const d = data();
  return unggulan.spbu.map((id) => d.spbuById.get(id)).filter((s): s is Spbu => Boolean(s));
}
export function rekomendasiLahan(): Lahan[] {
  const d = data();
  return unggulan.lahan.map((id) => d.lahanById.get(id)).filter((l): l is Lahan => Boolean(l));
}
export const kotaUnggulan = (mulai = 0, banyak = 8) => unggulan.kota.slice(mulai, mulai + banyak);

export function spbuLain(s: Spbu, banyak = 10): Spbu[] {
  return data().spbu.filter((x) => x.kotaId === s.kotaId && x.id !== s.id).slice(0, banyak);
}
