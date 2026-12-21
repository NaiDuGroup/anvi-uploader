/**
 * Printing a postcard «Пакет файлов»: which file goes into which slot of every
 * page, so that after the duplex flip each back lies behind ITS OWN front.
 *
 * Sheet space here is the paper upright (portrait, cm, top-left origin), as
 * the grid of the line. How a two-sided sheet is printed today
 * (`businessCardSheetPng.ts`, `sheetPageTurn.ts`), one design on it:
 *  1. the back is drawn on the SAME grid as the front, then the whole raster
 *     is turned 180° (`layoutBackRotateDeg`);
 *  2. both pages are laid landscape by the same quarter turn;
 *  3. the Ricoh flips the paper on its LONG edge ({@link POSTCARD_DUPLEX_FLIP}).
 * With one design any flip registers: the centred grid maps onto itself. With
 * different backs the order of the slots matters, and it follows from 1 + 3:
 * a point (x, y) of the back page lies behind (W − x, y) of the front.
 * {@link backSlotsBehindFronts} finds the slot by that geometry; the raster
 * itself (turn, page, cards) stays exactly the one-design one.
 *
 * Pure (server print, board preview, tests).
 */

import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { CYRILLIC_TO_LATIN } from "@/lib/stock/unified/variantGrid";
import type { PostcardPackData, PostcardPackSheet } from "./postcardPack";

/** Paper edge the duplexer turns the sheet over on. */
export type DuplexFlip = "long" | "short";

/**
 * The flip the flyer / postcard PDFs are made for («the 180° turn for the
 * long-edge flip the workshop uses», `sheetPageTurn.ts`). If a test print of a
 * pack shows backs on the wrong cards, this is the one thing to change.
 */
export const POSTCARD_DUPLEX_FLIP: DuplexFlip = "long";

const SAME_SLOT_CM = 0.005;

/**
 * For every front slot, the slot of the back grid (as drawn, BEFORE the raster
 * is turned by `backRotateDeg`) that ends up behind it. Throws for a grid that
 * does not map onto itself (none of ours: every grid is centred).
 */
export function backSlotsBehindFronts(
  layout: Pick<BusinessCardSheetLayout, "sheetWidthCm" | "sheetHeightCm" | "placements">,
  backRotateDeg: 0 | 180,
  flip: DuplexFlip = POSTCARD_DUPLEX_FLIP,
): number[] {
  const { sheetWidthCm: W, sheetHeightCm: H, placements } = layout;
  const centres = placements.map((p) => ({ x: p.xCm + p.widthCm / 2, y: p.yCm + p.heightCm / 2 }));
  return centres.map((front) => {
    // The spot of the finished back page behind this front …
    const page = flip === "long" ? { x: W - front.x, y: front.y } : { x: front.x, y: H - front.y };
    // … and where that spot was before the raster was turned.
    const drawn = backRotateDeg === 180 ? { x: W - page.x, y: H - page.y } : page;
    const slot = centres.findIndex((c) => Math.abs(c.x - drawn.x) < SAME_SLOT_CM && Math.abs(c.y - drawn.y) < SAME_SLOT_CM);
    if (slot === -1) throw new Error("postcard_pack_grid_not_symmetric");
    return slot;
  });
}

export interface PostcardPackSheetFiles {
  /** File URL per front slot (reading order); null = empty. */
  front: Array<string | null>;
  /** File URL per slot of the back grid as drawn (before the half turn); null = blank. Absent on a one-sided pack. */
  back: Array<string | null> | null;
}

/**
 * Files of both sides of one sheet of the plan. When every card of the sheet
 * has the SAME back (a deck, the usual pack), that back is also printed in the
 * slots the other duplex flip would need: on a partly filled sheet the backs
 * then land behind the cards whichever edge the paper is turned over. The
 * extra ones fall on paper that is cut away.
 */
export function postcardPackSheetFiles(
  sheet: Pick<PostcardPackSheet, "cells">,
  pack: Pick<PostcardPackData, "cards">,
  /** {@link backSlotsBehindFronts}; null = one-sided. */
  behind: readonly number[] | null,
  /** The same for the other flip; omitted = only `behind`. */
  behindOtherFlip: readonly number[] | null = null,
): PostcardPackSheetFiles {
  const front = sheet.cells.map((c) => (c == null ? null : pack.cards[c]!.front));
  if (!behind) return { front, back: null };
  const back: Array<string | null> = sheet.cells.map(() => null);
  sheet.cells.forEach((c, slot) => {
    if (c != null) back[behind[slot]!] = pack.cards[c]!.back;
  });
  const backs = new Set(sheet.cells.flatMap((c) => (c == null ? [] : [pack.cards[c]!.back])));
  if (behindOtherFlip && backs.size === 1) {
    const shared = [...backs][0]!;
    sheet.cells.forEach((c, slot) => {
      if (c != null) back[behindOtherFlip[slot]!] = shared;
    });
  }
  return { front, back };
}

const SLUG_SET_MAX = 24;

/** Set name for the slug: Latin letters only (the PDF font has no others), short. */
export function asciiSetName(group: string): string {
  const latin = [...group.normalize("NFC").toLowerCase()].some((ch) => ch in CYRILLIC_TO_LATIN)
    ? [...group.normalize("NFC")]
        .map((ch) => {
          const t = CYRILLIC_TO_LATIN[ch.toLowerCase()];
          return t == null ? ch : ch === ch.toLowerCase() ? t : t.charAt(0).toUpperCase() + t.slice(1);
        })
        .join("")
    : group;
  const ascii = latin
    .normalize("NFD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return ascii.length > SLUG_SET_MAX ? `${ascii.slice(0, SLUG_SET_MAX - 2).trimEnd()}..` : ascii;
}

/** «#11956.1  001  5.5x8cm x128  sheet 3/16» («mix» when the sheet holds several sets). */
export function postcardPackSlugText(input: {
  orderNumber: number;
  lineNumber: number;
  /** Set of the sheet; null = mixed, "" = the pack has no sets. */
  group: string | null;
  sizeSlug: string;
  quantity: number;
  /** 1-based printed sheet of the line. */
  sheet: number;
  sheets: number;
}): string {
  const set = input.group === null ? "mix" : asciiSetName(input.group);
  return [`#${input.orderNumber}.${input.lineNumber}`, set, `${input.sizeSlug} x${input.quantity}`, `sheet ${input.sheet}/${input.sheets}`]
    .filter(Boolean)
    .join("  ");
}
