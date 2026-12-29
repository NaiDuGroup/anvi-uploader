"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CART_MAX_QTY, lineQuantity, newLineId, type CartLine } from "@/lib/storefront/cart";
import { dispatchCart, useCart, useHydrated } from "@/lib/storefront/cartStore";
import {
  capZones,
  firstDiscountQty,
  itemZones,
  printFrame,
  printUnitPrice,
  shirtZones,
  type ShirtPrintSelection,
  type ShirtSide,
} from "@/lib/storefront/dtfPrint";
import { kindNeedsFile, simpleQuoteKind } from "@/lib/storefront/fileRules";
import { isFlatFileKind } from "@/lib/studio/document";
import { handOwnFileToStudio, isOwnFileStudioKind, ownFileForStudio } from "@/lib/studio/ownFile";
import { loadStudioShop } from "./studio/StudioShopLazy";
import { productEditorKind, productStudioKind, shopEditorPath, studioEditorPath, type ShopStudioFile } from "@/lib/storefront/design";
import { designRequestKindOf } from "@/lib/studio/designerHelp";
import { DesignerHelpButton } from "./studio/DesignerHelp";
import { formatPrice } from "@/lib/storefront/format";
import { productChips } from "@/lib/storefront/newArrivals";
import type { ShopLang, ShopT } from "@/lib/storefront/i18n";
import { buildLineLabels, describeQuoteLine } from "@/lib/storefront/lineLabels";
import { useLiveQuote, type LiveQuoteState } from "@/lib/storefront/quoteClient";
import { simpleQuoteLine } from "@/lib/storefront/quoteLine";
import {
  colorInStock,
  inStock,
  maxOrderQty,
  quoteVariantId,
  SHOP_MADE_TO_ORDER_DAYS,
  showsLowStock,
} from "@/lib/storefront/stock";
import { pillowLinePicture, pillowLosesDesign } from "@/lib/storefront/pillowCartLine";
import type {
  ShopAlsoIn,
  ShopDtfColor,
  ShopDtfItemZone,
  ShopFileRef,
  ShopPriceTier,
  ShopPrintDiscount,
  ShopPrintOption,
  ShopProduct,
  ShopQuoteLine,
  ShopVariant,
} from "@/lib/storefront/types";
import { AddedToast } from "./AddedToast";
import { pickedPrintMethod } from "@/lib/printClean/uploadCheck";
import { ArtworkUpload, type ArtworkState } from "./ArtworkUpload";
import { OptionPicker, ProductGallery, QtyStepper, StickyCtaLabel } from "./ProductBits";
import { PuzzleFormatCards, PuzzleOutlinePicture } from "./PuzzleFormatCards";
import { CubeIcon } from "./ShopIcons";
import { leadTimeText, leadTimeWithExtra } from "@/lib/storefront/leadTime";
import { shopCmSizeText, shopSizeLabel } from "@/lib/storefront/sizes";
import { useShopLang } from "./ShopLangProvider";

function defaultFrontPreset(prints: ShopPrintOption[]): string | null {
  return (prints.find((p) => /^A4/i.test(p.label)) ?? prints[prints.length - 1])?.presetId ?? null;
}

/** Bag / toy: the first zone gets the smallest format (a logo), the others none. */
function defaultItemSelection(prints: ShopPrintOption[], zones: readonly ShopDtfItemZone[]): ShirtPrintSelection {
  const smallest: string | null =
    [...prints].sort((a, b) => a.widthCm * a.heightCm - b.widthCm * b.heightCm)[0]?.presetId ?? null;
  const first = zones[0]?.side ?? "front";
  return { front: first === "front" ? smallest : null, back: first === "back" ? smallest : null };
}

/** Label of a print zone («Față», «Pe tricoul jucăriei»). */
function sideLabelOf(sides: readonly { side: string; label: string }[], side: string): string {
  return sides.find((s) => s.side === side)?.label ?? side;
}

/** Product family flags of a DTF product (none for simple products). */
function dtfFlags(product: ShopProduct) {
  const g = product.dtf?.garment;
  // An item with sizes (baby bodysuit): picked per size like a T-shirt, printed on the item's zones.
  const sizedItem: boolean = g === "item" && (product.dtf?.colors ?? []).some((c) => c.sizes.length > 1);
  return {
    isShirt: g === "tshirt",
    isCap: g === "cap",
    isItem: g === "item",
    sizedItem,
    /** Picked per size (size grid) instead of one quantity. */
    sized: g === "tshirt" || sizedItem,
    oneSize: g === "cap" || (g === "item" && !sizedItem),
  };
}

/** Selection state of the product page, fresh or from a cart line being edited. */
interface Initial {
  optionKey: string;
  /** Pillow: printed sides. */
  sides: 1 | 2;
  qty: number;
  sizeQty: Record<string, number>;
  printSel: ShirtPrintSelection;
  files: Record<string, ArtworkState | null>;
}

/** First size to pre-select: M when it can be ordered, else the first size in stock. */
function startSize(color: ShopDtfColor | undefined): string | undefined {
  if (!color) return undefined;
  const ok = color.sizes.filter((s) => inStock(color.sizeStock[s]));
  return ok.includes("M") ? "M" : ok[0];
}

/** Pieces per size kept within each size's stock (sold-out sizes dropped). */
function clampSizes(color: ShopDtfColor | undefined, sizeQty: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  if (!color) return out;
  for (const s of color.sizes) {
    const q: number = Math.min(sizeQty[s] ?? 0, maxOrderQty(color.sizeStock[s], CART_MAX_QTY));
    if (q > 0) out[s] = q;
  }
  return out;
}

/** Most pieces of one option (variant, or the only size of a cap / bag / toy colour). */
function optionMax(variant: ShopVariant | undefined, color: ShopDtfColor | undefined, oneSize: boolean): number {
  if (variant) return maxOrderQty(variant.stock, CART_MAX_QTY);
  if (oneSize && color) return maxOrderQty(color.sizeStock[color.sizes[0] ?? ""], CART_MAX_QTY);
  return CART_MAX_QTY;
}

function initialState(product: ShopProduct, line: CartLine | null): Initial {
  const prints: ShopPrintOption[] = product.dtf?.prints ?? [];
  const zones: ShopDtfItemZone[] = product.dtf?.itemZones ?? [];
  const { isCap, isItem, sizedItem } = dtfFlags(product);
  const firstVariant: ShopVariant | undefined = product.variants.find((v) => inStock(v.stock)) ?? product.variants[0];
  const firstColor: ShopDtfColor | undefined = product.dtf?.colors.find(colorInStock) ?? product.dtf?.colors[0];
  const firstKey: string = product.mode === "simple" ? (firstVariant?.id ?? "") : (firstColor?.key ?? "");
  const fresh = (): Initial => {
    const start = startSize(firstColor);
    return {
      optionKey: firstKey,
      sides: 1,
      qty: 1,
      sizeQty: start ? { [start]: 1 } : {},
      printSel: isItem ? defaultItemSelection(prints, zones) : { front: defaultFrontPreset(prints), back: null },
      files: {},
    };
  };
  if (!line) return fresh();
  const q = line.quote;
  const done = (f: ShopFileRef): ArtworkState => ({ status: "done", ref: f, px: null });
  if (q.kind === "print") return fresh();
  if (q.kind !== "dtf") {
    const id: string | null = quoteVariantId(q);
    const v = product.variants.find((x) => x.id === id);
    if (!v) return fresh();
    if (v.fabric && q.kind === "sublimation") {
      // Pillow: a file per printed side.
      const files: Record<string, ArtworkState | null> = {};
      for (const f of line.files) files[f.zone === "back" ? "back" : "front"] ??= done(f);
      return { ...fresh(), optionKey: v.id, sides: q.sides ?? 1, qty: Math.max(1, Math.min(q.quantity, optionMax(v, undefined, false))), files };
    }
    return {
      ...fresh(),
      optionKey: v.id,
      qty: Math.max(1, Math.min(q.quantity, optionMax(v, undefined, false))),
      files: line.files[0] ? { main: done(line.files[0]) } : {},
    };
  }
  const color = product.dtf?.colors.find((c) => c.garmentId === q.garmentId);
  if (!color) return fresh();
  if (isCap) {
    return {
      ...fresh(),
      optionKey: color.key,
      qty: Math.max(1, Math.min(lineQuantity(q), optionMax(undefined, color, true))),
      files: line.files[0] ? { main: done(line.files[0]) } : {},
    };
  }
  const asked: Record<string, number> = {};
  for (const s of q.sizes) asked[s.size] = s.quantity;
  const sizeQty: Record<string, number> = clampSizes(color, asked);
  const front = q.zones.find((z) => z.id !== "back")?.presetId ?? null;
  const back = q.zones.find((z) => z.id === "back")?.presetId ?? null;
  const files: Record<string, ArtworkState | null> = {};
  for (const f of line.files) {
    const zone: string = f.zone === "back" ? "back" : "front";
    if (!files[zone]) files[zone] = done(f);
  }
  if (isItem && !sizedItem) {
    return {
      ...fresh(),
      optionKey: color.key,
      qty: Math.max(1, Math.min(lineQuantity(q), optionMax(undefined, color, true))),
      printSel: { front, back },
      files,
    };
  }
  return { optionKey: color.key, sides: 1, qty: 1, sizeQty, printSel: { front, back }, files };
}

/**
 * Product page configurator. With `editId` (from «Editează» in the cart) it
 * opens that cart line's configuration and saves back into the same line.
 */
/** Server-decided extras of a product page (Studio v2). */
export interface ProductViewExtras {
  /** ANVI Studio is open for this viewer (`studioEditorAllowed`): «Creează în editor» opens the Studio. */
  studioOn?: boolean;
  /** «Помощь дизайнера» price (admin Settings), null = not set; mugs and pens only. */
  designerPriceLei?: number | null;
  /** Opened from a seasonal section: its picture first, its templates first in the Studio. */
  occasion?: ShopAlsoIn | null;
}

export function ProductView({
  product,
  editId = null,
  extras = {},
}: {
  product: ShopProduct;
  editId?: string | null;
  extras?: ProductViewExtras;
}) {
  const lines = useCart();
  const hydrated = useHydrated();
  const editLine: CartLine | null =
    editId && hydrated ? (lines.find((l) => l.id === editId && l.slug === product.slug) ?? null) : null;
  return <ProductEditor key={editLine?.id ?? "new"} product={product} editLine={editLine} extras={extras} />;
}

function ProductEditor({ product, editLine, extras }: { product: ShopProduct; editLine: CartLine | null; extras: ProductViewExtras }) {
  const { t, lang, href, paymentLive, payOnDelivery } = useShopLang();
  const router = useRouter();
  const init = useMemo(() => initialState(product, editLine), [product, editLine]);

  // ─── Selection state ────────────────────────────────────────────────────
  const optionKeys: string[] =
    product.mode === "simple" ? product.variants.map((v) => v.id) : (product.dtf?.colors.map((c) => c.key) ?? []);
  const [optionKey, setOptionKeyRaw] = useState<string>(init.optionKey);
  const [qty, setQty] = useState(init.qty);
  const [sidesPicked, setSides] = useState<1 | 2>(init.sides);
  const [sizeQty, setSizeQty] = useState<Record<string, number>>(init.sizeQty);
  const prints: ShopPrintOption[] = useMemo(() => product.dtf?.prints ?? [], [product.dtf]);
  const [printSel, setPrintSel] = useState<ShirtPrintSelection>(init.printSel);
  const [files, setFiles] = useState<Record<string, ArtworkState | null>>(init.files);
  const [added, setAdded] = useState(false);
  /** Which validation message was asked for; it only shows while it is still true. */
  const [hint, setHint] = useState<"sizes" | "zones" | "file" | null>(null);

  const variant = product.variants.find((v) => v.id === optionKey) ?? product.variants[0];
  const color = product.dtf?.colors.find((c) => c.key === optionKey) ?? product.dtf?.colors[0];
  const { isShirt, isCap, isItem, sized, oneSize } = dtfFlags(product);
  const pillow: boolean = variant?.fabric != null;
  /** The back is offered where its price is on the stock card. */
  const sides: 1 | 2 = pillow && variant?.secondSidePrice != null ? sidesPicked : 1;
  const zonesOfItem: ShopDtfItemZone[] = useMemo(() => product.dtf?.itemZones ?? [], [product.dtf]);
  /** Print zones the visitor picks formats for: T-shirt front / back, or the item's own. */
  const printSides: { side: ShirtSide; label: string }[] = isItem
    ? zonesOfItem.map((z) => ({ side: z.side, label: z.label }))
    : [
        { side: "front", label: t("zoneFront") },
        { side: "back", label: t("zoneBack") },
      ];

  const labels = useMemo(() => buildLineLabels([product]), [product]);

  const sizesPicked: number = color ? color.sizes.reduce((s, size) => s + (sizeQty[size] ?? 0), 0) : 0;
  const noSizes: boolean = sized && sizesPicked === 0;
  const noZones: boolean = (isShirt || isItem) && printSel.front == null && printSel.back == null;

  // ─── Quote line ────────────────────────────────────────────────────────
  const quoteLine: ShopQuoteLine | null = useMemo(() => {
    if (product.mode === "simple") {
      if (!variant || !product.simpleKind) return null;
      return simpleQuoteLine(product.simpleKind, variant, qty, sides);
    }
    if (!color || !product.dtf) return null;
    if (isCap) {
      const zone = product.dtf.fixedZone ?? { widthCm: 9, heightCm: 5 };
      return { kind: "dtf", garmentId: color.garmentId, sizes: [{ size: color.sizes[0] ?? "—", quantity: qty }], zones: capZones(zone) };
    }
    const sizes = color.sizes.filter((s) => (sizeQty[s] ?? 0) > 0).map((s) => ({ size: s, quantity: sizeQty[s]! }));
    if (isItem) {
      const zones = itemZones(printSel, zonesOfItem, prints);
      if (zones.length === 0) return null;
      if (sized) return sizes.length ? { kind: "dtf", garmentId: color.garmentId, sizes, zones } : null;
      return { kind: "dtf", garmentId: color.garmentId, sizes: [{ size: color.sizes[0] ?? "—", quantity: qty }], zones };
    }
    const zones = shirtZones(printSel, prints);
    if (sizes.length === 0 || zones.length === 0) return null;
    return { kind: "dtf", garmentId: color.garmentId, sizes, zones };
  }, [product, variant, color, isCap, isItem, sized, zonesOfItem, qty, sides, sizeQty, printSel, prints]);

  const quote = useLiveQuote(quoteLine, lang);

  // ─── Stock ─────────────────────────────────────────────────────────────
  /** Most pieces of the picked option (variant / cap colour); 0 = sold out. */
  const maxQty: number = optionMax(product.mode === "simple" ? variant : undefined, color, oneSize);
  const optionSoldOut: boolean = product.mode === "simple" || oneSize ? maxQty === 0 : color ? !colorInStock(color) : false;
  /** Balance shown under the quantity («Disponibil: N buc.») — simple products, caps, bags and toys. */
  const optionStock: number | null | undefined =
    product.mode === "simple" ? variant?.stock : oneSize && color ? color.sizeStock[color.sizes[0] ?? ""] : undefined;
  /** Another option: the quantity (or each size) shrinks to what it has in stock. */
  const setOptionKey = (key: string) => {
    setOptionKeyRaw(key);
    if (product.mode === "simple") {
      const max: number = optionMax(product.variants.find((v) => v.id === key), undefined, false);
      if (max > 0 && qty > max) setQty(max);
      return;
    }
    const next = product.dtf?.colors.find((c) => c.key === key);
    if (oneSize) {
      const max: number = optionMax(undefined, next, true);
      if (max > 0 && qty > max) setQty(max);
      return;
    }
    const kept = clampSizes(next, sizeQty);
    const start = startSize(next);
    setSizeQty(Object.keys(kept).length || !start ? kept : { [start]: 1 });
  };
  // ─── Made to order (balance 0; a label only, the stock switch decides what can be ordered) ───
  const mtoDays: number = product.madeToOrderDays ?? SHOP_MADE_TO_ORDER_DAYS;
  const madeToOrder: boolean =
    product.mode === "simple"
      ? variant?.madeToOrder === true
      : !color
        ? false
        : oneSize
          ? (color.madeToOrderSizes ?? []).includes(color.sizes[0] ?? "")
          : color.sizes.some((sz) => (sizeQty[sz] ?? 0) > 0 && (color.madeToOrderSizes ?? []).includes(sz));
  const soldOutNow: boolean = !product.available || optionSoldOut;
  const pieces: number = quoteLine ? lineQuantity(quoteLine) : sized ? sizesPicked : qty;

  // ─── Files ─────────────────────────────────────────────────────────────
  /** One file per printed zone (T-shirt, bag, toy); else one file. */
  const perZone: boolean = isShirt || isItem;
  const zoneKeys: string[] = perZone
    ? (["front", "back"] as const).filter((z) => printSel[z] != null && printSides.some((s) => s.side === z))
    : pillow
      ? sides === 2
        ? ["front", "back"]
        : ["front"]
      : ["main"];
  const uploading: boolean = zoneKeys.some((z) => files[z]?.status === "uploading");
  const doneFiles: ShopFileRef[] = zoneKeys.flatMap((z) => {
    const f = files[z];
    return f?.status === "done" ? [{ ...f.ref, ...(perZone || (pillow && sides === 2) ? { zone: z } : {}) }] : [];
  });

  const ownImages: string[] = (product.mode === "simple" ? variant?.images : color?.images) ?? [];
  const seasonal: string | null = extras.occasion && optionKey === optionKeys[0] ? (extras.occasion.image ?? null) : null;
  const images: string[] = seasonal ? [seasonal, ...ownImages] : ownImages;
  const lifestyleImages: string[] = (product.mode === "simple" ? variant?.lifestyleImages : color?.lifestyleImages) ?? [];

  /** Mug / notebook / pen / UV item: the order needs a design file (same rule as the checkout API). */
  const needsFile: boolean = product.simpleKind != null && kindNeedsFile(simpleQuoteKind(product.simpleKind));
  const noFile: boolean = needsFile && (doneFiles.length === 0 || (pillow && doneFiles.length < zoneKeys.length));
  /** The line's own files, untouched (its design / Studio file still belongs to it). */
  const sameFiles: boolean = editLine != null && doneFiles.length > 0 && doneFiles.length === editLine.files.length && doneFiles.every((f, i) => f.fileKey === editLine.files[i]?.fileKey);

  // ─── Add to cart ───────────────────────────────────────────────────────
  /**
   * The line's design was made and approved in the Studio on another colour / size than the one picked here,
   * and its print file is still attached: saving would order the old print on the new body. The Studio
   * redraws it on the new one and asks for a new approval.
   */
  const redoFrom: ShopVariant | null =
    editLine?.design?.studio && product.mode === "simple" && doneFiles[0] != null && doneFiles[0].fileKey === editLine.files[0]?.fileKey && quoteVariantId(editLine.quote) !== variant?.id
      ? (product.variants.find((v) => v.id === quoteVariantId(editLine.quote)) ?? null)
      : null;
  /**
   * «Repetă comanda»: the line has the Studio's print file of an earlier order but not its design, so nothing
   * can redraw it for another colour / size. Saving is blocked while that file stays: a new design in the
   * Studio for this one, or an own upload.
   */
  const keptStudioFile: ShopStudioFile | null =
    editLine?.studioFile && (doneFiles.length === 1 || sameFiles) && doneFiles[0]!.fileKey === editLine.files[0]?.fileKey
      ? editLine.studioFile
      : // Pillow: the back was taken off or an own file added to a Studio front — its print still fits that cover only.
        pillow && editLine?.design?.studio?.variantId && !sameFiles && doneFiles[0] != null && doneFiles[0].fileKey === editLine.files[0]?.fileKey
        ? { editor: editLine.design.editor, variantId: editLine.design.studio.variantId }
        : null;
  const fileFor: string | null =
    keptStudioFile && product.mode === "simple" && variant && keptStudioFile.variantId !== variant.id
      ? (product.variants.find((v) => v.id === keptStudioFile.variantId)?.label ?? editLine?.optionsText ?? "")
      : null;
  /**
   * Pillow: saving would leave a Studio design as bare print files (a side added or taken off here): say so
   * first, with the way to do the same in the editor.
   */
  const losesDesign: boolean = pillow && redoFrom == null && fileFor == null && pillowLosesDesign(editLine, doneFiles, sameFiles);
  const redesign = () => {
    if (!editLine || !keptStudioFile || !variant) return;
    const kind = extras.studioOn ? productStudioKind(product) : null;
    if (!kind) {
      document.getElementById("shop-artwork")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (qty !== lineQuantity(editLine.quote)) dispatchCart({ type: "setQty", id: editLine.id, quantity: qty });
    router.push(href(studioEditorPath(kind, { slug: product.slug, variant: variant.id, edit: editLine.id, fresh: true })));
  };
  const redoDesign = () => {
    if (!redoFrom || !editLine?.design || !variant) return;
    // The quantity picked here goes along (the approval step starts from the line's).
    if (qty !== lineQuantity(editLine.quote)) dispatchCart({ type: "setQty", id: editLine.id, quantity: qty });
    router.push(href(studioEditorPath(editLine.design.editor, { slug: product.slug, variant: variant.id, edit: editLine.id, step: "verify" })));
  };
  const canAdd: boolean =
    quoteLine != null && product.available && !optionSoldOut && !uploading && !(quote.status === "done" && !quote.line.ok);
  const [drawing, setDrawing] = useState(false);
  const addToCart = async () => {
    if (!product.available || optionSoldOut || drawing) return;
    if (redoFrom) return redoDesign();
    if (fileFor != null) return redesign();
    if (!quoteLine) {
      setHint(noSizes ? "sizes" : "zones");
      return;
    }
    if (uploading) return;
    if (noFile) {
      setHint("file");
      document.getElementById("shop-artwork")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const text = describeQuoteLine(quoteLine, labels, t);
    let picture: string | null = images[0] ?? product.image;
    if (pillow && variant?.fabric && doneFiles[0] && !sameFiles) {
      // The customer's own front, never our sample photo; a Studio front keeps the picture it has.
      const front: ShopFileRef = doneFiles[0];
      setDrawing(true);
      const own: string | null = front.thumb ? await import("./pillowCartPicture").then((m) => m.pillowCartPicture(front.thumb!, variant.fabric!)).catch(() => null) : null;
      setDrawing(false);
      picture = pillowLinePicture(front, own, editLine, picture);
    } else if (pillow && sameFiles && editLine && quoteVariantId(editLine.quote) === variant?.id) picture = editLine.image;
    // Puzzle, mouse pad: the customer's own picture in the cart, not our sample photo.
    else if (isFlatFileKind(product.studioKind) && doneFiles[0]?.thumb && !sameFiles) picture = doneFiles[0].thumb;
    else if (isFlatFileKind(product.studioKind) && sameFiles && editLine) picture = editLine.image;
    const line: CartLine = {
      id: editLine?.id ?? newLineId(),
      slug: product.slug,
      title: text?.title ?? product.name,
      optionsText: text?.optionsText ?? "",
      image: picture,
      quote: quoteLine,
      files: doneFiles,
      ...(perZone && doneFiles.length
        ? { note: doneFiles.map((f) => `${sideLabelOf(printSides, f.zone === "back" ? "back" : "front")}: ${f.fileName}`).join("; ") }
        : {}),
      lastTotal: quote.status === "done" && quote.line.ok ? quote.line.total : null,
      // An editor-made line keeps its design while its print file stays (a new upload replaces the design).
      ...(editLine?.design && sameFiles
        ? { design: editLine.design, image: editLine.image }
        : {}),
      ...(keptStudioFile ? { studioFile: keptStudioFile } : {}),
      addedAt: editLine?.addedAt ?? Date.now(),
    };
    setHint(null);
    if (editLine) {
      dispatchCart({ type: "update", line });
      router.push(href("/shop/cos"));
      return;
    }
    if (!dispatchCart({ type: "add", line })) return;
    setAdded(true);
    window.setTimeout(() => setAdded(false), 4000);
  };

  // ─── Print frame on the T-shirt photo ──────────────────────────────────
  const frontPrint = prints.find((p) => p.presetId === printSel.front);
  // A puzzle format without photos yet (the heart, the magnetic one): its outline to scale, not an empty square.
  const overlay =
    isShirt && frontPrint ? (
      <PrintFrame print={frontPrint} side="front" />
    ) : product.studioKind === "puzzle" && images.length === 0 && variant ? (
      <PuzzleOutlinePicture variant={variant} />
    ) : null;

  const priceTotal: number | null =
    quote.status === "done" && quote.line.ok
      ? quote.line.total
      : quote.status === "loading" && quote.previous?.ok
        ? quote.previous.total
        : null;

  const hintText: string | null =
    hint === "sizes" && noSizes
      ? t("chooseAtLeastOneSize")
      : hint === "zones" && noZones
        ? t("chooseAtLeastOneZone")
        : hint === "file" && noFile && !uploading
          ? t(pillow && sides === 2 ? "pillowFileNeeded" : "fileRequired")
          : null;
  /** Why there is no price yet (shown instead of «…»). */
  const idleHint: string | null = quoteLine ? null : noSizes ? t("chooseAtLeastOneSize") : noZones ? t("chooseWhereToPrint") : null;

  const tiers: ShopPriceTier[] | undefined = product.mode === "simple" ? variant?.tiers : color?.tiers;
  const tiered: boolean = product.unitFrom != null;
  /** Price of one piece (the first run tier): the main price in the header, «de la …/buc. la tiraj» below it. */
  const onePiecePrice: number | null = tiers?.find((tier) => tier.minQty <= 1)?.price ?? null;
  const addLabel: string = redoFrom ? t("redoDesignCta", { to: variant?.label ?? "" }) : fileFor != null ? t("studioFileCta", { to: variant?.label ?? "" }) : editLine ? t("updateInCart") : t("addToCart");
  /** «Creează în editor»: the storefront's own editor, on the picked colour (its cart, its checkout). */
  // Studio v2: viewers with the Studio flag (staff / tester / SHOP_STUDIO_EDITOR=1) get ANVI Studio — on every
  // mug / pen it can design (`studioKind` too) — everyone else the old editor, only where it exists.
  const studioKind = extras.studioOn ? productStudioKind(product) : null;
  const editorKind = studioKind ?? productEditorKind(product);
  /** One exact layout size of this product (`lineArtwork.ts`): mugs, notebooks, pens; UV items whose card fixes the print. */
  const exactLayoutCm: { widthCm: number; heightCm: number } | null =
    product.mode !== "simple" || pillow
      ? null
      : product.simpleKind === "mug" || product.simpleKind === "notebook" || product.simpleKind === "pen"
        ? (variant?.layoutCm ?? product.printAreaCm)
        : product.simpleKind === "uvItem" && variant && !variant.uvZone
          ? (variant.uvPrintCm ?? null)
          : // A mouse pad's print file: a photo of another shape goes to the editor (`mousePad` of the upload box).
            product.studioKind === "mousepad"
            ? (variant?.printCm ?? null)
            : null;
  const editorLink: string | null = editorKind
    ? href(
        (studioKind ? studioEditorPath : shopEditorPath)(editorKind, {
          slug: product.slug,
          variant: product.mode === "simple" ? optionKey : null,
          ...(sides === 2 ? { sides } : {}),
          ...(extras.occasion ? { occasion: extras.occasion.occasion } : {}),
        }),
      )
    : null;
  /**
   * «Ajustează în editor» on a refused file: a mug / notebook / pen / thermos opens the Studio with that file over
   * the whole print area, to frame it, see it in 3D and approve it (`ownFile.ts`). The page is left in-app (a full
   * load would lose the file); other products open their editor as before.
   */
  const openToFit = (file: File | null) => {
    if (!editorLink) return;
    if (studioKind && isOwnFileStudioKind(studioKind)) {
      // A file the editor cannot open (or none): the Studio opens and says to upload it again there.
      const ready: File | null = file ? ownFileForStudio(file) : null;
      if (ready) handOwnFileToStudio(studioKind, product.slug, ready, exactLayoutCm);
      router.push(
        href(
          studioEditorPath(studioKind, {
            slug: product.slug,
            variant: product.mode === "simple" ? optionKey : null,
            fresh: true,
            own: ready || !file ? "1" : "type",
            ...(extras.occasion ? { occasion: extras.occasion.occasion } : {}),
          }),
        ),
      );
      return;
    }
    window.location.assign(editorLink);
  };

  // «Помощь дизайнера» stays with the Studio flag (staff / testers) until the owner switches Studio on for everyone.
  const designerKind = extras.studioOn ? designRequestKindOf(product) : null;
  // Automatic «Nou» (first arrival ≤ 30 days, in stock) and the product's own badge, never «Nou» twice.
  const chips = productChips(product, t("newBadge"));

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
      <div className="lg:sticky lg:top-4">
        <ProductGallery key={optionKey} images={images} lifestyle={lifestyleImages} alt={`${product.name} — ${variant?.label ?? color?.label ?? ""}`} overlay={overlay} />
        {isShirt ? <p className="mt-2 text-sm text-(--muted2)">{t("printFrameHint")}</p> : null}
      </div>

      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          {chips.badge || chips.isNew ? (
            <span className="flex flex-wrap gap-1.5">
              {chips.isNew ? (
                <span className="rounded-full bg-(--gold) px-2.5 py-1 text-xs font-bold text-(--ink)">{t("newBadge")}</span>
              ) : null}
              {chips.badge ? (
                <span className="rounded-full bg-(--gold) px-2.5 py-1 text-xs font-bold text-(--ink)">{chips.badge}</span>
              ) : null}
            </span>
          ) : null}
          <h1 className="m-0 text-[26px] leading-tight font-extrabold sm:text-4xl">{product.name}</h1>
          {product.unitFrom != null ? (
            onePiecePrice != null && onePiecePrice > product.unitFrom ? (
              <span className="flex flex-col gap-0.5">
                <span className="text-xl font-extrabold">{t("perPiece", { price: formatPrice(onePiecePrice, lang) })}</span>
                <span className="text-sm font-semibold text-(--gold-ink)">
                  {t("fromPerPiece", { price: formatPrice(product.unitFrom, lang) })}
                </span>
              </span>
            ) : (
              <span className="text-base font-bold text-(--gold-ink)">
                {t("fromPerPiece", { price: formatPrice(product.unitFrom, lang) })}
              </span>
            )
          ) : null}
          <p className="m-0 text-base leading-relaxed text-(--muted)">{product.description}</p>
          {editLine ? (
            <p role="status" className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm font-semibold text-(--warn)">
              {t("editingLine")}
            </p>
          ) : null}
        </div>

        {product.studioKind === "puzzle" && product.mode === "simple" && product.variants.length > 1 ? (
          // Puzzle formats: a card each with the blank to scale, size, pieces and price.
          <PuzzleFormatCards
            title={t("puzzleSize", { name: variant?.label ?? "" })}
            choices={product.variants.map((v) => ({
              key: v.id,
              label: v.label,
              blankCm: v.blankCm ?? v.printCm ?? null,
              shape: v.shape ?? null,
              price: v.price != null ? formatPrice(v.price, lang) : null,
              ...(inStock(v.stock) ? {} : { disabled: true, disabledLabel: t("optionOutOfStock", { name: v.label }) }),
            }))}
            value={optionKey}
            onChange={setOptionKey}
          />
        ) : product.studioKind === "mousepad" && product.variants.length === 1 ? (
          // One pad: nothing to choose, its size said.
          <p className="m-0 text-[15px] font-bold" data-shop-mousepad-size>
            {t("mousepadSize", { size: variant?.label ?? "" })}
          </p>
        ) : optionKeys.length > 0 ? (
          <OptionPicker
            chips={pillow}
            title={
              pillow
                ? t("pillowFabric", { name: variant?.label ?? "" })
                : product.studioKind === "puzzle"
                ? t("puzzleSize", { name: variant?.label ?? "" })
                : product.mode === "simple" && new Set(product.variants.map((v) => v.hex)).size === 1 && product.variants.length > 1
                ? t("variantWithName", { name: variant?.label ?? "" })
                : t("colorWithName", { name: (product.mode === "simple" ? variant?.label : color?.label) ?? "" })
            }
            options={
              product.mode === "simple"
                ? product.variants.map((v) => ({
                    key: v.id,
                    label: v.label,
                    hex: v.hex,
                    disabled: !inStock(v.stock),
                    disabledLabel: t("optionOutOfStock", { name: v.label }),
                  }))
                : (product.dtf?.colors ?? []).map((c) => ({
                    key: c.key,
                    label: c.label,
                    hex: c.hex,
                    disabled: !colorInStock(c),
                    disabledLabel: t("optionOutOfStock", { name: c.label }),
                  }))
            }
            value={optionKey}
            onChange={setOptionKey}
          />
        ) : null}

        {variant?.shape === "heart" ? (
          <p className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm leading-snug font-semibold text-(--warn)" data-shop-puzzle-heart>
            {t("puzzleHeartNote")}
          </p>
        ) : null}

        {pillow && variant ? <PillowOptions variant={variant} sides={sides} onSides={setSides} t={t} lang={lang} /> : null}

        {sized && color ? (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-[15px] font-bold">{isShirt ? t("sizeShirt") : t("sizeItem")}</legend>
            {isShirt ? <span className="text-sm text-(--muted2)">{t("sizeShirtHint")}</span> : null}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {color.sizes.map((s) => {
                const q: number = sizeQty[s] ?? 0;
                const left: number | undefined = color.sizeStock[s];
                const soldOut: boolean = !inStock(left);
                return (
                  <div
                    key={s}
                    className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-xl border-[1.5px] py-1.5 pr-1.5 pl-3 ${q > 0 ? "border-(--ink)" : "border-(--line)"} ${soldOut ? "opacity-60" : ""}`}
                  >
                    <span className="flex min-w-0 flex-col">
                      <b className={`text-[15px] ${soldOut ? "line-through" : ""}`}>{shopSizeLabel(s, lang)}</b>
                      {soldOut ? (
                        <span className="text-xs text-(--muted2)">{t("outOfStock")}</span>
                      ) : showsLowStock(left) ? (
                        <span className="text-xs font-semibold text-(--warn)">{t("stockLeft", { n: left })}</span>
                      ) : color.madeToOrderSizes?.includes(s) ? (
                        <span className="text-xs font-semibold text-(--warn)">{t("madeToOrder", { days: mtoDays })}</span>
                      ) : null}
                    </span>
                    <QtyStepper
                      size="sm"
                      min={0}
                      max={maxOrderQty(left, CART_MAX_QTY)}
                      value={q}
                      label={
                        soldOut
                          ? `${t("sizeShirt")}: ${shopSizeLabel(s, lang)} — ${t("outOfStock")}`
                          : `${t("sizeShirt")}: ${shopSizeLabel(s, lang)}`
                      }
                      onChange={(v) => setSizeQty((m) => ({ ...m, [s]: v }))}
                    />
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {isShirt || isItem ? (
          <ShirtPrintPicker
            prints={prints}
            sides={printSides}
            value={printSel}
            onChange={setPrintSel}
            pieces={Math.max(1, sized ? sizesPicked : qty)}
            discount={product.dtf?.printDiscount ?? null}
            pressFeeMdl={product.dtf?.pressFeeMdl ?? 0}
            lang={lang}
            t={t}
          />
        ) : null}
        {isCap ? <p className="m-0 rounded-xl bg-(--soft) px-4 py-3 text-sm font-semibold">{t("capLogo")}</p> : null}

        <div id="shop-artwork" className="flex flex-col gap-2.5">
          <b className="text-[15px]">{t("design")}</b>
          <div className={`grid gap-3 ${editorLink ? "sm:grid-cols-2" : ""}`}>
            {editorLink ? (
              <Link
                href={editorLink}
                // Its code comes along with the page, not after it.
                onClick={() => studioKind && void loadStudioShop().catch(() => undefined)}
                aria-label={`${t("createInEditor")} — ${product.name}`}
                aria-describedby="shop-editor-note"
                className="flex flex-col gap-1.5 rounded-[14px] border-2 border-(--ink) p-4 no-underline"
              >
                <b className="flex items-center gap-2">
                  <CubeIcon size={20} /> {t("createInEditor")}
                </b>
                <span className="text-sm leading-snug text-(--muted)">{t(product.studioKind === "puzzle" ? "puzzleEditorText" : product.studioKind === "mousepad" ? "mousepadEditorText" : "createInEditorText")}</span>
                <span id="shop-editor-note" className="text-xs leading-snug text-(--muted2)">
                  {t("editorNote")}
                </span>
              </Link>
            ) : null}
            {zoneKeys.map((z) => {
              const p = z === "back" ? prints.find((x) => x.presetId === printSel.back) : z === "front" ? frontPrint : null;
              const cm = p ? { widthCm: p.widthCm, heightCm: p.heightCm } : isCap ? (product.dtf?.fixedZone ?? null) : (variant?.layoutCm ?? variant?.printCm ?? product.printAreaCm);
              return (
                <ArtworkUpload
                  key={z}
                  label={perZone ? t("zoneFile", { zone: sideLabelOf(printSides, z) }) : pillow && sides === 2 ? t(z === "back" ? "pillowFileBack" : "pillowFileFront") : t("uploadOwn")}
                  pillow={pillow}
                  pillowMaxNote={z === zoneKeys[0]}
                  imagesOnly={product.imagesOnly === true}
                  exact={isFlatFileKind(product.studioKind)}
                  mousePad={product.studioKind === "mousepad"}
                  shape={product.studioKind === "puzzle" ? (variant?.shape ?? null) : null}
                  value={files[z] ?? null}
                  onChange={(next) => setFiles((m) => ({ ...m, [z]: next }))}
                  printCm={cm}
                  // UV prints straight on the product: its colour shows around the design (RADEK / AKEBIA are white outside).
                  bodyHex={product.simpleKind === "uvItem" && !product.studioColorInside ? (variant?.hex ?? null) : null}
                  // Also a thermos published from its stock card: a long print runs from the lid.
                  lidEnd={product.studioKind === "thermos" || (product.category === "termosuri" && cm != null && cm.widthCm >= cm.heightCm * 3)}
                  printLabel={p ? p.label : cm ? shopCmSizeText(cm.widthCm, cm.heightCm, lang) : ""}
                  // One exact layout size (the server refuses another): mugs, notebooks, pens and UV items whose
                  // card fixes the print (`lineArtwork.ts`); the editor fits a picture that is not.
                  exactCm={z === zoneKeys[0] ? exactLayoutCm : null}
                  onFit={editorLink ? (file) => openToFit(file) : undefined}
                  printMethod={pickedPrintMethod(product.dtf ? "dtf_apparel" : product.simpleKind === "uvItem" ? "uv_print" : product.simpleKind)}
                />
              );
            })}
          </div>
          {designerKind ? (
            <DesignerHelpButton
              priceLei={extras.designerPriceLei}
              target={{
                kind: designerKind,
                slug: product.slug,
                variant: variant?.label ?? color?.label ?? null,
                productName: product.name,
                source: "product",
              }}
            />
          ) : null}
          {needsFile ? (
            // Shown until a file is uploaded.
            noFile ? (
              <span className={`text-sm ${hint === "file" ? "font-semibold text-(--err)" : "text-(--muted2)"}`}>
                {hint === "file" ? t(pillow && sides === 2 ? "pillowFileNeeded" : "fileRequired") : t("fileRequiredNote")}
              </span>
            ) : null
          ) : (
            // DTF: the order may be placed without a file (the checkout API accepts it).
            <span className="text-sm text-(--muted2)">{t("uploadLater")}</span>
          )}
        </div>

        {!sized ? (
          <div className="flex flex-wrap items-center gap-4">
            <b className="text-[15px]">{t("quantity")}</b>
            <QtyStepper value={qty} onChange={setQty} max={Math.max(1, maxQty)} label={t("quantity")} />
            {optionSoldOut ? (
              <span className="text-sm font-semibold text-(--err)">{t("outOfStock")}</span>
            ) : showsLowStock(optionStock) ? (
              <span className="text-sm font-semibold text-(--warn)">{t("stockLeft", { n: optionStock })}</span>
            ) : madeToOrder ? (
              <span className="text-sm font-semibold text-(--warn)">{t("madeToOrder", { days: mtoDays })}</span>
            ) : null}
            {tiered ? (
              <span className="text-sm text-(--muted2)">
                {t("bulkHint")} <Link href={href("/shop/companii")}>{t("bulkLink")}</Link>
              </span>
            ) : null}
          </div>
        ) : null}

        {tiers && tiers.length > 0 ? (
          <TierTable
            tiers={tiers}
            qty={pieces}
            title={isShirt ? t("tierTitleShirt") : t("tierTitle")}
            note={isShirt ? printDiscountNote(product.dtf?.printDiscount ?? null, t) : t("tierNote")}
            t={t}
            lang={lang}
          />
        ) : null}

        <div className="flex flex-col gap-3.5 rounded-2xl bg-(--soft) p-5">
          {!product.available ? (
            <div role="status" className="flex flex-col gap-1">
              <b className="text-lg">{t("productUnavailable")}</b>
              <span className="text-sm text-(--muted)">{t("productUnavailableText")}</span>
            </div>
          ) : (
            <PriceLine quote={quote} total={priceTotal} pieces={pieces} idleHint={idleHint} t={t} lang={lang} />
          )}
          {hintText ? (
            <p role="alert" className="m-0 text-sm font-semibold text-(--err)">
              {hintText}
            </p>
          ) : null}
          {redoFrom ? (
            <p role="status" className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm font-semibold text-(--warn)" data-shop-redo-note>
              {t("redoDesignNote", { from: redoFrom.label, to: variant?.label ?? "" })}
            </p>
          ) : null}
          {losesDesign && editLine?.design ? (
            <p role="status" className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm font-semibold text-(--warn)" data-shop-loses-design>
              {t("pillowDesignLost")}{" "}
              <Link href={href(studioEditorPath(editLine.design.editor, { slug: product.slug, variant: variant?.id, edit: editLine.id }))} className="underline">
                {t("pillowOpenEditor")}
              </Link>
            </p>
          ) : null}
          {fileFor != null ? (
            <p role="status" className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm font-semibold text-(--warn)" data-shop-studio-file-note>
              {t("studioFileNote", { from: fileFor, to: variant?.label ?? "" })}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => void addToCart()}
            data-shop-redo-design={redoFrom || fileFor != null ? "" : undefined}
            disabled={(!canAdd && quoteLine != null) || !product.available || optionSoldOut}
            className="shop-btn-dark hidden rounded-xl bg-(--ink) py-4 text-[17px] font-extrabold disabled:opacity-50 md:block"
          >
            {!product.available ? t("productUnavailable") : added ? `✓ ${t("addedToCart")}` : addLabel}
          </button>
          <AddedNote added={added} t={t} />
          <AddedToast show={added} />
          <div className="flex flex-col gap-2 text-sm text-(--muted)">
            {/* Sold out: no term and no «we bring it in for you» next to «out of stock». */}
            {soldOutNow ? null : <span>{madeToOrder ? leadTimeText(leadTimeWithExtra(mtoDays), t, "product") : t("readyIn")}</span>}
            {madeToOrder && !soldOutNow ? (
              <span role="note" className="font-semibold text-(--warn)">
                {t("madeToOrderNote", { days: mtoDays })}
              </span>
            ) : null}
            <span>{t("deliveryLine")}</span>
            <span>{t(paymentLive ? "paymentLine" : payOnDelivery ? "paymentLineOnDelivery" : "paymentLineSoon")}</span>
          </div>
        </div>
      </div>

      {/* Phone: sticky add-to-cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-(--line) bg-white px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:hidden">
        {!sized && product.available ? (
          <QtyStepper value={qty} onChange={setQty} max={Math.max(1, maxQty)} label={t("quantity")} />
        ) : null}
        <button
          type="button"
          onClick={() => void addToCart()}
          disabled={(!canAdd && quoteLine != null) || !product.available || optionSoldOut}
          className="shop-btn-dark @container min-h-12 flex-1 rounded-xl bg-(--ink) px-3 py-1 text-base font-extrabold disabled:opacity-50"
        >
          <StickyCtaLabel
            label={
              !product.available
                ? t("productUnavailable")
                : added
                  ? `✓ ${t("addedToCart")}`
                  : editLine
                    ? addLabel
                    : t("addToCartShort")
            }
            price={product.available && !added && priceTotal != null ? formatPrice(priceTotal, lang) : null}
          />
        </button>
      </div>
    </div>
  );
}

function printDiscountNote(discount: ShopPrintDiscount | null, t: ShopT): string {
  if (!discount?.steps.length) return t("tierNote");
  const list: string = discount.steps.map((s) => t("printDiscountStep", { pct: s.pct, n: s.minQty })).join(", ");
  return t("tierPrintNote", { list });
}

function AddedNote({ added, t }: { added: boolean; t: ShopT }) {
  const { href } = useShopLang();
  return (
    <p aria-live="polite" className={`m-0 text-sm font-semibold ${added ? "" : "sr-only"}`}>
      {added ? (
        <>
          ✓ {t("addedToCart")} — <Link href={href("/shop/cos")}>{t("goToCart")}</Link>
        </>
      ) : null}
    </p>
  );
}

/** Run-size price table (pens, caps, T-shirt item price); the row for `qty` is bold. */
export function TierTable({
  tiers,
  qty,
  title,
  note,
  t,
  lang,
}: {
  tiers: ShopPriceTier[];
  qty: number;
  title: string;
  note: string;
  t: ShopT;
  lang: ShopLang;
}) {
  return (
    <div className="flex flex-col gap-2">
      <b className="text-[15px]">{title}</b>
      <table className="w-full max-w-sm border-collapse text-sm">
        <thead>
          <tr className="text-left text-(--muted2)">
            <th className="py-1 pr-4 font-semibold">{t("tierQty")}</th>
            <th className="py-1 text-right font-semibold">{t("tierPrice")}</th>
          </tr>
        </thead>
        <tbody>
          {tiers.map((tier) => {
            const current: boolean = qty >= tier.minQty && (tier.maxQty == null || qty <= tier.maxQty);
            const range: string =
              tier.maxQty == null
                ? t("tierFrom", { from: tier.minQty })
                : tier.maxQty === tier.minQty
                  ? String(tier.minQty)
                  : t("tierRange", { from: tier.minQty, to: tier.maxQty });
            return (
              <tr key={tier.minQty} className={`border-t border-(--line) ${current ? "font-bold" : ""}`} aria-current={current || undefined}>
                <td className="py-1 pr-4 tabular-nums">{range}</td>
                <td className="py-1 text-right tabular-nums">{formatPrice(tier.price, lang)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <span className="text-xs text-(--muted2)">{note}</span>
    </div>
  );
}

/** Pillow: one or both sides, the size of the print and what the cloth does to it. */
function PillowOptions({ variant, sides, onSides, t, lang }: { variant: ShopVariant; sides: 1 | 2; onSides: (s: 1 | 2) => void; t: ShopT; lang: ShopLang }) {
  const extra: number | null = variant.secondSidePrice ?? null;
  const note: string | null = variant.fabric === "linen" ? t("pillowLinenNote") : variant.fabric === "sequin" ? t("pillowSequinNote") : null;
  const chip = (on: boolean) => `min-h-11 rounded-[10px] border-[1.5px] px-4 font-bold ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white"}`;
  return (
    <div className="flex flex-col gap-3" data-shop-pillow={variant.fabric}>
      {note ? <p className="m-0 rounded-xl bg-(--soft) px-4 py-2.5 text-sm">{note}</p> : null}
      {extra != null ? (
        <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
          <legend className="mb-2.5 p-0 text-[15px] font-bold">{t("pillowSides")}</legend>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" aria-pressed={sides === 1} className={chip(sides === 1)} onClick={() => onSides(1)}>
              {t("pillowOneSide")}
            </button>
            <button type="button" aria-pressed={sides === 2} className={chip(sides === 2)} data-shop-both-sides onClick={() => onSides(2)}>
              {t("pillowTwoSides")} <span className="font-semibold opacity-80">+{formatPrice(extra, lang)}</span>
            </button>
          </div>
          {sides === 2 ? <span className="text-sm text-(--muted2)">{t("pillowSecondSide", { price: formatPrice(extra, lang) })}</span> : null}
        </fieldset>
      ) : null}
      {variant.printCm ? (
        <span className="text-sm text-(--muted2)">
          {t("pillowPrintArea", { size: shopCmSizeText(variant.printCm.widthCm, variant.printCm.heightCm, lang) })} {t("pillowPhotoNote")}
        </span>
      ) : null}
    </div>
  );
}

/** Breakdown rows that are per piece (shown as «2 × 165 lei» at 2+ pieces). */
const PER_PIECE_ROWS: ReadonlySet<string> = new Set(["item", "print", "press"]);

function PriceLine({
  quote,
  total,
  pieces,
  idleHint,
  t,
  lang,
}: {
  quote: LiveQuoteState;
  total: number | null;
  pieces: number;
  idleHint: string | null;
  t: ShopT;
  lang: ShopLang;
}) {
  const failed = quote.status === "done" && !quote.line.ok;
  const ok = quote.status === "done" && quote.line.ok ? quote.line : null;
  const idle: boolean = quote.status === "idle";
  return (
    <div className="flex min-h-[64px] flex-col justify-center gap-1" aria-live="polite" aria-busy={quote.status === "loading"}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-(--muted)">{t("total")}</span>
        <span className={`text-[30px] font-extrabold sm:text-[34px] ${quote.status === "loading" ? "opacity-50" : ""}`}>
          {total != null ? formatPrice(total, lang) : failed || quote.status === "error" || idle ? "—" : "…"}
        </span>
      </div>
      {idle && idleHint ? <span className="self-end text-sm font-semibold text-(--muted)">{idleHint}</span> : null}
      {ok && pieces > 1 ? (
        <span className="self-end text-sm text-(--muted2)">{t("perPiece", { price: formatPrice(ok.unitPrice, lang) })}</span>
      ) : null}
      {ok?.breakdown ? (
        <span className="self-end text-right text-sm text-(--muted2)">
          {ok.breakdown
            .map((b, i) => {
              const each: number = Math.round((b.amount / Math.max(1, ok.quantity)) * 100) / 100;
              const perPiece: string =
                ok.quantity > 1 && PER_PIECE_ROWS.has(b.key) ? ` (${ok.quantity} × ${formatPrice(each, lang)})` : "";
              // A discount row (capped at a larger run) reads «− 170 lei», not «+ −170».
              const sign: string = i === 0 ? "" : b.amount < 0 ? " − " : " + ";
              return `${sign}${b.label} ${formatPrice(Math.abs(b.amount), lang)}${perPiece}`;
            })
            .join("")}
        </span>
      ) : null}
      {quote.status === "loading" && total == null ? <span className="text-sm text-(--muted2)">{t("priceLoading")}</span> : null}
      {failed ? <span className="text-sm text-(--err)">{t("priceUnavailable")}</span> : null}
      {quote.status === "error" ? <span className="text-sm text-(--err)">{t("priceError")}</span> : null}
            {quote.status === "loading" && quote.rateLimited ? <span className="text-sm text-(--muted2)">{t("priceRetrying")}</span> : null}
    </div>
  );
}

function PrintFrame({ print, side }: { print: ShopPrintOption; side: ShirtSide }) {
  const f = printFrame(print, side);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute grid -translate-x-1/2 place-items-center rounded-md border-2 border-dashed border-(--gold-ink) bg-[rgba(205,172,33,0.14)] text-xs font-bold text-(--gold-ink)"
      style={{ left: `${f.leftPct}%`, top: `${f.topPct}%`, width: `${f.widthPct}%`, aspectRatio: f.aspect }}
    >
      {print.label.split(" ")[0]}
    </div>
  );
}

function ShirtPrintPicker({
  prints,
  sides,
  value,
  onChange,
  pieces,
  discount,
  pressFeeMdl,
  lang,
  t,
}: {
  prints: ShopPrintOption[];
  /** Zones to pick a format for, with their labels (T-shirt: front and back). */
  sides: { side: ShirtSide; label: string }[];
  value: ShirtPrintSelection;
  onChange: (v: ShirtPrintSelection) => void;
  /** Pieces picked (≥ 1): the chips show the price per piece at this run. */
  pieces: number;
  discount: ShopPrintDiscount | null;
  pressFeeMdl: number;
  lang: ShopLang;
  t: ShopT;
}) {
  const firstStep: number | null = firstDiscountQty(discount);
  const note: string | null =
    firstStep == null ? null : pieces < firstStep ? t("printPriceDropsFrom", { n: firstStep }) : t("printPriceAtQty", { n: pieces });
  return (
    <div className="flex flex-col gap-4">
      {sides.map(({ side, label: zone }) => {
        return (
          <fieldset key={side} className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 p-0 text-[15px] font-bold">
              {t("printSize")} — {zone}
            </legend>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={value[side] == null}
                aria-label={`${zone}: ${t("zoneNone")}`}
                onClick={() => onChange({ ...value, [side]: null })}
                className={`min-h-11 rounded-xl border-[1.5px] px-3.5 text-sm font-bold ${
                  value[side] == null ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white"
                }`}
              >
                {t("zoneNone")}
              </button>
              {prints.map((p) => {
                const on: boolean = value[side] === p.presetId;
                const added: number = printUnitPrice(p, pieces, discount, pressFeeMdl);
                const price: string = added > 0 ? formatPrice(added, lang) : t("printIncluded");
                return (
                  <button
                    key={p.presetId}
                    type="button"
                    aria-pressed={on}
                    aria-label={t("printSizeAria", { zone, size: p.label, price })}
                    onClick={() => onChange({ ...value, [side]: p.presetId })}
                    className={`flex min-h-11 flex-col items-start justify-center rounded-xl border-[1.5px] px-3.5 py-1.5 text-left ${
                      on ? "border-(--gold-ink) bg-[#fbf5dc]" : "border-(--line2) bg-white"
                    }`}
                  >
                    <span className="text-sm font-bold">{p.label}</span>
                    <span className="text-xs text-(--muted2)">{added > 0 ? `+${price}` : t("printIncluded")}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {note ? <span className="text-sm text-(--muted2)">{note}</span> : null}
    </div>
  );
}
