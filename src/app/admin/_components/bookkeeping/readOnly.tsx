"use client";

/**
 * «Бухгалтерия» for the accountant is view-only: the server refuses every write
 * (middleware 403), and screens hide write buttons or show them disabled with
 * «Только просмотр». The layout provides the flag; components read it here.
 */
import { createContext, useContext } from "react";
import type { Locale } from "@/lib/i18n/types";

export const BookkeepingReadOnlyContext = createContext(false);

/** True for the accountant (read-only role) anywhere under «Бухгалтерия». */
export function useBookkeepingReadOnly(): boolean {
  return useContext(BookkeepingReadOnlyContext);
}

const TITLE: Record<Locale, string> = { ru: "Только просмотр", ro: "Doar vizualizare", en: "View only" };

/** Tooltip of a disabled write button for the accountant. */
export function readOnlyTitle(locale: Locale): string {
  return TITLE[locale] ?? TITLE.ru;
}
