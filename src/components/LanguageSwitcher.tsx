"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { changeLocale } from "@/app/actions/auth";
import { cx } from "@/lib/gaya";
import { LOCALES } from "@/shared/i18n/translate";
import { useT } from "./I18nProvider";

/** Language switcher: Indonesian or English. Posts to the server and comes back to the same address. */
export default function LanguageSwitcher({ className }: { className?: string }) {
  const t = useT();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <form action={changeLocale} className={cx("inline-flex items-center overflow-hidden rounded-full border border-garis bg-white text-xs font-semibold", className)} role="group" aria-label={t("language.label")}>
      <input type="hidden" name="path" value={search ? `${pathname}?${search}` : pathname} />
      {LOCALES.map((code) => (
        <button key={code} type="submit" name="locale" value={code} aria-pressed={t.locale === code} title={t.dynamic(`language.${code}`)}
          className={cx("px-2.5 py-1.5 uppercase", t.locale === code ? "bg-malam text-white" : "text-abu hover:bg-[#eef1f5]")}>
          {code}<span className="sr-only"> · {t.dynamic(`language.${code}`)}</span>
        </button>
      ))}
    </form>
  );
}
