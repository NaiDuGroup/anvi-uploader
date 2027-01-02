import { isGiftSetBoxLineType } from "@/lib/giftSet/giftSet";
import { isWorkshopLine } from "@/lib/photoLab/linePlace";
import { isStockItemProductType } from "./stockItem";

type LineLike = { productType?: string | null; workPlace?: string | null };

/** The lines «Товар со склада» waits for: what the workshop makes for the same order. */
function workedLines<L extends LineLike>(lines: readonly L[]): L[] {
  return lines.filter((l) => isWorkshopLine(l) && !isStockItemProductType(l.productType) && !isGiftSetBoxLineType(l.productType));
}

/**
 * «Товар со склада» in an order with workshop work: packed together with it, so
 * it has no board card and follows the status of those lines. An order with
 * nothing else for the workshop keeps a card for the goods, marked by hand.
 */
export function goodsFollowOthers(lines: readonly LineLike[]): boolean {
  return workedLines(lines).length > 0;
}

/**
 * Statuses of the «Товар со склада» lines that differ from what the order's other
 * workshop lines say (same rule as a set's box, `giftSetBoxLineStatuses`): DONE
 * when all are done, WAITING when none is started, else PRINTING. Line id → status.
 */
export function stockItemLineStatuses(
  lines: readonly (LineLike & { id: string; productionStatus: string })[],
): Map<string, string> {
  const out = new Map<string, string>();
  const worked = workedLines(lines);
  if (worked.length === 0) return out;
  const done = worked.every((l) => l.productionStatus === "DONE");
  const waiting = worked.every((l) => l.productionStatus === "WAITING" || l.productionStatus === "NEEDS_LAYOUT");
  const want = done ? "DONE" : waiting ? "WAITING" : "PRINTING";
  for (const l of lines) {
    if (isStockItemProductType(l.productType) && isWorkshopLine(l) && l.productionStatus !== want) out.set(l.id, want);
  }
  return out;
}
