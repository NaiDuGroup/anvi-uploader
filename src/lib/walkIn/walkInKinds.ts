import type { ShopDesignLayout } from "@/lib/storefront/design";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { walkInPillowPrice } from "@/lib/pillow/walkInPrice";
import { walkInThermosPrice } from "@/lib/thermos/walkInPrice";
import { mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";

/**
 * The personalised products of print.anvi.md, all made in the one constructor
 * (`WalkInConstructor`): how each is priced on screen and what its order says.
 * Client-safe, pure.
 */
export const WALK_IN_KINDS = ["mug", "notebook", "pen", "thermos", "pillow"] as const;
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

/** `price` / `tiers` are this visitor's (`walkInModels.ts`); counted as `POST /api/orders` counts the line. */
const perPiece: WalkInPrice = (v, quantity) => {
  const unitPrice: number | null = mugUnitPriceMdl({ sellPrice: v.price, dealerPrice: null, priceTiers: v.tiers?.map((t) => ({ minQty: t.minQty, priceMdl: t.price })) }, quantity, "retail");
  return unitPrice == null ? null : { unitPrice, total: round2(unitPrice * quantity) };
};

export interface WalkInKindConfig {
  price: WalkInPrice;
  /** Someone signed in (a dealer) sees no prices: they are the retail ones. */
  hidePriceWhenSignedIn: boolean;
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
const studioMade = (kind: "mug" | "notebook" | "pen"): WalkInKindConfig => ({ price: perPiece, hidePriceWhenSignedIn: false, ownFiles: false, withPhotos: true, order: layoutOrder(kind) });

export const WALK_IN: Record<WalkInKind, WalkInKindConfig> = {
  mug: studioMade("mug"),
  notebook: studioMade("notebook"),
  pen: studioMade("pen"),
  thermos: {
    price: walkInThermosPrice,
    hidePriceWhenSignedIn: true,
    ownFiles: true,
    withPhotos: false,
    order: (a, quantity) => ({ quantity, thermosVariantId: a.variantId, file: { fileName: a.file.fileName, fileUrl: a.file.fileKey } }),
  },
  pillow: {
    price: walkInPillowPrice,
    hidePriceWhenSignedIn: true,
    ownFiles: true,
    withPhotos: false,
    order: (a, quantity) => ({
      quantity,
      pillowVariantId: a.variantId,
      files: [a.file, ...(a.backFile ? [a.backFile] : [])].map((f, i) => ({ side: i === 0 ? "front" : "back", fileName: f.fileName, fileUrl: f.fileKey })),
    }),
  },
};

/** Lowest price of a model and whether others of it cost more; null = no price on the card. */
export function modelPrice(product: Pick<ShopProduct, "variants">): { price: number; from: boolean } | null {
  const all: number[] = product.variants.flatMap((v) => [v.price, ...(v.tiers ?? []).map((t) => t.price)]).filter((p): p is number => p != null);
  if (all.length === 0) return null;
  const price: number = Math.min(...all);
  return { price, from: all.some((p) => p !== price) };
}
