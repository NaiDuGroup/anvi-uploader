import type { ShopStringKey } from "./i18n";
import { defaultPhotoFinish, isMagnetSize, polaroidLook, shopPhotoSize, SHOP_MAGNET_SIZES, SHOP_PRINT_MAX_PAGES, type PolaroidCard, type ShopPhotoFinish, type ShopPhotoItem } from "./printPrices";

/**
 * The print page's form rules (`PrintView`), pure for tests.
 */

/**
 * The page-count field while typing: digits only, capped at the server's
 * limit (`SHOP_PRINT_MAX_PAGES`, the quote schema's max) so the field shows
 * the same number the price uses. Empty / 0 → no count yet.
 */
export function clampPrintPagesInput(raw: string): { draft: string; pages: number | null } {
  const digits: string = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, String(SHOP_PRINT_MAX_PAGES).length + 1);
  if (!digits) return { draft: "", pages: null };
  const n: number = Math.min(Number(digits), SHOP_PRINT_MAX_PAGES);
  return n >= 1 ? { draft: String(n), pages: n } : { draft: digits, pages: null };
}

/** Why the set cannot go to the cart yet (the message key), or null. */
export function printProblem(s: {
  count: number;
  uploading: boolean;
  failed: boolean;
  noPages: boolean;
  priced: boolean;
}): ShopStringKey | null {
  if (s.count === 0) return "printFilesRequired";
  if (s.uploading) return "printWaitUpload";
  if (s.failed) return "printUploadErrors";
  if (s.noPages) return "printPagesRequired";
  if (!s.priced) return "printFilesRequired";
  return null;
}

// ─── Photo options (paper / magnet) ──────────────────────────────────────────

/** A photo's options in the form. */
export interface PhotoChoice {
  photo: ShopPhotoItem;
  /** The size the customer had, when it is not made as a magnet and `photo.size` replaced it: the form must say so. */
  resizedFrom?: string;
  /** The finish the photo had on paper before it became a magnet (matte by default); back on paper it returns. */
  paperFinish?: ShopPhotoFinish;
}

export type PhotoChoicePatch = Partial<Omit<ShopPhotoItem, "magnet" | "card" | "whole">> & {
  magnet?: boolean;
  /** Polaroid card; null = as the photo is. */
  card?: PolaroidCard | null;
  whole?: boolean;
};

/** The closest size made as a magnet: the biggest one that is not larger, by area. */
export function nearestMagnetSize(sizeId: string): string {
  if (isMagnetSize(sizeId)) return sizeId;
  const area = (id: string): number => {
    const s = shopPhotoSize(id);
    return s ? s.widthCm * s.heightCm : Infinity;
  };
  const plain = SHOP_MAGNET_SIZES.filter((s) => !s.cards).sort((a, b) => area(b.id) - area(a.id));
  return (plain.find((s) => area(s.id) <= area(sizeId)) ?? plain[plain.length - 1]!).id;
}

/**
 * Options of a photo after a change (its own fields or «for all files»).
 * A magnet never keeps a size that is not made as one: the closest size is
 * taken and `resizedFrom` names the old one, so the change is shown. Back on
 * paper the customer's own size returns.
 * A photo that becomes a magnet starts with the magnet's usual finish; back on
 * paper its own finish returns, unless another one was picked meanwhile.
 */
export function patchPhotoChoice(prev: PhotoChoice, patch: PhotoChoicePatch): PhotoChoice {
  const { magnet: wasMagnet, card, whole, ...rest } = prev.photo;
  const { magnet: nextMagnet, card: nextCard, whole: nextWhole, ...fields } = patch;
  const magnet: boolean = nextMagnet ?? wasMagnet === true;
  const wanted: string = fields.size ?? prev.resizedFrom ?? prev.photo.size;
  const size: string = magnet ? nearestMagnetSize(wanted) : wanted;
  let finish: ShopPhotoFinish = fields.finish ?? prev.photo.finish;
  let paperFinish: ShopPhotoFinish | undefined = magnet && !fields.finish ? prev.paperFinish : undefined;
  if (!fields.finish && magnet !== (wasMagnet === true)) {
    if (magnet) {
      paperFinish = prev.photo.finish;
      finish = defaultPhotoFinish(true);
    } else finish = prev.paperFinish ?? prev.photo.finish;
  }
  return {
    photo: { ...rest, ...fields, size, finish, ...(magnet ? { magnet: true as const } : {}), ...polaroidLook(size, { card: nextCard === undefined ? card : nextCard, whole: nextWhole ?? whole }) },
    // Always there: spread over a list entry it clears the old note.
    resizedFrom: size !== wanted ? wanted : undefined,
    paperFinish,
  };
}
