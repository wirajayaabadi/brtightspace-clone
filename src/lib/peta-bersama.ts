/**
 * Tipe dan tetapan peta jelajah yang dipakai server (src/lib/peta.ts) dan peramban (PetaJelajah.tsx).
 * Angka radius dan batas zoom mengikuti halaman /map/lahan di Brightspace asli.
 */

export type LahanPeta = {
  id: string; kode: string; status: string; luas: number | null; daya: number | null; harga: number | null;
  periode: string; posisi: string; outlet: string; foto: string | null;
};
export type SpbuPeta = { id: string; nomor: string; nama: string; alamat: string; lat: number; lng: number; jarak: number | null; lahan: LahanPeta[] };
/**
 * mode "area": SPBU dalam radius dari pusat peta, dimuat ulang saat peta digeser.
 * mode "saring": hasil pencarian nama/kode atau wilayah, tidak dibatasi radius.
 */
export type HasilPeta = { mode: "area" | "saring"; spbu: SpbuPeta[]; lahan: number; terpotong: boolean };

/** Radius muat (meter) per tingkat zoom. */
const RADIUS_PER_ZOOM: Record<number, number> = {
  22: 25, 21: 50, 20: 90, 19: 180, 18: 370, 17: 770, 16: 1500, 15: 2900, 14: 6000, 13: 12000, 12: 24000, 11: 38000, 10: 95000,
};
export const radiusZoom = (zoom: number): number => RADIUS_PER_ZOOM[Math.round(zoom)] ?? 95000;

/** Di bawah zoom ini peta tidak memuat lahan: radiusnya terlalu luas untuk berarti. */
export const ZOOM_MIN_MUAT = 11;
export const ZOOM_BAWAAN = 13;
/** Pusat bawaan bila alamat tidak membawa koordinat: Jakarta, sama dengan situs asli. */
export const PUSAT_BAWAAN = { lat: -6.2088, lng: 106.8456 };
/** Paling banyak SPBU per muatan, yang terdekat dari pusat lebih dulu. */
export const BATAS_SPBU = 150;

/** Saringan yang ikut di alamat, dengan nama parameter situs asli. */
export const KUNCI_SARING = ["NoSPBU", "IdKota", "TypePeriod", "IdPosisiLahan", "IdTersewa", "MinLuas", "MaxLuas", "MinHarga", "MaxHarga"] as const;
export type KunciSaring = (typeof KUNCI_SARING)[number];
export type NilaiSaring = Record<KunciSaring, string>;

export const modeSaring = (n: NilaiSaring): boolean => n.NoSPBU.trim() !== "" || n.IdKota !== "";
