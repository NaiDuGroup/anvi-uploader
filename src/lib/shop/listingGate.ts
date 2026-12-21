import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { allShopSkus } from "@/lib/storefront/catalogConfig";
import { FLAT_SHEET_CATEGORY_CODES } from "@/lib/sublimation/flatSheet";
import { loadShopProductConfigs } from "@/lib/storefront/shopConfigServer";

/** Quote failure code of a line whose item is switched off on its stock card. */
export const SHOP_ITEM_HIDDEN_CODE = "shop_item_hidden";

/**
 * Ids a storefront line names its stock item by: a variant id (or the item's
 * old catalog id, which the engines still resolve) or the item of a DTF garment.
 */
export function shopLineStockIds(line: unknown): string[] {
  if (line == null || typeof line !== "object") return [];
  const l = line as Record<string, unknown>;
  const ids: string[] = [l.productId, l.variantId].filter((v): v is string => typeof v === "string" && v !== "");
  if (typeof l.garmentId === "string" && l.garmentId) ids.push(l.garmentId.split(":")[0]!);
  return ids;
}

/**
 * Which of the lines sell an item that is not on the site although its card
 * says something about it: hidden, or published but no longer sellable. A
 * direct API call or a stale cart cannot order it. Items without a listing
 * are not touched (as before the switch existed) — except pillows, puzzles, Christmas balls and mouse pads:
 * only the items the shop sells, never an old card (a cover without its insert,
 * an old puzzle format sold by staff only).
 */
export async function hiddenShopLines(lines: readonly unknown[]): Promise<boolean[]> {
  const ids: string[][] = lines.map(shopLineStockIds);
  const all: string[] = [...new Set(ids.flat())];
  if (all.length === 0) return lines.map(() => false);
  const items = await prisma.stockItem.findMany({
    where: {
      AND: [
        { OR: [{ shopListing: { not: Prisma.AnyNull } }, { category: { code: { in: [...FLAT_SHEET_CATEGORY_CODES] } } }] },
        { OR: [{ id: { in: all } }, { legacyId: { in: all } }, { variants: { some: { id: { in: all } } } }] },
      ],
    },
    select: { id: true, sku: true, legacyId: true, variants: { select: { id: true } } },
  });
  if (items.length === 0) return lines.map(() => false);
  const onShop = new Set(allShopSkus(await loadShopProductConfigs()));
  const blocked = new Set(
    items.filter((i) => !onShop.has(i.sku)).flatMap((i) => [i.id, ...(i.legacyId ? [i.legacyId] : []), ...i.variants.map((v) => v.id)]),
  );
  return ids.map((own) => own.some((id) => blocked.has(id)));
}
