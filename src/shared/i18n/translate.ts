/** Translation function without the dictionaries, so client components do not bundle both languages. */
import type { MessageKey } from "./id.ts";

export const LOCALES = ["id", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "id";
export const LOCALE_COOKIE = "bs_locale";
export const isLocale = (v: unknown): v is Locale => v === "id" || v === "en";

export type Params = Record<string, string | number>;
export type Translate = ((key: MessageKey, params?: Params) => string) & {
  /** For keys built at run time (error codes, enum values). Falls back to `fallback`, then to the key. */
  dynamic: (key: string, params?: Params, fallback?: string) => string;
  locale: Locale;
};

const fill = (template: string, params?: Params): string =>
  params ? template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole)) : template;

export function createTranslator(locale: Locale, messages: Record<string, string>, fallbackMessages: Record<string, string> = {}): Translate {
  const lookup = (key: string): string | undefined => messages[key] ?? fallbackMessages[key];
  const t = ((key: MessageKey, params?: Params) => fill(lookup(key) ?? key, params)) as Translate;
  t.dynamic = (key, params, fallback) => fill(lookup(key) ?? fallback ?? key, params);
  t.locale = locale;
  return t;
}
