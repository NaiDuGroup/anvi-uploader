import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mergedIntoOrder } from "@/lib/orderMerge/orderMergeLookup";
import { getClientVisibleStatus } from "@/lib/validations";
import { getStudioPickupAddress } from "@/lib/studioInfo/studioPickupAddress";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params;
    // The link of an order merged into another one shows that one.
    const kept = await mergedIntoOrder({ publicToken: token });
    const order = await prisma.order.findUnique({
      where: { publicToken: kept?.publicToken ?? token },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        issueReason: true,
        expiresAt: true,
        createdAt: true,
        deletedAt: true,
      },
    });

    if (!order || order.deletedAt) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }

    if (new Date() > order.expiresAt) {
      return NextResponse.json(
        { error: "expired" },
        { status: 410 }
      );
    }

    const status = getClientVisibleStatus(order.status);
    return NextResponse.json({
      id: order.id,
      orderNumber: order.orderNumber,
      status,
      studioAddress: status === "readyInStudio" ? await getStudioPickupAddress() : null,
      issueReason: order.status === "ISSUE" ? order.issueReason : null,
      createdAt: order.createdAt,
    });
  } catch (error) {
    console.error("Failed to track order:", error);
    return NextResponse.json(
      { error: "Failed to track order" },
      { status: 500 }
    );
  }
}
