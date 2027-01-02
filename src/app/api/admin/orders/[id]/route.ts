import { assertArtworkOfEdit, artworkResponse } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import { NextRequest, NextResponse } from "next/server";
import { uvErrorCodeFromZodIssues } from "@/lib/uv/uvErrors";
import { giftSetStockHeldForOrder } from "@/lib/giftSet/giftSetStock";
import { isStaffOrderFileUrl, orderFileUrlIssues } from "@/lib/library/libraryKeys";
import { chargedUrgencyFeeMdl, staffPriceToStored } from "@/lib/dealerUrgency";
import { round2 } from "@/lib/money";
import { fillDealerOrderPrice, keepOrClearDealerPrice } from "@/lib/orderCreate/dealerPriceFill";
import { followListPrice } from "@/lib/walkIn/listOrderPrice";
import { notifyDealerPriceSetInTx } from "@/lib/dealerPriceSetNotice";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { assertEditKnowsMergedLinesInTx, OrderEditStaleError } from "@/lib/orderMerge/orderMergeServer";
import { editStaleResponse } from "@/lib/orderMerge/orderMergeErrors";
import { assertOrderNotChanged, loadOrderEditVersion, OrderChangedError, orderChangedResponse } from "@/lib/orderEdit/orderEditGuard";
import { shopOrderEditBlock, shopOrderPriceExtrasMdl, shopOrderPriceFromLines } from "@/lib/shop/orderFlags";
import { applyShopLineViewsInTx } from "@/lib/shop/shopOrderEdit";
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
import { walkInPhotoEditLines } from "@/lib/walkIn/photoLineEdit";
import {
  serializeOrderPrice,
  serializeOrderWithPrice,
} from "@/lib/orderPriceDecimal";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";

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
  const editVersion = await loadOrderEditVersion(prisma, id);
  const order = await loadAdminOrderDetail(id);
  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Dealer urgency fee still charged: the wizard shows price − fee as the goods price.
  const { urgencyFee: _urgencyFee, ...rest } = order;
  void _urgencyFee;
  // «Без цены» of a staff goods order (`orderPriceGuard.ts`): the wizard needs who made the order.
  const creator = order.createdBy
    ? await prisma.user.findUnique({ where: { id: order.createdBy }, select: { role: true } })
    : null;
  return NextResponse.json({
    ...serializeOrderWithPrice(rest),
    /** The form sends it back with the save (`baseVersion`). */
    editVersion,
    dealerUrgencyFeeMdl: chargedUrgencyFeeMdl(order),
    createdByStaff: creator != null && isAdmin(creator.role),
    giftSetStockHeld: await giftSetStockHeldForOrder(prisma, order.id),
    ...(order.source === "shop" ? { shopEdit: shopEditInfo(order) } : {}),
  });
}

/** A storefront order line the studio list cannot price: the buyer would see 0 lei. */
const SHOP_LINE_PRICE_REQUIRED_MESSAGE = "У позиции заказа сайта нет цены — укажите цену вручную.";

/** Storefront order in the wizard: why it cannot be edited, and what its price holds besides the lines. */
function shopEditInfo(order: OrderWithLinesAndFiles) {
  const num = (v: { toString(): string } | null): number => (v == null ? 0 : Number(v.toString()) || 0);
  return {
    block: shopOrderEditBlock(order),
    deliveryMdl: num(order.deliveryPriceMdl),
    discountMdl: num(order.promoDiscountMdl),
    promoCode: order.promoCode,
    /** Order price − this = the lines' price (the wizard's price field). */
    extrasMdl: shopOrderPriceExtrasMdl(order),
    paymentProvider: order.paymentProvider,
  };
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
    // A storefront order likewise: the wizard's price is the lines' price, the
    // stored one adds the delivery and takes the promo discount off.
    price:
      validated.price !== undefined
        ? oldOrder.source === "shop"
          ? validated.price == null
            ? null
            : shopOrderPriceFromLines(validated.price, oldOrder).priceMdl
          : staffPriceToStored(validated.price, chargedUrgencyFeeMdl(oldOrder))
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
    // Storefront orders: editable while nobody paid online and the work has not
    // started (`shopOrderEditBlock`); paid online, test orders (no stock taken)
    // and orders in the workshop stay out. See `src/lib/shop/shopOrderEdit.ts`.
    const isShop = oldOrder.source === "shop";
    const shopBlock = shopOrderEditBlock(oldOrder);
    if (shopBlock) {
      return NextResponse.json(
        { error: shopBlock.message, code: "shop_order_not_editable", reason: shopBlock.code },
        { status: 409 },
      );
    }
    const validated = updateAdminOrderSchema.parse(body);
    if (isShop && validated.lines.some((l) => l.shopTotalMdl === null || (l.shopTotalMdl != null && !(l.shopTotalMdl > 0)))) {
      return NextResponse.json(
        { error: SHOP_LINE_PRICE_REQUIRED_MESSAGE, code: "shop_line_price_required" },
        { status: 400 },
      );
    }
    if (isShop && validated.price === null) {
      return NextResponse.json(
        { error: "У заказа сайта должна быть цена: клиент платит эту сумму.", code: "shop_order_price_required" },
        { status: 400 },
      );
    }
    const badFileUrls = orderFileUrlIssues(validated.lines, isStaffOrderFileUrl);
    if (badFileUrls.length > 0) {
      return NextResponse.json(
        { error: "Invalid file key", code: "invalid_file_url", fields: badFileUrls },
        { status: 400 },
      );
    }

    const editCheck = {
      orderId: id,
      sent: validated.baseVersion,
      knownLineIds: validated.baseLineIds ?? validated.lines.map((l) => l.orderLineId),
      viewer: { userId: user.id, kind: "staff" as const },
    };
    // Before the lines are resolved: a file replaced meanwhile would only fail as «files changed».
    await assertOrderNotChanged(prisma, { ...editCheck, order: oldOrder });

    let nextClientId: string | null =
      validated.clientId !== undefined
        ? validated.clientId
        : oldOrder.clientId;

    let phoneForOrder = validated.phone;
    let clientNameForOrder: string | null =
      validated.clientName !== undefined
        ? validated.clientName
        : oldOrder.clientName;

    const linkedByPhone: boolean = !nextClientId;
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

    // A storefront line stays one line with all its files (the buyer's photo set
    // is one cart line); studio lines split one file per line as usual. So does a
    // cut line whose cut was taken off: only the cut kept its files together.
    const shopLines = new Map(oldOrder.orderLines.filter((l) => isShop && l.shopLineData != null).map((l) => [l.id, l] as const));
    // So do the photos of a walk-in upload, apart only where a size changed.
    const photos = walkInPhotoEditLines(validated.lines, isShop ? [] : oldOrder.orderLines);
    const structure: UpdateAdminOrderInput = {
      ...validated,
      lines: expandToOneFilePerLine(photos.lines, (l) => {
        if (photos.whole.has(l)) return true;
        const stored = l.orderLineId != null ? shopLines.get(l.orderLineId) : undefined;
        return stored != null && !(l.contourCut === null && parseLargeFormatLineData(stored.largeFormatLineData)?.contourCut != null);
      }),
    };
    // «Пакет файлов» of cards is a studio line: the buyer's page on anvi.md knows one front and one back.
    if (isShop && structure.lines.some((l) => l.productType === "postcard" && l.postcard?.pack)) {
      return NextResponse.json(
        { error: "postcard_pack_staff_only", message: "Пакет карточек нельзя добавить в заказ с сайта — создайте отдельный заказ" },
        { status: 400 },
      );
    }
    const isDealer = async (clientId: string | null): Promise<boolean> =>
      !isShop && clientId !== null && (await prisma.studioCustomer.findUnique({ where: { id: clientId }, select: { isDealer: true } }))?.isDealer === true;
    // A dealer found by the phone only now was shown retail prices: they stay for this save.
    const listPrices: boolean = !isShop && !(await isDealer(linkedByPhone ? null : nextClientId));
    const resolved = await resolveLinesForAdminOrderUpdate(oldOrder, structure, { listPrices });
    await assertArtworkOfEdit(oldOrder, structure.lines, resolved);
    const scalarPatch = scalarPatchFromValidated(
      validated,
      oldOrder,
      phoneForOrder,
      clientNameForOrder,
      nextClientId,
    );
    // A storefront order is a retail sale: the dealer price rules do not apply.
    const isDealerClient = await isDealer(nextClientId);
    if (listPrices) {
      scalarPatch.price = followListPrice({
        price: scalarPatch.price,
        typed: validated.priceTyped === true,
        resolved,
        stored: { price: serializeOrderPrice(oldOrder.price), lines: oldOrder.orderLines },
      });
    }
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
      await assertEditKnowsMergedLinesInTx(tx, id, editCheck.knownLineIds);
      await assertOrderNotChanged(tx, { ...editCheck, order: locked });
      // Sent to the workshop or paid while the staff edited: not saved over.
      const lockedShopBlock = shopOrderEditBlock(locked);
      if (lockedShopBlock) throw new AdminOrderUpdateError(lockedShopBlock.message);
      await syncAdminOrderStructureInTx(tx, locked, structure, resolved, user.id, scalarPatch);
      // What the buyer sees on anvi.md follows the edited lines.
      if (isShop) {
        // A fixed promo larger than the new lines: applied only up to them (price 0, not negative).
        if (validated.price != null) {
          const { discountMdl } = shopOrderPriceFromLines(validated.price, locked);
          const storedDiscount = locked.promoDiscountMdl == null ? null : Number(locked.promoDiscountMdl);
          if (storedDiscount != null && Math.abs(storedDiscount - discountMdl) >= 0.005) {
            await tx.order.update({ where: { id }, data: { promoDiscountMdl: discountMdl } });
          }
        }
        await applyShopLineViewsInTx(tx, {
          orderId: id,
          locale: oldOrder.shopLocale,
          totals: structure.lines.map((l) => l.shopTotalMdl),
          before: locked.orderLines,
        });
      }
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
    if (error instanceof ArtworkSizeError) return artworkResponse(error.problem);
    if (error instanceof OrderLineLimitError) {
      return NextResponse.json(
        { error: "Too many positions", code: error.code },
        { status: 400 },
      );
    }
    if (error instanceof AdminOrderResolveError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof OrderEditStaleError) return editStaleResponse();
    if (error instanceof OrderChangedError) return orderChangedResponse(error);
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
