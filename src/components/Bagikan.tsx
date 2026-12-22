"use client";
import { cx, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";
import MenuTurun from "./MenuTurun";

const KANAL: { nama: string; ikon: string; buat: (url: string, judul: string) => string | null }[] = [
  { nama: "Whatsapp", ikon: "whatsapp", buat: (u, j) => `https://wa.me/?text=${encodeURIComponent(`${j} ${u}`)}` },
  { nama: "Telegram", ikon: "telegram", buat: (u, j) => `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent(j)}` },
  { nama: "Email", ikon: "mail", buat: (u, j) => `mailto:?subject=${encodeURIComponent(j)}&body=${encodeURIComponent(u)}` },
  { nama: "Facebook", ikon: "fb", buat: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}` },
  { nama: "Twitter X", ikon: "x", buat: (u, j) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}&text=${encodeURIComponent(j)}` },
  { nama: "Salin tautan", ikon: "link", buat: () => null },
];

/** Menu Share. `jalur` adalah alamat halaman yang dibagikan; kosong berarti halaman ini. */
export default function Bagikan({ judul, jalur, lebar = false, kelas }: { judul: string; jalur?: string; lebar?: boolean; kelas?: string }) {
  const pilih = (buat: (u: string, j: string) => string | null) => {
    const url = jalur ? new URL(jalur, window.location.origin).toString() : window.location.href;
    const tujuan = buat(url, judul);
    if (tujuan) window.open(tujuan, "_blank", "noopener");
    else void navigator.clipboard?.writeText(url);
  };
  return (
    <MenuTurun kelas={kelas} kelasPemicu={cx(tombol.polos, lebar ? "w-full" : "px-2 py-1 text-sm")} kelasPanel={lebar ? "w-full" : "right-0"}
      pemicu={<><Ikon nama="share" className="mr-1" /> Share</>}>
      <ul>
        {KANAL.map((k) => (
          <li key={k.nama}>
            <button type="button" className="flex w-full items-center px-[15px] py-[7px] text-left text-sm hover:bg-[#f8f9fa]" onClick={() => pilih(k.buat)}>
              <img src={`/assets/sosmed/${k.ikon}.webp`} alt="" width={20} className="mr-2" /> {k.nama}
            </button>
          </li>
        ))}
      </ul>
    </MenuTurun>
  );
}
