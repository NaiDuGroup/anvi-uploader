import { applyGiftSetsToResolved } from "@/lib/giftSet/giftSetServer";
import { uvErrorCodeFromZodIssues } from "@/lib/uv/uvErrors";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createAdminOrderSchema } from "@/lib/validations";
import { assertArtworkOfLines, artworkResponse } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import {
  serializeOrderWithPrice,
  toOrderPriceDecimal,
} from "@/lib/orderPriceDecimal";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { applyListPrice } from "@/lib/adminOrderUpdateHelpers";
import { applyManualLinePriceToResolved } from "@/lib/orderLines/applyManualLinePrice";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";
import { orderContactFromStudioCustomer } from "@/lib/studioClient";
import {
  AdminOrderResolveError,
  buildOrderDenormalizedScalars,
  computeOrderProductTypeForAdmin,
  normalizeAdminOrderLineInputs,
  OrderLineLimitError,
} from "@/lib/adminOrderCreateHelpers";
import { OrderSubmission, type OrderAnswer } from "@/lib/orderCreate/orderReplay";
import {
  createOrderWithResolvedLines,
  resolveOrderLines,
} from "@/lib/orderCreate/orderLines";
import { logNameHintsLeft } from "@/lib/orderNameHintsLog";
import { isStaffOrderFileUrl, orderFileUrlIssues } from "@/lib/library/libraryKeys";
import { recordLibraryUse } from "@/lib/library/libraryUsage";
import { loadDealerUrgencyOffer } from "@/lib/dealerUrgencyServer";
import { dealerUrgencyOnColumns, priceWithUrgencyFee, URGENCY_LOG_ACTIONS } from "@/lib/dealerUrgency";

const staffOrder: OrderAnswer = (o) => serializeOrderWithPrice(o);

/** Order from the staff wizard. The same `submitId` sent again (the answer got lost) gives the order already made. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: only admin can create orders" },
      { status: 403 },
    );
  }

  const submission = new OrderSubmission();
  try {
    const body = await request.json();
    const validated = createAdminOrderSchema.parse(body);
    // Order files must be our own storage keys (uploads / library / storefront copies) or http(s) links.
    const badFileUrls = orderFileUrlIssues(
      [...(validated.lines ?? []), { files: validated.files ?? [] }],
      isStaffOrderFileUrl,
    );
    if (badFileUrls.length > 0) {
      return NextResponse.json(
        { error: "Invalid file key", code: "invalid_file_url", fields: badFileUrls },
        { status: 400 },
      );
    }

    const earlier = await submission.earlier(validated.submitId, { accountId: user.id, phone: validated.phone }, staffOrder);
    if (earlier) return earlier;

    let clientId: string | null | undefined = validated.clientId ?? undefined;
    let phoneForOrder = validated.phone;
    let clientNameForOrder: string | null | undefined = validated.clientName;

    if (clientId) {
      const c = await prisma.studioCustomer.findUnique({
        where: { id: clientId },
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
          { error: "Linked client must have a phone number of at least 8 characters" },
          { status: 400 },
        );
      }
      phoneForOrder = oc.phone;
      clientNameForOrder = oc.clientName ?? undefined;
    } else {
      const linked = await findClientIdByOrderPhone(validated.phone);
      if (linked) clientId = linked;
    }

    // «Срочно» for a dealer client: the dealer's own urgency, exactly as the cabinet
    // checkbox (fee from the dealer's card / the global setting, added to the price).
    let urgencyFee: number | null = null;
    if (validated.urgent === true) {
      const offer = clientId ? await loadDealerUrgencyOffer(prisma, clientId) : { available: false as const };
      if (!offer.available) {
        return NextResponse.json(
          { error: "Urgency is not available for this client", code: "urgency_unavailable" },
          { status: 400 },
        );
      }
      urgencyFee = offer.feeMdl;
    }

    const lineInputs = normalizeAdminOrderLineInputs(validated);
    const { resolved } = await resolveOrderLines(lineInputs);
    await assertArtworkOfLines(resolved);
    // Photos on paper at the price list, when the staff chose a retail client or none.
    const dealerClient: boolean =
      validated.clientId != null && (await prisma.studioCustomer.findUnique({ where: { id: validated.clientId }, select: { isDealer: true } }))?.isDealer === true;
    // Staff «ручная цена» of non-sheet lines (sheet lines: in the resolver).
    for (const r of resolved) {
      if (!isSheetProductType(r.input.productType)) applyManualLinePriceToResolved(r, r.input, null);
      if (!dealerClient && r.input.customerType !== "dealer" && r.input.productType === "paper_print") applyListPrice(r, r.input.manualUnitPriceMdl);
    }
    // «Набор»: the set price wins over a line's manual price; staff may set the price of one set.
    await applyGiftSetsToResolved(resolved, { allowManualPrice: true });

    const orderProductType = computeOrderProductTypeForAdmin(resolved);
    const denorm = buildOrderDenormalizedScalars(orderProductType, resolved);

    const order = await createOrderWithResolvedLines({
      order: {
        phone: phoneForOrder,
        clientName: clientNameForOrder,
        clientId: clientId ?? undefined,
        notes: validated.notes,
        // Staff type the goods price; with dealer urgency the stored price is goods + fee
        // (`staffPriceToStored`), as on a cabinet order.
        price: toOrderPriceDecimal(priceWithUrgencyFee(validated.price ?? null, urgencyFee)) ?? undefined,
        ...denorm,
        ...(urgencyFee !== null ? dealerUrgencyOnColumns(urgencyFee, user.id, new Date()) : {}),
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        createdBy: user.id,
        sentToWorkshopBy: user.id,
        assignedTo: user.id,
        publicToken: submission.publicToken,
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      },
      resolved,
      actorId: user.id,
      afterCreate: async (tx, out) => {
        await logNameHintsLeft(tx, { orderId: out.id, userId: user.id, before: null, after: out });
        if (urgencyFee !== null) {
          await tx.orderLog.create({
            data: {
              orderId: out.id,
              userId: user.id,
              action: URGENCY_LOG_ACTIONS.dealerOn,
              field: "isPrio",
              oldValue: "false",
              newValue: "true",
              metadata: { feeMdl: urgencyFee, goodsTotalMdl: validated.price ?? null, byStaff: true },
            },
          });
        }
        // «Из библиотеки»: count one use of each library file the order reuses.
        await recordLibraryUse(tx, resolved.flatMap((r) => r.input.files.map((f) => f.fileUrl)));
        if (!validated.fromInvoiceLineItemId) return;
        const lineItem = await tx.invoiceLineItem.findUnique({
          where: { id: validated.fromInvoiceLineItemId },
          select: {
            id: true,
            orderId: true,
            order: { select: { deletedAt: true } },
            invoice: { select: { clientId: true, status: true } },
          },
        });
        if (
          lineItem &&
          // Also when the order it was linked to is in the trash: this one takes its place.
          (lineItem.orderId == null || lineItem.order?.deletedAt != null) &&
          (lineItem.invoice.status === "DRAFT" ||
            lineItem.invoice.status === "ISSUED") &&
          lineItem.invoice.clientId === clientId
        ) {
          await tx.invoiceLineItem.update({
            where: { id: lineItem.id },
            data: { orderId: out.id },
          });
        }
      },
    });

    return NextResponse.json(staffOrder(order), { status: 201 });
  } catch (error) {
    // The same submission was being saved at the same moment: its transaction won, this one left nothing.
    const earlier = await submission.afterError(error);
    if (earlier) return earlier;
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
    console.error("Failed to create admin order:", error);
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
      { error: "Failed to create order", detail: message },
      { status: 500 },
    );
  }
}
