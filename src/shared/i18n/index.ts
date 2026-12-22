/**
 * Internationalisation core: two languages, one dictionary each, and locale-aware formatting.
 * Pure module: usable on the server, in the browser and in tests.
 *
 * Changing the language changes labels and number, date and currency presentation only.
 * It never changes a value, a role or an object reference (BR-002).
 */
import { en } from "./en.ts";
import { id, type MessageKey } from "./id.ts";

export { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale, LOCALES } from "./translate.ts";
import { DEFAULT_LOCALE, type Locale } from "./translate.ts";
export type { MessageKey };

export const dictionaries: Record<Locale, Record<MessageKey, string>> = { id, en };

export { formatCurrency, formatDate, formatDateTime, formatNumber } from "./format.ts";
export { createTranslator, type Params, type Translate } from "./translate.ts";
import { createTranslator, type Translate } from "./translate.ts";

/** Translator for a language, falling back to Indonesian for a missing key. */
export const translator = (locale: Locale): Translate => createTranslator(locale, dictionaries[locale], dictionaries[DEFAULT_LOCALE]);
