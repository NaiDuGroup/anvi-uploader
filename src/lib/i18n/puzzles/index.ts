import { puzzlesEn } from "./en";
import { puzzlesRo } from "./ro";
import { puzzlesRu } from "./ru";
import type { PuzzlesDictionary } from "./types";
import { xmasBallsEn } from "../xmasBalls/en";
import { xmasBallsRo } from "../xmasBalls/ro";
import { xmasBallsRu } from "../xmasBalls/ru";
import { mousePadsEn } from "../mousePads/en";
import { mousePadsRo } from "../mousePads/ro";
import { mousePadsRu } from "../mousePads/ru";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";

export type { PuzzlesDictionary } from "./types";

/** Puzzle texts in the UI language (Romanian by default). */
export function puzzlesDict(locale: string): PuzzlesDictionary {
  return locale === "ru" ? puzzlesRu : locale === "en" ? puzzlesEn : puzzlesRo;
}

/** Texts of an exact-size flat-sheet product (puzzles, Christmas balls, mouse pads) in the UI language. */
export function exactSheetDict(kind: ExactFlatSheetKind, locale: string): PuzzlesDictionary {
  if (kind === "puzzle") return puzzlesDict(locale);
  if (kind === "mouse_pad") return locale === "ru" ? mousePadsRu : locale === "en" ? mousePadsEn : mousePadsRo;
  return locale === "ru" ? xmasBallsRu : locale === "en" ? xmasBallsEn : xmasBallsRo;
}
