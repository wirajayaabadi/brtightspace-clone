import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import AksiLahan from "@/components/AksiLahan";
import Bagikan from "@/components/Bagikan";
import BestUse from "@/components/BestUse";
import { judulDetail, KartuBerkepala, KerangkaDetail } from "@/components/Detail";
import Galeri, { FotoLahan } from "@/components/Galeri";
import { HeroParuh } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuSpbu } from "@/components/Kartu";
import KontakSpbu, { KerangkaKontak } from "@/components/KontakSpbu";
import Korsel from "@/components/Korsel";
import Peta from "@/components/Peta";
import { DaftarSekitar, Fasilitas, Spesifikasi } from "@/components/Rincian";
import { AsalData, KeteranganStatus, LencanaSimulasi, LencanaStatus, nilai, teksTarif } from "@/components/Status";
import { data, spbuLain } from "@/lib/data";
import { satu, urlLahan } from "@/lib/format";
import { cx } from "@/lib/gaya";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const s = (await data()).spbuById.get(satu((await searchParams).id));
  return { title: s ? s.nama : "SPBU tidak ditemukan" };
}

export default function DetailSpbu({ searchParams }: Props) {
  return (
    <Suspense fallback={<KerangkaDetail />}>
      <Isi searchParams={searchParams} />
    </Suspense>
  );
}

async function Isi({ searchParams }: Props) {
  const d = await data();
  const s = d.spbuById.get(satu((await searchParams).id));
  if (!s) notFound();
  const lahan = d.lahanPerSpbu.get(s.id) ?? [];
  const lain = spbuLain(d, s);
  const adaPeta = s.lat !== null && s.lng !== null;
  // Inventori hibrida: lahan yang siap ditawarkan, yang akan tersedia, yang perlu dikonfirmasi dan yang tersewa tampil bersama, masing-masing dengan labelnya.
  const URUTAN = ["available", "upcoming", "needs_confirmation", "occupied"] as const;
  const RINGKAS: Record<(typeof URUTAN)[number], string> = { available: "Tersedia", upcoming: "Akan tersedia", needs_confirmation: "Perlu konfirmasi", occupied: "Tersewa" };
  const hitung = URUTAN.map((k) => ({ label: k, teks: RINGKAS[k], jumlah: lahan.filter((l) => l.label === k).length }));
  const terurut = [...lahan].sort((a, b) => URUTAN.indexOf(a.label as (typeof URUTAN)[number]) - URUTAN.indexOf(b.label as (typeof URUTAN)[number]));

  return (
    <>
      <HeroParuh gambar="/assets/detail-header.webp" posisi="detail">
        <h1 className={cx(judulDetail, "flex flex-wrap items-center gap-x-3 gap-y-1")}>{s.nama}{s.simulasi && <LencanaSimulasi kelas="bg-white tracking-normal" />}</h1>
        <p className="text-base">{s.alamat}</p>
      </HeroParuh>
      <div className="wadah mb-6 pt-12">
        <div className="grid gap-x-6 gap-y-12 md:grid-cols-12">
          <div className="min-w-0 md:col-span-8">
            <section className="rounded-md bg-white">
              {s.foto.length > 0 && <Galeri foto={s.foto} alt={`Foto ${s.nama}`} punya360={s.punya360} />}
              <div className="p-4">
                <Fasilitas s={s} />
                <div className="relative mb-4">
                  {adaPeta && <Peta lat={s.lat!} lng={s.lng!} label={s.nama} />}
                  <div className={cx("bg-black/70 px-5 py-2.5 text-white", adaPeta ? "absolute inset-x-0 bottom-0 z-[1] rounded-b-md" : "rounded-md")}><p>{s.alamat}</p></div>
                </div>
                <DaftarSekitar daftar={d.sekitar[s.id] ?? []} />
              </div>
            </section>
            <Suspense fallback={null}><div className="mt-4 empty:hidden"><AksiLahan s={s} /></div></Suspense>
            <Suspense fallback={null}><BestUse spbuId={s.id} kelas="mt-6" /></Suspense>
            <KartuBerkepala judul="List Lahan" kelas="mt-6">
              {lahan.length === 0 && <p className="p-6 text-base text-abu">Belum ada lahan yang tercatat di SPBU ini.</p>}
              {lahan.length > 0 && (
                <div className="border-b border-black/20 px-4 py-3" data-inventori={hitung.map((h) => `${h.label}:${h.jumlah}`).join("|")}>
                  <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                    {hitung.filter((h) => h.jumlah > 0).map((h) => <li key={h.label}><strong>{h.jumlah}</strong> {h.teks}</li>)}
                  </ul>
                  <div className="mt-2"><AsalData sumber={lahan[0].sumber} tanggalData={lahan[0].tanggalSumber} terverifikasi={s.terverifikasi} simulasi={s.simulasi} /></div>
                </div>
              )}
              {terurut.map((l) => (
                // Satu kode dapat tercatat dua kali di sumber; kuncinya pengenal lahan, bukan kode.
                <article className="relative border-b border-black/20 p-4 transition-colors last:border-b-0 hover:bg-laut/5" key={l.id}>
                  <div className="absolute top-[15px] right-5 z-[2]"><Bagikan judul={`Lahan ${l.kode}`} jalur={urlLahan(s.id, l.id)} /></div>
                  <div className="grid gap-6 md:grid-cols-12">
                    <div className="md:col-span-4">
                      {l.foto.length > 0 ? <FotoLahan foto={l.foto} alt={`Foto lahan ${l.kode}`} /> : (
                        <div className="aspect-video overflow-hidden rounded-md"><img className="size-full object-cover" src="/assets/placeholder.webp" alt="" /></div>
                      )}
                    </div>
                    <div className="min-w-0 md:col-span-8">
                      <h4 className="mb-4 flex flex-wrap items-center gap-2 pr-24">
                        <Link href={urlLahan(s.id, l.id)} className="hover:underline">{l.kode}</Link>
                        <LencanaStatus l={l} kelas="text-base" />
                        {l.diperiksa && <span className="rounded-[25px] border border-[#b45309] px-2 py-[0.2em] text-[11px] leading-none font-semibold text-[#b45309]" data-sedang-diperiksa>Sedang diperiksa</span>}
                      </h4>
                      <div className="-mt-2 mb-3"><KeteranganStatus l={l} /></div>
                      <dl>
                        <div className="mb-2 sm:flex">
                          <dt className="sm:w-1/3"><Ikon nama="border-inner" className="mr-1" /> Luas Tanah</dt>
                          <dd>: {nilai(l.luas, "m²")}</dd>
                        </div>
                        <div className="mb-2 sm:flex">
                          <dt className="sm:w-1/3"><Ikon nama="lightning-charge" className="mr-1" /> Daya Listrik</dt>
                          <dd>: {nilai(l.daya, "w")}</dd>
                        </div>
                        <div className="mb-2 sm:flex">
                          <dt className="sm:w-1/3"><Ikon nama="cash-stack" className="mr-1" /> Harga Sewa</dt>
                          <dd data-tarif={l.tarif?.mode ?? "none"}>: {teksTarif(l).awalan && <span className="text-abu">{teksTarif(l).awalan} </span>}{teksTarif(l).nilai}{teksTarif(l).ada && <> / <span className="text-abu">{l.periode}</span></>}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                  <details className="group mt-4 rounded-md border border-garis open:bg-[rgb(170_194_54/0.07)]">
                    <summary className="flex list-none items-center justify-between px-4 py-2 [&::-webkit-details-marker]:hidden">
                      <h5>Detail Spesifikasi <span className="sr-only">{l.kode}</span></h5>
                      <Ikon nama="chevron-down" className="inline-block px-3 py-1.5 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="px-4 pb-4">
                      {l.outlet && (
                        <div className="mb-6">
                          <h6 className="mb-2">Outlet</h6>
                          <span className="text-xl">{l.outlet}</span>
                        </div>
                      )}
                      {l.deskripsi && (
                        <div className="mb-6">
                          <h6 className="mb-2">Deskripsi</h6>
                          <p className="text-justify">{l.deskripsi}</p>
                        </div>
                      )}
                      <Spesifikasi l={l} />
                    </div>
                  </details>
                </article>
              ))}
            </KartuBerkepala>
          </div>
          <div className="md:col-span-4">
            <Suspense fallback={<KerangkaKontak />}>
              <KontakSpbu judulBagikan={s.nama} spbuId={s.id}
                lahan={[...new Map(lahan.map((l) => [l.id, { id: l.id, kode: l.kode, status: l.status }])).values()]} />
            </Suspense>
          </div>
        </div>
        {lain.length > 0 && (
          <section className="my-12">
            <h4 className="mb-4">SPBU Lainnya</h4>
            <Korsel label="SPBU lainnya">{lain.map((x) => <KartuSpbu key={x.id} s={x} judul={x.nama} />)}</Korsel>
          </section>
        )}
      </div>
    </>
  );
}
