import { printCleanEn } from "./en";
import { printCleanRo } from "./ro";
import { printCleanRu } from "./ru";
import type { PrintCleanDictionary } from "./types";

export type { PrintCleanDictionary } from "./types";

/** Texts of the file cleanup in the UI language (Romanian by default). */
export function printCleanDict(locale: string): PrintCleanDictionary {
  return locale === "ru" ? printCleanRu : locale === "en" ? printCleanEn : printCleanRo;
}
