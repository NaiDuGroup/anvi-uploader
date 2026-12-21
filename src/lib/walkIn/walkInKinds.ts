import type { ShopDesignLayout } from "@/lib/storefront/design";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { walkInPillowPrice } from "@/lib/pillow/walkInPrice";
import { walkInThermosPrice } from "@/lib/thermos/walkInPrice";
import { designerRunTotalMdl } from "@/lib/uv/uvItemRunPrice";
import { mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";

/**
 * The personalised products of print.anvi.md, all made in the one constructor
 * (`WalkInConstructor`): how each is priced on screen and what its order says.
 * Client-safe, pure.
 */
export const WALK_IN_KINDS = ["mug", "notebook", "pen", "thermos", "pillow", "puzzle", "mousepad"] as const;
export type WalkInKind = (typeof WALK_IN_KINDS)[number];

/** The model (and its only variant) «Другое»: not in our stock, described in the wishes. */
export const OTHER_MODEL = "other";

export interface WalkInUpload {
  fileKey: string;
  fileName: string;
}

/** What the order is made of. */
export interface WalkInArtwork {
  variantId: string;
  file: WalkInUpload;
  /** Pillow printed on both sides. */
  backFile: WalkInUpload | null;
  /** A design made here (none for the visitor's own file). */
  layout: ShopDesignLayout | null;
}

export type WalkInPrice = (variant: ShopVariant, quantity: number, sides: 1 | 2) => { unitPrice: number; total: number } | null;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Set by `walkInModels.ts` for a dealer only. */
export type WalkInVariant = ShopVariant & { dealerPrice?: number; /** A heat-changing mug: its print shows when hot. */ heat?: boolean };

/** `price` / `tiers` are this visitor's (`walkInModels.ts`); counted as `POST /api/orders` counts the line. */
const perPiece: WalkInPrice = (v, quantity) => {
  const unitPrice: number | null = mugUnitPriceMdl({ sellPrice: v.price, dealerPrice: null, priceTiers: v.tiers?.map((t) => ({ minQty: t.minQty, priceMdl: t.price })) }, quantity, "retail");
  return unitPrice == null ? null : { unitPrice, total: round2(unitPrice * quantity) };
};

/** Run-size prices of a notebook / pen card: the same rule as the server's. */
const perRun =
  (kind: "notebook" | "pen"): WalkInPrice =>
  (v: WalkInVariant, quantity, sides) =>
    designerRunTotalMdl(kind, { priceTiers: v.tiers?.map((t) => ({ minQty: t.minQty, priceMdl: t.price })), dealerPrice: v.dealerPrice ?? null }, quantity, v.dealerPrice != null ? "dealer" : "retail") ?? perPiece({ ...v, tiers: undefined }, quantity, sides);

export interface WalkInKindConfig {
  price: WalkInPrice;
  /** Someone signed in (a dealer) sees no prices: they are the retail ones. */
  hidePriceWhenSignedIn: boolean;
  /** Most pieces someone signed in may order (the order's own check). */
  maxSignedIn: number;
  /** A ready file goes to print as it is; otherwise it is opened in the Studio, which makes the print file. */
  ownFiles: boolean;
  /** Photo originals stay with the order (the old editors did so). */
  withPhotos: boolean;
  /** The product's part of the `POST /api/orders` body. */
  order: (a: WalkInArtwork, quantity: number) => object;
}

const layoutOrder =
  (kind: "mug" | "notebook" | "pen") =>
  (a: WalkInArtwork, quantity: number): object => {
    const other: boolean = a.variantId === OTHER_MODEL;
    return {
      [`${kind}Other`]: other,
      ...(other ? {} : { [`${kind}ProductId`]: a.variantId }),
      ...(a.layout ? { [`${kind}LayoutData`]: a.layout } : {}),
      files: [{ fileName: a.file.fileName, fileUrl: a.file.fileKey, copies: quantity, color: "color", paperType: `${kind}_layout` }],
    };
  };
const studioMade = (kind: "mug" | "notebook" | "pen"): WalkInKindConfig => ({ price: kind === "mug" ? perPiece : perRun(kind), hidePriceWhenSignedIn: false, maxSignedIn: Infinity, ownFiles: false, withPhotos: true, order: layoutOrder(kind) });

export const WALK_IN: Record<WalkInKind, WalkInKindConfig> = {
  mug: studioMade("mug"),
  notebook: studioMade("notebook"),
  pen: studioMade("pen"),
  thermos: {
    price: walkInThermosPrice,
    hidePriceWhenSignedIn: true,
    maxSignedIn: 5000,
    ownFiles: true,
    withPhotos: false,
    order: (a, quantity) => ({ quantity, thermosVariantId: a.variantId, file: { fileName: a.file.fileName, fileUrl: a.file.fileKey } }),
  },
  pillow: {
    price: walkInPillowPrice,
    hidePriceWhenSignedIn: true,
    maxSignedIn: 5000,
    ownFiles: true,
    withPhotos: false,
    order: (a, quantity) => ({
      quantity,
      pillowVariantId: a.variantId,
      files: [a.file, ...(a.backFile ? [a.backFile] : [])].map((f, i) => ({ side: i === 0 ? "front" : "back", fileName: f.fileName, fileUrl: f.fileKey })),
    }),
  },
  // A photo is always framed in the constructor (it makes the exact print file): no «own file» step that skips it.
  puzzle: {
    price: (v, n) => walkInPillowPrice(v, n, 1),
    hidePriceWhenSignedIn: true,
    maxSignedIn: 5000,
    ownFiles: false,
    withPhotos: false,
    order: (a, quantity) => ({ quantity, puzzleVariantId: a.variantId, file: { fileName: a.file.fileName, fileUrl: a.file.fileKey } }),
  },
  // As the puzzle: the constructor makes the exact print file from a photo of any proportions.
  mousepad: {
    price: (v, n) => walkInPillowPrice(v, n, 1),
    hidePriceWhenSignedIn: true,
    maxSignedIn: 5000,
    ownFiles: false,
    withPhotos: false,
    order: (a, quantity) => ({ quantity, mousepadVariantId: a.variantId, file: { fileName: a.file.fileName, fileUrl: a.file.fileKey } }),
  },
};

/** Price per piece at every run size of the card, as this visitor pays it; one entry without run-size prices. */
export function runSizePrices(variant: ShopVariant, price: WalkInPrice): { minQty: number; price: number }[] {
  const steps: number[] = variant.tiers?.length ? variant.tiers.map((t) => t.minQty) : [1];
  const out: { minQty: number; price: number }[] = [];
  for (const minQty of steps) {
    const p = price(variant, minQty, 1);
    if (p && out.at(-1)?.price !== p.unitPrice) out.push({ minQty, price: p.unitPrice });
  }
  return out;
}

/** The price of one piece of a model (`from`: others of it cost more) and, as on anvi.md, the lowest run-size price under it; null = no price on the card. */
export function modelPrice(product: Pick<ShopProduct, "variants">, price: WalkInPrice): { price: number; from: boolean; run: { minQty: number; price: number } | null } | null {
  const runs = product.variants.map((v) => runSizePrices(v, price)).filter((r) => r.length > 0);
  if (runs.length === 0) return null;
  const ones: number[] = runs.map((r) => r[0]!.price);
  const one: number = Math.min(...ones);
  const run = runs.flat().reduce((a, b) => (b.price < a.price || (b.price === a.price && b.minQty < a.minQty) ? b : a));
  return { price: one, from: ones.some((p) => p !== one), run: run.price < one ? run : null };
}
