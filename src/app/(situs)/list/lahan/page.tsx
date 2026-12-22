import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { HasilKosong, isianSaring, KartuSaring, KerangkaDaftar, labelSaring, pilihSaring, Rentang } from "@/components/Daftar";
import { HeroParuh, JudulHero } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuLahan } from "@/components/Kartu";
import Paginasi from "@/components/Paginasi";
import { LipatSaring, LokasiSaya, Urutkan } from "@/components/Saring";
import { cariLahan, data } from "@/lib/data";
import { bacaDesimal as desimal, bacaHarga as harga, satu } from "@/lib/format";
import { cx, tombol } from "@/lib/gaya";

export const metadata: Metadata = { title: "Cari Lahan" };
const PER_HALAMAN = 24;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function DaftarLahan({ searchParams }: Props) {
  return (
    <>
      <HeroParuh><JudulHero>Cari Lahan</JudulHero></HeroParuh>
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
    NoSPBU: satu(sp.NoSPBU).trim(), IdKota: satu(sp.IdKota), MinLuas: satu(sp.MinLuas), MaxLuas: satu(sp.MaxLuas),
    MinHarga: satu(sp.MinHarga), MaxHarga: satu(sp.MaxHarga), TypePeriod: satu(sp.TypePeriod), IdPosisiLahan: satu(sp.IdPosisiLahan),
    IdTersewa: satu(sp.IdTersewa), urutan: satu(sp.urutan), Lat: satu(sp.Lat), Long: satu(sp.Long),
  };
  const d = data();
  const hasil = cariLahan({
    q: q.NoSPBU || undefined, kotaId: q.IdKota || undefined, minLuas: desimal(q.MinLuas), maxLuas: desimal(q.MaxLuas),
    minHarga: harga(q.MinHarga), maxHarga: harga(q.MaxHarga), periode: q.TypePeriod, posisi: q.IdPosisiLahan,
    hanyaTersedia: q.IdTersewa === "2", urutan: q.urutan || undefined, lat: desimal(q.Lat), lng: desimal(q.Long),
  });
  const jumlahHalaman = Math.max(1, Math.ceil(hasil.length / PER_HALAMAN));
  const halaman = Math.min(jumlahHalaman, Math.max(1, Number(satu(sp.Page)) || 1));
  const potong = hasil.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN);
  const dasar = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== ""));
  // Peta jelajah menerima saringan yang sama; urutan tidak berlaku di peta.
  const petaParam = new URLSearchParams([...dasar].filter(([k]) => k !== "urutan"));

  return (
    <>
      <KartuSaring>
        {/* `key`: isian tak terkendali dibuat ulang tiap saringan berubah, supaya Reset benar-benar mengosongkannya. */}
        <Form action="/list/lahan" key={dasar.toString()}>
          <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-12">
            <div className="mt-2 lg:col-span-8">
              <label className={labelSaring} htmlFor="NoSPBU">Nama atau No. SPBU / Kode Lahan</label>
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
          <LipatSaring urutkan={
            <Urutkan nama="urutan" nilai={q.urutan} pilihan={[
              { nilai: "1", label: "Harga Tertinggi" }, { nilai: "2", label: "Harga Terendah" },
              { nilai: "3", label: "Luas Lahan Tertinggi" }, { nilai: "4", label: "Luas Lahan Terendah" },
            ]} />
          }>
            <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-12">
              <div className="mt-2 lg:col-span-3">
                <span className={labelSaring}>Luas Lahan (m²)</span>
                <Rentang nama={["MinLuas", "MaxLuas"]} min={q.MinLuas} max={q.MaxLuas} label="Luas" mode="decimal" />
              </div>
              <div className="mt-2 lg:col-span-3">
                <span className={labelSaring}>Harga Sewa (Rp)</span>
                <Rentang nama={["MinHarga", "MaxHarga"]} min={q.MinHarga} max={q.MaxHarga} label="Harga" mode="numeric" />
              </div>
              <div className="mt-2 lg:col-span-2">
                <label className={labelSaring} htmlFor="periode">Periode</label>
                <select id="periode" name="TypePeriod" className={pilihSaring} defaultValue={q.TypePeriod}>
                  <option value=""></option><option value="2">Bulanan</option><option value="1">Tahunan</option>
                </select>
              </div>
              <div className="mt-2 lg:col-span-2">
                <label className={labelSaring} htmlFor="tipeBangunan">Tipe Bangunan</label>
                <select id="tipeBangunan" name="IdPosisiLahan" className={pilihSaring} defaultValue={q.IdPosisiLahan}>
                  <option value=""></option><option value="IN">Ruangan / Bangunan</option><option value="OU">Tanah Kosong</option>
                </select>
              </div>
              <div className="mt-2 lg:col-span-2">
                <label className={labelSaring} htmlFor="statusLahan">Status Lahan</label>
                <select id="statusLahan" name="IdTersewa" className={pilihSaring} defaultValue={q.IdTersewa}>
                  <option value=""></option><option value="1">Semua Lahan</option><option value="2">Hanya Tersedia</option>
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
                <Link href="/list/lahan" className={cx(tombol.garis, "px-6")}><Ikon nama="arrow-counterclockwise" className="text-sm" /> <span className="text-sm">Reset</span></Link>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <LokasiSaya />
              <Link href={`/map/lahan${petaParam.size > 0 ? `?${petaParam}` : ""}`} className={cx(tombol.utama, "px-6")}><Ikon nama="map" className="text-sm" /> <span className="text-sm">Explor di Peta</span></Link>
            </div>
          </div>
        </Form>
      </KartuSaring>
      <div className="mt-12 mb-6">
        <p className="mb-4 text-abu" aria-live="polite">{hasil.length.toLocaleString("id-ID")} lahan ditemukan</p>
        {potong.length === 0 ? (
          <HasilKosong judul="Lahan tidak ditemukan" jalur="/list/lahan" />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {potong.map((l) => <KartuLahan key={l.id} l={l} s={d.spbuById.get(l.spbuId)!} />)}
          </div>
        )}
      </div>
      <Paginasi jalur="/list/lahan" dasar={dasar} halaman={halaman} jumlah={jumlahHalaman} />
    </>
  );
}
