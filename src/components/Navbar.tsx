import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { getActor } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import { clientMessages } from "@/shared/i18n/client";
import { translator, type Translate } from "@/shared/i18n/index";
import I18nProvider from "./I18nProvider";
import Ikon from "./Ikon";
import LanguageSwitcher from "./LanguageSwitcher";
import MenuTurun from "./MenuTurun";
import NavbarMenu, { kelasPilNav, kelasTautanNav } from "./NavbarMenu";

const menuLabels = (t: Translate) => ({
  menu: [
    { href: "/", nama: t("nav.home") },
    { href: "/explore", nama: t("nav.explore") },
    { href: "/mitra", nama: t("nav.tenants") },
    { href: "/about", nama: t("nav.about") },
  ],
  aria: t("nav.main"), buka: t("nav.open"), tutup: t("nav.close"),
});

const butirMenu = "block w-full px-4 py-2 text-left text-sm whitespace-nowrap hover:bg-[#f8f9fa]";

/**
 * Navbar dalam bahasa pengunjung. Membaca kuki bahasa dan sesi, jadi dirender di dalam Suspense;
 * penggantinya adalah navbar berbahasa Indonesia tanpa sesi, yang ikut ke cangkang statis halaman.
 */
async function NavbarSesi() {
  const locale = await getLocale();
  const t = translator(locale);
  const actor = await getActor();
  const slot = actor ? (
    <>
      <li className="max-lg:hidden">
        <MenuTurun kelasPanel="right-0" kelasPemicu="flex items-center gap-2 py-1 pl-6 text-left text-sm leading-tight font-medium text-black/70"
          pemicu={<><Ikon nama="person-circle" className="text-[28px]" /><span>{t("nav.welcome")}<br /><Ikon nama="award-fill" className="mr-1 text-tautan" />{actor.name}</span></>}>
          <Link className={butirMenu} href="/dashboard"><Ikon nama="speedometer2" className="mr-2" />{t("nav.dashboard")}</Link>
          <form action={signOut}><button type="submit" className={butirMenu}><Ikon nama="box-arrow-right" className="mr-2" />{t("nav.logout")}</button></form>
        </MenuTurun>
      </li>
      <li className="px-6 pt-3 text-center text-sm text-abu lg:hidden">{t("nav.welcome")} {actor.name}</li>
      <li className="lg:hidden"><Link className={kelasTautanNav} href="/dashboard">{t("nav.dashboard")}</Link></li>
      <li className="lg:hidden"><form action={signOut}><button type="submit" className={kelasTautanNav}>{t("nav.logout")}</button></form></li>
    </>
  ) : (
    <li><button type="button" data-buka-login className={kelasPilNav}>{t("nav.login")}</button></li>
  );
  return (
    <I18nProvider locale={locale} messages={clientMessages(locale)}>
      <NavbarMenu label={menuLabels(t)} slotAkun={<>{slot}<li className="max-lg:py-3 lg:pl-4"><Suspense fallback={null}><LanguageSwitcher /></Suspense></li></>} />
    </I18nProvider>
  );
}

export default function Navbar() {
  const bawaan = translator("id");
  return (
    <Suspense fallback={<NavbarMenu label={menuLabels(bawaan)} slotAkun={<li><button type="button" data-buka-login className={kelasPilNav}>{bawaan("nav.login")}</button></li>} />}>
      <NavbarSesi />
    </Suspense>
  );
}
