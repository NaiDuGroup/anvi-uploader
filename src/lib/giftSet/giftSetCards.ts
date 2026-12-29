/**
 * «Подарочные наборы» as cards in the order wizard — pure helpers (the picker
 * gallery, the set block in the table and their tests share them).
 *
 * Picking a card adds the set at once (×1, default items), exactly what the
 * set dialog's «Готово» does with one set; the number of sets and a staff
 * price are then changed right in the set's block ({@link withGiftSetQuantity},
 * {@link withGiftSetManualPrice}). Nothing here touches pricing, the price
 * split or what is saved — those stay in `giftSet.ts` / `giftSetWizard.ts`.
 */
import type { UvStockItemJson } from "@/lib/uv/dto";
import {
  boxSizeFromSku,
  GIFT_SET_MAX_QUANTITY,
  giftSetUnitPrice,
  type GiftSetCustomerType,
  type GiftSetTemplate,
} from "./giftSet";
import {
  defaultGiftSetChoice,
  giftSetPricedTemplate,
  isReadyGiftSetSoldOut,
  readyGiftSetVariants,
  readyGiftSetVariantsOnSale,
  type GiftSetCatalogs,
  type GiftSetChoice,
  type GiftSetRowAssign,
} from "./giftSetWizard";

function lowerFirst(s: string): string {
  const t = s.trim();
  return t ? t.charAt(0).toLocaleLowerCase("ru") + t.slice(1) : t;
}

/**
 * Short contents of a set card: «ручка · блокнот · кружка · коробка 30×23×8,5»
 * (assembled: its items, then its box), «термос · блокнот · ручка» (ready).
 */
export function giftSetContentsLine(template: Pick<GiftSetTemplate, "kind" | "components" | "zones" | "boxSku">): string {
  const parts =
    template.kind === "ready"
      ? template.zones.map((z) => lowerFirst(z.label))
      : template.components.map((c) => lowerFirst(c.label));
  if (template.kind === "assembled" && template.boxSku) {
    parts.push(`коробка ${boxSizeFromSku(template.boxSku) ?? template.boxSku}`);
  }
  return parts.filter(Boolean).join(" · ");
}

/** What a set card / the set block shows as its picture. */
export type GiftSetCardPhoto =
  | { kind: "photo"; url: string }
  /** The default items' own photos side by side (no set photo yet). */
  | { kind: "collage"; urls: string[] }
  | { kind: "icon" };

/**
 * Picture of a set: the template's own photo («Шаблоны наборов») → the ready
 * set item's photo (the picked colour, else the first colour that has one) →
 * a collage of the default items' stock photos (mug / notebook / pen) → an icon.
 */
export function giftSetCardPhoto(
  template: GiftSetTemplate,
  opts: {
    /** Public URL of the template's photo (the server resolves the storage key). */
    templateImageUrl?: string | null;
    catalogs: GiftSetCatalogs;
    /** Ready set: the colour picked / hovered. */
    readyVariantId?: string | null;
    /** Assembled set in an order: the items its rows are on (else the template's defaults). */
    itemIds?: readonly (string | null | undefined)[];
  },
): GiftSetCardPhoto {
  if (template.kind === "ready") {
    const colours = readyGiftSetVariants(template, opts.catalogs.uv);
    const picked = opts.readyVariantId ? colours.find((i) => i.id === opts.readyVariantId) : undefined;
    // A colour the manager points at shows that colour, even over the template photo.
    if (picked?.imageUrl) return { kind: "photo", url: picked.imageUrl };
    if (opts.templateImageUrl) return { kind: "photo", url: opts.templateImageUrl };
    // A colour that can be ordered first (a sold-out one only when there is no other photo).
    const any = readyGiftSetVariantsOnSale(template, opts.catalogs.uv).find((i) => i.imageUrl) ?? colours.find((i) => i.imageUrl);
    if (any?.imageUrl) return { kind: "photo", url: any.imageUrl };
    return { kind: "icon" };
  }
  if (opts.templateImageUrl) return { kind: "photo", url: opts.templateImageUrl };
  const all: readonly UvStockItemJson[] = [...opts.catalogs.uv, ...opts.catalogs.sublimation];
  const ids: readonly (string | null | undefined)[] =
    opts.itemIds ?? template.components.map((c) => defaultGiftSetChoice(template, opts.catalogs).variants[c.role]);
  const urls = ids
    .map((id) => (id ? all.find((i) => i.id === id)?.imageUrl : null))
    .filter((u): u is string => Boolean(u));
  if (urls.length === 1) return { kind: "photo", url: urls[0]! };
  if (urls.length > 1) return { kind: "collage", urls: urls.slice(0, 4) };
  return { kind: "icon" };
}

/**
 * Photos of a set for its big view («Посмотреть набор»): the template's own
 * photo, then the stock photo of each colour (ready set) or of each default
 * item (assembled set) — each once.
 */
export function giftSetGalleryPhotos(
  template: GiftSetTemplate,
  opts: { templateImageUrl?: string | null; catalogs: GiftSetCatalogs },
): string[] {
  const all: readonly UvStockItemJson[] = [...opts.catalogs.uv, ...opts.catalogs.sublimation];
  const items: (string | null | undefined)[] =
    template.kind === "ready"
      ? readyGiftSetVariants(template, opts.catalogs.uv).map((i) => i.imageUrl)
      : template.components.map((c) => {
          const id = defaultGiftSetChoice(template, opts.catalogs).variants[c.role];
          return id ? all.find((i) => i.id === id)?.imageUrl : null;
        });
  return [...new Set([opts.templateImageUrl, ...items].filter((u): u is string => Boolean(u)))];
}

/** Price of one set on its card for the order's price type (a ready set: its colour's stock card, as on save). */
export function giftSetCardPrice(
  template: GiftSetTemplate,
  customerType: GiftSetCustomerType,
  uvItems: readonly UvStockItemJson[],
  readyVariantId?: string | null,
): number {
  return giftSetUnitPrice(giftSetPricedTemplate(template, readyVariantId ?? null, uvItems), customerType).unitPriceMdl;
}

/**
 * What a click on a set card adds: one set with the default items (the same
 * choice the set dialog starts with); a ready set takes the colour clicked,
 * else the first colour in stock (else the first colour). Null: nothing to
 * add — the clicked colour, or every colour, is «Нет в наличии».
 */
export function giftSetQuickChoice(
  template: GiftSetTemplate,
  catalogs: GiftSetCatalogs,
  readyVariantId?: string | null,
): GiftSetChoice | null {
  if (isReadyGiftSetSoldOut(template, catalogs.uv)) return null;
  const base = defaultGiftSetChoice(template, catalogs);
  if (template.kind !== "ready" || !readyVariantId) return base;
  const ok = readyGiftSetVariants(template, catalogs.uv).some((i) => i.id === readyVariantId);
  if (!ok) return base;
  return readyGiftSetVariantsOnSale(template, catalogs.uv).some((i) => i.id === readyVariantId) ? { ...base, readyVariantId } : null;
}

/** Number of sets typed in the set block: a whole number 1…9999, else null (the field keeps the old number). */
export function parseGiftSetQuantity(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return n >= 1 && n <= GIFT_SET_MAX_QUANTITY ? n : null;
}

/**
 * Wizard rows after the number of sets changes in the set block: every row of
 * the set gets the new number (its `giftSet.quantity` and its copies) — the
 * box follows the set by itself. The same rows the set dialog writes for N.
 */
export function withGiftSetQuantity<A extends { giftSet?: GiftSetRowAssign | null; copiesStr: string }>(
  assigns: Readonly<Record<string, A>>,
  groupId: string,
  quantity: number,
): Record<string, A> {
  const out: Record<string, A> = {};
  for (const [id, a] of Object.entries(assigns)) {
    out[id] =
      a.giftSet?.groupId === groupId ? { ...a, copiesStr: String(quantity), giftSet: { ...a.giftSet, quantity } } : a;
  }
  return out;
}

/** Wizard rows after «Своя цена за набор» (staff) is set (a price) or cleared (null) in the set block. */
export function withGiftSetManualPrice<A extends { giftSet?: GiftSetRowAssign | null }>(
  assigns: Readonly<Record<string, A>>,
  groupId: string,
  manualUnitPriceMdl: number | null,
): Record<string, A> {
  const price = manualUnitPriceMdl != null && Number.isFinite(manualUnitPriceMdl) && manualUnitPriceMdl > 0
    ? Math.round(manualUnitPriceMdl * 100) / 100
    : null;
  const out: Record<string, A> = {};
  for (const [id, a] of Object.entries(assigns)) {
    out[id] = a.giftSet?.groupId === groupId ? { ...a, giftSet: { ...a.giftSet, manualUnitPriceMdl: price } } : a;
  }
  return out;
}

/** A row of the set whose file another row of the same set can take («Тот же файл, что на кружке»). */
export interface GiftSetFileSource {
  slotId: string;
  /** Component role / ready-set zone of that row (names it in the button). */
  role: GiftSetRowAssign["role"];
  zoneId?: string;
}

/**
 * Rows of the same set that have a file, in table order, for a row of the set
 * that has none (empty when the row is not in a set or already has a file).
 */
export function giftSetSameFileSources(
  rows: readonly {
    slotId: string;
    giftSet: GiftSetRowAssign | null | undefined;
    hasArtwork: boolean;
    linkOnly?: boolean;
    /** What identifies the row's file (the picked File, the storage key): rows holding the same file are offered once. */
    fileKey?: unknown;
  }[],
  slotId: string,
): GiftSetFileSource[] {
  const self = rows.find((r) => r.slotId === slotId);
  if (!self?.giftSet || self.hasArtwork) return [];
  const gid = self.giftSet.groupId;
  const seen = new Set<unknown>();
  return rows
    .filter((r) => {
      if (r.slotId === slotId || r.giftSet?.groupId !== gid || !r.hasArtwork || r.linkOnly) return false;
      if (r.fileKey == null) return true;
      if (seen.has(r.fileKey)) return false;
      seen.add(r.fileKey);
      return true;
    })
    .map((r) => ({ slotId: r.slotId, role: r.giftSet!.role, ...(r.giftSet!.zoneId ? { zoneId: r.giftSet!.zoneId } : {}) }));
}

/**
 * Stock left for one set unit after what the unsaved order already takes
 * (`reserved`), and whether N sets run short («Закупка»). `onHand` undefined
 * = not known (dealers): nothing to say.
 */
export function giftSetUnitStock(
  onHand: number | undefined,
  reservedUnits: number,
  want: number,
): { left: number; short: boolean } | null {
  if (onHand === undefined || !Number.isFinite(onHand)) return null;
  const left = onHand - reservedUnits;
  return { left, short: left < want };
}
