import type { PrismaClient } from "@prisma/client";
import { EXACT_FLAT_SHEET_CATEGORY_CODES, flatSheetCardSpec, type FlatSheetFormat } from "./flatSheet";
import { SUBLIMATION_PRODUCT_TYPE } from "./sublimationConstants";
import { parseSublimationLineData } from "./parseSublimationLineData";

type Db = Pick<PrismaClient, "stockVariant">;

/**
 * Sheet format of each puzzle / Christmas-ball / mouse-pad variant as its stock card says now (A4 / A3 / A3+):
 * the owner may switch it while lines wait, so it is never frozen on the line.
 * Variants of other categories are left out.
 */
export async function loadPuzzleSheetFormats(
  db: Db,
  variantIds: Iterable<string | null | undefined>,
): Promise<Map<string, FlatSheetFormat>> {
  const unique = [...new Set([...variantIds].filter((id): id is string => typeof id === "string" && id.length > 0))];
  const out = new Map<string, FlatSheetFormat>();
  if (unique.length === 0) return out;
  const rows = await db.stockVariant.findMany({
    where: { id: { in: unique }, item: { category: { code: { in: [...EXACT_FLAT_SHEET_CATEGORY_CODES] } } } },
    select: { id: true, item: { select: { attributes: true } } },
  });
  for (const r of rows) out.set(r.id, flatSheetCardSpec(r.item.attributes).sheet);
  return out;
}

/** Stock variant of a sublimation order line (from its snapshot); null for other lines and client items. */
export function sublimationLineVariantId(line: { productType: string; sublimationLineData?: unknown }): string | null {
  if (line.productType !== SUBLIMATION_PRODUCT_TYPE) return null;
  return parseSublimationLineData(line.sublimationLineData)?.item?.variantId ?? null;
}
