/**
 * Client-safe shapes of the storefront: products as the pages show them
 * (already in the visitor's language) and the quote lines sent to
 * `POST /api/public/quote` / `POST /api/shop/checkout`.
 */

import type { ShopLfQuote } from "./largeFormat";
import type { ShopPrintQuote } from "./printPrices";
import type { PsQuoteLine } from "./printShop/pricing";
import type { PillowFabric } from "@/lib/pillow/pillowFabric";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";

export type ShopCategorySlug =
  | "caiete"
  | "cani"
  | "tricouri"
  | "pixuri"
  | "genti"
  | "jucarii"
  // Whole stock on the shop (2026-11-05).
  | "sticle"
  | "termosuri"
  | "jocuri"
  | "craciun"
  | "cadouri";

/**
 * Simple product kinds: one variant, a quantity and one design file.
 * `uvItem`: a stock item with UV print (main print included in the item
 * price), quoted as a public `uv` line so the price is the studio wizard's.
 * `sublItem`: a sublimation blank that is not a mug (jug, medal, lanyard):
 * print included in the blank price, quoted as a public `sublimation` line.
 */
export type ShopSimpleKind = "mug" | "notebook" | "pen" | "uvItem" | "sublItem";

/** Simple kinds quoted by their variant as `productId`. */
export type ShopProductIdKind = Exclude<ShopSimpleKind, "uvItem" | "sublItem">;

/** The main (included) print zone of a UV stock item, with the item's print norms. */
export interface ShopUvZoneLine {
  id: "main";
  placement: "front";
  /**
   * Print size: only when the engine does not take the card's — the card has
   * none (the product's `fallbackPrintAreaCm`) or lets the order change it
   * (`printSizeEditable`: the shop still sends the card's size).
   */
  widthCm?: number;
  heightCm?: number;
  whiteLayers: number;
  varnish: boolean;
  primer: boolean;
}

/** UV print norms of a stock item (`StockItem.attributes`), sent with its quote line. */
export interface ShopUvNorms {
  whiteLayers: number;
  varnish: boolean;
  primer: boolean;
  /** Printed as UV-DTF (technique «transfer»). */
  transfer: boolean;
}

/** `other` = a non-garment item (bag, toy): the place is in `placementNote`, as the studio wizard saves it. */
export type ShopDtfPlacement = "front" | "chest_left" | "chest_center" | "back" | "other";

export interface ShopDtfZoneLine {
  id: string;
  placement: ShopDtfPlacement;
  /** Where on the item (staff-facing, Russian like the wizard's «Другое место»); `other` zones only. */
  placementNote?: string;
  presetId: string | null;
  widthCm?: number;
  heightCm?: number;
}

/** Exactly the line shape `POST /api/public/quote` accepts (subset the shop uses). */
export type ShopQuoteLine =
  | { kind: ShopProductIdKind; productId: string; quantity: number }
  | {
      kind: "uv";
      source: "stock";
      technique?: "direct" | "transfer";
      variantId: string;
      quantity: number;
      zones: [ShopUvZoneLine];
    }
  /** Sublimation blank (not a mug), print included in the blank price (`sublItem`); `sides: 2` = printed on the back too (pillows, with a surcharge). */
  | { kind: "sublimation"; variantId: string; quantity: number; sides?: 2 }
  | {
      kind: "dtf";
      garmentId: string;
      sizes: { size: string; quantity: number }[];
      zones: ShopDtfZoneLine[];
      layoutKey?: string;
    }
  /** Business-card pack (`businessCards.ts`): the server picks the paper and prices per card. */
  | {
      kind: "businessCard";
      pricing: "shopPack";
      sides: "one" | "two";
      quantity: number;
      /** Artwork of other proportions: crop to fill (default) or fit with white margins. */
      fit?: "cover" | "contain";
      /** Finishing (price list page 11). */
      lamination?: "gloss" | "matte";
      corners?: boolean;
    }
  /** Photo / document printing (`printPrices.ts`): one item per file, in the order of the line's files. */
  | ShopPrintQuote
  /** Print shop «Tipografie» (`printShop/config.ts`): flyers, invitations, calendars, sticker sheets. */
  | PsQuoteLine
  /** UV-DTF stickers (`printShop/uvStickers.ts`): one zone per design, the run in sets. */
  | ShopUvStickersLine
  /** Wide format (`largeFormat.ts`): one artwork, priced by the studio's large-format pipeline. */
  | ShopLfQuote;

/** UV-DTF stickers line: always film («transfer»), stickers taken away as they are. */
export interface ShopUvStickersLine {
  kind: "uv";
  source: "stickers";
  technique: "transfer";
  quantity: number;
  zones: ShopUvStickerZone[];
}

export interface ShopUvStickerZone {
  id: string;
  placement: "as_is";
  widthCm: number;
  heightCm: number;
  whiteLayers: number;
  varnish: boolean;
  primer: boolean;
}

export interface ShopVariant {
  /** Stock variant id — the quote's `productId`. */
  id: string;
  label: string;
  hex: string;
  /** Metallic paint (gold thermos): the drawn and 3D product shine. */
  metallic?: boolean;
  images: string[];
  /** Subset of `images` (at the end) showing the model in another colour — captioned in the gallery. */
  lifestyleImages?: string[];
  /** Retail price per piece from the catalog (display only; the quote decides). */
  price: number | null;
  /** Run-size price table (pens), when the variant has more than one tier; display only. */
  tiers?: ShopPriceTier[];
  /** Pieces in stock (whole); null = not tracked (always available). */
  stock: number | null;
  /** UV stock item (`uvItem`): its print norms for the quote line. */
  uvNorms?: ShopUvNorms;
  /**
   * UV stock item whose line must carry the print size: the card's when the order may change it
   * (`printSizeEditable`), the product's fallback zone when the card has none.
   */
  uvZone?: { widthCm: number; heightCm: number };
  /**
   * UV stock item (`uvItem`): the main print size the UV engine prices — the
   * card's print area, else the product's fallback zone (= `uvZone`). ANVI
   * Studio draws its canvas at exactly this size (the checkout accepts only it).
   */
  uvPrintCm?: { widthCm: number; heightCm: number };
  /**
   * Studio pen (`uvItem` with `studioKind: "pen"`): the zone ANVI Studio draws
   * and prints — `studioPenZoneCm` (a card zone taller than a barrel falls back
   * to the product's barrel zone). The checkout accepts it.
   */
  studioPrintCm?: { widthCm: number; heightCm: number };
  /**
   * Mug / notebook / pen of the catalog: the exact layout size of this item, read
   * from its stock card the way the order snapshot reads it (`parse*Attributes`),
   * so the page, the upload check and the server rule (`lineArtwork.ts`) agree.
   */
  layoutCm?: { widthCm: number; heightCm: number };
  /** Pillow: what the cover is made of (the 3D, the notes about white). */
  fabric?: PillowFabric;
  /** Pillow: print size of this cover from its stock card (29 × 29 cm). Puzzle: the print file (29,6 × 41,1 cm). */
  printCm?: { widthCm: number; heightCm: number };
  /** Puzzle: the blank itself (29 × 40,5 cm); the print file is it plus `bleedMm` on every side. */
  blankCm?: { widthCm: number; heightCm: number };
  /** Puzzle: bleed of the print file past the blank, every side (mm). */
  bleedMm?: number;
  /** Puzzle: pieces of this format (the drawn puzzle). */
  pieces?: number;
  /** Puzzle: cut out in this shape (the heart) from the rectangular print file. */
  shape?: PuzzleShape;
  /** Pillow: retail surcharge for printing the back too (display only; the quote decides); null = one side only. */
  secondSidePrice?: number | null;
  /** Balance 0 (whatever the stock-check switch): sold «made to order», `madeToOrderDays` longer. */
  madeToOrder?: boolean;
}

/** One row of a run-size price table: `minQty`…`maxQty` pieces (null = and more) at `price` per piece. */
export interface ShopPriceTier {
  minQty: number;
  maxQty: number | null;
  price: number;
}

export interface ShopDtfColor {
  key: string;
  label: string;
  hex: string;
  /** `<stockItemId>:<colorKey>` as the DTF engine expects. */
  garmentId: string;
  images: string[];
  /** Subset of `images` (at the end) showing the model in another colour — captioned in the gallery. */
  lifestyleImages?: string[];
  sizes: string[];
  /** First-tier price of the bare item. */
  itemPrice: number | null;
  /** Pieces in stock per size (whole); a size missing here is not tracked (always available). */
  sizeStock: Record<string, number>;
  /** Run-size price table of the item (cap: logo included), when it has more than one tier; display only. */
  tiers?: ShopPriceTier[];
  /** Sizes whose balance is 0 (whatever the stock-check switch): made to order. */
  madeToOrderSizes?: string[];
}

/** Retail run-size discount on DTF print prices (`PrintMethod('dtf').settings`); display only. */
export interface ShopPrintDiscount {
  /** From `minQty` pieces the format price drops by `pct` %. */
  steps: { minQty: number; pct: number }[];
  /** The discounted price is rounded to this many lei (0 = to the bani). */
  roundTo: number;
}

export interface ShopPrintOption {
  presetId: string;
  label: string;
  widthCm: number;
  heightCm: number;
  price: number;
  /** List price of the print the item price already holds (toys): only the difference is added. */
  includedPrice?: number;
}

/**
 * DTF product family on the shop: a T-shirt (sizes, front/back), a cap (one
 * logo included in the price) or a non-garment `item` — a bag or a toy: no
 * sizes, a quantity, the bare item plus a print by the price list on the
 * item's own zones.
 */
export type ShopDtfGarment = "tshirt" | "cap" | "item";

/** A print zone of a DTF `item` (bag front / back, the toy's T-shirt). */
export interface ShopDtfItemZone {
  side: "front" | "back";
  /** Shown to the visitor (already in their language). */
  label: string;
  /** Sent as the zone's `placementNote` (staff-facing). */
  note: string;
}

export interface ShopDtfConfig {
  garment: ShopDtfGarment;
  colors: ShopDtfColor[];
  /** Price-list formats (T-shirt; item: those that fit its print area). Empty for a cap: its logo is fixed. */
  prints: ShopPrintOption[];
  /** Item: where it can be printed (first = the default). Empty for T-shirts and caps. */
  itemZones: ShopDtfItemZone[];
  /** Cap: one fixed logo zone. */
  fixedZone: { widthCm: number; heightCm: number } | null;
  /** T-shirt / item print run discount (null = list prices at every quantity). */
  printDiscount: ShopPrintDiscount | null;
  /** Heat-press fee per print zone and piece (retail). */
  pressFeeMdl: number;
}

/** Another section a product is listed in, the picture of its card there and the templates its page starts with. */
export interface ShopAlsoIn {
  category: ShopCategorySlug;
  /** The card's picture on that section's page; absent: the product's own. */
  image?: string;
  /** Templates of this occasion first when opened from there (`xmas`); absent: none. */
  occasion?: string;
}

export interface ShopProduct {
  slug: string;
  category: ShopCategorySlug;
  alsoIn?: ShopAlsoIn[];
  name: string;
  subtitle: string;
  description: string;
  badge: string | null;
  fromPrice: number | null;
  /**
   * Lowest price per piece at the biggest run, when the product has run-size
   * prices (pens, caps, T-shirts); null = one price at every quantity.
   */
  unitFrom: number | null;
  image: string | null;
  /** False when every option (and every size) is out of stock: hidden from listings, its page says so. */
  available: boolean;
  mode: "simple" | "dtf";
  simpleKind: ShopSimpleKind | null;
  variants: ShopVariant[];
  dtf: ShopDtfConfig | null;
  editorHref: string | null;
  /**
   * ANVI Studio can design this product although it has no (old) editor link:
   * UV mugs / pens / thermoses (`uvItem`) and mugs without the old editor. Used only where
   * the Studio flag is on (`studioEditorAllowed`); customers without it see
   * the product exactly as before. See `productStudioKind` (design.ts).
   */
  studioKind?: "mug" | "pen" | "thermos" | "pillow" | "puzzle" | "mousepad";
  /** Studio mug look: the option colour is the inside (body stays white), e.g. RADEK / AKEBIA. */
  studioColorInside?: boolean;
  /** Studio pen drawing: a pencil (PARTAS) or a pen set printed on its case (KIOTO); default a pen. */
  studioPenShape?: "pencil" | "case";
  /** Own file must be a picture: PNG, JPG or WEBP (puzzles). */
  imagesOnly?: true;
  /** Print size the artwork check uses for simple products (cm). */
  printAreaCm: { widthCm: number; heightCm: number } | null;
  /** Every option has a balance of 0: the card says «made to order · +N days». */
  madeToOrder?: boolean;
  /** Extra working days of a made-to-order option (`SHOP_MADE_TO_ORDER_DAYS`). */
  madeToOrderDays?: number;
  /**
   * First arrival of the product (ISO): the earliest first receipt of its stock
   * items (`firstReceivedAt.ts`); null / absent = unknown (editor and print products).
   */
  firstArrivedAt?: string | null;
  /** «Nou» on its card and page: first arrived within `NEW_ARRIVAL_DAYS` and in stock (`newArrivals.ts`). */
  isNew?: true;
}

export interface ShopCategory {
  slug: ShopCategorySlug;
  name: string;
  image: string | null;
  productCount: number;
}

export interface ShopCatalog {
  categories: ShopCategory[];
  products: ShopProduct[];
}

/** A file attached to a cart line (already uploaded via `/api/upload-url`). */
export interface ShopFileRef {
  fileKey: string;
  fileName: string;
  sizeBytes?: number;
  /** DTF zone the file is for («front» / «back»); kept client-side only. */
  zone?: string;
  /** Print-quality hint computed when uploaded. */
  lowRes?: boolean;
  /** Business cards / photos: a small image data URL (client-only, for the preview and the cart). */
  thumb?: string;
  /** Photo printing: made in the browser for exactly this size (framed by the customer) — never cut again (client-only). */
  printReady?: boolean;
  /** With `printReady`: the picked picture itself, also in the storage — another size is made from it (client-only). */
  original?: { fileKey: string; fileName: string; sizeBytes?: number };
  /** Photo / document printing: pixel size of an image and the page count read in the browser (client-only). */
  pixelWidth?: number;
  pixelHeight?: number;
  pages?: number;
  /** `pages` was read from the PDF (browser or server), not typed by the customer: not editable. */
  pagesCounted?: boolean;
  /** Print documents: the PDF's page size (mm) read in the browser, for the size check when the line is edited. */
  pageMm?: { width: number; height: number };
  /** Print documents: the PDF has pages of different sizes. */
  pagesMixed?: boolean;
}
