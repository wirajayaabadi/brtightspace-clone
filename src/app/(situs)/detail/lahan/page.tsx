import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { judulDetail, KerangkaDetail } from "@/components/Detail";
import Galeri from "@/components/Galeri";
import { HeroParuh } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuLahan } from "@/components/Kartu";
import KontakSpbu, { KerangkaKontak } from "@/components/KontakSpbu";
import Korsel from "@/components/Korsel";
import Peta from "@/components/Peta";
import { BarisRincian, ikonFasilitas, Spesifikasi } from "@/components/Rincian";
import { data } from "@/lib/data";
import HargaLokal from "@/components/HargaLokal";
import { satu, urlSpbu } from "@/lib/format";
import { cx, lencana } from "@/lib/gaya";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const l = data().lahanById.get(satu((await searchParams).lahanId));
  return { title: l ? `Lahan ${l.kode}` : "Lahan tidak ditemukan" };
}

export default function DetailLahan({ searchParams }: Props) {
  return (
    <Suspense fallback={<KerangkaDetail />}>
      <Isi searchParams={searchParams} />
    </Suspense>
  );
}

async function Isi({ searchParams }: Props) {
  const d = data();
  const l = d.lahanById.get(satu((await searchParams).lahanId));
  const s = l ? d.spbuById.get(l.spbuId) : undefined;
  if (!l || !s) notFound();
  const tersedia = l.status === "Tersedia";
  const warnaStatus = tersedia ? "bg-hijau" : "bg-bahaya";
  const semua = d.lahanPerSpbu.get(s.id) ?? [];
  const lain = semua.filter((x) => x.id !== l.id);
  const sekitar = d.sekitar[s.id] ?? [];
  const foto = l.foto.length > 0 ? l.foto : s.foto.slice(0, 1);
  const ikon = [...new Set(s.fasilitas.map(ikonFasilitas).filter((x): x is string => Boolean(x)))];

  return (
    <>
      <HeroParuh gambar="/assets/detail-header.webp" posisi="detail">
        <h1 className={cx(judulDetail, "flex flex-wrap items-center gap-x-3 gap-y-1")}>
          {l.kode}
          <span className={cx(lencana, "text-xl tracking-normal", warnaStatus)}>{l.status}</span>
        </h1>
        <p className="text-base">{s.alamat}</p>
      </HeroParuh>
      <div className="wadah mb-6 pt-12">
        <div className="grid gap-x-6 gap-y-12 md:grid-cols-12">
          <div className="min-w-0 md:col-span-8">
            <section className="rounded-md bg-white">
              {foto.length > 0 && <Galeri foto={foto} alt={`Foto lahan ${l.kode}`} />}
              <div className="p-4">
                {l.outlet && <div className="mb-4"><h6 className="mb-2">Outlet</h6><span className="text-xl">{l.outlet}</span></div>}
                {l.deskripsi && <div className="mb-4"><h6 className="mb-2">Deskripsi</h6><p className="text-justify">{l.deskripsi}</p></div>}
                <div className="mb-4">
                  <h5 className="mb-4">Spesifikasi</h5>
                  <Spesifikasi l={l} />
                </div>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p>Harga Sewa</p>
                    <span className="text-xl font-semibold" data-harga-sewa={l.harga ?? ""}><HargaLokal nilai={l.harga} /></span> <span className="text-sm text-abu">/ {l.periode}</span>
                  </div>
                  <span className={cx(lencana, "text-xl", warnaStatus)}>{l.status}</span>
                </div>
              </div>
            </section>
            <section className="mt-6 rounded-md bg-white p-4">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <h5 className="font-semibold">Profil {s.nama}</h5>
                <Link href={urlSpbu(s.id)} className="rounded-md px-2 py-1 text-sm text-tautan hover:bg-tautan hover:text-white">Selengkapnya <Ikon nama="arrow-up-right-square" className="ml-1" /></Link>
              </div>
              <div className="grid gap-6 md:grid-cols-12">
                <div className="md:col-span-4">
                  {s.lat !== null && s.lng !== null && <Peta lat={s.lat} lng={s.lng} tinggi={180} label={s.nama} />}
                </div>
                <dl className="md:col-span-8">
                  <BarisRincian label="Fasilitas" lebarLabel="sm:w-1/4">
                    {ikon.length === 0 ? "Tidak ada fasilitas tercatat" : ikon.map((n) => (
                      <img key={n} src={`/assets/fasility/${n}.png`} alt={n} title={n} width={24} className="mr-2.5 inline-block" />
                    ))}
                  </BarisRincian>
                  <BarisRincian label="Area Sekitar" lebarLabel="sm:w-1/4">
                    {sekitar.length === 0 ? "Tidak ada area sekitar tersedia" : sekitar.map((a) => a.nama).join(", ")}
                  </BarisRincian>
                  <BarisRincian label="Total Lahan" lebarLabel="sm:w-1/4" garis={false}>
                    {semua.length} Lahan, {semua.filter((x) => x.status === "Tersedia").length} Tersedia
                  </BarisRincian>
                </dl>
              </div>
            </section>
          </div>
          <div className="md:col-span-4">
            <Suspense fallback={<KerangkaKontak />}><KontakSpbu judulBagikan={`Lahan ${l.kode}`} spbuId={s.id} lahanId={l.id} /></Suspense>
          </div>
        </div>
        {lain.length > 0 && (
          <section className="my-12">
            <h4 className="mb-4">Lahan Lainnya di {s.nama}</h4>
            <Korsel label={`Lahan lainnya di ${s.nama}`}>{lain.slice(0, 20).map((x) => <KartuLahan key={x.id} l={x} s={s} />)}</Korsel>
          </section>
        )}
      </div>
    </>
  );
}
