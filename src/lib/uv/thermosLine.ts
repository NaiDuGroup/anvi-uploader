import { THERMOS_CATEGORY_CODE } from "@/lib/orderTypeHint/orderTypeHint";

/** The UV line prints a thermos of ours (`uvLineData.item` of the stock category `thermoses`). */
export function isThermosUvLine(uvLineData: unknown): boolean {
  const item: unknown = uvLineData != null && typeof uvLineData === "object" ? (uvLineData as { item?: unknown }).item : null;
  return item != null && typeof item === "object" && (item as { categoryCode?: unknown }).categoryCode === THERMOS_CATEGORY_CODE;
}
