import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { loadImportDetail } from "@/lib/imports/importQueries";
import { ImportApiError, importRoute, requireImportManager } from "@/lib/imports/importRoute";
import { stockBulkPriceSchema } from "@/lib/stock/unified/bulkEdit";

/**
 * POST: «Обновить цену» on the import page — retail / dealer prices of
 * variants linked to this import's lines (the suggested cost × 4 / × 2.5).
 * Run-size tiers keep the retail price; never touches the balance.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return importRoute("POST /api/admin/imports/[id]/prices", async () => {
    await requireImportManager();
    const { id } = await params;
    const body = stockBulkPriceSchema.parse(await request.json());
    const ids: string[] = [...new Set(body.updates.map((u) => u.variantId))];
    if (ids.length !== body.updates.length) throw new ImportApiError(400, "duplicate_variant");
    const linked = await prisma.importLine.findMany({
      where: { importId: id, variantId: { in: ids } },
      select: { variantId: true },
      distinct: ["variantId"],
    });
    if (linked.length !== ids.length) throw new ImportApiError(400, "unknown_variant");
    const tiered = new Set(
      (await prisma.stockVariant.findMany({ where: { id: { in: ids } }, select: { id: true, priceTiers: true } }))
        .filter((v) => v.priceTiers != null)
        .map((v) => v.id),
    );
    await prisma.$transaction(async (tx) => {
      for (const u of body.updates) {
        const data: { sellPrice?: number; dealerPrice?: number } = {};
        if (u.sellPrice != null && !tiered.has(u.variantId)) data.sellPrice = u.sellPrice;
        if (u.dealerPrice != null) data.dealerPrice = u.dealerPrice;
        if (Object.keys(data).length > 0) await tx.stockVariant.update({ where: { id: u.variantId }, data });
      }
    });
    return NextResponse.json(await loadImportDetail(prisma, id));
  });
}
