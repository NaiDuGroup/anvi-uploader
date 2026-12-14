import { assertThermosArtworkOfEdit, thermosArtworkResponse } from "@/lib/files/thermosArtworkServer";
import { ThermosArtworkError } from "@/lib/files/thermosArtwork";
import { NextRequest, NextResponse } from "next/server";
import { uvErrorCodeFromZodIssues } from "@/lib/uv/uvErrors";
import { giftSetStockHeldForOrder } from "@/lib/giftSet/giftSetStock";
import { isStaffOrderFileUrl, orderFileUrlIssues } from "@/lib/library/libraryKeys";
import { chargedUrgencyFeeMdl, staffPriceToStored } from "@/lib/dealerUrgency";
import { round2 } from "@/lib/money";
import { fillDealerOrderPrice, keepOrClearDealerPrice } from "@/lib/orderCreate/dealerPriceFill";
import { notifyDealerPriceSetInTx } from "@/lib/dealerPriceSetNotice";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { SHOP_ORDER_EDIT_BLOCKED_MESSAGE } from "@/lib/shop/orderFlags";
import {
  updateAdminOrderSchema,
  type UpdateAdminOrderInput,
} from "@/lib/validations";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";
import { orderContactFromStudioCustomer } from "@/lib/studioClient";
import {
  AdminOrderUpdateError,
  resolveLinesForAdminOrderUpdate,
  syncAdminOrderStructureInTx,
  type AdminOrderScalarPatch,
  type OrderWithLinesAndFiles,
} from "@/lib/adminOrderUpdateHelpers";
import {
  AdminOrderResolveError,
  expandToOneFilePerLine,
  OrderLineLimitError,
} from "@/lib/adminOrderCreateHelpers";
import {
  serializeOrderPrice,
  serializeOrderWithPrice,
} from "@/lib/orderPriceDecimal";

const STUDIO_CLIENT_SELECT = {
  id: true,
  kind: true,
  phone: true,
  personName: true,
  companyName: true,
  companyIdno: true,
  isDealer: true,
} as const;

async function loadAdminOrderDetail(id: string): Promise<OrderWithLinesAndFiles | null> {
  return prisma.order.findFirst({
    where: { id, deletedAt: null },
    include: {
      files: true,
      orderLines: {
        orderBy: { sortOrder: "asc" },
        include: { files: true },
      },
      studioClient: { select: STUDIO_CLIENT_SELECT },
    },
  });
}


export async function GET(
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

  const { id } = await params;
  const order = await loadAdminOrderDetail(id);
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Dealer urgency fee still charged: the wizard shows price − fee as the goods price.
  const { urgencyFee: _urgencyFee, ...rest } = order;
  void _urgencyFee;
  return NextResponse.json({
    ...serializeOrderWithPrice(rest),
    dealerUrgencyFeeMdl: chargedUrgencyFeeMdl(order),
    giftSetStockHeld: await giftSetStockHeldForOrder(prisma, order.id),
  });
}

function scalarPatchFromValidated(
  validated: UpdateAdminOrderInput,
  oldOrder: OrderWithLinesAndFiles,
  phone: string,
  clientName: string | null,
  clientId: string | null,
): AdminOrderScalarPatch {
  return {
    phone,
    clientName,
    clientId,
    notes:
      validated.notes !== undefined ? validated.notes : oldOrder.notes,
    // Price contract: with a charged dealer urgency fee the wizard's price is
    // the goods price (prefilled price − fee); the stored price is goods + fee.
    price:
      validated.price !== undefined
        ? staffPriceToStored(validated.price, chargedUrgencyFeeMdl(oldOrder))
        : serializeOrderPrice(oldOrder.price),
  };
}

export async function PATCH(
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

  try {
    const { id } = await params;
    const body = await request.json();

    const oldOrder = await loadAdminOrderDetail(id);
    if (!oldOrder) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    // Storefront orders: the price is what the customer paid online (lines +
    // delivery, `deliveryPriceMdl`); the wizard would re-price the lines and
    // drop the delivery, and re-deduct stock (also for test orders). Blocked;
    // status, notes, payment and tracking are edited from the orders list.
    if (oldOrder.source === "shop") {
      return NextResponse.json(
        { error: SHOP_ORDER_EDIT_BLOCKED_MESSAGE, code: "shop_order_not_editable" },
        { status: 409 },
      );
    }
    const validated = updateAdminOrderSchema.parse(body);
    const badFileUrls = orderFileUrlIssues(validated.lines, isStaffOrderFileUrl);
    if (badFileUrls.length > 0) {
      return NextResponse.json(
        { error: "Invalid file key", code: "invalid_file_url", fields: badFileUrls },
        { status: 400 },
      );
    }

    let nextClientId: string | null =
      validated.clientId !== undefined
        ? validated.clientId
        : oldOrder.clientId;

    let phoneForOrder = validated.phone;
    let clientNameForOrder: string | null =
      validated.clientName !== undefined
        ? validated.clientName
        : oldOrder.clientName;

    if (nextClientId) {
      const c = await prisma.studioCustomer.findUnique({
        where: { id: nextClientId },
        select: {
          id: true,
          kind: true,
          phone: true,
          personName: true,
          companyName: true,
        },
      });
      if (!c) {
        return NextResponse.json({ error: "Client not found" }, { status: 400 });
      }
      const oc = orderContactFromStudioCustomer(c);
      if (oc.phone.length < 8) {
        return NextResponse.json(
          {
            error:
              "Linked client must have a phone number of at least 8 characters",
          },
          { status: 400 },
        );
      }
      phoneForOrder = oc.phone;
      clientNameForOrder = oc.clientName ?? null;
      nextClientId = c.id;
    } else {
      const linked = await findClientIdByOrderPhone(validated.phone);
      if (linked) {
        const c = await prisma.studioCustomer.findUnique({
          where: { id: linked },
          select: {
            id: true,
            kind: true,
            phone: true,
            personName: true,
            companyName: true,
          },
        });
        if (!c) {
          return NextResponse.json({ error: "Client not found" }, { status: 400 });
        }
        const oc = orderContactFromStudioCustomer(c);
        if (oc.phone.length < 8) {
          return NextResponse.json(
            {
              error:
                "Linked client must have a phone number of at least 8 characters",
            },
            { status: 400 },
          );
        }
        nextClientId = linked;
        phoneForOrder = oc.phone;
        clientNameForOrder = oc.clientName ?? null;
      }
    }

    const structure: UpdateAdminOrderInput = {
      ...validated,
      lines: expandToOneFilePerLine(validated.lines),
    };
    const resolved = await resolveLinesForAdminOrderUpdate(oldOrder, structure);
    await assertThermosArtworkOfEdit(oldOrder, structure.lines, resolved);
    const scalarPatch = scalarPatchFromValidated(
      validated,
      oldOrder,
      phoneForOrder,
      clientNameForOrder,
      nextClientId,
    );
    const isDealerClient = nextClientId
      ? (await prisma.studioCustomer.findUnique({ where: { id: nextClientId }, select: { isDealer: true } }))
          ?.isDealer === true
      : false;
    // An edit that leaves a dealer line without a price: the old line sum is not its price.
    const feeMdl: number = chargedUrgencyFeeMdl(oldOrder);
    const goods = (p: number | null): number | null => (p == null ? null : round2(p - feeMdl));
    const keptPrice = await keepOrClearDealerPrice({
      price: goods(scalarPatch.price),
      typed: validated.priceTyped === true,
      isDealerClient,
      resolved,
      stored: { goodsPrice: goods(serializeOrderPrice(oldOrder.price)), lines: oldOrder.orderLines },
    });
    if (keptPrice == null) scalarPatch.price = null;
    // «Ждёт цены»: a dealer order saved without a price gets the line sum once every line is priced.
    scalarPatch.price = await fillDealerOrderPrice({
      price: scalarPatch.price,
      isDealerClient,
      resolved,
      chargedUrgencyFeeMdl: chargedUrgencyFeeMdl(oldOrder),
    });

    await prisma.$transaction(async (tx) => {
      // One save of an order at a time: two edits side by side would both put the old stock
      // back and both take theirs. The sync works on the rows as they are under the lock.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
      const locked = await tx.order.findFirst({
        where: { id, deletedAt: null },
        include: { files: true, orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
      });
      if (!locked) throw new AdminOrderUpdateError("Order not found");
      await syncAdminOrderStructureInTx(tx, locked, structure, resolved, user.id, scalarPatch);
      // The dealer learns the price in the order chat.
      await notifyDealerPriceSetInTx(tx, {
        orderId: id,
        userId: user.id,
        isDealerClient,
        oldPrice: oldOrder.price,
        newPrice: scalarPatch.price,
      });
    }, HEAVY_TX_OPTIONS);

    const out = await prisma.order.findUniqueOrThrow({
      where: { id },
      include: {
        files: true,
        orderLines: {
          orderBy: { sortOrder: "asc" },
          include: { files: true },
        },
        studioClient: { select: STUDIO_CLIENT_SELECT },
      },
    });

    return NextResponse.json(serializeOrderWithPrice(out));
  } catch (error) {
    if (error instanceof ThermosArtworkError) return thermosArtworkResponse(error.problem);
    if (error instanceof OrderLineLimitError) {
      return NextResponse.json(
        { error: "Too many positions", code: error.code },
        { status: 400 },
      );
    }
    if (error instanceof AdminOrderResolveError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof AdminOrderUpdateError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Failed to update admin order:", error);
    if (error instanceof Error && error.name === "ZodError") {
      const uvCode = uvErrorCodeFromZodIssues((error as { issues?: { message?: unknown }[] }).issues);
      if (uvCode) return NextResponse.json({ error: uvCode, code: uvCode }, { status: 400 });
      return NextResponse.json(
        { error: "Validation failed", details: error },
        { status: 400 },
      );
    }
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: "Failed to update order", detail: message },
      { status: 500 },
    );
  }
}
