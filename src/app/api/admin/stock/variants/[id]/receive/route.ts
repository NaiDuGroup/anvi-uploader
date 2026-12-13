import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { purchaseCostsIncludeVat } from "@/lib/purchasing/purchaseCostBasis";
import { receive } from "@/lib/stock/unified/ledger";
import { allocateBacklogAfterReceipt } from "@/lib/stock/unified/variantProcurementBacklog";
import {
  assertQuantityForUnit,
  loadVariantWithUnit,
  requireStockManager,
  stockRoute,
} from "@/lib/stock/unified/apiRoute";
import { stockReceiveSchema } from "@/lib/stock/unified/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** POST: register a purchase for one variant (balance + weighted-average cost via the ledger). */
export async function POST(request: NextRequest, { params }: Ctx) {
  return stockRoute("POST /api/admin/stock/variants/[id]/receive", async () => {
    const user = await requireStockManager();
    const { id } = await params;
    const body = stockReceiveSchema.parse(await request.json());
    const variant = await loadVariantWithUnit(id);
    assertQuantityForUnit(body.quantity, variant.unit, "quantity");
    const amountsIncludeVat: boolean = await purchaseCostsIncludeVat();
    const { receiptId } = await prisma.$transaction((tx) =>
      receive(tx, {
        variantId: id,
        quantity: body.quantity,
        totalCostMdl: body.totalCostMdl,
        purchasedAt: body.purchasedAt,
        supplierName: body.supplierName ?? null,
        note: body.note ?? null,
        createdById: user.id,
        amountsIncludeVat,
      }),
    );
    // Orders that waited for this variant take their stock now.
    await allocateBacklogAfterReceipt([id], user.id);
    return NextResponse.json({ ok: true, receiptId }, { status: 201 });
  });
}
