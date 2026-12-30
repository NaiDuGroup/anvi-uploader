import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { NextRequest, NextResponse } from "next/server";
import { parseMugShape } from "@/lib/mug/mugShape";
import { parseNotebookLook } from "@/lib/notebook/notebookLook";
import { parseMugSurface } from "@/lib/mug/mugSurface";
import { prisma } from "@/lib/prisma";
import { mergedIntoOrder } from "@/lib/orderMerge/orderMergeLookup";
import { orderLinesStatusSyncWrite } from "@/lib/orderLineStatusSync";
import { z } from "zod";
import { parseMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import {
  DEFAULT_MUG_HANDLE_COLOR_HEX,
  MUG_BODY_COLOR_HEX,
} from "@/lib/mug/mug3dMaterials";
import { parseNotebookProductSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import {
  DEFAULT_NOTEBOOK_BOOKMARK_COLOR_HEX,
  DEFAULT_NOTEBOOK_COVER_COLOR_HEX,
  DEFAULT_NOTEBOOK_STRAP_COLOR_HEX,
} from "@/lib/notebook/notebook3dMaterials";
import { MUG_DEFAULT_PRINT, NOTEBOOK_DEFAULT_PRINT } from "@/lib/printDimensions";

const FILE_CDN_PREFIX = process.env.R2_PUBLIC_URL ?? "";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;

    const order = await prisma.order.findUnique({
      where: { publicToken: token },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        isWorkshop: true,
        productType: true,
        approvalFeedback: true,
        expiresAt: true,
        createdAt: true,
        deletedAt: true,
        mugLayoutData: true,
        mugProductSnapshot: true,
        notebookLayoutData: true,
        notebookProductSnapshot: true,
        files: { select: { id: true, fileUrl: true, fileName: true } },
      },
    });

    if (!order || order.deletedAt) {
      // Merged into another order: there is no single design to approve any more, the page shows that order's status.
      const kept = order ? await mergedIntoOrder({ publicToken: token }) : null;
      if (kept) return NextResponse.json({ error: "merged", trackToken: kept.publicToken }, { status: 410 });
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    if (new Date() > order.expiresAt) {
      return NextResponse.json({ error: "expired" }, { status: 410 });
    }

    if (order.productType !== "mug" && order.productType !== "notebook") {
      return NextResponse.json({ error: "not_a_customizable_order" }, { status: 400 });
    }

    const layoutFile = order.files[0];
    let layoutImageUrl: string | null = null;
    if (layoutFile) {
      const cacheBuster = `v=${layoutFile.id.slice(0, 8)}`;
      if (layoutFile.fileUrl.startsWith("http")) {
        const sep = layoutFile.fileUrl.includes("?") ? "&" : "?";
        layoutImageUrl = `${layoutFile.fileUrl}${sep}${cacheBuster}`;
      } else if (FILE_CDN_PREFIX) {
        layoutImageUrl = `${FILE_CDN_PREFIX}/${layoutFile.fileUrl}?${cacheBuster}`;
      } else {
        layoutImageUrl = `/api/approve/${token}/image?${cacheBuster}`;
      }
    }

    if (order.productType === "notebook") {
      const snapshot = parseNotebookProductSnapshot(order.notebookProductSnapshot);
      const coverColorHex = snapshot?.coverColorHex ?? DEFAULT_NOTEBOOK_COVER_COLOR_HEX;
      const strapColorHex = snapshot?.strapColorHex ?? DEFAULT_NOTEBOOK_STRAP_COLOR_HEX;
      const bookmarkColorHex =
        snapshot?.bookmarkColorHex ?? DEFAULT_NOTEBOOK_BOOKMARK_COLOR_HEX;

      return NextResponse.json({
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        isWorkshop: order.isWorkshop,
        productType: "notebook",
        layoutImageUrl,
        notebookCoverColorHex: coverColorHex,
        notebookStrapColorHex: strapColorHex,
        notebookBookmarkColorHex: bookmarkColorHex,
        // Size, binding, strap… frozen with the order (classic A5 hardcover for old orders).
        notebookLook: parseNotebookLook(snapshot),
        // Paper layout frozen at order creation (ruled / squared / dated). Falls back
        // to "ruled" for legacy snapshots without this field.
        notebookPaperKind: snapshot?.paperKind ?? "ruled",
        // Print area frozen at order creation; client uses this to size the 2D
        // preview and decide whether 3D is available.
        printWidthCm: snapshot?.printWidthCm ?? NOTEBOOK_DEFAULT_PRINT.widthCm,
        printHeightCm: snapshot?.printHeightCm ?? NOTEBOOK_DEFAULT_PRINT.heightCm,
        printDpi: snapshot?.printDpi ?? NOTEBOOK_DEFAULT_PRINT.dpi,
        has3dPreview: snapshot?.has3dPreview ?? true,
        approvalFeedback: order.approvalFeedback,
        createdAt: order.createdAt,
      });
    }

    const snapshot = parseMugProductSnapshot(order.mugProductSnapshot);
    const layoutJson = order.mugLayoutData as
      | { mugHandleColorHex?: string }
      | null
      | undefined;
    const legacyHandle =
      typeof layoutJson?.mugHandleColorHex === "string" &&
      /^#[0-9A-Fa-f]{6}$/.test(layoutJson.mugHandleColorHex)
        ? layoutJson.mugHandleColorHex
        : null;

    const mugBodyColorHex = snapshot?.bodyColorHex ?? MUG_BODY_COLOR_HEX;
    const mugHandleColorHex =
      snapshot?.handleColorHex ?? legacyHandle ?? DEFAULT_MUG_HANDLE_COLOR_HEX;
    const mugInnerColorHex = snapshot?.innerColorHex ?? mugBodyColorHex;
    const mugRimColorHex = snapshot?.rimColorHex ?? mugBodyColorHex;

    return NextResponse.json({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      isWorkshop: order.isWorkshop,
      productType: "mug",
      layoutImageUrl,
      mugBodyColorHex,
      mugHandleColorHex,
      mugInnerColorHex,
      mugRimColorHex,
      mugSurface: parseMugSurface(snapshot),
      mugShape: parseMugShape(snapshot),
      // Print area frozen at order creation; client uses this to size the 2D
      // preview and decide whether 3D is available.
      printWidthCm: snapshot?.printWidthCm ?? MUG_DEFAULT_PRINT.widthCm,
      printHeightCm: snapshot?.printHeightCm ?? MUG_DEFAULT_PRINT.heightCm,
      printDpi: snapshot?.printDpi ?? MUG_DEFAULT_PRINT.dpi,
      has3dPreview: snapshot?.has3dPreview ?? true,
      approvalFeedback: order.approvalFeedback,
      createdAt: order.createdAt,
    });
  } catch (error) {
    console.error("GET /api/approve/[token]:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

const actionSchema = z.object({
  action: z.enum(["approve", "request_changes"]),
  feedback: z.string().max(1000).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await params;
    const body = await request.json();
    const { action, feedback } = actionSchema.parse(body);

    const order = await prisma.order.findUnique({
      where: { publicToken: token },
      select: {
        id: true,
        status: true,
        productType: true,
        isWorkshop: true,
        approvalFeedback: true,
        expiresAt: true,
        createdBy: true,
        deletedAt: true,
      },
    });

    if (!order || order.deletedAt) {
      // Merged into another order: there is no single design to approve any more, the page shows that order's status.
      const kept = order ? await mergedIntoOrder({ publicToken: token }) : null;
      if (kept) return NextResponse.json({ error: "merged", trackToken: kept.publicToken }, { status: 410 });
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    if (new Date() > order.expiresAt) {
      return NextResponse.json({ error: "expired" }, { status: 410 });
    }

    if (order.productType !== "mug" && order.productType !== "notebook") {
      return NextResponse.json({ error: "not_a_customizable_order" }, { status: 400 });
    }

    const inClientApprovalPhase =
      order.status === "IN_PROGRESS" && !order.isWorkshop;

    if (!inClientApprovalPhase) {
      return NextResponse.json(
        {
          error: "not_pending",
          currentStatus: order.status,
        },
        { status: 409 },
      );
    }

    if (
      action === "approve" &&
      order.approvalFeedback != null &&
      order.approvalFeedback.trim() !== ""
    ) {
      return NextResponse.json(
        {
          error: "awaiting_feedback_response",
          currentStatus: order.status,
        },
        { status: 409 },
      );
    }

    if (action === "approve") {
      const prevStatus = order.status;
      await prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: "SENT_TO_WORKSHOP",
            isWorkshop: true,
            sentToWorkshopBy: order.createdBy ?? undefined,
            ...orderLinesStatusSyncWrite("SENT_TO_WORKSHOP"),
          },
        });

        await tx.orderLog.create({
          data: {
            orderId: order.id,
            userId: "client",
            action: "status_changed",
            field: "status",
            oldValue: prevStatus,
            newValue: "SENT_TO_WORKSHOP",
          },
        });
        await settleOrderPlacesInTx(tx, order.id, { userId: "client" });
      });

      return NextResponse.json({ success: true, action: "approved" });
    }

    const prevFeedback = order.approvalFeedback?.trim() || null;
    const nextFeedback = feedback?.trim() || null;

    await prisma.order.update({
      where: { id: order.id },
      data: {
        approvalFeedback: nextFeedback,
      },
    });

    await prisma.orderLog.create({
      data: {
        orderId: order.id,
        userId: "client",
        action: "field_updated",
        field: "approval_feedback",
        oldValue: prevFeedback,
        newValue: nextFeedback,
      },
    });

    return NextResponse.json({ success: true, action: "changes_requested" });
  } catch (error) {
    console.error("POST /api/approve/[token]:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
