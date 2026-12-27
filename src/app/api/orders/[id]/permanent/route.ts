import { deleteDiscussionObjects, discussionKeysForOrders } from "@/lib/discussions/photosServer";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { orderMergeRu } from "@/lib/i18n/orderMerge/ru";

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdmin(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
      select: { id: true, deletedAt: true, mergedIntoId: true },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (!order.deletedAt) {
      return NextResponse.json(
        { error: "Order must be in trash before permanent deletion" },
        { status: 409 },
      );
    }

    if (order.mergedIntoId) {
      return NextResponse.json({ error: orderMergeRu.cannotPurge, code: "order_merged" }, { status: 409 });
    }

    // Chat photos are permanent objects (`discussions/`): remove them with the order.
    const photoKeys = await discussionKeysForOrders([id]);
    await prisma.order.delete({ where: { id } });
    await deleteDiscussionObjects(photoKeys);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Failed to permanently delete order:", error);
    return NextResponse.json(
      { error: "Failed to permanently delete order" },
      { status: 500 },
    );
  }
}
