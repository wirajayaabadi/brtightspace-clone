"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { signIn } from "@/app/actions/auth";
import { EMPTY_FORM } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";
import { useT } from "./I18nProvider";
import Ikon from "./Ikon";

const isianMasuk = "block w-full border-0 bg-[#e4e9f4] px-3 py-1.5 text-base focus:outline-2 focus:outline-biru";

/**
 * Formulir masuk. Bentuk dua kolomnya mengikuti modal login Brightspace: email dan password.
 * Akunnya akun replika, bukan akun Pertamina.
 *
 * Dibuka oleh elemen mana pun yang punya atribut `data-buka-login`, atau oleh alamat `?masuk=1`.
 * Setelah masuk, pengunjung kembali ke halaman tempat ia membuka formulir (BR-001).
 */
export default function ModalLogin({ akun }: { akun: { nama: string } | null }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const [keadaan, aksi, menunggu] = useActionState(signIn, EMPTY_FORM);
  const jalur = usePathname();
  const cari = useSearchParams();
  const bukaLangsung = cari.get("masuk") === "1" && !akun;
  const kembali = cari.get("kembali") ?? (cari.size ? `${jalur}?${cari}` : jalur);
  const tutup = () => ref.current?.close();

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
        <button type="button" className="absolute top-3 right-3 z-10 rounded p-2 text-black/60 hover:text-black" aria-label={t("common.close")} onClick={tutup}>
          <Ikon nama="x-lg" />
        </button>
        <div className="min-h-[430px] p-6 lg:p-12">
          {akun ? (
            <>
              <h2 id="judul-masuk" className="mb-2 font-bold text-malam">{t("login.already_title")}</h2>
              <p className="mb-6 text-base text-black/65">{t("login.already_text", { name: akun.nama })}</p>
              <Link href="/dashboard" className={cx(tombol.merah, "w-full")} onClick={tutup}>{t("login.open_dashboard")}</Link>
            </>
          ) : (
            <>
              <h2 id="judul-masuk" className="mb-2 font-bold text-malam">{t("login.title")}</h2>
              <p className="mb-6 text-base text-black/65">{t("login.intro")}</p>
              <form action={aksi}>
                <input type="hidden" name="kembali" value={kembali} />
                <div className="mb-4">
                  <label className="mb-2 inline-block text-base font-semibold text-[#222]" htmlFor="masuk-email">{t("field.email")}</label>
                  <input className={isianMasuk} id="masuk-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required placeholder="nama@brightspace.test" defaultValue={keadaan.values.email ?? ""} />
                </div>
                <div className="mb-4">
                  <label className="mb-2 inline-block text-base font-semibold text-[#222]" htmlFor="masuk-password">{t("field.password")}</label>
                  <input className={isianMasuk} id="masuk-password" name="password" type="password" autoComplete="current-password" required />
                </div>
                {keadaan.message && <div className="mb-4 rounded-md border border-[#f1aeb5] bg-[#f8d7da] px-4 py-2 text-base text-[#58151c]" role="alert">{keadaan.message}</div>}
                <button type="submit" className={cx(tombol.merah, "w-full")} disabled={menunggu}>{menunggu ? t("login.checking") : t("login.submit")}</button>
              </form>
              <p className="mt-3 text-sm"><Link href="/auth/recovery" className="text-tautan hover:underline" onClick={tutup}>{t("login.forgot")}</Link></p>
              <div className="mt-4 rounded-md border border-[#ffe69c] bg-[#fff3cd] px-4 py-2 text-sm text-[#664d03]">
                <b>{t("login.warning_title")}</b> {t("login.warning_text")}
              </div>
            </>
          )}
        </div>
        <div className="flex min-h-[430px] flex-col justify-center bg-linear-to-br from-[#d6dce8] to-[#c8cfde] p-11">
          <h2 className="mb-4 font-bold text-malam">{t("login.no_account_title")}</h2>
          <p className="mb-4 text-base text-black/65">{t("login.no_account_text")}</p>
          <p className="mb-6 text-base text-black/65">{t("login.internal_text")}</p>
          <div><Link href="/register" className={tombol.gelap} onClick={tutup}>{t("login.register")}</Link></div>
        </div>
      </div>
    </dialog>
  );
}
