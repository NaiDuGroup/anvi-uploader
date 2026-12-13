import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { StockComponentOptionJson } from "@/lib/stock/unified/adminTypes";
import { requireStockManager, stockRoute } from "@/lib/stock/unified/apiRoute";
import { itemCanBeComponent } from "@/lib/stock/unified/variantComponent";
import { COMPONENT_CATEGORY_SELECT } from "@/lib/stock/unified/variantComponentDb";

/** GET: variants that may be picked as «Состав» of another item (pillow inserts…). */
export async function GET() {
  return stockRoute("GET /api/admin/stock/components", async () => {
    await requireStockManager();
    const rows = await prisma.stockVariant.findMany({
      where: {
        componentVariantId: null,
        OR: [{ isActive: true, item: { isActive: true, category: { isActive: true } } }, { componentOf: { some: {} } }],
      },
      orderBy: [{ item: { category: { sortOrder: "asc" } } }, { item: { sortOrder: "asc" } }, { sortOrder: "asc" }],
      select: {
        id: true,
        sku: true,
        label: true,
        stockQuantity: true,
        avgCost: true,
        purchaseCost: true,
        item: {
          select: {
            nameRo: true,
            nameRu: true,
            nameEn: true,
            printMethods: true,
            category: { select: COMPONENT_CATEGORY_SELECT },
          },
        },
      },
    });
    const options: StockComponentOptionJson[] = rows
      .filter((v) => itemCanBeComponent(v.item))
      .map((v) => {
        const cost = v.avgCost ?? v.purchaseCost;
        return {
          id: v.id,
          sku: v.sku,
          nameRo: v.item.nameRo,
          nameRu: v.item.nameRu,
          nameEn: v.item.nameEn,
          label: v.label,
          stockQuantity: Number(v.stockQuantity.toString()),
          unitCost: cost == null ? null : Number(cost.toString()),
        };
      });
    return NextResponse.json({ options });
  });
}
