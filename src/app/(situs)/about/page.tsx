import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import AjakanDaftar from "@/components/AjakanDaftar";
import { BarisHero, HeroBesar } from "@/components/Hero";
import { data } from "@/lib/data";
import { cx, tombolHero } from "@/lib/gaya";

export const metadata: Metadata = { title: "Tentang Kami" };

const KEUNGGULAN = [
  { ikon: "lokasi-strategis", judul: "Lokasi Strategis", isi: "SPBU dengan traffic tinggi di seluruh Indonesia." },
  { ikon: "kemudahan-mencari", judul: "Kemudahan Mencari Lokasi", isi: "Cari lokasi yang sesuai hanya di satu platform." },
  { ikon: "akses-mitra", judul: "Akses Mitra Nasional & Internasional", isi: "Milik usaha bersama mitra lokal dan internasional." },
  { ikon: "fleksibel", judul: "Fleksibel", isi: "Pilih lahan outdoor, indoor, bangunan, atau tanah kosong." },
];
const ALASAN = [
  { ikon: "buka-peluang", judul: "Buka Peluang Usaha", isi: "Buka usaha dengan brand sendiri, atau bermitra untuk ekspansi." },
  { ikon: "peluang-ekspansi", judul: "Peluang Ekspansi Cepat", isi: "Lokasi sudah tersedia di berbagai kota, kembangkan usaha jadi lebih mudah." },
  { ikon: "sertifikasi", judul: "Sertifikasi dan Izin Lengkap", isi: "Semua lokasi telah memenuhi perizinan usaha sesuai regulasi." },
];
const LANGKAH = [
  { ikon: "notes", judul: "Daftar Online", isi: "Isi formulir kemitraan lewat platform Brightspace" },
  { ikon: "phone", judul: "Tim Kami Menghubungi", isi: "Kami bantu validasi dan cari lokasi paling cocok" },
  { ikon: "pencil", judul: "Tanda Tangan & Aktivasi", isi: "Proses legalitas dan onboarding mitra berjalan lancar" },
  { ikon: "small-shop", judul: "Mulai Operasi", isi: "Langsung buka usaha di SPBU pilihanmu" },
];

/* Isi halaman mengikuti /about Brightspace. Empat angka jaringan dihitung dari data replika. */
/** Empat angka jaringan, dihitung dari basis data saat permintaan. */
async function AngkaJaringan() {
  const meta = (await data()).meta;
  const angka = [
    { nilai: meta.spbu, label: "Total SPBU" }, { nilai: meta.merek, label: "Total Brand" },
    { nilai: meta.lahan, label: "Jumlah Lahan" }, { nilai: meta.outlet, label: "Total Outlet" },
  ];
  return (
    <>
      {angka.map((a) => (
              <div key={a.label} className="flex flex-col-reverse max-md:mt-4">
                <dt className="border-b-[5px] border-[red] pb-2.5 text-base">{a.label}</dt>
                <dd className="text-5xl">{a.nilai.toLocaleString("id-ID")}</dd>
              </div>
            ))}
    </>
  );
}

export default function About() {
  return (
    <>
      <HeroBesar gambar="/assets/about.webp">
        <BarisHero judul={["Platform Digital untuk", "Mengembangkan Bisnismu"]}
          keterangan={["Brightspace adalah platform digital yang memudahkan", "pelaku usaha menemukan dan menyewa lahan strategis", "di SPBU Pertamina."]} />
        <Link href="/list/lahan" className={cx(tombolHero.dasar, tombolHero.arang, "mt-4")}>Cari Lokasi Usahamu</Link>
      </HeroBesar>
      <div className="wadah">
        <section className="mt-12 grid items-center gap-6 md:grid-cols-2">
          <img alt="" src="/assets/didukungoleh.webp" className="h-auto max-w-full rounded-md" />
          <div>
            <h3 className="mb-4 font-bold">Didukung oleh<br /><span className="text-bahaya">Pertamina Patra Niaga</span></h3>
            <p className="text-justify">
              Brightspace adalah platform digital resmi dari PT Pertamina Patra Niaga yang membawahi ribuan SPBU di seluruh Indonesia. Dengan jaringan, pengalaman, dan infrastruktur nasional, Brightspace hadir sebagai solusi nyata untuk mengembangkan bisnis Anda.
            </p>
          </div>
        </section>
        <section className="mt-12 grid items-center gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-4 font-bold">Temukan Lokasi Bisnismu<br /><span className="text-bahaya">di SPBU Pertamina</span></h3>
            <p className="mb-4">Bisnismu bisa tumbuh lebih cepat dengan lokasi yang tepat.</p>
            <ul className="grid grid-cols-2 gap-x-6">
              {KEUNGGULAN.map((k) => (
                <li className="mb-6 flex items-start" key={k.ikon}>
                  <img src={`/assets/about/${k.ikon}.svg`} alt="" className="mr-2 shrink-0" />
                  <div><strong>{k.judul}</strong><br /><small className="text-sm">{k.isi}</small></div>
                </li>
              ))}
            </ul>
          </div>
          <div className="text-center">
            <img src="/assets/temukanlokasi.webp" className="inline-block h-auto max-w-full" alt="SPBU Pertamina" />
          </div>
        </section>
      </div>
      <section className="mt-12 flex min-h-[550px] items-center bg-[#e6e6e6] py-12 text-arang">
        <div className="wadah">
          <h3 className="mb-2 font-bold">Jaringan yang Luas, Dampak yang Nyata</h3>
          <dl className="grid gap-x-6 md:grid-cols-4">
            <Suspense fallback={null}><AngkaJaringan /></Suspense>
          </dl>
        </div>
      </section>
      <div className="wadah mt-12">
        <section className="grid items-center gap-6 px-3 md:grid-cols-12">
          <div className="text-center md:col-span-5">
            <img src="/assets/kenapabrightspace.webp" alt="" className="inline-block h-auto max-w-full" />
          </div>
          <div className="md:col-span-7">
            <h2 className="mb-6 font-bold">Kenapa Harus Jadi<br />Mitra Brightspace?</h2>
            <ul>
              {ALASAN.map((a) => (
                <li className="mb-4 flex last:mb-0" key={a.ikon}>
                  <img src={`/assets/about/${a.ikon}.svg`} alt="" width={28} className="mt-1 mr-4 size-7 shrink-0" />
                  <div><b>{a.judul}</b><br />{a.isi}</div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
      <div className="wadah mt-12">
        <section>
          <h2 className="mb-6 text-center font-bold">Mudah &amp; Transparan</h2>
          <p className="mb-12 text-center">Apapun bisnismu, lokasi yang tepat akan memperbesar suksesmu.</p>
          <ol className="grid gap-x-6 text-center md:grid-cols-4">
            {LANGKAH.map((l) => (
              <li className="mb-6" key={l.ikon}>
                <img src={`/assets/about/${l.ikon}.svg`} alt="" width={48} className="mx-auto mb-4 size-12" />
                <h5 className="mb-2 font-bold">{l.judul}</h5>
                <p>{l.isi}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div className="wadah my-12">
        <AjakanDaftar />
      </div>
    </>
  );
}
