import { pxToCm } from "@/lib/printDimensions";
import { LAYOUT_MIN_DPI, type LayoutTarget, type SizeValidationResult } from "@/lib/imageDimensions";
import type { TranslationDictionary } from "@/lib/i18n/types";

/**
 * Texts about a ready layout's size, always in centimetres and dpi: staff and
 * dealers do not think in pixels (owner 2026-12-21).
 */
function cmText(widthCm: number, heightCm: number, t: TranslationDictionary, locale: string): string {
  const num = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: 2 });
  return `${num(widthCm)} × ${num(heightCm)} ${t.fileMeta.cm}`;
}

/** «5 × 0,6 см»: the size the product's layout must have. */
export function layoutTargetText(target: LayoutTarget, t: TranslationDictionary, locale: string): string {
  return cmText(target.widthCm, target.heightCm, t, locale);
}

/**
 * What is wrong with a layout that failed the check:
 * «Нужен макет 5 × 0,6 см, 300 dpi. Этот при 300 dpi — 10 × 3 см», or
 * «… У этого при таком размере только 100 dpi» when only the resolution is too low.
 */
export function layoutSizeProblemText(v: SizeValidationResult, t: TranslationDictionary, locale: string): string {
  const { dpi } = v.expected;
  const needed = layoutTargetText(v.expected, t, locale);
  // Not decodable as a picture (a PDF, a broken file): there is no size to show.
  if (!(v.actual.width > 0) || !(v.actual.height > 0)) return t.admin.layoutValidation.sizeUnreadable(needed, dpi);
  if (v.lowDpi !== undefined) return t.admin.layoutValidation.sizeLowDpi(needed, dpi, LAYOUT_MIN_DPI, v.lowDpi);
  const actual = cmText(pxToCm(v.actual.width, dpi), pxToCm(v.actual.height, dpi), t, locale);
  return t.admin.layoutValidation.sizeMismatch(needed, dpi, actual);
}

/** «Только 200 dpi при размере 5 × 0,6 см — мелкий текст может быть нечётким» for a layout that passed; null when its resolution is fine. */
export function layoutLowDpiNote(v: SizeValidationResult, t: TranslationDictionary, locale: string): string | null {
  if (!v.ok || v.lowDpi === undefined) return null;
  return t.admin.layoutValidation.lowDpiNote(layoutTargetText(v.expected, t, locale), v.lowDpi);
}
