/**
 * Varian tampilan yang dipakai berulang, sebagai deretan kelas Tailwind.
 * Kelas dasar (`tombol`, `isian`, `wadah`) didefinisikan di src/app/globals.css.
 */

/** Menggabungkan kelas dan membuang yang kosong. */
export const cx = (...kelas: (string | false | null | undefined)[]): string => kelas.filter(Boolean).join(" ");

export const tombol = {
  /** Biru Brightspace: tombol "Detail" di kartu. */
  biru: "tombol border-biru bg-biru text-white hover:border-biru-tua hover:bg-biru-tua",
  /** Tombol utama umum. */
  utama: "tombol border-tautan bg-tautan text-white hover:border-tautan-tua hover:bg-tautan-tua",
  /** Tombol cari. */
  gelap: "tombol border-tinta bg-tinta text-white hover:border-[#1c1f23] hover:bg-[#424649]",
  /** Merah: masuk, kontak. */
  merah: "tombol border-bahaya bg-bahaya text-white hover:border-bahaya-tua hover:bg-bahaya-tua",
  /** Garis abu: reset, tindakan sekunder. */
  garis: "tombol border-abu text-abu hover:bg-abu hover:text-white",
  /** Tanpa latar: pemicu menu dan lipatan. */
  polos: "tombol text-tinta hover:bg-black/5",
} as const;

/** Tombol lonjong di hero. */
export const tombolHero = {
  dasar: "inline-flex items-center justify-center gap-2.5 rounded-[60px] border px-8 py-4 text-sm leading-none font-medium transition hover:-translate-y-0.5",
  merah: "border-merah bg-merah text-white hover:border-merah-tua hover:bg-merah-tua hover:shadow-[0_8px_25px_rgb(237_28_35/0.3)]",
  arang: "border-arang bg-arang text-white hover:border-[#555] hover:bg-[#555] hover:shadow-[0_8px_25px_rgb(0_0_0/0.15)]",
  garisPutih: "border-white text-white hover:bg-white hover:text-tinta hover:shadow-[0_8px_25px_rgb(0_0_0/0.15)]",
} as const;

export const kartu = "rounded-md bg-white";
/** Lencana status lonjong. Ukuran huruf diberikan pemakai (text-xs di kartu, lebih besar di halaman detail). */
export const lencana = "inline-block rounded-[25px] px-[15px] py-[0.35em] leading-none font-bold whitespace-nowrap text-white";
export const label = "mb-2 inline-block text-sm text-black/70";
