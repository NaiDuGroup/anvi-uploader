import { puzzlesEn } from "./en";
import { puzzlesRo } from "./ro";
import { puzzlesRu } from "./ru";
import type { PuzzlesDictionary } from "./types";

export type { PuzzlesDictionary } from "./types";

/** Puzzle texts in the UI language (Romanian by default). */
export function puzzlesDict(locale: string): PuzzlesDictionary {
  return locale === "ru" ? puzzlesRu : locale === "en" ? puzzlesEn : puzzlesRo;
}
