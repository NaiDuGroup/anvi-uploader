import type { TranslationDictionary } from "@/lib/i18n/types";
import { lineTypeKey, lineTypeLabel, type LineTypeKey } from "@/lib/productTypeIcons";
import { MUGS_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import type { LineFacts } from "./types";

/**
 * Type title of a line in «Весь заказ» (icon key + label), like the order card
 * heading: a UV-DTF notebook is «Блокнот · UV-DTF», a UV-DTF mug «Кружка · UV-DTF»,
 * other UV-DTF lines «UV-DTF наклейки»; null when the type is unknown.
 */
export function boardLineTypeTitle(
  productType: string,
  facts: LineFacts | null | undefined,
  t: TranslationDictionary,
): { key: LineTypeKey; label: string } | null {
  if (facts?.kind === "notebook" && facts.data.transfer) {
    return { key: "notebook", label: `${lineTypeLabel("notebook", t)} · UV-DTF` };
  }
  if (facts?.kind === "uv" && facts.data.transfer) {
    if (facts.data.categoryCode === MUGS_CATEGORY_CODE) return { key: "mug", label: `${lineTypeLabel("mug", t)} · UV-DTF` };
    return { key: "uv_dtf", label: lineTypeLabel("uv_dtf", t) };
  }
  const key = lineTypeKey(productType);
  return key ? { key, label: lineTypeLabel(key, t) } : null;
}
