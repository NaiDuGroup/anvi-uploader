import { NextRequest, NextResponse } from "next/server";
import { isUnpricedOrder, priceGuardFactsOf, priceRequiredBody } from "@/lib/orderPriceGuard";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { serializeOrderPrice } from "@/lib/orderPriceDecimal";
import { round2 } from "@/lib/money";
import { UNPAID_SHOP_ORDER_WHERE } from "@/lib/shop/orderFlags";

const bodySchema = z.object({
  /** Limit to specific orders; omit to settle every unpaid order of the client. */
  orderIds: z.array(z.string().min(1)).max(500).optional(),
});

/**
 * Bulk "client paid" action for the admin client card: marks the client's
 * unpaid orders as paid (all of them, or the requested subset) and writes an
 * `isPaid` change entry into each order's log, mirroring what the manual
 * per-order toggle does. Already-paid orders are ignored, so repeating the
 * call is harmless.
 *
 * Storefront orders: without `orderIds` ("settle all debt") unpaid storefront
 * orders are left alone — they are not part of the debt (prepaid online).
 * When staff pick one explicitly, it is marked paid with `paymentStatus='paid'`
 * too, so the online payment state stays consistent.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdmin(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim().length > 0) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { id } = await params;
  const client = await prisma.studioCustomer.findUnique({
    where: { id },
    select: { id: true, isDealer: true },
  });
  if (!client) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let targets = await prisma.order.findMany({
    where: {
      clientId: id,
      deletedAt: null,
      isPaid: false,
      ...(parsed.data.orderIds
        ? { id: { in: parsed.data.orderIds } }
        : { NOT: UNPAID_SHOP_ORDER_WHERE }),
    },
    select: {
      id: true,
      price: true,
      source: true,
      paymentStatus: true,
      creator: { select: { role: true } },
      orderLines: { select: { productType: true } },
    },
  });

  // «Ждёт цены»: a dealer's (or a staff goods) order without a price is never marked paid.
  // Named orders → refused; «all unpaid» → those are left out (and counted).
  const unpriced = targets.filter((o) =>
    isUnpricedOrder({ price: o.price, ...priceGuardFactsOf(o), isDealerClient: client.isDealer }),
  );
  if (unpriced.length > 0 && parsed.data.orderIds) {
    return NextResponse.json(priceRequiredBody(unpriced.map((o) => o.id)), { status: 409 });
  }
  const skippedNoPriceCount = unpriced.length;
  if (skippedNoPriceCount > 0) {
    const skip = new Set(unpriced.map((o) => o.id));
    targets = targets.filter((o) => !skip.has(o.id));
  }

  if (targets.length === 0) {
    return NextResponse.json({ paidCount: 0, paidTotalMdl: 0, ...(skippedNoPriceCount > 0 ? { skippedNoPriceCount } : {}) });
  }

  const paidAt = new Date();
  const targetIds = targets.map((o) => o.id);
  const shopIds = targets
    .filter((o) => o.source === "shop" && o.paymentStatus !== "paid")
    .map((o) => o.id);
  await prisma.$transaction([
    prisma.order.updateMany({
      where: { id: { in: targetIds }, isPaid: false },
      data: { isPaid: true, paidAt },
    }),
    ...(shopIds.length > 0
      ? [
          prisma.order.updateMany({
            where: { id: { in: shopIds }, source: "shop" },
            data: { paymentStatus: "paid" },
          }),
        ]
      : []),
    prisma.orderLog.createMany({
      data: targetIds.map((orderId) => ({
        orderId,
        userId: user.id,
        action: "field_updated",
        field: "isPaid",
        oldValue: "false",
        newValue: "true",
      })),
    }),
  ]);

  const paidTotalMdl = round2(
    targets.reduce((sum, o) => sum + (serializeOrderPrice(o.price) ?? 0), 0),
  );

  return NextResponse.json({
    paidCount: targets.length,
    paidTotalMdl,
    ...(skippedNoPriceCount > 0 ? { skippedNoPriceCount } : {}),
  });
}
