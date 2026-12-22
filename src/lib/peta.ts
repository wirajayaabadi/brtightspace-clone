import "server-only";
import { type Basis, jarakKm, labelDariSaring, lolosSaring, type SaringLahan } from "./data";
import { bacaDesimal, bacaHarga } from "./format";
import { BATAS_SPBU, KUNCI_SARING, modeSaring, type HasilPeta, type NilaiSaring, type SpbuPeta } from "./peta-bersama";

export type AreaPeta = { lat: number; lng: number; radius: number };
export type PermintaanPeta = { nilai: NilaiSaring; saring: SaringLahan; lat?: number; lng?: number; radius?: number; zoom?: number };

const dalam = (v: number | undefined, min: number, maks: number) => (v !== undefined && v >= min && v <= maks ? v : undefined);

/** Membaca saringan dan letak peta dari parameter alamat (dipakai halaman dan rute data). */
export function bacaPermintaanPeta(baca: (kunci: string) => string): PermintaanPeta {
  const nilai = Object.fromEntries(KUNCI_SARING.map((k) => [k, baca(k).trim()])) as NilaiSaring;
  const lat = dalam(bacaDesimal(baca("Lat")), -90, 90);
  const lng = dalam(bacaDesimal(baca("Long")), -180, 180);
  const radius = bacaDesimal(baca("Radius"));
  const zoom = bacaDesimal(baca("Zoom"));
  return {
    nilai,
    saring: {
      q: nilai.NoSPBU || undefined, kotaId: nilai.IdKota || undefined, minLuas: bacaDesimal(nilai.MinLuas), maxLuas: bacaDesimal(nilai.MaxLuas),
      minHarga: bacaHarga(nilai.MinHarga), maxHarga: bacaHarga(nilai.MaxHarga), periode: nilai.TypePeriod, posisi: nilai.IdPosisiLahan,
      hanyaTersedia: nilai.IdTersewa === "2", label: labelDariSaring(nilai.IdTersewa),
    },
    lat: lat !== undefined && lng !== undefined ? lat : undefined,
    lng: lat !== undefined && lng !== undefined ? lng : undefined,
    radius: radius === undefined ? undefined : Math.min(95000, Math.max(25, radius)),
    zoom: zoom === undefined ? undefined : Math.min(19, Math.max(4, Math.round(zoom))),
  };
}

/**
 * SPBU beserta lahannya untuk peta. Tanpa pencarian nama/kode atau wilayah, hanya SPBU dalam radius dari pusat;
 * dengan pencarian, semua yang cocok. Yang terdekat dari pusat lebih dulu, dibatasi BATAS_SPBU.
 */
export function lahanDiPeta(d: Basis, p: PermintaanPeta, area: AreaPeta): HasilPeta {
  const saring = modeSaring(p.nilai);
  const calon: SpbuPeta[] = [];
  for (const s of d.spbu) {
    if (s.lat === null || s.lng === null) continue;
    const jarak = jarakKm(area.lat, area.lng, s.lat, s.lng) * 1000;
    if (!saring && jarak > area.radius) continue;
    const terlihat = new Set<string>();
    const lahan = (d.lahanPerSpbu.get(s.id) ?? []).filter((l) => {
      // Beberapa lahan tampil dua kali di sumber (baris identik); cukup sekali di peta.
      if (terlihat.has(l.id) || !lolosSaring(l, s, p.saring)) return false;
      terlihat.add(l.id);
      return true;
    });
    if (lahan.length === 0) continue;
    calon.push({
      id: s.id, nomor: s.nomor, nama: s.nama, alamat: s.alamat, lat: s.lat, lng: s.lng, jarak: Math.round(jarak),
      lahan: lahan.map((l) => ({
        id: l.id, kode: l.kode, status: l.status, luas: l.luas, daya: l.daya, harga: l.harga, periode: l.periode,
        posisi: l.posisi, outlet: l.outlet, foto: l.foto[0] ?? s.foto[0] ?? null,
      })),
    });
  }
  calon.sort((a, b) => a.jarak! - b.jarak!);
  const spbu = calon.slice(0, BATAS_SPBU);
  return { mode: saring ? "saring" : "area", spbu, lahan: spbu.reduce((n, s) => n + s.lahan.length, 0), terpotong: calon.length > spbu.length };
}
