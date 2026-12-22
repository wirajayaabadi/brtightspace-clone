/** Locale-aware presentation of numbers, money and dates. Pure module, safe in the browser. */
import type { Locale } from "./translate.ts";

const NUMBER_LOCALE: Record<Locale, string> = { id: "id-ID", en: "en-US" };
const DATE_LOCALE: Record<Locale, string> = { id: "id-ID", en: "en-GB" };
/** All dates are shown in Western Indonesia Time, so server and browser render the same text. */
const TIME_ZONE = "Asia/Jakarta";

/** Empty stays empty: a missing value is "not provided", never zero (business rule 13). */
const missing = (v: unknown): v is null | undefined => v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v));

export function formatNumber(value: number | null | undefined, locale: Locale, maximumFractionDigits = 2): string {
  return missing(value) ? "" : new Intl.NumberFormat(NUMBER_LOCALE[locale], { maximumFractionDigits }).format(value);
}

/** Whole rupiah. "Rp 60.000.000" in Indonesian, "IDR 60,000,000" in English. */
export function formatCurrency(value: number | null | undefined, locale: Locale): string {
  if (missing(value)) return "";
  const digits = new Intl.NumberFormat(NUMBER_LOCALE[locale], { maximumFractionDigits: 0 }).format(Math.round(value));
  return locale === "id" ? `Rp ${digits}` : `IDR ${digits}`;
}

export function formatDate(value: Date | string | null | undefined, locale: Locale): string {
  if (!value) return "";
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], { day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE }).format(new Date(value));
}

export function formatDateTime(value: Date | string | null | undefined, locale: Locale): string {
  if (!value) return "";
  const text = new Intl.DateTimeFormat(DATE_LOCALE[locale], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TIME_ZONE }).format(new Date(value));
  return `${text.replace(/\./g, ":")} WIB`;
}
