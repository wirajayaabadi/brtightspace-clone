import "server-only";
import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, type Locale, LOCALE_COOKIE, translator, type Translate } from "@/shared/i18n/index";

export { LOCALE_COOKIE };

/**
 * Language of the current request, from the language cookie. Reads cookies, so the calling
 * component must sit inside <Suspense> (Cache Components). The URL never carries the language,
 * so every existing address keeps working (DEC-335).
 */
export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function getT(): Promise<Translate> {
  return translator(await getLocale());
}

export async function setLocaleCookie(locale: Locale): Promise<void> {
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", sameSite: "lax", maxAge: 365 * 24 * 3600, secure: process.env.NODE_ENV === "production" });
}
