import type { Metadata } from "next";
import { Suspense } from "react";
import Memuat from "@/components/Memuat";
import PetaJelajah from "@/components/PetaJelajah";
import { data } from "@/lib/data";
import { satu } from "@/lib/format";
import { bacaPermintaanPeta, lahanDiPeta } from "@/lib/peta";
import { PUSAT_BAWAAN, radiusZoom, ZOOM_BAWAAN } from "@/lib/peta-bersama";

export const metadata: Metadata = { title: "Peta Lahan" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Peta jelajah lahan, layar penuh tanpa navbar dan footer seperti /map/lahan di situs asli. */
export default function PetaLahan({ searchParams }: Props) {
  return (
    <main id="isi" className="h-dvh">
      <Suspense fallback={<Memuat tinggi={480} />}>
        <Isi searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Isi({ searchParams }: Props) {
  const sp = await searchParams;
  const p = bacaPermintaanPeta((k) => satu(sp[k]));
  const adaPusat = p.lat !== undefined && p.lng !== undefined;
  const pusat = adaPusat ? { lat: p.lat!, lng: p.lng! } : PUSAT_BAWAAN;
  const zoom = p.zoom ?? ZOOM_BAWAAN;
  const d = await data();
  const awal = lahanDiPeta(d, p, { ...pusat, radius: p.radius ?? radiusZoom(zoom) });
  const kota = d.kota.map(({ id, nama }) => ({ id, nama }));
  return <PetaJelajah awal={awal} kota={kota} nilaiAwal={p.nilai} pusat={pusat} zoom={zoom} adaPusat={adaPusat} />;
}
