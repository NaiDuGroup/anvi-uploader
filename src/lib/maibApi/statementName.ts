/**
 * Name of a bank statement imported through the maib API, in the interface language.
 * The name is stored in Russian (`apiStatementFileName`: «maib API · карта 2258… · 17.12–24.12.2026»,
 * «maib API · история · …»); an uploaded file keeps its own name. Pure.
 */
import type { Locale } from "@/lib/i18n/types";

const WORDS: Record<Exclude<Locale, "ru">, { card: string; history: string }> = {
  ro: { card: "card", history: "istoric" },
  en: { card: "card", history: "history" },
};

export function statementNameText(name: string | null | undefined, locale: Locale): string {
  const s = name ?? "";
  if (locale === "ru" || !s.startsWith("maib API")) return s;
  const w = WORDS[locale] ?? WORDS.ro;
  return s.replace(/ · карта /g, ` · ${w.card} `).replace(/ · история(?= · |$)/g, ` · ${w.history}`);
}
