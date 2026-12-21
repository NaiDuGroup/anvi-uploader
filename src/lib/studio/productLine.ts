import { designLineVariantId, isStudioQuoteKind, type ShopEditorKind } from "@/lib/storefront/design";
import { simpleQuoteLine } from "@/lib/storefront/quoteLine";
import type { ShopProduct, ShopQuoteLine, ShopVariant } from "@/lib/storefront/types";
import { SHOP_BC_DEFAULT_PACK } from "@/lib/storefront/businessCards";
import { isFlatFileKind } from "./document";
import { flyerDefaultOptions, flyerQuoteLine } from "./flyer";
import { STUDIO_DEFAULT_PRINT } from "./surfaces";

/**
 * What an ANVI Studio design is sold as. Most Studio products are the
 * editor's own kind (a `mug` / `pen` line, priced by `productId`); UV mugs,
 * pens and thermoses (`uvItem`) are a public `uv` stock line (`simpleQuoteLine`) whose main
 * print is exactly the zone the checkout accepts — the item card's print
 * area, else the product's fallback zone (`shopUvItemZoneError`). The Studio
 * canvas is drawn at that size. Pure (client-safe, unit-tested).
 */

/** A UV stock product (`uvItem`) designed in the Studio. */
export function isStudioUvProduct(product: Pick<ShopProduct, "simpleKind">): boolean {
  return product.simpleKind === "uvItem";
}

/** Quote line of a Studio design on this product / variant. */
export function studioQuoteLine(
  kind: ShopEditorKind,
  product: Pick<ShopProduct, "simpleKind">,
  variant: Pick<ShopVariant, "id" | "uvNorms" | "uvZone">,
  quantity: number,
  /** Pillow: printed sides of the design. */
  sides: 1 | 2 = 1,
): ShopQuoteLine {
  const q: number = Math.max(1, Math.round(quantity));
  // Business cards: the default pack, front only (the card verify step builds the real line, `cardLine.ts`).
  if (kind === "card") return { kind: "businessCard", pricing: "shopPack", sides: "one", quantity: SHOP_BC_DEFAULT_PACK };
  // Flyers: the default A5 line, front only (the flyer verify step builds the real one, `flyer.ts`).
  if (kind === "flyer") return flyerQuoteLine({ surfaces: [] }, flyerDefaultOptions());
  if (kind === "thermos" || isStudioUvProduct(product)) return simpleQuoteLine("uvItem", variant, q);
  if (kind === "pillow") return simpleQuoteLine("sublItem", variant, q, sides);
  // Puzzle, mouse pad: the sublimation stock line, one printed side.
  if (isFlatFileKind(kind)) return simpleQuoteLine("sublItem", variant, q);
  // Apparel builds its DTF line from the picked colour, sizes and zones (`apparelQuoteLine`); never priced from here.
  if (kind === "apparel") return { kind: "dtf", garmentId: variant.id, sizes: [{ size: "—", quantity: q }], zones: [] };
  return { kind, productId: variant.id, quantity: q };
}

/**
 * A cart line the Studio of `kind` may work on: Studio-made, its own kind or a
 * UV stock line. A repeated order's line has the Studio's print file without
 * the design (`studioFile`): the Studio starts a new design for that line.
 */
export function isStudioCartLine(
  line: { quote: ShopQuoteLine; design?: { editor: ShopEditorKind; studio?: unknown } | null; studioFile?: { editor: ShopEditorKind } },
  kind: ShopEditorKind,
): boolean {
  const editor: ShopEditorKind | undefined = line.design?.studio ? line.design.editor : line.studioFile?.editor;
  return editor === kind && isStudioQuoteKind(kind, line.quote);
}

/** Pieces of a Studio line (every kind it may be has a `quantity`). */
export function studioLineQuantity(quote: ShopQuoteLine): number {
  return "quantity" in quote && typeof quote.quantity === "number" ? quote.quantity : 1;
}

export { designLineVariantId };

/**
 * Print size (cm) the Studio draws and prints for a UV variant: a pen's one
 * zone (`studioPrintCm`, `penZone.ts`), else the size the UV engine prices
 * (card area, else the fallback zone); null for other products (their size
 * comes from the catalog item, `/api/<kind>-products`). The checkout accepts
 * it: a card area is priced whatever the line says, and without one the zone
 * is the product's fallback zone the line carries.
 */
export function studioUvPrintCm(
  product: Pick<ShopProduct, "simpleKind" | "printAreaCm">,
  variant: Pick<ShopVariant, "uvPrintCm" | "uvZone" | "studioPrintCm" | "printCm"> | undefined,
): { widthCm: number; heightCm: number } | null {
  // Pillow: every cover has its own print size. Puzzle, mouse pad: the card's print file.
  if (variant?.printCm) return variant.printCm;
  if (!isStudioUvProduct(product)) return null;
  const z = variant?.studioPrintCm ?? variant?.uvPrintCm ?? variant?.uvZone ?? product.printAreaCm;
  return z && z.widthCm > 0 && z.heightCm > 0 ? { widthCm: z.widthCm, heightCm: z.heightCm } : null;
}

/** Studio catalog item fields (`StudioCatalogItem` in StudioApp). */
export interface StudioItemLike {
  id: string;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  [k: string]: unknown;
}

/**
 * The catalog item the Studio works with for a UV product: the listed item
 * (UV pens are in `/api/pen-products`) or a stand-in (UV mugs are not in
 * `/api/mug-products`), always with the print size the UV line is priced at —
 * a listed pen card without print parameters is served as 4×1.5, which the
 * checkout would refuse. Thermoses: always a stand-in in the option colour
 * (`metallic` for the gold paint). Pillows: likewise, with the `fabric` of the cover. Mugs: the option colour paints the body, or only the
 * inside when `studioColorInside` (RADEK / AKEBIA: white outside). Other
 * products: the listed item unchanged.
 */
export function studioUvItem(
  kind: ShopEditorKind,
  product: Pick<ShopProduct, "simpleKind" | "printAreaCm" | "studioColorInside" | "name" | "slug">,
  variant: Pick<ShopVariant, "id" | "hex" | "metallic" | "uvPrintCm" | "uvZone" | "studioPrintCm" | "printCm" | "fabric" | "bleedMm" | "pieces" | "shape"> | undefined,
  listed: StudioItemLike | null,
): StudioItemLike | null {
  const print = studioUvPrintCm(product, variant);
  if (!print || !variant) return listed;
  const dpi: number = listed?.printDpi && listed.printDpi > 0 ? listed.printDpi : STUDIO_DEFAULT_PRINT[kind].dpi;
  const base: StudioItemLike = listed ?? {
    id: variant.id,
    printWidthCm: print.widthCm,
    printHeightCm: print.heightCm,
    printDpi: dpi,
    name: product.name,
    slug: product.slug,
    ...(kind === "thermos" ? { bodyColorHex: variant.hex, metallic: variant.metallic === true } : {}),
    ...(kind === "pillow" ? { bodyColorHex: variant.hex, fabric: variant.fabric } : {}),
    // Puzzle: white cardboard; the card's bleed (the print file is the blank plus it), the format's pieces and shape.
    // No 3D model: drawn flat with its pieces («Проверка», not «Проверка в 3D»).
    // A mouse pad the same, white, without pieces.
    ...(isFlatFileKind(kind)
      ? {
          bodyColorHex: "#ffffff",
          has3dPreview: false,
          ...(variant.bleedMm != null ? { bleedMm: variant.bleedMm } : {}),
          ...(variant.pieces != null ? { puzzlePieces: variant.pieces } : {}),
          ...(variant.shape ? { puzzleShape: variant.shape } : {}),
        }
      : {}),
    ...(kind === "mug"
      ? product.studioColorInside
        ? { bodyColorHex: "#ffffff", handleColorHex: "#ffffff", rimColorHex: "#ffffff", innerColorHex: variant.hex }
        : { bodyColorHex: variant.hex, handleColorHex: variant.hex, rimColorHex: variant.hex, innerColorHex: variant.hex }
      : {}),
  };
  return { ...base, printWidthCm: print.widthCm, printHeightCm: print.heightCm, printDpi: dpi };
}
