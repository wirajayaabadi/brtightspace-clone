"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import { useT } from "@/components/I18nProvider";
import Ikon from "@/components/Ikon";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { cx } from "@/lib/gaya";

export type ShellItem = { key: string; href: string; icon: string; section: string; label: string };
export type ShellUser = { name: string; email: string; roleLabel: string; organizationName: string | null; verification: "unverified" | "verified" | null };

const isActive = (pathname: string, href: string): boolean => (href === "/dashboard" ? pathname === "/dashboard" : pathname === href || pathname.startsWith(`${href}/`));

/**
 * Shared workspace frame: sidebar by role, top bar with breadcrumb, language, notifications and
 * the account menu. On narrow screens the sidebar becomes a drawer.
 */
export default function WorkspaceShell({ items, sections, user, unread, children }: { items: ShellItem[]; sections: Record<string, string>; user: ShellUser; unread: number; children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => { setOpen(false); setMenu(false); }, [pathname]);
  useEffect(() => {
    if (!open && !menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setMenu(false); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, menu]);

  const current = items.find((i) => i.href.startsWith("/dashboard") && isActive(pathname, i.href));
  const grouped = Object.keys(sections).map((section) => ({ section, entries: items.filter((i) => i.section === section) })).filter((g) => g.entries.length);

  return (
    <div className="min-h-screen bg-[#f3f5f9] text-tinta lg:pl-[264px]">
      {open && <button type="button" className="fixed inset-0 z-40 bg-black/45 lg:hidden" aria-label={t("nav.close")} onClick={() => setOpen(false)} />}
      <aside id="workspace-sidebar" className={cx("fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col bg-dongker text-white transition-transform duration-200 motion-reduce:transition-none lg:translate-x-0", open ? "translate-x-0" : "-translate-x-full")}>
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-5">
          <Link href="/" title={t("workspace.to_marketplace")}><img src="/assets/BrightSpaceWhite.webp" alt="Brightspace" className="h-8 w-auto" /></Link>
          <button type="button" className="rounded p-2 text-white/80 hover:bg-white/10 lg:hidden" aria-label={t("nav.close")} onClick={() => setOpen(false)}><Ikon nama="x-lg" /></button>
        </div>
        <nav aria-label={t("workspace.menu")} className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {grouped.map((g) => (
            <div key={g.section} className="mb-5">
              <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.08em] text-white/50 uppercase">{sections[g.section]}</p>
              <ul className="space-y-0.5">
                {g.entries.map((item) => {
                  const active = item.href.startsWith("/dashboard") && isActive(pathname, item.href);
                  return (
                    <li key={item.key}>
                      <Link href={item.href} aria-current={active ? "page" : undefined}
                        className={cx("flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium", active ? "bg-white/12 text-white shadow-[inset_3px_0_0_var(--color-merah)]" : "text-white/75 hover:bg-white/8 hover:text-white")}>
                        <Ikon nama={item.icon} className="text-base" />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.key === "notifications" && unread > 0 && <span className="rounded-full bg-merah px-1.5 text-[11px] leading-5 font-bold text-white" aria-label={t("workspace.unread", { count: unread })}>{unread > 99 ? "99+" : unread}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="shrink-0 border-t border-white/10 px-5 py-3 text-xs text-white/60">
          <p className="truncate font-semibold text-white/85">{user.organizationName ?? user.roleLabel}</p>
          {user.verification && <p className="mt-0.5"><Ikon nama={user.verification === "verified" ? "patch-check-fill" : "hourglass-split"} className="mr-1" />{t.dynamic(`verification.${user.verification}`)}</p>}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-garis/70 bg-white/95 px-4 backdrop-blur sm:px-6">
        <button type="button" className="rounded-md p-2 text-malam hover:bg-black/5 lg:hidden" aria-label={t("nav.open")} aria-controls="workspace-sidebar" aria-expanded={open} onClick={() => setOpen(true)}><Ikon nama="list" className="text-xl" /></button>
        <nav aria-label={t("workspace.breadcrumb")} className="min-w-0 flex-1">
          <ol className="flex items-center gap-2 truncate text-sm text-abu">
            <li>{current && current.href !== "/dashboard" ? <Link href="/dashboard" className="hover:text-malam hover:underline">{t("workspace.home")}</Link> : <span aria-current="page" className="font-semibold text-malam">{t("workspace.home")}</span>}</li>
            {current && current.href !== "/dashboard" && <><li aria-hidden="true"><Ikon nama="chevron-right" className="text-xs" /></li><li aria-current="page" className="truncate font-semibold text-malam">{current.label}</li></>}
          </ol>
        </nav>
        <Link href="/explore" className="hidden items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-malam hover:bg-black/5 md:inline-flex"><Ikon nama="shop-window" />{t("workspace.marketplace")}</Link>
        <LanguageSwitcher className="hidden sm:inline-flex" />
        <Link href="/dashboard/notifications" className="relative rounded-md p-2 text-malam hover:bg-black/5" aria-label={unread > 0 ? t("workspace.unread", { count: unread }) : t("workspace.nav.notifications")}>
          <Ikon nama="bell" className="text-lg" />
          {unread > 0 && <span className="absolute top-1 right-1 size-2.5 rounded-full bg-merah ring-2 ring-white" />}
        </Link>
        <div className="relative">
          <button type="button" className="flex items-center gap-2 rounded-full py-1 pr-2 pl-1 hover:bg-black/5" aria-haspopup="true" aria-expanded={menu} aria-label={t("workspace.account_menu")} onClick={() => setMenu((v) => !v)}>
            <span className="grid size-8 place-items-center rounded-full bg-biru text-sm font-bold text-white" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
            <span className="hidden max-w-[160px] text-left leading-tight md:block"><span className="block truncate text-sm font-semibold text-malam">{user.name}</span><span className="block truncate text-xs text-abu">{user.roleLabel}</span></span>
            <Ikon nama="chevron-down" className="text-xs text-abu" />
          </button>
          {menu && (
            <div className="absolute right-0 mt-2 w-64 rounded-lg border border-garis/70 bg-white p-2 shadow-lg" data-account-menu>
              <div className="border-b border-garis/70 px-3 py-2">
                <p className="truncate text-sm font-semibold text-malam">{user.name}</p>
                <p className="truncate text-xs text-abu">{user.email}</p>
                <p className="mt-1 text-xs font-semibold text-biru">{user.roleLabel}</p>
              </div>
              <Link href="/dashboard/account" className="mt-1 flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-black/5"><Ikon nama="person-gear" />{t("workspace.nav.account")}</Link>
              <Link href="/dashboard/security" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-black/5"><Ikon nama="shield-lock" />{t("workspace.nav.security")}</Link>
              <div className="px-3 py-2 sm:hidden"><LanguageSwitcher /></div>
              <form action={signOut}><button type="submit" className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-bahaya hover:bg-[#fdecee]"><Ikon nama="box-arrow-right" />{t("nav.logout")}</button></form>
            </div>
          )}
        </div>
      </header>

      <main id="isi" className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 lg:py-8">{children}</main>
    </div>
  );
}
