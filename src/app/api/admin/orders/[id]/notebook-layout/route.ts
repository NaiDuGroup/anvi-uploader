import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { artworkResponse, assertLineArtwork } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { notebookLayoutDataSchema } from "@/lib/validations";
import {
  notebookVariantToSnapshot,
  otherNotebookProductSnapshot,
} from "@/lib/notebook/notebookProductSnapshot";
import { loadNotebookVariant } from "@/lib/notebook/notebookVariant";
import { notebookOrderStockQuantityFromFiles } from "@/lib/notebook/notebookOrderStockQuantity";
import { notebookLineTwoSided, notebookPieceFiles, notebookSideFilePaperType } from "@/lib/notebook/notebookSides";
import { layoutSaveStatusChange } from "@/lib/layoutSaveStatus";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import { orderLinesStatusSyncWrite } from "@/lib/orderLineStatusSync";
import { LinesNeedLayoutError, lockOrders, prepareOrderStatusWriteInTx } from "@/lib/orderLineStatusUpdate";
import { z } from "zod";

const patchSchema = z.object({
  notebookLayoutData: notebookLayoutDataSchema.nullable(),
  fileUrl: z.string().min(1),
  fileName: z.string().min(1),
  /** Notebook variant id (a legacy notebook id still resolves). */
  notebookProductId: z.string().uuid().optional(),
  notebookOther: z.boolean().optional(),
  copies: z.number().int().min(1).max(1_000_000).optional(),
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
          where: { productType: "notebook" },
          orderBy: { sortOrder: "asc" },
          include: {
            files: { select: { id: true, copies: true, paperType: true } },
          },
        },
      },
    });

    if (!order || order.deletedAt) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (order.orderLines.length === 0) {
      return NextResponse.json({ error: "Not a notebook order" }, { status: 400 });
    }

    const targetLine = validated.orderLineId
      ? order.orderLines.find((l) => l.id === validated.orderLineId)
      : order.orderLines[0];
    if (!targetLine) {
      return NextResponse.json({ error: "Notebook line not found" }, { status: 400 });
    }

    let productPatch:
      | {
          stockVariantId: string | null;
          notebookProductSnapshot: Prisma.InputJsonValue;
        }
      | undefined;

    if (validated.notebookOther) {
      productPatch = {
        stockVariantId: null,
        notebookProductSnapshot:
          otherNotebookProductSnapshot() as unknown as Prisma.InputJsonValue,
      };
    } else if (validated.notebookProductId) {
      const p = await loadNotebookVariant(prisma, validated.notebookProductId, { activeOnly: true });
      if (!p) {
        return NextResponse.json({ error: "Invalid notebook product" }, { status: 400 });
      }
      productPatch = {
        stockVariantId: p.id,
        notebookProductSnapshot:
          notebookVariantToSnapshot(p) as unknown as Prisma.InputJsonValue,
      };
    }

    // The layout must be the notebook's exact print size (`lineArtwork.ts`), read outside the transaction.
    await assertLineArtwork(
      { productType: "notebook", notebookProductSnapshot: productPatch?.notebookProductSnapshot ?? targetLine.notebookProductSnapshot },
      [{ fileName: validated.fileName, fileUrl: validated.fileUrl }],
    );

    // A two-sided notebook keeps its back cover: the layout replaces the front only.
    const twoSided: boolean = notebookLineTwoSided(targetLine.files);
    const oldFileIds = notebookPieceFiles(targetLine.files).map((f) => f.id);
    const preservedQty = notebookOrderStockQuantityFromFiles(targetLine.files);
    const layoutCopies = validated.copies ?? preservedQty;

    const lineUpdate: Prisma.OrderLineUpdateInput = {
      notebookLayoutData: validated.notebookLayoutData
        ? (validated.notebookLayoutData as unknown as Prisma.InputJsonValue)
        : Prisma.DbNull,
      ...(productPatch
        ? {
            stockVariant: productPatch.stockVariantId
              ? { connect: { id: productPatch.stockVariantId } }
              : { disconnect: true },
            notebookProductSnapshot: productPatch.notebookProductSnapshot,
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
      if (order.productType === "notebook") {
        orderUpdate.notebookLayoutData = validated.notebookLayoutData
          ? (validated.notebookLayoutData as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull;
        if (productPatch) {
          orderUpdate.notebookProductSnapshot = productPatch.notebookProductSnapshot;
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
          ...(twoSided ? { paperType: notebookSideFilePaperType("front") } : {}),
        },
      });
      await tx.orderLine.update({
        where: { id: targetLine.id },
        data: lineUpdate,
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
    console.error("PATCH /api/admin/orders/[id]/notebook-layout:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
