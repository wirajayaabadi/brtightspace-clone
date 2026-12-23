import type { ReactNode } from "react";
import { getLocale } from "@/lib/i18n";
import { clientMessages } from "@/shared/i18n/client";
import I18nProvider from "./I18nProvider";

/**
 * Reads the language cookie and gives the subtree its dictionary. Reads cookies, so it must be
 * rendered inside <Suspense>; that is why it wraps page sections and not the whole document.
 */
export default async function WithI18n({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return <I18nProvider locale={locale} messages={clientMessages(locale)}>{children}</I18nProvider>;
}
