import { isShopBcFit, isShopBcPack, isShopBcSides } from "./businessCards";
import { isShopPrintQuote, SHOP_PRINT_MAX_FILES } from "./printPrices";
import { isShopLfQuote } from "./largeFormat";
import { checkoutDesign, parseLineDesign, parseStudioFile, type ShopLineDesign, type ShopStudioFile } from "./design";
import type { LineText } from "./lineLabels";
import { isShopSublimationLine, isShopUvLine } from "./stock";
import { isPsQuoteLine } from "./printShop/pricing";
import { isShopUvStickersLine } from "./printShop/uvStickers";
import { isShopBcLamination } from "./businessCards";
import type { ShopFileRef, ShopQuoteLine } from "./types";
import { SHOP_CHECKOUT_MAX_LINES } from "@/lib/shop/constants";

/**
 * Storefront cart: a list of configured lines kept in `localStorage`. Pure —
 * the browser store (`cartStore.ts`) wraps it. Prices are never trusted from
 * here: the cart page re-quotes every line and the checkout prices on the server.
 */

export const CART_STORAGE_KEY = "anvi_shop_cart_v1";
/** Lines in the cart = lines one checkout accepts: a full cart can always be ordered. */
export const CART_MAX_LINES = SHOP_CHECKOUT_MAX_LINES;
/**
 * What `parseCart` keeps from storage: carts saved when the limit was 50 load
 * whole (never silently cut); the cart / checkout then ask to remove lines.
 */
export const CART_STORED_MAX_LINES = 100;
/** Pieces per line: the server's limit too (`PUBLIC_QUOTE_MAX_ITEM_QTY`, `DTF_MAX_PIECES`, `UV_MAX_PIECES`). */
export const CART_MAX_QTY = 5000;

export interface CartLine {
  id: string;
  slug: string;
  /**
   * Name and options as they were when the line was added — a fallback only:
   * pages rebuild them in the current language from `quote` (see `lineLabels.ts`).
   */
  title: string;
  optionsText: string;
  image: string | null;
  quote: ShopQuoteLine;
  files: ShopFileRef[];
  note?: string;
  /** Last known total (display hint only, refreshed by a quote). */
  lastTotal?: number | null;
  addedAt: number;
  /**
   * «Repetă comanda»: names of the order's files that were deleted since —
   * the cart asks to upload them again. Gone once the line is saved on its
   * product page.
   */
  missingFiles?: string[];
  /**
   * Made in the shop-mode editor: its layout (to open it again) and a
   * thumbnail. The line's file is the editor's print PNG.
   */
  design?: ShopLineDesign;
  /**
   * «Repetă comanda» of a Studio line: its print file came along, its design
   * did not. Kept while that file stays: no other colour / size may be ordered
   * with it (the checkout checks the stored file itself).
   */
  studioFile?: ShopStudioFile;
}

export type CartAction =
  | { type: "add"; line: CartLine }
  /** Replace a line edited on its product page (keeps its place in the cart). */
  | { type: "update"; line: CartLine }
  | { type: "remove"; id: string }
  /** Drop the lines that went into a placed order (lines added since stay). */
  | { type: "removeIds"; ids: readonly string[] }
  | { type: "setQty"; id: string; quantity: number }
  | { type: "setTotals"; totals: Record<string, number | null> }
  | { type: "clear" }
  | { type: "replace"; lines: CartLine[] };

export function clampQty(q: number): number {
  if (!Number.isFinite(q)) return 1;
  return Math.min(CART_MAX_QTY, Math.max(1, Math.round(q)));
}

/** Pieces in a line (DTF: all sizes together). */
export function lineQuantity(quote: ShopQuoteLine): number {
  // Photo / document printing: the files (each with its own copies).
  if (quote.kind === "print") return quote.items.length;
  if (quote.kind === "dtf") return quote.sizes.reduce((s, x) => s + x.quantity, 0);
  return quote.quantity;
}

/** Whether the cart can change the quantity with one stepper (not a multi-size DTF line, not a business-card pack). */
export function canStepQuantity(quote: ShopQuoteLine): boolean {
  if (quote.kind === "businessCard" || quote.kind === "print" || quote.kind === "sheetShop") return false;
  return quote.kind !== "dtf" || quote.sizes.length === 1;
}

export function withQuantity(quote: ShopQuoteLine, quantity: number): ShopQuoteLine {
  const q: number = clampQty(quantity);
  if (quote.kind === "dtf") {
    if (quote.sizes.length !== 1) return quote;
    return { ...quote, sizes: [{ ...quote.sizes[0]!, quantity: q }] };
  }
  // Print lines: copies are per file, set on the print page.
  if (quote.kind === "print") return quote;
  return { ...quote, quantity: q };
}

export function cartReducer(state: CartLine[], action: CartAction): CartLine[] {
  if (cartRefuses(state, action)) return state;
  switch (action.type) {
    case "add":
      return [...state, action.line];
    case "update":
      return state.some((l) => l.id === action.line.id)
        ? state.map((l) => (l.id === action.line.id ? action.line : l))
        : [...state, action.line];
    case "remove":
      return state.filter((l) => l.id !== action.id);
    case "removeIds": {
      const ids = new Set(action.ids);
      return state.filter((l) => !ids.has(l.id));
    }
    case "setQty":
      return state.map((l) =>
        l.id === action.id && canStepQuantity(l.quote)
          ? { ...l, quote: withQuantity(l.quote, action.quantity), lastTotal: null }
          : l,
      );
    case "setTotals":
      return state.map((l) => (l.id in action.totals ? { ...l, lastTotal: action.totals[l.id] } : l));
    case "clear":
      return [];
    case "replace":
      return action.lines;
  }
}

/** No room for one more line (adding is refused). */
export function cartIsFull(lines: readonly CartLine[]): boolean {
  return lines.length >= CART_MAX_LINES;
}

/** More lines than one order takes (an older cart): checkout is blocked until lines are removed. */
export function cartOverLimit(lines: readonly CartLine[]): boolean {
  return lines.length > CART_MAX_LINES;
}

/** Whether `action` adds a new line that a full cart refuses. */
export function cartRefuses(state: readonly CartLine[], action: CartAction): boolean {
  if (action.type === "add") return cartIsFull(state);
  if (action.type === "update") return !state.some((l) => l.id === action.line.id) && cartIsFull(state);
  return false;
}

/**
 * The cart badge / «N produse»: the number of lines (a pack of 200 business
 * cards or 50 mugs is one product), as most shops count.
 */
export function cartCount(lines: readonly CartLine[]): number {
  return lines.length;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

function isQuoteLine(v: unknown): v is ShopQuoteLine {
  if (!isObj(v)) return false;
  if (v.kind === "mug" || v.kind === "notebook" || v.kind === "pen") {
    return typeof v.productId === "string" && typeof v.quantity === "number" && v.quantity >= 1;
  }
  if (v.kind === "uv") return isShopUvLine(v) || isShopUvStickersLine(v);
  if (v.kind === "sublimation") return isShopSublimationLine(v);
  if (v.kind === "sheetShop") return isPsQuoteLine(v);
  if (v.kind === "print") return isShopPrintQuote(v, SHOP_PRINT_MAX_FILES);
  if (v.kind === "largeFormat") return isShopLfQuote(v);
  if (v.kind === "businessCard") {
    return (
      v.pricing === "shopPack" &&
      isShopBcSides(v.sides) &&
      isShopBcPack(v.quantity) &&
      (v.fit == null || isShopBcFit(v.fit)) &&
      (v.lamination == null || isShopBcLamination(v.lamination)) &&
      (v.corners == null || typeof v.corners === "boolean")
    );
  }
  if (v.kind === "dtf") {
    return (
      typeof v.garmentId === "string" &&
      Array.isArray(v.sizes) &&
      v.sizes.length > 0 &&
      v.sizes.every((s) => isObj(s) && typeof s.size === "string" && typeof s.quantity === "number" && s.quantity >= 1) &&
      Array.isArray(v.zones) &&
      v.zones.length > 0
    );
  }
  return false;
}

function isFileRef(v: unknown): v is ShopFileRef {
  return isObj(v) && typeof v.fileKey === "string" && typeof v.fileName === "string";
}

/** A stored file ref; a thumbnail that is not a small image data URL is dropped. */
function cleanFileRef(f: ShopFileRef): ShopFileRef {
  if (f.thumb == null || isShopThumbUrl(f.thumb)) return f;
  const rest = { ...f };
  delete rest.thumb;
  return rest;
}

/** Client-made thumbnail: an image data URL under 200 kB. */
export function isShopThumbUrl(v: unknown): v is string {
  return typeof v === "string" && /^data:image\/(?:jpeg|png|webp|svg\+xml)[;,]/.test(v) && v.length <= 200_000;
}

/** `storedCartLine` undone: previews flagged as the line's `image` read back from it. */
function withStoredPreviews(design: unknown, image: unknown): unknown {
  if (!isObj(design) || typeof image !== "string") return design;
  let out: Record<string, unknown> = design;
  if (design.previewIsImage === true) out = { ...out, preview: image };
  if (isObj(design.studio) && design.studio.previewIsImage === true) out = { ...out, studio: { ...design.studio, preview: image } };
  return out;
}

/** Parse what `localStorage` holds; malformed lines are dropped, never thrown. */
export function parseCart(raw: string | null | undefined): CartLine[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  const list: unknown = isObj(data) ? data.lines : data;
  if (!Array.isArray(list)) return [];
  const out: CartLine[] = [];
  for (const l of list) {
    if (!isObj(l) || typeof l.id !== "string" || typeof l.slug !== "string" || typeof l.title !== "string") continue;
    if (!isQuoteLine(l.quote)) continue;
    // A design thumbnail stored once as the line's `image` (`storedCartLine`) comes back as the design's preview too.
    const rawDesign: unknown = withStoredPreviews(l.design, l.image);
    const design: ShopLineDesign | null = rawDesign == null ? null : parseLineDesign(rawDesign, l.quote);
    const studioFile: ShopStudioFile | null = parseStudioFile(l.studioFile);
    out.push({
      id: l.id,
      slug: l.slug,
      title: l.title,
      optionsText: typeof l.optionsText === "string" ? l.optionsText : "",
      image: typeof l.image === "string" ? l.image : null,
      quote: l.quote,
      files: Array.isArray(l.files) ? l.files.filter(isFileRef).map(cleanFileRef) : [],
      ...(typeof l.note === "string" && l.note ? { note: l.note } : {}),
      lastTotal: typeof l.lastTotal === "number" ? l.lastTotal : null,
      addedAt: typeof l.addedAt === "number" ? l.addedAt : 0,
      ...(Array.isArray(l.missingFiles) && l.missingFiles.some((n) => typeof n === "string")
        ? { missingFiles: l.missingFiles.filter((n): n is string => typeof n === "string").slice(0, 20) }
        : {}),
      ...(design ? { design } : {}),
      ...(studioFile ? { studioFile } : {}),
    });
    if (out.length >= CART_STORED_MAX_LINES) break;
  }
  return out;
}

/** A design line's stored form: previews equal to `image` are flagged instead of kept twice. */
export type StoredDesign = Omit<ShopLineDesign, "preview" | "studio"> & {
  preview?: string;
  previewIsImage?: true;
  studio?: Omit<NonNullable<ShopLineDesign["studio"]>, "preview"> & { preview?: string; previewIsImage?: true };
};

/**
 * A line as `localStorage` keeps it: a design's preview (or its Studio
 * approval preview) that is the line's `image` too — every editor line has
 * the same JPEG twice, ≈ 25 KB — is stored once; `previewIsImage` tells
 * `parseCart` to read it back from `image`. The in-memory line keeps both
 * (readers and the checkout body are unchanged).
 */
export function storedCartLine(line: CartLine): CartLine | (Omit<CartLine, "design"> & { design: StoredDesign }) {
  const d = line.design;
  if (!d || !line.image) return line;
  const samePreview: boolean = d.preview === line.image;
  const sameStudio: boolean = d.studio?.preview === line.image;
  if (!samePreview && !sameStudio) return line;
  const design: StoredDesign = { ...d };
  if (samePreview) {
    delete design.preview;
    design.previewIsImage = true;
  }
  if (sameStudio && d.studio) {
    const studio: NonNullable<StoredDesign["studio"]> = { ...d.studio };
    delete studio.preview;
    studio.previewIsImage = true;
    design.studio = studio;
  }
  return { ...line, design };
}

export function serializeCart(lines: readonly CartLine[]): string {
  return JSON.stringify({ v: 1, lines: lines.map(storedCartLine) });
}

/**
 * The cart without the per-file thumbnails (display hints only: the cart shows
 * the line's `image`; the print files themselves are uploaded). Saved when the
 * browser's storage is full, before refusing a new line.
 */
export function leanCart(lines: readonly CartLine[]): CartLine[] {
  return lines.map((l) =>
    l.files.some((f) => f.thumb != null)
      ? {
          ...l,
          files: l.files.map((f) => {
            if (f.thumb == null) return f;
            const rest = { ...f };
            delete rest.thumb;
            return rest;
          }),
        }
      : l,
  );
}

export function newLineId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Body line for `POST /api/shop/checkout` (files without the client-only
 * hints; a DTF / business-card file keeps its zone so the workshop knows
 * front from back).
 * `text` is the line's name in the checkout language (else the stored one).
 */
export function checkoutLine(line: CartLine, text?: Pick<LineText, "title" | "optionsText">) {
  const title: string = text?.title || line.title;
  const optionsText: string = text ? text.optionsText : line.optionsText;
  return {
    quote: line.quote,
    ...(line.files.length
      ? {
          files: line.files.map((f) => ({
            fileKey: f.fileKey,
            fileName: f.fileName,
            ...(f.sizeBytes != null ? { sizeBytes: f.sizeBytes } : {}),
            ...((line.quote.kind === "dtf" ||
              line.quote.kind === "businessCard" ||
              line.quote.kind === "sheetShop" ||
              line.quote.kind === "sublimation" ||
              line.quote.kind === "uv") &&
            f.zone
              ? { zone: f.zone }
              : {}),
          })),
        }
      : {}),
    ...(line.note ? { note: line.note } : {}),
    ...(line.design && line.files.length ? { design: checkoutDesign(line.design) } : {}),
    title,
    ...(optionsText ? { optionsText } : {}),
  };
}
