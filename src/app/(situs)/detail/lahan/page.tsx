import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import AksiLahan from "@/components/AksiLahan";
import { judulDetail, KerangkaDetail } from "@/components/Detail";
import Galeri from "@/components/Galeri";
import { HeroParuh } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuLahan } from "@/components/Kartu";
import KontakSpbu, { KerangkaKontak } from "@/components/KontakSpbu";
import Korsel from "@/components/Korsel";
import Peta from "@/components/Peta";
import { BarisRincian, ikonFasilitas, Spesifikasi } from "@/components/Rincian";
import { AsalData, BELUM, KeteranganStatus, LencanaStatus, nilai, tanggal, teksTarif } from "@/components/Status";
import { data } from "@/lib/data";
import HargaLokal from "@/components/HargaLokal";
import { satu, urlSpbu } from "@/lib/format";
import { rupiah } from "@/lib/format";
import { cx } from "@/lib/gaya";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const l = (await data()).lahanById.get(satu((await searchParams).lahanId));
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
  const d = await data();
  const l = d.lahanById.get(satu((await searchParams).lahanId));
  const s = l ? d.spbuById.get(l.spbuId) : undefined;
  if (!l || !s) notFound();
  const tarif = teksTarif(l);
  const semua = d.lahanPerSpbu.get(s.id) ?? [];
  const jumlah = (label: string) => semua.filter((x) => x.label === label).length;
  const lain = semua.filter((x) => x.id !== l.id);
  const sekitar = d.sekitar[s.id] ?? [];
  const foto = l.foto.length > 0 ? l.foto : s.foto.slice(0, 1);
  const ikon = [...new Set(s.fasilitas.map(ikonFasilitas).filter((x): x is string => Boolean(x)))];

  return (
    <>
      <HeroParuh gambar="/assets/detail-header.webp" posisi="detail">
        <h1 className={cx(judulDetail, "flex flex-wrap items-center gap-x-3 gap-y-1")}>
          {l.kode}
          <LencanaStatus l={l} kelas="text-xl tracking-normal" />
        </h1>
        <p className="text-base">{s.alamat}</p>
      </HeroParuh>
      <div className="wadah mb-6 pt-12">
        <div className="grid gap-x-6 gap-y-12 md:grid-cols-12">
          <div className="min-w-0 md:col-span-8">
            <section className="rounded-md bg-white">
              {foto.length > 0 && <Galeri foto={foto} alt={`Foto lahan ${l.kode}`} />}
              <div className="p-4">
                {l.diperiksa && (
                  <div className="mb-4 rounded-md border border-[#ffe69c] bg-[#fff3cd] px-4 py-3 text-sm text-[#664d03]" role="note" data-sedang-diperiksa>
                    <strong>Data lahan ini sedang diperiksa.</strong> Kode lahan ini tercatat lebih dari sekali di sumber data, sehingga rinciannya dapat berubah setelah pemeriksaan selesai.
                  </div>
                )}
                {l.outlet && <div className="mb-4"><h6 className="mb-2">Outlet</h6><span className="text-xl">{l.outlet}</span></div>}
                {l.deskripsi && <div className="mb-4"><h6 className="mb-2">Deskripsi</h6><p className="text-justify">{l.deskripsi}</p></div>}
                <div className="mb-4">
                  <h5 className="mb-4">Spesifikasi</h5>
                  <dl className="mb-4 grid gap-x-6 text-sm md:grid-cols-2">
                    <BarisRincian label="Luas Lahan">{nilai(l.luas, "m²")}</BarisRincian>
                    <BarisRincian label="Daya Listrik">{nilai(l.daya, "w")}</BarisRincian>
                  </dl>
                  <Spesifikasi l={l} />
                </div>
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div data-tarif={l.tarif?.mode ?? "none"}>
                    <p>Harga Sewa{tarif.awalan && <span className="text-abu"> · {tarif.awalan}</span>}</p>
                    {tarif.ada ? (
                      <>
                        <span className="text-xl font-semibold" data-harga-sewa={l.harga ?? ""}>
                          {l.tarif?.mode === "range" && l.tarif.upperAmount !== null ? <><HargaLokal nilai={l.tarif.amount} /> – <HargaLokal nilai={l.tarif.upperAmount} /></> : <HargaLokal nilai={l.harga} />}
                        </span> <span className="text-sm text-abu">/ {l.periode || BELUM}</span>
                        {l.tarif?.period === "month" && l.tarif.annualAmount !== null && <p className="text-sm text-abu" data-setara-tahunan={l.tarif.annualAmount}>Setara {rupiah(l.tarif.annualAmount)} / Tahun</p>}
                        {l.tarif && !l.tarif.final && <p className="text-sm text-abu" data-bukan-final>Nilai ini bukan tarif akhir.</p>}
                      </>
                    ) : <span className="text-xl font-semibold" data-harga-sewa="">{tarif.nilai}</span>}
                    {l.tarif && (
                      <p className="mt-1 text-[13px] text-abu">Tarif dari {l.tarif.source}{l.tarif.effectiveFrom ? `, berlaku ${tanggal(l.tarif.effectiveFrom)}` : ""} · {l.tarif.verified ? "terverifikasi" : "belum diverifikasi"}</p>
                    )}
                  </div>
                  <LencanaStatus l={l} kelas="text-xl" />
                </div>
                <div className="mt-3"><KeteranganStatus l={l} /></div>
                <div className="mt-4 border-t border-garis pt-3">
                  <AsalData sumber={l.sumber} tanggalData={l.tanggalSumber} terverifikasi={l.terverifikasi} simulasi={l.simulasi} />
                </div>
                <div className="mt-4"><Suspense fallback={null}><AksiLahan l={l} s={s} /></Suspense></div>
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
                    {semua.length} Lahan, {jumlah("available")} Tersedia{jumlah("upcoming") > 0 && `, ${jumlah("upcoming")} Akan tersedia`}{jumlah("needs_confirmation") > 0 && `, ${jumlah("needs_confirmation")} Perlu konfirmasi`}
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
