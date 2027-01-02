import { withoutStockItemCost } from "@/lib/stockItem/stockItem";
import { isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import type { Prisma } from "@prisma/client";
import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { assertLineArtwork, artworkResponse } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { NextRequest, NextResponse } from "next/server";
import { runAfter } from "@/lib/runAfter";
import { syncPhotoRecordsInTx } from "@/lib/shop/photoLineSync";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import { adminUpdateShopEvents, notifyShopOrder } from "@/lib/email/shopNotify";
import { prisma } from "@/lib/prisma";
import { updateOrderSchema, type UpdateOrderInput } from "@/lib/validations";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import { buildUpdateLogEntries } from "@/lib/orderLog";
import { orderLinesStatusSyncWrite } from "@/lib/orderLineStatusSync";
import { LinesNeedLayoutError, LinesOutstandingError, prepareOrderStatusWriteInTx } from "@/lib/orderLineStatusUpdate";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";
import { orderContactFromStudioCustomer } from "@/lib/studioClient";
import { returnMugStockForOrder } from "@/lib/mug/mugOrderStock";
import { returnNotebookStockForOrder } from "@/lib/notebook/notebookOrderStock";
import { returnPenStockForOrder } from "@/lib/pen/penOrderStock";
import { returnPrinterConsumablesForOrder } from "@/lib/stock/unified/printers";
import { returnMaterialStockForOrder } from "@/lib/stock/unified/materialOrderStock";
import { returnStockItemStockForOrder } from "@/lib/stockItem/stockItemOrderStock";
import { returnDtfStockForOrder } from "@/lib/dtf/dtfOrderStock";
import { returnUvStockForOrder } from "@/lib/uv/uvOrderStock";
import { returnSublimationStockForOrder } from "@/lib/sublimation/sublimationOrderStock";
import {
  serializeOrderWithPrice,
  toOrderPriceDecimal,
} from "@/lib/orderPriceDecimal";
import { deliveredAutoMarksPaid } from "@/lib/shop/orderRules";
import { lockChargedUrgencyFeeInTx, planStaffUrgencyOffInTx } from "@/lib/dealerUrgencyStaff";
import { staffPriceToStored } from "@/lib/dealerUrgency";
import { priceGuardFactsOf, priceGuardViolation, PriceRequiredError, priceRequiredBody } from "@/lib/orderPriceGuard";
import { notifyDealerPriceSetInTx } from "@/lib/dealerPriceSetNotice";

import { assertNotMergedAwayInTx, OrderMergedAwayError } from "@/lib/orderMerge/orderMergeServer";
import { mergedAwayResponse } from "@/lib/orderMerge/orderMergeErrors";

class NoProductLinesError extends Error {}

/** What an update answers with. */
const UPDATED_ORDER_INCLUDE = {
  files: true,
  orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } },
  studioClient: {
    select: { id: true, kind: true, phone: true, personName: true, companyName: true, companyIdno: true },
  },
} as const satisfies Prisma.OrderInclude;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Per-step millisecond timings, surfaced as a `Server-Timing` header and a
  // structured server log so the prod latency of a status change can be split
  // into session lookup / reads / write / log write. Mirrors the diagnostic
  // pattern already used by GET /api/orders (see `src/app/api/orders/route.ts`).
  const handlerStartedAt = Date.now();
  const timings: Record<string, number> = {};
  const measure = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    const startedAt = Date.now();
    try {
      return await run();
    } finally {
      timings[label] = (timings[label] ?? 0) + (Date.now() - startedAt);
    }
  };

  const user = await measure("sessionUser", () => getSessionUser());
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();
    const validated = updateOrderSchema.parse(body);

    const oldOrder = await measure("findOldOrder", () =>
      prisma.order.findUnique({
        where: { id },
        include: { files: true },
      }),
    );

    if (!oldOrder || oldOrder.deletedAt) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};

    if (validated.status !== undefined) data.status = validated.status;
    if (validated.assignedTo !== undefined) data.assignedTo = validated.assignedTo;
    if (validated.isWorkshop !== undefined) data.isWorkshop = validated.isWorkshop;
    if (validated.isPrio !== undefined) data.isPrio = validated.isPrio;
    if (validated.isPaid !== undefined) {
      data.isPaid = validated.isPaid;
      if (validated.isPaid !== oldOrder.isPaid) {
        data.paidAt = validated.isPaid ? new Date() : null;
      }
      // Staff confirming a storefront order's payment (e.g. paid at pickup):
      // keep the online payment state consistent, so it counts as paid everywhere.
      if (validated.isPaid && oldOrder.source === "shop" && oldOrder.paymentStatus !== "paid") {
        data.paymentStatus = "paid";
      }
    }
    if (validated.price !== undefined) {
      data.price = toOrderPriceDecimal(validated.price);
    }
    if (validated.issueReason !== undefined) data.issueReason = validated.issueReason;
    // Silent reason key (analytics): set together with the text; a text without a key clears an old key.
    if (validated.issueReason !== undefined) data.issueReasonCode = validated.issueReasonCode ?? null;
    if (validated.phone !== undefined) data.phone = validated.phone;
    if (validated.clientName !== undefined) data.clientName = validated.clientName;
    if (validated.notes !== undefined) data.notes = validated.notes;

    // Storefront delivery fields: admin only, storefront orders only.
    if (validated.trackingNumber !== undefined || validated.markShipped !== undefined) {
      if (!isAdmin(user.role)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (oldOrder.source !== "shop") {
        return NextResponse.json({ error: "Not a storefront order" }, { status: 400 });
      }
    }
    const shopLogEntries: { field: string; oldValue: string | null; newValue: string | null }[] = [];
    if (validated.trackingNumber !== undefined) {
      const next = validated.trackingNumber?.trim() || null;
      if (next !== oldOrder.trackingNumber) {
        data.trackingNumber = next;
        shopLogEntries.push({ field: "trackingNumber", oldValue: oldOrder.trackingNumber, newValue: next });
      }
    }
    if (validated.markShipped !== undefined) {
      const wasShipped = oldOrder.shippedAt != null;
      if (validated.markShipped !== wasShipped) {
        const at = validated.markShipped ? new Date() : null;
        data.shippedAt = at;
        shopLogEntries.push({
          field: "shippedAt",
          oldValue: oldOrder.shippedAt?.toISOString() ?? null,
          newValue: at?.toISOString() ?? null,
        });
      }
    }

    if (isAdmin(user.role)) {
      if (validated.clientId !== undefined) {
        if (validated.clientId !== null) {
          const c = await measure("clientLookup", () =>
            prisma.studioCustomer.findUnique({
              where: { id: validated.clientId as string },
              select: { id: true },
            }),
          );
          if (!c) {
            return NextResponse.json({ error: "Client not found" }, { status: 400 });
          }
        }
        data.clientId = validated.clientId;
      } else if (validated.phone !== undefined && oldOrder.clientId === null) {
        const auto = await findClientIdByOrderPhone(validated.phone);
        if (auto) data.clientId = auto;
      }
    }

    const nextClientId: string | null =
      data.clientId !== undefined
        ? (data.clientId as string | null)
        : oldOrder.clientId;

    if (isAdmin(user.role) && nextClientId) {
      const c = await measure("clientLookup", () =>
        prisma.studioCustomer.findUnique({
          where: { id: nextClientId },
          select: { kind: true, phone: true, personName: true, companyName: true },
        }),
      );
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
      data.phone = oc.phone;
      data.clientName = oc.clientName;
    }

    // «Ждёт цены»: the client this save leaves on the order (a re-link counts) decides
    // whether the price guard applies. Read only when the save could trip it.
    const clientChanged = data.clientId !== undefined && data.clientId !== oldOrder.clientId;
    const needGuardClient =
      (validated.isPaid === true && !oldOrder.isPaid) || (clientChanged && typeof data.status === "string");
    const nextIsDealer: boolean | undefined =
      needGuardClient && nextClientId
        ? (
            await measure("findClient", () =>
              prisma.studioCustomer.findUnique({ where: { id: nextClientId }, select: { isDealer: true } }),
            )
          )?.isDealer === true
        : needGuardClient
          ? false
          : undefined;
    // A dealer / staff goods order without a price is not marked paid (status moves: `prepareOrderStatusWriteInTx`).
    if (validated.isPaid === true && !oldOrder.isPaid) {
      const guardRow = await measure("findGuardFacts", () =>
        prisma.order.findUnique({
          where: { id },
          select: { source: true, creator: { select: { role: true } }, orderLines: { select: { productType: true } } },
        }),
      );
      if (
        priceGuardViolation({
          ...priceGuardFactsOf(guardRow ?? {}),
          isDealerClient: nextIsDealer === true,
          price: validated.price !== undefined ? validated.price : oldOrder.price,
          wasPaid: oldOrder.isPaid,
          nextPaid: true,
        })
      ) {
        return NextResponse.json(priceRequiredBody([id]), { status: 409 });
      }
    }

    const forLog: UpdateOrderInput = { ...validated };
    if (
      isAdmin(user.role) &&
      typeof data.clientId !== "undefined" &&
      validated.clientId === undefined
    ) {
      forLog.clientId = data.clientId as string | null;
    }

    if (isAdmin(user.role) && nextClientId) {
      forLog.phone = data.phone as string;
      forLog.clientName = (data.clientName as string | null) ?? null;
    }

    const logEntries = buildUpdateLogEntries(oldOrder, forLog, user.id);
    for (const e of shopLogEntries) {
      logEntries.push({ orderId: id, userId: user.id, action: "field_updated", ...e });
    }

    if (validated.status !== undefined) {
      data.assignedTo = user.id;
    }

    if (validated.status && validated.status !== "ISSUE") {
      data.issueReason = null;
      data.issueReasonCode = null;
    }

    // «Аналитика цеха»: the picked reason key rides along in the log metadata.
    if (validated.issueReasonCode !== undefined) {
      for (const e of logEntries) {
        if (
          (e.action === "status_changed" && e.newValue === "ISSUE") ||
          (e.action === "field_updated" && e.field === "issueReason")
        ) {
          e.metadata = { issueReasonCode: validated.issueReasonCode };
        }
      }
    }

    if (
      validated.status === "SENT_TO_WORKSHOP" ||
      validated.status === "WORKSHOP_PRINTING" ||
      validated.status === "WORKSHOP_READY"
    ) {
      data.isWorkshop = true;
      if (validated.status === "SENT_TO_WORKSHOP") {
        data.sentToWorkshopBy = user.id;
      }
    }
    if (
      validated.status === "NEW" ||
      validated.status === "IN_PROGRESS" ||
      validated.status === "READY_IN_STUDIO"
    ) {
      data.isWorkshop = false;
    }

    if (validated.status === "DELIVERED") {
      data.isPrio = false;
      // Cash at hand-over for studio orders; storefront orders are paid online,
      // dealer orders are paid monthly (marked paid by hand).
      // The client this save leaves on the order (a re-link in the same save counts).
      const deliveredClientId =
        typeof data.clientId !== "undefined" ? (data.clientId as string | null) : oldOrder.clientId;
      const clientIsDealer =
        !oldOrder.isPaid && deliveredClientId
          ? (
              await measure("findClient", () =>
                prisma.studioCustomer.findUnique({
                  where: { id: deliveredClientId },
                  select: { isDealer: true },
                }),
              )
            )?.isDealer === true
          : false;
      if (
        !oldOrder.isPaid &&
        deliveredAutoMarksPaid({ source: oldOrder.source, paymentProvider: oldOrder.paymentProvider, clientIsDealer })
      ) {
        data.isPaid = true;
        data.paidAt = new Date();
        // Pay-on-delivery storefront order: paid at hand-over.
        if (oldOrder.source === "shop" && oldOrder.paymentStatus !== "paid") data.paymentStatus = "paid";
        logEntries.push({
          orderId: id,
          userId: user.id,
          action: "field_updated",
          field: "isPaid",
          oldValue: "false",
          newValue: "true",
        });
      }
    }

    if (validated.addFiles?.length || validated.removeFileIds?.length || validated.updateFiles?.length) {
      // A postcard «Пакет файлов» names its files: they change only with the pack (order form, file replace).
      const lines = await prisma.orderLine.findMany({
        where: { orderId: id },
        orderBy: { sortOrder: "asc" },
        select: { businessCardLineData: true, files: { select: { id: true } } },
      });
      const touched = new Set([...(validated.removeFileIds ?? []), ...(validated.updateFiles ?? []).map((f) => f.id)]);
      const hitsPack = lines.some(
        (l, i) =>
          parseBusinessCardLineData(l.businessCardLineData)?.postcard?.pack != null &&
          ((i === 0 && Boolean(validated.addFiles?.length)) || l.files.some((f) => touched.has(f.id))),
      );
      if (hitsPack) {
        return NextResponse.json(
          { error: "postcard_pack_files_locked", message: "Файлы пакета карточек меняются в форме заказа или кнопкой «Заменить файл»" },
          { status: 409 },
        );
      }
    }

    if (validated.addFiles?.length) {
      // Added files go to the first line (below): one with an exact layout size takes that size only.
      const anchor = await prisma.orderLine.findFirst({
        where: { orderId: id },
        orderBy: { sortOrder: "asc" },
        select: {
          productType: true,
          uvLineData: true,
          sublimationLineData: true,
          businessCardLineData: true,
          mugProductSnapshot: true,
          notebookProductSnapshot: true,
          penProductSnapshot: true,
          setData: true,
        },
      });
      await assertLineArtwork(anchor, validated.addFiles);
    }

    // One transaction: the order row is locked, the «Нужен макет» lines are
    // read and the status planned against them (`planOrderStatusWrite`), then
    // files, order + lines and the log are written. A refused status writes nothing.
    const { order, keptLineCodes } = await prisma.$transaction(async (tx) => {
      await assertNotMergedAwayInTx(tx, id, "write");
      let keptLineCodes: string[] = [];
      // Lines follow the REQUESTED status (WORKSHOP_READY → DONE) even when the
      // stored one is derived differently (a kept «Нужен макет» line → WORKSHOP_PRINTING).
      let linesSync = orderLinesStatusSyncWrite(data.status);
      if (typeof data.status === "string") {
        const prepared = await measure("lockOrder", () =>
          prepareOrderStatusWriteInTx(
            tx,
            id,
            data.status as string,
            {
              ...(validated.price !== undefined ? { nextPrice: validated.price } : {}),
              ...(clientChanged && nextIsDealer !== undefined ? { isDealerClient: nextIsDealer } : {}),
            },
          ),
        );
        if (prepared) {
          linesSync = orderLinesStatusSyncWrite(data.status, new Date(), prepared.linesKept);
          data.status = prepared.status;
          // Photos only: such an order never enters the workshop.
          if (prepared.status === "IN_PROGRESS" && data.isWorkshop === true) {
            data.isWorkshop = false;
            delete data.sentToWorkshopBy;
          }
          keptLineCodes = prepared.keptLineCodes;
          // The status log follows the stored (possibly derived) status, against the locked old one.
          const others = logEntries.filter((e) => e.action !== "status_changed");
          logEntries.length = 0;
          logEntries.push(...others);
          if (prepared.status !== prepared.order.status) {
            logEntries.push({
              orderId: id,
              userId: user.id,
              action: "status_changed",
              field: "status",
              oldValue: prepared.order.status,
              newValue: prepared.status,
              ...(prepared.status !== validated.status
                ? { metadata: { requested: validated.status, keptNeedsLayoutLines: prepared.keptLineCodes } }
                : prepared.status === "ISSUE" && validated.issueReasonCode !== undefined
                  ? { metadata: { issueReasonCode: validated.issueReasonCode } }
                  : {}),
            });
          }
        }
      }

      if (validated.removeFileIds && validated.removeFileIds.length > 0) {
        await measure("fileMutations", () =>
          tx.file.deleteMany({
            where: { id: { in: validated.removeFileIds }, orderId: id },
          }),
        );
      }

      if (validated.updateFiles && validated.updateFiles.length > 0) {
        for (const uf of validated.updateFiles) {
          await measure("fileMutations", () =>
            tx.file.update({
              where: { id: uf.id },
              data: {
                ...(uf.copies !== undefined && { copies: uf.copies }),
                ...(uf.color !== undefined && { color: uf.color }),
                ...(uf.paperType !== undefined && { paperType: uf.paperType }),
              },
            }),
          );
        }
      }

      if (validated.addFiles && validated.addFiles.length > 0) {
        const anchorLine = await measure("fileMutations", () =>
          tx.orderLine.findFirst({
            where: { orderId: id },
            orderBy: { sortOrder: "asc" },
            select: { id: true },
          }),
        );
        if (!anchorLine) throw new NoProductLinesError();
        await measure("fileMutations", () =>
          tx.file.createMany({
            data: validated.addFiles!.map((f) => ({
              orderId: id,
              orderLineId: anchorLine.id,
              fileName: f.fileName,
              fileUrl: f.fileUrl,
              copies: f.copies,
              color: f.color,
              paperType: f.paperType ?? null,
              pageCount: f.pageCount ?? null,
            })),
          }),
        );
      }
      if (validated.addFiles?.length || validated.removeFileIds?.length) {
        await measure("fileMutations", () => renameGeneratedLayoutsInTx(tx, id));
      }

      if (validated.addFiles?.length || validated.removeFileIds?.length || validated.updateFiles?.length) {
        await measure("fileMutations", () => syncPhotoRecordsInTx(tx, id));
      }

      let urgencyRemoved = false;
      // Staff took 🔥 off an order the dealer asked to be urgent: the dealer's
      // fee goes with it (the automatic reset on «Выдан» keeps it).
      if (
        validated.isPrio === false &&
        validated.status !== "DELIVERED" &&
        oldOrder.isPrio &&
        oldOrder.urgencyByDealerAt
      ) {
        const urgencyOff = await planStaffUrgencyOffInTx(tx, {
          orderId: id,
          userId: user.id,
          priceSetInSameSave: validated.price !== undefined,
        });
        if (urgencyOff) {
          // A price typed in the same save is not in `urgencyOff.data`: the staff's price wins.
          Object.assign(data, urgencyOff.data);
          logEntries.push(urgencyOff.log as (typeof logEntries)[number]);
          urgencyRemoved = true;
        }
      }

      // Price contract: on an order with a charged dealer urgency fee the staff
      // price is the GOODS price; the stored price is goods + fee (the fee leaves
      // only via waive / urgency off). Not when the fee went away in this save.
      if (validated.price !== undefined && validated.price !== null && !urgencyRemoved) {
        const fee = await lockChargedUrgencyFeeInTx(tx, id);
        if (fee > 0) {
          const stored = staffPriceToStored(validated.price, fee);
          data.price = toOrderPriceDecimal(stored);
          for (let i = logEntries.length - 1; i >= 0; i--) {
            const e = logEntries[i]!;
            if (e.action !== "field_updated" || e.field !== "price") continue;
            e.newValue = stored == null ? null : String(stored);
            e.metadata = { staffGoodsPriceMdl: validated.price, urgencyFeeMdl: fee };
            // Re-saving the same goods price changes nothing: no log line.
            if (e.oldValue !== null && Number(e.oldValue) === stored) logEntries.splice(i, 1);
          }
        }
      }

      const written = await measure("orderUpdate", () =>
        tx.order.update({
          where: { id },
          // Lines follow the new status in the same write (ISSUE keeps them,
          // «Нужен макет» lines are never moved).
          data: { ...data, ...linesSync },
          include: UPDATED_ORDER_INCLUDE,
        }),
      );

      if (logEntries.length > 0) {
        await measure("orderLogWrite", () =>
          tx.orderLog.createMany({ data: logEntries }),
        );
      }
      // Photos of the order: the lab queue follows the hand-over, changed files may change the place.
      const filesChanged = !!(validated.addFiles?.length || validated.removeFileIds?.length || validated.updateFiles?.length);
      let order = written;
      if (validated.status !== undefined || filesChanged) {
        await settleOrderPlacesInTx(tx, id, {
          userId: user.id,
          filesChanged,
          handOver: validated.status !== undefined && isWorkshopPhaseStatus(validated.status),
        });
        order = await tx.order.findUniqueOrThrow({ where: { id }, include: UPDATED_ORDER_INCLUDE });
      }
      // «Ждёт цены» → priced: the dealer learns it in the order chat.
      if (validated.price !== undefined && oldOrder.price == null && order.price != null && order.clientId) {
        const owner = await tx.studioCustomer.findUnique({ where: { id: order.clientId }, select: { isDealer: true } });
        await notifyDealerPriceSetInTx(tx, {
          orderId: id,
          userId: user.id,
          isDealerClient: owner?.isDealer === true,
          oldPrice: oldOrder.price,
          newPrice: order.price,
        });
      }
      return { order, keptLineCodes };
    });

    // Storefront customer e-mails (shipped with EVS tracking / ready for pickup), after the response.
    for (const ev of adminUpdateShopEvents(oldOrder, order)) {
      runAfter(() => notifyShopOrder(order.id, ev.event, { force: ev.force }));
    }

    const totalMs = Date.now() - handlerStartedAt;
    const timingParts = Object.entries(timings).map(
      ([label, ms]) => `${label};dur=${ms.toFixed(1)}`,
    );
    timingParts.push(`orderUpdateHandler;dur=${totalMs.toFixed(1)}`);
    // `keptNeedsLayoutLines`: «Нужен макет» lines the status write left as they
    // are (the UI says so, with the stored `status`, which may be derived).
    const response = NextResponse.json({
      ...serializeOrderWithPrice({ ...order, orderLines: order.orderLines.map(withoutStockItemCost) }),
      keptNeedsLayoutLines: keptLineCodes,
    });
    response.headers.set("Server-Timing", timingParts.join(","));
    response.headers.set("X-Order-Update-Server-Time-Ms", totalMs.toFixed(1));
    console.log(
      `[orders.patch] id=${id} status=${validated.status ?? "-"} total=${totalMs.toFixed(1)}ms ${timingParts.join(" ")}`,
    );
    return response;
  } catch (error) {
    if (error instanceof ArtworkSizeError) return artworkResponse(error.problem);
    if (error instanceof OrderMergedAwayError) return mergedAwayResponse();
    if (error instanceof LinesNeedLayoutError) {
      return NextResponse.json({ error: "lines_need_layout", lines: error.lineCodes }, { status: 409 });
    }
    if (error instanceof LinesOutstandingError) {
      return NextResponse.json({ error: "lines_at_lab", lines: error.lineCodes }, { status: 409 });
    }
    if (error instanceof PriceRequiredError) {
      return NextResponse.json(priceRequiredBody(error.orderIds), { status: 409 });
    }
    if (error instanceof NoProductLinesError) {
      return NextResponse.json(
        { error: "Order has no product lines; cannot add files" },
        { status: 400 },
      );
    }
    console.error("Failed to update order:", error);
    if (error instanceof Error && error.name === "ZodError") {
      return NextResponse.json(
        { error: "Validation failed", details: error },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "Failed to update order" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: only admin can delete orders" },
      { status: 403 },
    );
  }

  try {
    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        files: true,
        orderLines: { include: { files: true } },
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }
    if (order.deletedAt) {
      return NextResponse.json({ error: "Order is already in trash" }, { status: 409 });
    }

    await prisma.$transaction(async (tx) => {
      await assertNotMergedAwayInTx(tx, id, "write");
      await tx.order.update({
        where: { id },
        data: { deletedAt: new Date() },
      });

      // «Товар со склада» first: it settles its variants whole, the per-variant returns below find nothing left of them.
      await returnStockItemStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      // Rolls and paper: what the order still holds by the unified ledger (nothing when it
      // waited for stock; rolls go back to the roll they sit on after layout transfers).
      await returnMaterialStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      await returnDtfStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      await returnUvStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      await returnSublimationStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      // Mugs / pens / notebooks: what the order still holds by the unified ledger (nothing when it waited for stock).
      await returnMugStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      await returnPenStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      await returnNotebookStockForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });
      // Ink / toner / DTF consumables the order still holds (old orders: wide-format ink archive).
      await returnPrinterConsumablesForOrder(tx, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdById: user.id,
      });

      await tx.orderLog.create({
        data: {
          orderId: id,
          userId: user.id,
          action: "deleted",
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OrderMergedAwayError) return mergedAwayResponse();
    console.error("Failed to delete order:", error);
    return NextResponse.json(
      { error: "Failed to delete order" },
      { status: 500 },
    );
  }
}
