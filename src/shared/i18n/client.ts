/**
 * The part of a dictionary that client components read.
 *
 * Server components translate on the server and send text. Only the components that call `useT()`
 * need messages in the browser, and they use the families listed here. Sending the whole dictionary
 * with every page was measured in M6.5 at 273 kB per page (77 to 93 percent of a workspace page);
 * see docs/brightmatch/PERFORMANCE_REPORT.md.
 *
 * A client component that starts using a key of another family must add the family here. The unit
 * test "client components only use message families that are sent to the browser" fails until it does.
 */
import { dictionaries } from "./index.ts";
import type { Locale } from "./translate.ts";

export const CLIENT_FAMILIES = [
  "account", "accounts", "activate", "business_type", "common", "dealer_model", "field", "finance", "geo", "inbox", "language", "login", "mailbox",
  "nav", "onboarding", "profile", "recovery", "register", "reset", "reviews", "role", "scale", "security", "stations", "transfer", "verification", "workspace",
] as const;

const families = new Set<string>(CLIENT_FAMILIES);
const cache = new Map<Locale, Record<string, string>>();

/** The messages of `locale` that client components may ask for. Built once per language. */
export function clientMessages(locale: Locale): Record<string, string> {
  let found = cache.get(locale);
  if (!found) {
    found = Object.fromEntries(Object.entries(dictionaries[locale]).filter(([key]) => families.has(key.slice(0, key.indexOf(".")))));
    cache.set(locale, found);
  }
  return found;
}
