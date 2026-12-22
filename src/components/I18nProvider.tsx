"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createTranslator, type Locale, type Translate } from "@/shared/i18n/translate";

const Context = createContext<{ locale: Locale; messages: Record<string, string> } | null>(null);

/** Gives client components the dictionary of the active language. Rendered by a server component that read the language cookie. */
export default function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Record<string, string>; children: ReactNode }) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <Context value={value}>{children}</Context>;
}

export function useT(): Translate {
  const value = useContext(Context);
  if (!value) throw new Error("useT must be used inside I18nProvider");
  return useMemo(() => createTranslator(value.locale, value.messages), [value]);
}
