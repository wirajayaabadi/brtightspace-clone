import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { type ChipSaring, HasilKosong, isianSaring, KartuSaring, KerangkaDaftar, labelSaring, pilihSaring, Rentang, SaringAktif } from "@/components/Daftar";
import { HeroParuh, JudulHero } from "@/components/Hero";
import Ikon from "@/components/Ikon";
import { KartuLahan } from "@/components/Kartu";
import Paginasi from "@/components/Paginasi";
import { LipatSaring, LokasiSaya, Urutkan } from "@/components/Saring";
import { cariLahan, data, labelDariSaring } from "@/lib/data";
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
  const d = await data();
  const hasil = cariLahan(d, {
    q: q.NoSPBU || undefined, kotaId: q.IdKota || undefined, minLuas: desimal(q.MinLuas), maxLuas: desimal(q.MaxLuas),
    minHarga: harga(q.MinHarga), maxHarga: harga(q.MaxHarga), periode: q.TypePeriod, posisi: q.IdPosisiLahan,
    hanyaTersedia: q.IdTersewa === "2", label: labelDariSaring(q.IdTersewa), urutan: q.urutan || undefined, lat: desimal(q.Lat), lng: desimal(q.Long),
  });
  const jumlahHalaman = Math.max(1, Math.ceil(hasil.length / PER_HALAMAN));
  const halaman = Math.min(jumlahHalaman, Math.max(1, Number(satu(sp.Page)) || 1));
  const potong = hasil.slice((halaman - 1) * PER_HALAMAN, halaman * PER_HALAMAN);
  const dasar = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== ""));
  // Peta jelajah menerima saringan yang sama; urutan tidak berlaku di peta.
  const petaParam = new URLSearchParams([...dasar].filter(([k]) => k !== "urutan"));
  const rentang = (min: string, max: string, satuan: string) => (min && max ? `${min} – ${max}${satuan}` : min ? `paling sedikit ${min}${satuan}` : `paling banyak ${max}${satuan}`);
  const chip: ChipSaring[] = [
    q.NoSPBU && { kunci: ["NoSPBU"], label: `Kata kunci: ${q.NoSPBU}` },
    q.IdKota && { kunci: ["IdKota"], label: `Wilayah: ${d.kota.find((k) => k.id === q.IdKota)?.nama ?? q.IdKota}` },
    (q.MinLuas || q.MaxLuas) && { kunci: ["MinLuas", "MaxLuas"], label: `Luas: ${rentang(q.MinLuas, q.MaxLuas, " m²")}` },
    (q.MinHarga || q.MaxHarga) && { kunci: ["MinHarga", "MaxHarga"], label: `Harga: ${rentang(q.MinHarga, q.MaxHarga, "")}` },
    q.TypePeriod && { kunci: ["TypePeriod"], label: `Periode: ${q.TypePeriod === "1" ? "Tahunan" : q.TypePeriod === "2" ? "Bulanan" : q.TypePeriod}` },
    q.IdPosisiLahan && { kunci: ["IdPosisiLahan"], label: `Tipe: ${q.IdPosisiLahan === "IN" ? "Ruangan / Bangunan" : q.IdPosisiLahan === "OU" ? "Tanah Kosong" : q.IdPosisiLahan}` },
    q.IdTersewa && q.IdTersewa !== "1" && { kunci: ["IdTersewa"], label: `Status: ${{ "2": "Hanya Tersedia", "3": "Akan Tersedia", "4": "Perlu Konfirmasi" }[q.IdTersewa] ?? q.IdTersewa}` },
    q.Lat && q.Long && { kunci: ["Lat", "Long"], label: "Dekat lokasi saya" },
  ].filter((c): c is ChipSaring => Boolean(c));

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
                  <option value="3">Akan Tersedia</option><option value="4">Perlu Konfirmasi</option>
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
        {potong.length > 0 && chip.length > 0 && <div className="mb-4"><SaringAktif jalur="/list/lahan" dasar={dasar} chip={chip} /></div>}
        {potong.length === 0 ? (
          <HasilKosong judul="Lahan tidak ditemukan" jalur="/list/lahan">{chip.length > 0 && <SaringAktif jalur="/list/lahan" dasar={dasar} chip={chip} tengah />}</HasilKosong>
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
