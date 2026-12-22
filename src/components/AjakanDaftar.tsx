import Link from "next/link";
import { cx, tombolHero } from "@/lib/gaya";

/** Ajakan di akhir halaman Tenant dan Tentang Kami. Tombolnya menuju wizard registrasi. */
export default function AjakanDaftar() {
  return (
    <div className="relative h-[350px] overflow-hidden rounded-md">
      <img src="/assets/registration.webp" alt="" loading="lazy" className="absolute top-1/2 left-1/2 min-h-full w-full -translate-1/2 object-cover" />
      <div className="absolute inset-0 z-[1] bg-black/50"></div>
      <div className="relative z-[2] flex h-full flex-col items-center justify-center px-5 py-2.5 text-center text-white">
        <h3 className="mb-2 font-bold">Siap Buka Usaha di SPBU Pertamina?</h3>
        <p className="mb-4">Bangun usahamu di lokasi dengan traffic tinggi. Yuk, gabung sekarang!</p>
        <Link href="/register" className={cx(tombolHero.dasar, tombolHero.garisPutih, "mt-4")}>Daftar Jadi Mitra</Link>
      </div>
    </div>
  );
}
