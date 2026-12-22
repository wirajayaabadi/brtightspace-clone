"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { masuk } from "@/app/aksi-akun";
import { cx, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";

const isianMasuk = "block w-full border-0 bg-[#e4e9f4] px-3 py-1.5 text-base focus:outline-2 focus:outline-biru";

/**
 * Login replika. Bentuk dua kolomnya mengikuti modal login Brightspace: email dan password.
 * Akunnya akun replika, bukan akun Pertamina. Password dibuat sistem, jadi tidak ada yang perlu
 * mengetik kata sandi miliknya sendiri di sini.
 *
 * Dibuka oleh elemen mana pun yang punya atribut `data-buka-login`, atau oleh alamat `?masuk=1`.
 */
export default function ModalLogin({ akun }: { akun: { nama: string } | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [keadaan, aksi, menunggu] = useActionState(masuk, { galat: null });
  const bukaLangsung = useSearchParams().get("masuk") === "1" && !akun;

  useEffect(() => {
    const klik = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-buka-login]")) return;
      e.preventDefault();
      if (!ref.current?.open) ref.current?.showModal();
    };
    document.addEventListener("click", klik);
    return () => document.removeEventListener("click", klik);
  }, []);

  // Halaman yang butuh login mengarahkan ke /?masuk=1; modal dibuka sendiri di sana.
  useEffect(() => {
    if (bukaLangsung && !ref.current?.open) ref.current?.showModal();
  }, [bukaLangsung]);

  // Setelah berhasil masuk, modal ditutup.
  useEffect(() => {
    if (akun) ref.current?.close();
  }, [akun]);

  return (
    <dialog ref={ref} aria-labelledby="judul-masuk" onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      className="m-auto w-[calc(100vw-24px)] max-w-[980px] overflow-hidden rounded-lg bg-white p-0 text-tinta shadow-2xl backdrop:bg-black/50">
      <div className="relative grid lg:grid-cols-2">
        <button type="button" className="absolute top-3 right-3 z-10 rounded p-2 text-black/60 hover:text-black" aria-label="Tutup" onClick={() => ref.current?.close()}>
          <Ikon nama="x-lg" />
        </button>
        <div className="min-h-[430px] p-6 lg:p-12">
          {akun ? (
            <>
              <h2 id="judul-masuk" className="mb-2 font-bold text-malam">Anda sudah masuk</h2>
              <p className="mb-6 text-base text-black/65">Masuk sebagai {akun.nama}, dengan akun replika.</p>
              <Link href="/dashboard" className={cx(tombol.merah, "w-full")} onClick={() => ref.current?.close()}>Buka dashboard</Link>
            </>
          ) : (
            <>
              <h2 id="judul-masuk" className="mb-2 font-bold text-malam">Masuk ke replika</h2>
              <p className="mb-6 text-base text-black/65">Pakai email dan password akun replika yang diberikan admin.</p>
              <form action={aksi}>
                <div className="mb-4">
                  <label className="mb-2 inline-block text-base font-semibold text-[#222]" htmlFor="masuk-email">Email</label>
                  <input className={isianMasuk} id="masuk-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required placeholder="nama@brightspace.test" defaultValue={keadaan.email ?? ""} />
                </div>
                <div className="mb-4">
                  <label className="mb-2 inline-block text-base font-semibold text-[#222]" htmlFor="masuk-password">Password</label>
                  <input className={isianMasuk} id="masuk-password" name="password" type="password" autoComplete="current-password" required />
                </div>
                {keadaan.galat && <div className="mb-4 rounded-md border border-[#f1aeb5] bg-[#f8d7da] px-4 py-2 text-base text-[#58151c]" role="alert">{keadaan.galat}</div>}
                <button type="submit" className={cx(tombol.merah, "w-full")} disabled={menunggu}>{menunggu ? "Memeriksa…" : "Masuk"}</button>
              </form>
              <div className="mt-4 rounded-md border border-[#ffe69c] bg-[#fff3cd] px-4 py-2 text-sm text-[#664d03]">
                <b>Ini bukan login Brightspace.</b> Jangan ketik kata sandi akun Pertamina Anda di sini.
              </div>
            </>
          )}
        </div>
        <div className="flex min-h-[430px] flex-col justify-center bg-linear-to-br from-[#d6dce8] to-[#c8cfde] p-11">
          <h2 className="mb-4 font-bold text-malam">Belum punya akun?</h2>
          <p className="mb-4 text-base text-black/65">
            Akun replika dibuat admin: akun admin, akun tenant, dan akun pengelola SPBU. Tidak ada pendaftaran sendiri, dan password dibuat sistem.
            Password admin pertama ada di berkas <code>data/akun-awal.txt</code> pada komputer yang menjalankan replika.
          </p>
          <p className="text-base text-black/65">
            Semua SPBU dan lahan tetap bisa dilihat tanpa masuk. Registrasi tenant dan pesan ke SPBU hanya ada di situs resmi; di replika keduanya dimatikan.
          </p>
        </div>
      </div>
    </dialog>
  );
}
