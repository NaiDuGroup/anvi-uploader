import { MUG_DEFAULT_PRINT, NOTEBOOK_DEFAULT_PRINT, PEN_DEFAULT_PRINT, cmToPx, type PrintSizeCm } from "@/lib/printDimensions";
import { SHOP_BC_BLEED_MM, SHOP_BC_DPI, SHOP_BC_FILE_MM, SHOP_BC_SAFE_MM } from "@/lib/storefront/businessCards";
import { PS_BLEED_MM, PS_DPI, PS_SAFE_MM } from "@/lib/storefront/printShop/config";
import { PILLOW_MAX_ARTWORK_CM } from "@/lib/pillow/pillowArtwork";
import { THERMOS_BAND_ID, THERMOS_TALL_ID } from "@/lib/thermos/thermosPrint";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { isFlatFileKind, type StudioDoc, type StudioKind, type StudioSurface } from "./document";
import { printsWhiteInk } from "./whiteInk";

/**
 * Printable surfaces of the Studio products, from the catalog print area
 * (`printWidthCm` × `printHeightCm` @ `printDpi`, the same numbers the old
 * editors use). The export covers exactly that area at that dpi, so the print
 * PNG has the same pixel size as the old editor's.
 *
 * Bleed is the outer band of the print area that may be lost on the product
 * (sublimation wrap edges, cover fold); the safe zone keeps text and faces
 * away from it. On the mug both ends of the wrap meet behind the handle: the
 * seam is there and the strips next to it sit beside the handle.
 *
 * Thermos (`thermos`): one area on the front, 2.5 cm wide and 17 cm tall. The
 * catalog size 17 × 2.5 is the print file, its left edge at the lid. A design
 * lies along it (`band`, 170 × 25) or stands upright on it (`tall`, 25 × 170,
 * `turned` into the file): `thermosPrint.ts`. The ink goes straight on the
 * body, nothing is trimmed — small margins only.
 *
 * Cushion (`pillow`): the square transfer in the middle of the cover,
 * 29 × 29 cm (the stock card's size) or 29 × 36 / 36 × 29 (`pillowSpecs`), «Față» always and «Spate» optional. The
 * workshop cuts the paper outside the design, so nothing of it is trimmed
 * (no bleed); the edge of the square bends away over the filling, letters and
 * faces stay 8 mm inside.
 *
 * Puzzle (`puzzle`): one surface, the exact print file of the stock card (the
 * blank plus its bleed on every side, 29,6 × 41,1 cm for the 29 × 40,5 puzzle),
 * lying (the default) or upright (`puzzleSpecs`). The band outside the blank is
 * printed and runs past the edge, so it is shaded as a business card's
 * (`bleedShade`); faces and letters stay `PUZZLE_SAFE_INSIDE_MM` inside the blank.
 *
 * Mouse pad (`mousepad`): the same as a puzzle — 24 × 20 cm for the 23,5 × 19,5 pad, 2,5 mm of bleed.
 *
 * Business cards (`card`): the canvas is the whole file the workshop imposes,
 * trim + bleed (94 × 54 mm at 300 dpi = 1110 × 638 px, the same file the
 * upload page asks for). `bleedMm` is the band outside the cut line (drawn
 * red), `safeMm` is measured from the file edge (bleed + 4 mm, drawn blue).
 * Two surfaces: «Față» always, «Verso» optional (`optional`: only in the
 * document once the customer adds it). A print area higher than wide gives
 * the vertical card (50 × 90) with the same rules.
 */

export const STUDIO_DEFAULT_PRINT: Record<StudioKind, PrintSizeCm> = {
  mug: MUG_DEFAULT_PRINT,
  notebook: NOTEBOOK_DEFAULT_PRINT,
  pen: PEN_DEFAULT_PRINT,
  card: { widthCm: SHOP_BC_FILE_MM.width / 10, heightCm: SHOP_BC_FILE_MM.height / 10, dpi: SHOP_BC_DPI },
  // Flyers: A5 by default (148 × 210 + 2 mm bleed); the format switch passes its own size (`flyerPrint`).
  flyer: { widthCm: (148 + 2 * PS_BLEED_MM) / 10, heightCm: (210 + 2 * PS_BLEED_MM) / 10, dpi: PS_DPI },
  // Apparel: an A4 DTF transfer; the real zones come from the picked price-list formats (`apparelSurfaceSpecs`).
  apparel: { widthCm: 21, heightCm: 30, dpi: 300 },
  // Thermos: the band round the body (the item card's print size wins).
  thermos: { widthCm: 17, heightCm: 2.5, dpi: 300 },
  // Cushion: 29 × 29 cm on every cover (the stock card's print size wins).
  pillow: { widthCm: 29, heightCm: 29, dpi: 300 },
  // Puzzle: the 29 × 40,5 cm puzzle with 3 mm bleed, lying (the stock card's print file wins).
  puzzle: { widthCm: 41.1, heightCm: 29.6, dpi: 300 },
  // Mouse pad: the 23,5 × 19,5 cm pad with 2,5 mm bleed (the stock card's print file wins).
  mousepad: { widthCm: 24, heightCm: 20, dpi: 300 },
};

/** Puzzle: bleed of the print file when the card does not say (mm, every side). */
export const PUZZLE_DEFAULT_BLEED_MM = 3;
/** Mouse pad: the same (mm, every side). */
export const MOUSE_PAD_DEFAULT_BLEED_MM = 2.5;
/** Puzzle: faces and letters stay this far inside the blank's edge (the outer pieces, the cut). */
export const PUZZLE_SAFE_INSIDE_MM = 5;

/** Business card: the vertical file (50 × 90 + bleed), for when the vertical layout is offered. */
export const CARD_PORTRAIT_PRINT: PrintSizeCm = { widthCm: SHOP_BC_FILE_MM.height / 10, heightCm: SHOP_BC_FILE_MM.width / 10, dpi: SHOP_BC_DPI };

/** Surface ids of a business card. */
export const CARD_FRONT_ID = "front";
export const CARD_BACK_ID = "back";

const SURFACE_ID: Record<StudioKind, string> = { mug: "wrap", notebook: "cover", pen: "barrel", card: CARD_FRONT_ID, flyer: CARD_FRONT_ID, apparel: CARD_FRONT_ID, thermos: THERMOS_BAND_ID, pillow: CARD_FRONT_ID, puzzle: CARD_FRONT_ID, mousepad: CARD_FRONT_ID };
const BLEED_MM: Record<StudioKind, number> = { mug: 1, notebook: 2, pen: 0.3, card: SHOP_BC_BLEED_MM, flyer: PS_BLEED_MM, apparel: 0, thermos: 0.3, pillow: 0, puzzle: PUZZLE_DEFAULT_BLEED_MM, mousepad: MOUSE_PAD_DEFAULT_BLEED_MM };
const SAFE_MM: Record<StudioKind, number> = { mug: 4, notebook: 5, pen: 1, card: SHOP_BC_BLEED_MM + SHOP_BC_SAFE_MM, flyer: PS_BLEED_MM + PS_SAFE_MM, apparel: 0, thermos: 1.5, pillow: 8, puzzle: PUZZLE_DEFAULT_BLEED_MM + PUZZLE_SAFE_INSIDE_MM, mousepad: MOUSE_PAD_DEFAULT_BLEED_MM + PUZZLE_SAFE_INSIDE_MM };

/** Trimmed sheet products (front + optional back, printed edge to edge and cut): business cards and flyers. */
export const SHEET_STUDIO_KINDS = ["card", "flyer"] as const satisfies readonly StudioKind[];
export type SheetStudioKind = (typeof SHEET_STUDIO_KINDS)[number];
export function isSheetKind(kind: StudioKind | string | null | undefined): kind is SheetStudioKind {
  return kind === "card" || kind === "flyer";
}
/** Width of the strip at each end of the mug wrap that sits beside the handle. */
export const MUG_HANDLE_ZONE_MM = 15;

/**
 * Notebook cover: the strip at its right edge that the elastic band covers,
 * plus 2 mm of air (mm from the right edge). The band lies as in the 3D
 * (`notebookGeometry.ts`): its middle max(8 mm, 7 % of the width) in from the
 * edge, 5.5 mm wide on small notebooks, 7 mm on others. ≈ 15 mm on A5: what
 * the staff files keep free (owner QA 2026-12-16: nothing under the band).
 */
export function notebookStrapZoneMm(widthMm: number): number {
  const band: number = widthMm < 110 ? 5.5 : 7;
  return Math.max(8, widthMm * 0.07) + band / 2 + 2;
}

export interface StudioZone {
  kind: "handle";
  x: number;
  w: number;
}

export interface StudioSurfaceSpec extends Omit<StudioSurface, "layers"> {
  /** Print resolution of the export (dpi), from the catalog. */
  dpi: number;
  /** Export size in pixels (same rounding as the old editors: `cmToPx`). */
  pxW: number;
  pxH: number;
  /** Mug: strips beside the handle. */
  zones: StudioZone[];
  /** Mug: x of the wrap seam(s), mm. */
  seams: number[];
  /** Not in a new document: added by the customer (business-card back). */
  optional?: boolean;
  /**
   * Printed edge to edge and trimmed (business cards): the band outside the
   * cut line is shaded in the editor, backgrounds must reach the file edge
   * and template sample texts are never printed.
   */
  trimmed?: boolean;
  /** White is not printed here (sublimation on a coloured mug): it comes out in this body colour (`mugInk.ts`). */
  whiteAs?: string;
  /** Printed over white ink from a transparent file: no soft shadows, they would print as a white halo (`whiteInk.ts`). */
  whiteInk?: boolean;
  /** The mug is coloured, white only where it is printed (`patchMug.ts`): previews show the print area white. */
  whitePatch?: boolean;
  /** A walk-in page: untouched samples are not printed, a small photo warns and does not block (`walkInPrint.ts`). */
  walkIn?: boolean;
  /** Thermos, upright design: the print file is this surface turned 90° counter-clockwise (its top at the file's left). */
  turned?: boolean;
  /**
   * Puzzle: the band outside the blank (`bleedMm`) is shaded in the editor as a business card's is —
   * it is printed and runs past the edge — but, unlike `trimmed`, samples print and the checks are the cushion's.
   */
  bleedShade?: boolean;
  /** Puzzle: pieces of this format (the drawn puzzle); absent = `PUZZLE_PIECES`. */
  pieces?: number;
  /** Puzzle: cut out in this shape (the heart) from the rectangle of the print file; absent = the rectangle. */
  shape?: PuzzleShape;
}

/** The thermos print area as an upright design stands on it: the band on its end. */
function tallSpec(band: StudioSurfaceSpec): StudioSurfaceSpec {
  return { ...band, id: THERMOS_TALL_ID, widthMm: band.heightMm, heightMm: band.widthMm, pxW: band.pxH, pxH: band.pxW, turned: true };
}

/** The other way round, from either. */
function bandSpec(spec: StudioSurfaceSpec): StudioSurfaceSpec {
  if (!spec.turned) return spec;
  const { turned: _turned, ...s } = spec;
  void _turned;
  return { ...s, id: THERMOS_BAND_ID, widthMm: spec.heightMm, heightMm: spec.widthMm, pxW: spec.pxH, pxH: spec.pxW };
}

/** The thermos surfaces for a design that lies along it or stands across; other products unchanged. */
export function thermosSpecs(specs: readonly StudioSurfaceSpec[], layout: "along" | "across"): StudioSurfaceSpec[] {
  return specs.map((s) => (s.id !== THERMOS_BAND_ID && s.id !== THERMOS_TALL_ID ? s : layout === "along" ? bandSpec(s) : s.turned ? s : tallSpec(s)));
}

/** Cushion: the square the stock card names, or the largest an A3 sheet takes, upright (29 × 36 cm) or lying (36 × 29). */
export const PILLOW_FORMATS = ["square", "tall", "wide"] as const;
export type PillowFormat = (typeof PILLOW_FORMATS)[number];

const PILLOW_LONG_RATIO: number = PILLOW_MAX_ARTWORK_CM.heightCm / PILLOW_MAX_ARTWORK_CM.widthCm;

/** The format a cushion design (or its print area) has; both sides share it. */
export function pillowFormatOf(surface: Pick<StudioSurface, "widthMm" | "heightMm"> | undefined): PillowFormat {
  if (surface == null) return "square";
  if (surface.heightMm > surface.widthMm * 1.05) return "tall";
  return surface.widthMm > surface.heightMm * 1.05 ? "wide" : "square";
}

/** The same print areas in another format: the short side stays the card's. */
export function pillowSpecs(specs: readonly StudioSurfaceSpec[], format: PillowFormat): StudioSurfaceSpec[] {
  return specs.map((s) => {
    if (pillowFormatOf(s) === format) return s;
    const short: number = Math.min(s.widthMm, s.heightMm);
    const long: number = Math.round(short * PILLOW_LONG_RATIO * 10) / 10;
    const [widthMm, heightMm] = format === "tall" ? [short, long] : format === "wide" ? [long, short] : [short, short];
    return { ...s, widthMm, heightMm, pxW: cmToPx(widthMm / 10, s.dpi), pxH: cmToPx(heightMm / 10, s.dpi) };
  });
}

/** Puzzle: lying (the default, as most photos are taken) or upright; the print file is the same, turned. */
export const PUZZLE_FORMATS = ["wide", "tall"] as const;
export type PuzzleFormat = (typeof PUZZLE_FORMATS)[number];

/** The way a puzzle design (or its print file) lies; a square one counts as lying. */
export function puzzleFormatOf(surface: Pick<StudioSurface, "widthMm" | "heightMm"> | undefined): PuzzleFormat {
  return surface != null && surface.heightMm > surface.widthMm ? "tall" : "wide";
}

/** Whether the puzzle may stand upright: a heart only lies (its tip down). */
export function puzzleCanTurn(spec: Pick<StudioSurfaceSpec, "shape"> | undefined): boolean {
  return spec?.shape == null;
}

/** The same print file lying or standing: only the sides change places. A heart stays as it is. */
export function puzzleSpecs(specs: readonly StudioSurfaceSpec[], format: PuzzleFormat): StudioSurfaceSpec[] {
  return specs.map((s) =>
    puzzleFormatOf(s) === format || s.widthMm === s.heightMm || !puzzleCanTurn(s) ? s : { ...s, widthMm: s.heightMm, heightMm: s.widthMm, pxW: s.pxH, pxH: s.pxW },
  );
}

/** Puzzle: the card's bleed (blank + bleed = the print file) and the safe band inside the blank. */
export function puzzleBleedSpecs(specs: readonly StudioSurfaceSpec[], bleedMm: number | null | undefined): StudioSurfaceSpec[] {
  if (bleedMm == null || !Number.isFinite(bleedMm) || bleedMm < 0) return [...specs];
  return specs.map((s) => ({ ...s, bleedMm, safeMm: bleedMm + PUZZLE_SAFE_INSIDE_MM }));
}

/** Puzzle: the format's bleed (`puzzleBleedSpecs`), its pieces and its shape. */
export function puzzleFormatSpecs(
  specs: readonly StudioSurfaceSpec[],
  format: { bleedMm?: number | null; pieces?: number | null; shape?: PuzzleShape | null },
): StudioSurfaceSpec[] {
  return puzzleBleedSpecs(specs, format.bleedMm).map((s) => {
    const { pieces: _p, shape: _s, ...rest } = s;
    void _p;
    void _s;
    return {
      ...rest,
      ...(format.pieces != null && format.pieces > 1 ? { pieces: Math.round(format.pieces) } : {}),
      ...(format.shape ? { shape: format.shape } : {}),
    };
  });
}

/** The surfaces this document is drawn on: the thermos area or the cushion / puzzle format the design uses; other products unchanged. */
export function specsForDoc(specs: readonly StudioSurfaceSpec[], doc: Pick<StudioDoc, "kind" | "surfaces">): StudioSurfaceSpec[] {
  if (doc.kind === "pillow") return pillowSpecs(specs, pillowFormatOf(doc.surfaces[0]));
  if (isFlatFileKind(doc.kind)) return puzzleSpecs(specs, puzzleFormatOf(doc.surfaces[0]));
  if (doc.kind !== "thermos") return [...specs];
  return thermosSpecs(specs, doc.surfaces[0]?.id === THERMOS_TALL_ID ? "across" : "along");
}

/** The surfaces of a product with this print area. */
export function studioSurfaces(kind: StudioKind, print: PrintSizeCm = STUDIO_DEFAULT_PRINT[kind]): StudioSurfaceSpec[] {
  const widthMm: number = Math.round(print.widthCm * 100) / 10;
  const heightMm: number = Math.round(print.heightCm * 100) / 10;
  const handle: number = Math.min(MUG_HANDLE_ZONE_MM, widthMm / 6);
  if (isFlatFileKind(kind)) {
    // One print file, lying by default whichever way the card keeps it.
    const lying: boolean = widthMm >= heightMm;
    const spec: StudioSurfaceSpec = {
      id: SURFACE_ID[kind],
      widthMm: lying ? widthMm : heightMm,
      heightMm: lying ? heightMm : widthMm,
      bleedMm: BLEED_MM[kind],
      safeMm: SAFE_MM[kind],
      background: null,
      dpi: print.dpi,
      pxW: cmToPx(lying ? print.widthCm : print.heightCm, print.dpi),
      pxH: cmToPx(lying ? print.heightCm : print.widthCm, print.dpi),
      zones: [],
      seams: [],
      bleedShade: true,
    };
    return [spec];
  }
  if (isSheetKind(kind) || kind === "pillow") {
    const side = (id: string, optional: boolean): StudioSurfaceSpec => ({
      id,
      widthMm,
      heightMm,
      bleedMm: BLEED_MM[kind],
      safeMm: SAFE_MM[kind],
      background: null,
      dpi: print.dpi,
      pxW: cmToPx(print.widthCm, print.dpi),
      pxH: cmToPx(print.heightCm, print.dpi),
      zones: [],
      seams: [],
      ...(kind === "pillow" ? {} : { trimmed: true }),
      ...(optional ? { optional: true } : {}),
    });
    return [side(CARD_FRONT_ID, false), side(CARD_BACK_ID, true)];
  }
  return [
    {
      id: SURFACE_ID[kind],
      widthMm,
      heightMm,
      bleedMm: BLEED_MM[kind],
      safeMm: SAFE_MM[kind],
      background: null,
      dpi: print.dpi,
      pxW: cmToPx(print.widthCm, print.dpi),
      pxH: cmToPx(print.heightCm, print.dpi),
      zones:
        kind === "mug"
          ? [
              { kind: "handle", x: 0, w: handle },
              { kind: "handle", x: widthMm - handle, w: handle },
            ]
          : [],
      seams: kind === "mug" ? [0, widthMm] : [],
      // (A UV mug is told by its product: `StudioApp`.)
      ...(printsWhiteInk(kind) ? { whiteInk: true } : {}),
    },
  ];
}

/** Document part of a surface spec (what `emptyStudioDoc` / `fitDocToSurfaces` take). */
export function surfaceBase(spec: StudioSurfaceSpec): Omit<StudioSurface, "layers"> {
  return {
    id: spec.id,
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
    bleedMm: spec.bleedMm,
    safeMm: spec.safeMm,
    background: spec.background,
  };
}

/** Print area of a catalog item (`/api/<kind>-products`), else the product default. */
export function printOfItem(
  kind: StudioKind,
  item: { printWidthCm: number; printHeightCm: number; printDpi: number } | null | undefined,
): PrintSizeCm {
  return item ? { widthCm: item.printWidthCm, heightCm: item.printHeightCm, dpi: item.printDpi } : STUDIO_DEFAULT_PRINT[kind];
}

/** Surfaces a new document starts with (the optional ones are added later). */
export function initialSurfaceBases(specs: readonly StudioSurfaceSpec[]): Omit<StudioSurface, "layers">[] {
  return specs.filter((s, i) => i === 0 || !s.optional).map(surfaceBase);
}

/**
 * Surfaces a document keeps when it is fitted to the product's print area:
 * every required one, and an optional one only when the document has it.
 */
export function docSurfaceBases(doc: Pick<StudioDoc, "kind" | "surfaces">, specs: readonly StudioSurfaceSpec[]): Omit<StudioSurface, "layers">[] {
  const own: readonly StudioSurfaceSpec[] = doc.kind === "pillow" || isFlatFileKind(doc.kind) ? specsForDoc(specs, doc) : thermosSpecs(specs, doc.surfaces[0]?.id === THERMOS_TALL_ID ? "across" : "along");
  return own.filter((s, i) => i === 0 || !s.optional || doc.surfaces.some((d) => d.id === s.id)).map(surfaceBase);
}
