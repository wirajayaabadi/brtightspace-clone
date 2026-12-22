import Link from "next/link";
import { Suspense } from "react";
import { keluar } from "@/app/aksi-akun";
import { akunSaatIni } from "@/lib/sesi";
import Ikon from "./Ikon";
import MenuTurun from "./MenuTurun";
import NavbarMenu, { kelasPilNav, kelasTautanNav } from "./NavbarMenu";

function TombolLogin() {
  return <li><button type="button" data-buka-login className={kelasPilNav}>Login</button></li>;
}

const butirMenu = "block w-full px-4 py-2 text-left text-sm whitespace-nowrap hover:bg-[#f8f9fa]";

/**
 * Bagian navbar yang bergantung pada sesi: "Login", atau sapaan "Selamat Datang, nama" dengan menu akun
 * seperti di situs asli (di sana isinya Profile, Lupa Password, Logout; di replika Dashboard dan Logout).
 * Di layar sempit butir menu ditampilkan langsung di panel, tanpa menu turun.
 */
async function SlotAkun() {
  const akun = await akunSaatIni();
  if (!akun) return <TombolLogin />;
  return (
    <>
      <li className="max-lg:hidden">
        <MenuTurun kelasPanel="right-0" kelasPemicu="flex items-center gap-2 py-1 pl-6 text-left text-sm leading-tight font-medium text-black/70"
          pemicu={<><Ikon nama="person-circle" className="text-[28px]" /><span>Selamat Datang,<br /><Ikon nama="award-fill" className="mr-1 text-tautan" />{akun.nama}</span></>}>
          <Link className={butirMenu} href="/dashboard"><Ikon nama="speedometer2" className="mr-2" />Dashboard</Link>
          <form action={keluar}><button type="submit" className={butirMenu}><Ikon nama="box-arrow-right" className="mr-2" />Logout</button></form>
        </MenuTurun>
      </li>
      <li className="px-6 pt-3 text-center text-sm text-abu lg:hidden">Selamat Datang, {akun.nama}</li>
      <li className="lg:hidden"><Link className={kelasTautanNav} href="/dashboard">Dashboard</Link></li>
      <li className="lg:hidden"><form action={keluar}><button type="submit" className={kelasTautanNav}>Logout</button></form></li>
    </>
  );
}

export default function Navbar() {
  return <NavbarMenu slotAkun={<Suspense fallback={<TombolLogin />}><SlotAkun /></Suspense>} />;
}
