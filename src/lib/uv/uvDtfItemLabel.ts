import type { TranslationDictionary } from "@/lib/i18n/types";
import type { UvStockItemJson } from "./dto";

/** The film method's name in the order wizard («UV-DTF · Блокнот»). */
export const UV_DTF_LABEL = "UV-DTF";

/**
 * Method badge of a UV-DTF row in the order wizard: «UV-DTF · <item>», the
 * same pattern as notebooks («UV-DTF · Блокнот», «UV-DTF · Кружка»); the
 * item word by its stock category, else the category name, else «UV-DTF».
 */
export function uvDtfItemLabel(
  item: Pick<UvStockItemJson, "categoryCode" | "categoryNames"> | null | undefined,
  t: TranslationDictionary,
  locale: string,
): string {
  if (!item) return UV_DTF_LABEL;
  const word: string | undefined =
    item.categoryCode === "mugs"
      ? t.mug.productMug
      : item.categoryCode === "notebooks"
        ? t.notebook.productNotebook
        : item.categoryCode === "pens"
          ? t.admin.productTypePen
          : item.categoryCode === "thermoses"
            ? t.thermos.productThermos
            : item.categoryNames[locale as keyof typeof item.categoryNames] || item.categoryNames.ru || undefined;
  return word ? `${UV_DTF_LABEL} · ${word}` : UV_DTF_LABEL;
}
