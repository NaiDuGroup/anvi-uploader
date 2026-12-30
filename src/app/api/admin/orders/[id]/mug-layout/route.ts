import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { artworkResponse, assertLineArtwork } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { mugLayoutDataSchema } from "@/lib/validations";
import { mugVariantToSnapshot, otherMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { loadMugVariant } from "@/lib/mug/mugVariant";
import { mugOrderStockQuantityFromFiles } from "@/lib/mug/mugOrderStockQuantity";
import { layoutSaveStatusChange } from "@/lib/layoutSaveStatus";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import { orderLinesStatusSyncWrite } from "@/lib/orderLineStatusSync";
import { LinesNeedLayoutError, lockOrders, prepareOrderStatusWriteInTx } from "@/lib/orderLineStatusUpdate";
import { z } from "zod";

const patchSchema = z.object({
  mugLayoutData: mugLayoutDataSchema.nullable(),
  fileUrl: z.string().min(1),
  fileName: z.string().min(1),
  mugProductId: z.string().uuid().optional(),
  mugOther: z.boolean().optional(),
  copies: z.number().int().min(1).max(1_000_000).optional(),
  /** When set, edits this mug `OrderLine`; otherwise the first mug line. */
  orderLineId: z.string().uuid().optional(),
});

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();
    const validated = patchSchema.parse(body);

    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        productType: true,
        status: true,
        deletedAt: true,
        orderLines: {
          where: { productType: "mug" },
          orderBy: { sortOrder: "asc" },
          include: {
            files: { select: { id: true, copies: true } },
          },
        },
      },
    });

    if (!order || order.deletedAt) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (order.orderLines.length === 0) {
      return NextResponse.json({ error: "Not a mug order" }, { status: 400 });
    }

    const targetLine = validated.orderLineId
      ? order.orderLines.find((l) => l.id === validated.orderLineId)
      : order.orderLines[0];
    if (!targetLine) {
      return NextResponse.json({ error: "Mug line not found" }, { status: 400 });
    }

    let mugProductPatch: {
      stockVariantId: string | null;
      mugProductSnapshot: Prisma.InputJsonValue;
    } | undefined;

    if (validated.mugOther) {
      mugProductPatch = {
        stockVariantId: null,
        mugProductSnapshot: otherMugProductSnapshot() as unknown as Prisma.InputJsonValue,
      };
    } else if (validated.mugProductId) {
      // `mugProductId` carries the mug variant id (a legacy mug id still resolves).
      const p = await loadMugVariant(prisma, validated.mugProductId, { activeOnly: true });
      if (!p) {
        return NextResponse.json({ error: "Invalid mug product" }, { status: 400 });
      }
      mugProductPatch = {
        stockVariantId: p.id,
        mugProductSnapshot: mugVariantToSnapshot(p) as unknown as Prisma.InputJsonValue,
      };
    }

    // The layout must be the mug's exact print size (`lineArtwork.ts`), read outside the transaction.
    await assertLineArtwork(
      { productType: "mug", mugProductSnapshot: mugProductPatch?.mugProductSnapshot ?? targetLine.mugProductSnapshot },
      [{ fileName: validated.fileName, fileUrl: validated.fileUrl }],
    );

    const oldFileIds = targetLine.files.map((f) => f.id);
    const preservedQty = mugOrderStockQuantityFromFiles(targetLine.files);
    const layoutCopies = validated.copies ?? preservedQty;

    const orderLineUpdate: Prisma.OrderLineUpdateInput = {
      mugLayoutData: validated.mugLayoutData
        ? (validated.mugLayoutData as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
      ...(mugProductPatch
        ? {
            stockVariant: mugProductPatch.stockVariantId
              ? { connect: { id: mugProductPatch.stockVariantId } }
              : { disconnect: true },
            mugProductSnapshot: mugProductPatch.mugProductSnapshot,
          }
        : {}),
    };

    // Printing-or-later orders keep their status (and approval feedback). The
    // status is read under the order lock; a roll-back to IN_PROGRESS is refused
    // while a line waits for a layout («Нужен макет»), so no flag is dropped.
    await prisma.$transaction(async (tx) => {
      const locked = (await lockOrders(tx, [order.id])).get(order.id);
      const statusChange = layoutSaveStatusChange(locked?.status ?? order.status);
      if (statusChange.orderData.status) {
        await prepareOrderStatusWriteInTx(tx, order.id, statusChange.orderData.status);
      }
      const orderUpdate: Prisma.OrderUncheckedUpdateInput = { ...statusChange.orderData };
      if (order.productType === "mug") {
        orderUpdate.mugLayoutData = validated.mugLayoutData
          ? (validated.mugLayoutData as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull;
        if (mugProductPatch) {
          orderUpdate.mugProductSnapshot = mugProductPatch.mugProductSnapshot;
        }
      }

      await tx.file.deleteMany({ where: { id: { in: oldFileIds } } });
      await tx.file.create({
        data: {
          orderId: order.id,
          orderLineId: targetLine.id,
          fileUrl: validated.fileUrl,
          fileName: validated.fileName,
          copies: layoutCopies,
          color: "color",
        },
      });
      await tx.orderLine.update({
        where: { id: targetLine.id },
        data: orderLineUpdate,
      });
      await renameGeneratedLayoutsInTx(tx, order.id);
      await tx.order.update({
        where: { id },
        // Lines follow a status roll-back in the same write.
        data: { ...orderUpdate, ...orderLinesStatusSyncWrite(statusChange.orderData.status) },
      });
      if (statusChange.log) {
        await tx.orderLog.create({
          data: {
            orderId: order.id,
            userId: user.id,
            action: "status_changed",
            field: "status",
            oldValue: statusChange.log.oldValue,
            newValue: statusChange.log.newValue,
          },
        });
      }
      if (statusChange.orderData.status) await settleOrderPlacesInTx(tx, order.id, { userId: user.id });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ArtworkSizeError) return artworkResponse(error.problem);
    if (error instanceof LinesNeedLayoutError) {
      return NextResponse.json({ error: "lines_need_layout", lines: error.lineCodes }, { status: 409 });
    }
    console.error("PATCH /api/admin/orders/[id]/mug-layout:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
