"use client";
import { useActionState } from "react";
import { kirimKontak, type HasilKontak } from "@/app/aksi-kontak";
import { cx, label, tombol } from "@/lib/gaya";
import { KATEGORI_PERTAMINA } from "@/lib/jenis-usaha";
import Ikon from "./Ikon";

const Wajib = () => <span className="text-bahaya" aria-hidden="true">*</span>;
const AWAL: HasilKontak = { galat: null, terkirim: false };
const tombolKontak = "tombol w-full text-white opacity-65";

type Props = { akun: { nama: string; email: string }; spbuId: string; lahan?: { id: string; kode: string; status: string }[]; lahanId?: string };

/** Formulir Kontak SPBU untuk akun yang sudah login: nama dan email dari akun, sisanya diisi pengguna. */
export default function FormKontak({ akun, spbuId, lahan, lahanId }: Props) {
  const [keadaan, kirim, menunggu] = useActionState(kirimKontak, AWAL);
  const n = keadaan.nilai;
  // `key` pada pilihan: React mengosongkan formulir setelah aksi, dan <select> baru mengikuti nilai yang dikembalikan bila dipasang ulang.
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button type="button" disabled title="Nomor SPBU tidak ada di data replika" className={cx(tombolKontak, "bg-[#0dcaf0]")}><Ikon nama="phone" /> Handphone</button>
        <button type="button" disabled title="Nomor SPBU tidak ada di data replika" className={cx(tombolKontak, "bg-hijau")}><Ikon nama="whatsapp" /> Whatsapp</button>
      </div>
      {keadaan.terkirim ? (
        <div className="rounded-md border border-hijau/30 bg-hijau/10 p-4 text-sm" role="status">
          <p className="mb-1 font-semibold text-hijau"><Ikon nama="check-circle-fill" className="mr-1" /> Isian lengkap</p>
          <p>Replika: pesan tidak dikirim ke SPBU dan tidak disimpan. Di Brightspace asli, pesan ini diteruskan ke pengelola SPBU.</p>
        </div>
      ) : (
        <form action={kirim}>
          <input type="hidden" name="spbuId" value={spbuId} />
          {!lahan && <input type="hidden" name="lahanId" value={lahanId ?? ""} />}
          <div className="mb-4">
            <label className={label} htmlFor="kontak-nama">Nama <Wajib /></label>
            <input id="kontak-nama" type="text" className="isian" value={akun.nama} readOnly disabled />
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-email">Email <Wajib /></label>
            <input id="kontak-email" type="email" className="isian" value={akun.email} readOnly disabled />
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-hp">No. Handphone <Wajib /></label>
            <div className="flex">
              <span className="flex items-center rounded-l-md border border-r-0 border-garis bg-[#f8f9fa] px-3">+62</span>
              <input id="kontak-hp" name="hp" type="text" inputMode="numeric" autoComplete="tel-national" required className="isian rounded-l-none" defaultValue={n?.hp ?? ""} />
            </div>
          </div>
          {lahan && (
            <div className="mb-4">
              <label className={label} htmlFor="kontak-lahan">Lahan SPBU <Wajib /></label>
              <select id="kontak-lahan" name="lahanId" required className="isian isian-pilih" key={n?.lahanId ?? ""} defaultValue={n?.lahanId ?? ""}>
                <option value="">Pilih Lahan</option>
                {lahan.map((l) => <option key={l.id} value={l.id}>{l.kode} ({l.status})</option>)}
              </select>
            </div>
          )}
          <div className="mb-4">
            <label className={label} htmlFor="kontak-kategori">Kategori <Wajib /></label>
            <select id="kontak-kategori" name="kategori" required className="isian isian-pilih" key={n?.kategori ?? ""} defaultValue={n?.kategori ?? ""}>
              <option value="">Pilih Kategori</option>
              {KATEGORI_PERTAMINA.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div className="mb-4">
            <label className={label} htmlFor="kontak-pesan">Pesan <Wajib /></label>
            <textarea id="kontak-pesan" name="pesan" required minLength={10} maxLength={1000} className="isian" rows={4} defaultValue={n?.pesan ?? ""}></textarea>
          </div>
          <div className="mb-4 flex gap-2">
            <input className="mt-1 size-4 shrink-0" type="checkbox" id="kontak-setuju" name="setuju" required defaultChecked={n?.setuju ?? false} />
            <label className="text-sm" htmlFor="kontak-setuju">
              Saya menyetujui atas Syarat dan Ketentuan serta Kebijakan Privasi yang berlaku <Wajib />
            </label>
          </div>
          {keadaan.galat && <p className="mb-3 text-sm text-bahaya" role="alert">{keadaan.galat}</p>}
          <button type="submit" disabled={menunggu} className={cx(tombol.utama, "w-full")}><Ikon nama="send" /> {menunggu ? "Memeriksa…" : "Submit"}</button>
          <p className="mt-2 text-[13px] text-abu">Replika: pesan ke SPBU tidak dikirim.</p>
        </form>
      )}
    </>
  );
}
