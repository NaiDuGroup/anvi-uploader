/**
 * Every photo of a stock item as storage keys, in the order the product view
 * shows them: the variant's own photo (colour shot), the item photo, then the
 * gallery — trimmed, empty ones dropped, each key once.
 */
export function stockItemPhotoKeys(photos: {
  variantImage?: string | null;
  itemImage?: string | null;
  gallery?: readonly (string | null | undefined)[] | null;
}): string[] {
  const keys: string[] = [photos.variantImage, photos.itemImage, ...(photos.gallery ?? [])]
    .map((k) => (typeof k === "string" ? k.trim() : ""))
    .filter((k) => k !== "");
  return [...new Set(keys)];
}
