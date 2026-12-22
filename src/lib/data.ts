import "server-only";
import { io } from "next/cache";
import { catalog, type Catalog, type Kota, type Lahan, type Merek, type Meta, type Sekitar, type Spbu } from "@/modules/inventory/index";
import unggulan from "./unggulan.json";

export type { Kota, Lahan, Merek, Meta, Sekitar, Spbu };
export type Basis = Catalog;

/**
 * Katalog publik marketplace, dibaca dari basis data (modul inventory) dan disimpan di memori sampai
 * versinya berubah. Satu proyeksi untuk daftar, detail, peta dan API publik (MKT-03).
 *
 * `io()` menunda bacaan ke saat permintaan, jadi pemanggil harus berada di dalam <Suspense>.
 */
export async function data(): Promise<Basis> {
  await io();
  return catalog();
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
export function cariSpbu(d: Basis, f: SaringSpbu): Spbu[] {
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
  periode?: string; posisi?: string; hanyaTersedia?: boolean; label?: Lahan["label"]; urutan?: string; lat?: number; lng?: number;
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
  if (f.label && l.label !== f.label) return false;
  return true;
}

/** Nilai saringan "Status Lahan" di alamat: 1 semua, 2 hanya tersedia (keduanya dari Brightspace), 3 akan tersedia, 4 perlu konfirmasi. */
export const labelDariSaring = (v: string): Lahan["label"] | undefined => (v === "3" ? "upcoming" : v === "4" ? "needs_confirmation" : undefined);

export function cariLahan(d: Basis, f: SaringLahan): Lahan[] {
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
export function rekomendasiSpbu(d: Basis): Spbu[] {
  return unggulan.spbu.map((id) => d.spbuById.get(id)).filter((s): s is Spbu => Boolean(s));
}
export function rekomendasiLahan(d: Basis): Lahan[] {
  return unggulan.lahan.map((id) => d.lahanById.get(id)).filter((l): l is Lahan => Boolean(l));
}
export const kotaUnggulan = (mulai = 0, banyak = 8) => unggulan.kota.slice(mulai, mulai + banyak);

export function spbuLain(d: Basis, s: Spbu, banyak = 10): Spbu[] {
  return d.spbu.filter((x) => x.kotaId === s.kotaId && x.id !== s.id).slice(0, banyak);
}
