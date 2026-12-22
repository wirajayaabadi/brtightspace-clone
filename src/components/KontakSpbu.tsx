import { cx, label, tombol } from "@/lib/gaya";
import { akunSaatIni } from "@/lib/sesi";
import Bagikan from "./Bagikan";
import { KartuBerkepala } from "./Detail";
import FormKontak from "./FormKontak";
import Memuat from "./Memuat";

const Wajib = () => <span className="text-bahaya" aria-hidden="true">*</span>;

type Props = { judulBagikan: string; spbuId: string; lahan?: { id: string; kode: string; status: string }[]; lahanId?: string };

/** Pengganti sementara selagi sesi dibaca. */
export function KerangkaKontak() {
  return <KartuBerkepala judul="Kontak SPBU"><Memuat tinggi={420} /></KartuBerkepala>;
}

/**
 * Kartu "Kontak SPBU". Seperti di situs asli: tamu melihat isian mati dan tombol "Login To Contact";
 * setelah login formulirnya aktif, dengan nama dan email dari akun. Di replika tidak ada pesan yang dikirim.
 * `lahan`: pilihan lahan (halaman SPBU). `lahanId`: lahan yang sudah pasti (halaman lahan).
 * Membaca sesi, jadi pemanggil membungkusnya dengan <Suspense>.
 */
export default async function KontakSpbu({ judulBagikan, spbuId, lahan, lahanId }: Props) {
  const akun = await akunSaatIni();
  if (akun) {
    return (
      <KartuBerkepala judul="Kontak SPBU">
        <div className="p-4">
          <FormKontak akun={{ nama: akun.nama, email: akun.email }} spbuId={spbuId} lahan={lahan} lahanId={lahanId} />
          <Bagikan judul={judulBagikan} lebar kelas="mt-2" />
        </div>
      </KartuBerkepala>
    );
  }
  return (
    <KartuBerkepala judul="Kontak SPBU">
      <div className="p-4">
        <fieldset className="mt-2" disabled>
          <legend className="sr-only">Formulir kontak (dimatikan di replika)</legend>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-nama">Nama <Wajib /></label>
            <input id="kontak-nama" type="text" className="isian" />
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-email">Email <Wajib /></label>
            <input id="kontak-email" type="email" className="isian" />
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-hp">No. Handphone <Wajib /></label>
            <div className="flex">
              <span className="flex items-center rounded-l-md border border-r-0 border-garis bg-[#f8f9fa] px-3">+62</span>
              <input id="kontak-hp" type="text" className="isian rounded-l-none" />
            </div>
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-lahan">Lahan SPBU <Wajib /></label>
            <select id="kontak-lahan" className="isian isian-pilih"><option value=""></option></select>
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-kategori">Kategori <Wajib /></label>
            <select id="kontak-kategori" className="isian isian-pilih"><option value=""></option></select>
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-pesan">Pesan <Wajib /></label>
            <textarea id="kontak-pesan" className="isian" rows={4}></textarea>
          </div>
          <div className="mb-4 flex gap-2">
            <input className="mt-1 size-4 shrink-0" type="checkbox" id="kontak-setuju" />
            <label className="text-sm" htmlFor="kontak-setuju">
              Saya menyetujui atas Syarat dan Ketentuan serta Kebijakan Privasi yang berlaku <Wajib />
            </label>
          </div>
        </fieldset>
        <button type="button" data-buka-login className={cx(tombol.merah, "w-full shadow-[0_0.5rem_1rem_rgb(0_0_0/0.15)]")}>Login To Contact</button>
        <p className="mt-2 text-[13px] text-abu">Replika: pesan ke SPBU tidak dikirim.</p>
        <Bagikan judul={judulBagikan} lebar kelas="mt-2" />
      </div>
    </KartuBerkepala>
  );
}
