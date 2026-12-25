/**
 * Product view of the stock item picker («Посмотреть товар») — pure helpers:
 * which photos it shows and which other colours of the same model it offers.
 */

/** Supplier model code at the start of an article (Stamina / ROLY: «NB8051S102» → «NB8051»). */
const SUPPLIER_MODEL_RE = /^([A-Z]{2}\d{4})/;

/** Model code of a stock SKU; null when the SKU does not start with one. */
export function stockModelCode(sku: string | null | undefined): string | null {
  const m = SUPPLIER_MODEL_RE.exec((sku ?? "").trim().toUpperCase());
  return m ? m[1]! : null;
}

export interface ColourSiblingInput {
  id: string;
  categoryCode: string;
  sku: string;
  itemId?: string;
  itemSku?: string;
}

/**
 * What ties the colours of one model together: the supplier model code within
 * the category (each colour is its own stock item: «Блокнот CORAL чёрный /
 * оранжевый»), else the stock item (colours as variants of one item); null
 * when neither is known.
 */
export function stockColourGroupKey(item: ColourSiblingInput): string | null {
  const model: string | null = stockModelCode(item.itemSku ?? item.sku);
  if (model) return `model:${item.categoryCode}:${model}`;
  return item.itemId ? `item:${item.itemId}` : null;
}

/**
 * Colours of the same model in the picker list, the item itself included, in
 * list order; empty when the item has no other colour there.
 */
export function stockColourSiblings<T extends ColourSiblingInput>(item: T, list: readonly T[]): T[] {
  const key: string | null = stockColourGroupKey(item);
  if (!key) return [];
  const same: T[] = list.filter((other) => other.id === item.id || stockColourGroupKey(other) === key);
  return same.length > 1 ? same : [];
}

/**
 * Photos of the view: the card photo first, then the loaded ones (variant,
 * item, gallery) — each URL once, empty ones dropped.
 */
export function stockViewPhotos(cardPhoto: string | null | undefined, loaded: readonly (string | null | undefined)[]): string[] {
  return [...new Set([cardPhoto, ...loaded].filter((u): u is string => typeof u === "string" && u.trim() !== ""))];
}

/** Next photo index going `delta` steps, wrapping at both ends. */
export function wrapPhotoIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return (((index + delta) % count) + count) % count;
}
