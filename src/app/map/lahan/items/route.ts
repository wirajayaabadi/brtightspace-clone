import { data } from "@/lib/data";
import { bacaPermintaanPeta, lahanDiPeta } from "@/lib/peta";
import { PUSAT_BAWAAN, radiusZoom, ZOOM_BAWAAN } from "@/lib/peta-bersama";

/** Data peta jelajah: SPBU dan lahannya di sekitar pusat peta, atau yang cocok dengan pencarian. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const p = bacaPermintaanPeta((k) => sp.get(k) ?? "");
  const hasil = lahanDiPeta(await data(), p, {
    lat: p.lat ?? PUSAT_BAWAAN.lat, lng: p.lng ?? PUSAT_BAWAAN.lng, radius: p.radius ?? radiusZoom(p.zoom ?? ZOOM_BAWAAN),
  });
  return Response.json(hasil, { headers: { "Cache-Control": "no-store" } });
}
