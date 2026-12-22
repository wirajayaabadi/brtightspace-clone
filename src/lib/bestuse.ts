import "server-only";
import { type Basis, jarakKm } from "./data";
import { bandingkanBauran, JENIS_USAHA, jenisDariOutlet, type BarisBestUse, type Hitungan } from "./jenis-usaha";

/** Jumlah ruang tersewa (yang jenis usahanya dikenali) yang dikumpulkan dari SPBU terdekat sebagai "sekitar". */
export const RUANG_SASARAN = 300;
/** Di bawah ini perbandingan dianggap belum berarti dan tabel tidak ditampilkan. */
export const RUANG_MINIMAL = 100;
export const RADIUS_MAKS_KM = 50;

type Bauran = { aturan: unknown; versi: number; perSpbu: Map<string, Hitungan>; nasional: Hitungan };

/** Jenis usaha tiap ruang tersewa, dihitung sekali per versi katalog (dan dihitung ulang bila aturannya berganti saat hot reload). */
const g = globalThis as unknown as { __bauran?: Bauran };
function bauran(d: Basis): Bauran {
  if (g.__bauran?.aturan === JENIS_USAHA && g.__bauran.versi === d.version) return g.__bauran;
  const perSpbu = new Map<string, Hitungan>();
  const nasional: Hitungan = {};
  const terlihat = new Set<string>();
  for (const l of d.lahan) {
    if (l.status !== "Tersewa" || terlihat.has(l.id)) continue;
    terlihat.add(l.id);
    const jenis = jenisDariOutlet(l.outlet);
    if (!jenis) continue;
    let h = perSpbu.get(l.spbuId);
    if (!h) perSpbu.set(l.spbuId, (h = {}));
    h[jenis] = (h[jenis] ?? 0) + 1;
    nasional[jenis] = (nasional[jenis] ?? 0) + 1;
  }
  return (g.__bauran = { aturan: JENIS_USAHA, versi: d.version, perSpbu, nasional });
}

export type BestUse = { merah: BarisBestUse[]; biru: BarisBestUse[]; ruang: number; spbu: number; radiusKm: number };

/**
 * Best Use Recommendation untuk satu SPBU: bauran jenis usaha di SPBU-SPBU terdekat dibanding bauran nasional.
 * "Sekitar" = SPBU terdekat (termasuk SPBU ini) sampai terkumpul RUANG_SASARAN ruang tersewa, paling jauh RADIUS_MAKS_KM.
 * null bila SPBU tidak punya koordinat atau ruang di sekitarnya kurang dari RUANG_MINIMAL.
 */
export function bestUse(d: Basis, spbuId: string): BestUse | null {
  const s = d.spbuById.get(spbuId);
  if (!s || s.lat === null || s.lng === null) return null;
  const b = bauran(d);
  const dekat: { h: Hitungan; km: number }[] = [];
  for (const x of d.spbu) {
    const h = b.perSpbu.get(x.id);
    if (!h || x.lat === null || x.lng === null) continue;
    const km = jarakKm(s.lat, s.lng, x.lat, x.lng);
    if (km <= RADIUS_MAKS_KM) dekat.push({ h, km });
  }
  dekat.sort((a, c) => a.km - c.km);
  const wilayah: Hitungan = {};
  let ruang = 0, spbu = 0, radiusKm = 0;
  for (const { h, km } of dekat) {
    if (ruang >= RUANG_SASARAN) break;
    for (const [jenis, n] of Object.entries(h)) {
      wilayah[jenis] = (wilayah[jenis] ?? 0) + n;
      ruang += n;
    }
    spbu += 1;
    radiusKm = km;
  }
  if (ruang < RUANG_MINIMAL) return null;
  return { ...bandingkanBauran(wilayah, b.nasional), ruang, spbu, radiusKm };
}
