import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { HasilKosong, isianSaring, KartuSaring, KerangkaDaftar, labelSaring, pilihSaring, type ChipSaring, SaringAktif } from "@/components/Daftar";
import { HeroParuh, JudulHero } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuSpbu } from "@/components/Kartu";
import Paginasi from "@/components/Paginasi";
import { LipatSaring, LokasiSaya, Urutkan } from "@/components/Saring";
import { AREA_SEKITAR, cariSpbu, data } from "@/lib/data";
import { satu } from "@/lib/format";
import { cx, tombol } from "@/lib/gaya";

export const metadata: Metadata = { title: "Cari SPBU" };
const PER_HALAMAN = 12;
const koordinat = (v: string) => (v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function DaftarSpbu({ searchParams }: Props) {
  return (
    <>
      <HeroParuh><JudulHero>Cari SPBU</JudulHero></HeroParuh>
      <div className="wadah">
        <Suspense fallback={<KerangkaDaftar />}>
          <Isi searchParams={searchParams} />
        </Suspense>
      </div>
    </>
  );
}

async function Isi({ searchParams }: Props) {
  const sp = await searchParams;
  const q = {
    NoSPBU: satu(sp.NoSPBU).trim(), IdKota: satu(sp.IdKota), AreaSekitar: satu(sp.AreaSekitar),
    Urutan: satu(sp.Urutan), Lat: satu(sp.Lat), Long: satu(sp.Long),
  };
  const d = await data();
  const hasil = cariSpbu(d, { q: q.NoSPBU || undefined, kotaId: q.IdKota || undefined, area: q.AreaSekitar || undefined, urutan: q.Urutan || undefined, lat: koordinat(q.Lat), lng: koordinat(q.Long) });
  const jumlahHalaman = Math.max(1, Math.ceil(hasil.length / PER_HALAMAN));
  const halaman = Math.min(jumlahHalaman, Math.max(1, Number(satu(sp.Page)) || 1));
  const potong = hasil.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN);
  const dasar = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== ""));
  const chip: ChipSaring[] = [
    q.NoSPBU && { kunci: ["NoSPBU"], label: `Kata kunci: ${q.NoSPBU}` },
    q.IdKota && { kunci: ["IdKota"], label: `Wilayah: ${d.kota.find((k) => k.id === q.IdKota)?.nama ?? q.IdKota}` },
    q.AreaSekitar && { kunci: ["AreaSekitar"], label: `Area sekitar: ${AREA_SEKITAR.find((a) => a.id === q.AreaSekitar)?.nama ?? q.AreaSekitar}` },
    q.Lat && q.Long && { kunci: ["Lat", "Long"], label: "Dekat lokasi saya" },
  ].filter((c): c is ChipSaring => Boolean(c));

  return (
    <>
      <KartuSaring>
        {/* `key`: isian tak terkendali dibuat ulang tiap saringan berubah, supaya Reset benar-benar mengosongkannya. */}
        <Form action="/list/spbu" key={dasar.toString()}>
          <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-12">
            <div className="mt-2 lg:col-span-8">
              <label className={labelSaring} htmlFor="NoSPBU">Nama atau No. SPBU</label>
              <input type="text" className={isianSaring} id="NoSPBU" name="NoSPBU" defaultValue={q.NoSPBU} />
            </div>
            <div className="mt-2 lg:col-span-4">
              <label className={labelSaring} htmlFor="wilayah">Wilayah</label>
              <select className={pilihSaring} id="wilayah" name="IdKota" defaultValue={q.IdKota}>
                <option value=""></option>
                {d.kota.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
              </select>
            </div>
          </div>
          <LipatSaring urutkan={<Urutkan nama="Urutan" nilai={q.Urutan} pilihan={[{ nilai: "ASC", label: "Nama A - Z" }, { nilai: "DESC", label: "Nama Z - A" }]} />}>
            <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-12">
              <div className="mt-2 lg:col-span-4">
                <label className={labelSaring} htmlFor="areasekitar">Area Sekitar</label>
                <select className={pilihSaring} id="areasekitar" name="AreaSekitar" defaultValue={q.AreaSekitar}>
                  <option value=""></option>
                  {AREA_SEKITAR.map((a) => <option key={a.id} value={a.id}>{a.nama}</option>)}
                </select>
              </div>
            </div>
          </LipatSaring>
          <input type="hidden" name="Lat" defaultValue={q.Lat} />
          <input type="hidden" name="Long" defaultValue={q.Long} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 max-sm:w-full">
              <button type="submit" className={cx(tombol.gelap, "px-6 max-sm:flex-1")}><Ikon nama="search" className="text-sm" /> <span className="text-sm">Cari</span></button>
              {dasar.size > 0 && (
                <Link href="/list/spbu" className={cx(tombol.garis, "px-6")}><Ikon nama="arrow-counterclockwise" className="text-sm" /> <span className="text-sm">Reset</span></Link>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <LokasiSaya />
              <button type="button" className={cx(tombol.utama, "px-6")} disabled title="Peta jelajah belum ada di replika"><Ikon nama="map" className="text-sm" /> <span className="text-sm">Eksplor di Peta</span></button>
            </div>
          </div>
        </Form>
      </KartuSaring>
      <div className="mt-12 mb-6">
        <p className="mb-4 text-abu" aria-live="polite">{hasil.length.toLocaleString("id-ID")} SPBU ditemukan</p>
        {potong.length > 0 && chip.length > 0 && <div className="mb-4"><SaringAktif jalur="/list/spbu" dasar={dasar} chip={chip} /></div>}
        {potong.length === 0 ? (
          <HasilKosong judul="SPBU tidak ditemukan" jalur="/list/spbu">{chip.length > 0 && <SaringAktif jalur="/list/spbu" dasar={dasar} chip={chip} tengah />}</HasilKosong>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {potong.map((s) => <KartuSpbu key={s.id} s={s} judul={s.nama} />)}
          </div>
        )}
      </div>
      <Paginasi jalur="/list/spbu" dasar={dasar} halaman={halaman} jumlah={jumlahHalaman} />
    </>
  );
}
