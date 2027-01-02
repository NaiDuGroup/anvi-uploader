import "server-only";
import type { Prisma } from "@prisma/client";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import {
  dealerModifyBlockReason,
  type DealerModifyBlock,
} from "@/lib/dealerOrderModify";
import {
  buildAdminOrderUpdateLineInputs,
  syncAdminOrderStructureInTx,
  type OrderWithLinesAndFiles,
  applyStoredLinePricesToResolved,
  dbLineSpecSource,
  resolvedLineSpecSource,
  storedStockItemOf,
} from "@/lib/adminOrderUpdateHelpers";
import { samePositions } from "@/lib/orderCreate/samePositions";
import { assertOrderNotChanged } from "@/lib/orderEdit/orderEditGuard";
import { AdminOrderResolveError, expandToOneFilePerLine } from "@/lib/adminOrderCreateHelpers";
import { walkInPhotoEditLines } from "@/lib/walkIn/photoLineEdit";
import { storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { findArtworkLargerThanOrdered } from "@/lib/files/serverArtworkCheck";
import { assertArtworkOfEdit } from "@/lib/files/lineArtworkServer";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import { assertEditKnowsMergedLinesInTx } from "@/lib/orderMerge/orderMergeServer";
import { storedGiftSetPrices, storedReadySets } from "@/lib/giftSet/giftSet";
import { dealerFreeLines, dealerLineTotalsMdl, dealerOrderTotalMdl } from "@/lib/orderCreate/dealerLinePrices";
import { serializeOrderPrice } from "@/lib/orderPriceDecimal";
import type { AdminOrderLineInput, DealerOrderUpdateInput, UpdateAdminOrderInput } from "@/lib/validations";
import { returnMugStockForOrder } from "@/lib/mug/mugOrderStock";
import { returnNotebookStockForOrder } from "@/lib/notebook/notebookOrderStock";
import { returnPenStockForOrder } from "@/lib/pen/penOrderStock";
import { returnPrinterConsumablesForOrder } from "@/lib/stock/unified/printers";
import { returnMaterialStockForOrder } from "@/lib/stock/unified/materialOrderStock";
import { isStockItemProductType, STOCK_ITEM_PRODUCT_TYPE } from "@/lib/stockItem/stockItem";
import { returnStockItemStockForOrder } from "@/lib/stockItem/stockItemOrderStock";
import { returnDtfStockForOrder } from "@/lib/dtf/dtfOrderStock";
import { returnUvStockForOrder } from "@/lib/uv/uvOrderStock";
import { returnSublimationStockForOrder } from "@/lib/sublimation/sublimationOrderStock";
import { loadDealerUrgencyOffer } from "@/lib/dealerUrgencyServer";
import {
  chargedUrgencyFeeMdl,
  DEALER_URGENCY_OFF_COLUMNS,
  dealerUrgencyOnColumns,
  orderUrgencyState,
  planDealerUrgencyChange,
  priceWithUrgencyFee,
  storedPriceToStaff,
  URGENCY_LOG_ACTIONS,
  type DealerUrgencyOffer,
  type OrderUrgencyState,
} from "@/lib/dealerUrgency";

/**
 * Dealer edit / cancel of an own cabinet order (stage 1). Ownership and the
 * «until printing starts» rule ({@link dealerModifyBlockReason}) are checked
 * twice: once on the loaded order (fast refusal) and again inside the write
 * transaction on the row locked with `SELECT … FOR UPDATE`, so a status
 * change by the staff (or the mug batch) that lands first makes the dealer's
 * write fail cleanly instead of rewriting an order that is being printed.
 */

export type DealerOrderModifyErrorCode =
  /** No such order for this dealer (also another client's order: never revealed). */
  | "not_found"
  /** The order exists but can no longer be changed (see `block`). */
  | "order_locked"
  /** Large-format artwork prints bigger than the ordered size. */
  | "artwork_larger_than_ordered"
  /** «Срочно» asked for, but the dealer's card says urgency is not available. */
  | "urgency_unavailable";

export class DealerOrderModifyError extends Error {
  constructor(
    readonly code: DealerOrderModifyErrorCode,
    readonly block: DealerModifyBlock | null = null,
    readonly detail?: string,
  ) {
    super(code);
    this.name = "DealerOrderModifyError";
  }
}

export interface DealerActor {
  /** `User.id` of the dealer's portal account. */
  userId: string;
  /** The dealer's `StudioCustomer.id`: only orders with this `clientId` are theirs. */
  studioCustomerId: string;
}

/** Test seams for race tests: run inside the write transaction around the row lock. */
export interface DealerModifyHooks {
  /** After the fast pre-check, before `SELECT … FOR UPDATE`. */
  beforeLock?: () => Promise<void>;
  /** Right after the row is locked and re-checked. */
  afterLock?: () => Promise<void>;
}

interface LockedOrderRow {
  id: string;
  order_number: number;
  client_id: string | null;
  status: string;
  is_paid: boolean;
  deleted_at: Date | null;
  cancelled_at: Date | null;
  source: string;
  price: Prisma.Decimal | null;
  is_prio: boolean;
  urgency_fee: Prisma.Decimal | null;
  urgency_by_dealer_at: Date | null;
}

/**
 * Lock the order row for this transaction and re-check that it is the
 * dealer's and still editable. Throws {@link DealerOrderModifyError}.
 */
async function lockOwnModifiableOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  actor: DealerActor,
): Promise<LockedOrderRow> {
  const rows = await tx.$queryRaw<LockedOrderRow[]>`
    SELECT id, order_number, client_id, status, is_paid, deleted_at, cancelled_at, source, price,
           is_prio, urgency_fee, urgency_by_dealer_at
    FROM orders
    WHERE id = ${orderId}
    FOR UPDATE
  `;
  const row = rows[0];
  if (!row || row.client_id !== actor.studioCustomerId) {
    throw new DealerOrderModifyError("not_found");
  }
  // Deleted by the staff (not a dealer cancel): gone from the cabinet.
  if (row.deleted_at && !row.cancelled_at) throw new DealerOrderModifyError("not_found");
  // Lines as they are under the lock: a line the workshop started locks the order.
  const orderLines = await tx.orderLine.findMany({
    where: { orderId },
    select: { productionStatus: true },
  });
  const block = dealerModifyBlockReason({
    orderLines,
    status: row.status,
    isPaid: row.is_paid,
    deletedAt: row.deleted_at,
    cancelledAt: row.cancelled_at,
    source: row.source,
  });
  if (block) throw new DealerOrderModifyError("order_locked", block);
  return row;
}

const ORDER_WITH_LINES_AND_FILES = {
  files: true,
  orderLines: { orderBy: { sortOrder: "asc" as const }, include: { files: true } },
} satisfies Prisma.OrderInclude;

/** Fast pre-check outside the transaction (no lock): same answers as the locked one. */
async function loadOwnModifiableOrder(
  db: Prisma.TransactionClient | typeof prisma,
  orderId: string,
  actor: DealerActor,
): Promise<OrderWithLinesAndFiles> {
  const order = await db.order.findFirst({
    where: { id: orderId, clientId: actor.studioCustomerId },
    include: ORDER_WITH_LINES_AND_FILES,
  });
  if (!order) throw new DealerOrderModifyError("not_found");
  if (order.deletedAt && !order.cancelledAt) throw new DealerOrderModifyError("not_found");
  const block = dealerModifyBlockReason(order);
  if (block) throw new DealerOrderModifyError("order_locked", block);
  return order;
}

/** Every stock the order still holds goes back (the same helpers, in the same order, as the admin delete). */
async function returnAllStockForOrder(
  tx: Prisma.TransactionClient,
  params: { orderId: string; orderNumber: number; createdById: string },
): Promise<void> {
  // «Товар со склада» first: it settles its variants whole, the per-variant returns below find nothing left of them.
  await returnStockItemStockForOrder(tx, params);
  await returnMaterialStockForOrder(tx, params);
  await returnDtfStockForOrder(tx, params);
  await returnUvStockForOrder(tx, params);
  await returnSublimationStockForOrder(tx, params);
  await returnMugStockForOrder(tx, params);
  await returnPenStockForOrder(tx, params);
  await returnNotebookStockForOrder(tx, params);
  await returnPrinterConsumablesForOrder(tx, params);
}

export interface DealerEditResult {
  /** Dealer price of each line (null = the studio prices it). */
  lineTotalsMdl: (number | null)[];
  /** Order total = goods + urgency fee (null = the studio prices it). */
  totalMdl: number | null;
  /** Goods only (lines), without the urgency fee. */
  goodsTotalMdl: number | null;
  /** The positions are as they were: the order keeps the price it had (`samePositions.ts`). */
  priceKept: boolean;
  /** «Срочно» as it is / would be after this edit, and what turning it on costs now. */
  urgency: DealerUrgencyOffer & { state: OrderUrgencyState; orderFeeMdl: number | null };
}

/**
 * Re-price (dry run) or rewrite the dealer's order from the wizard's update
 * payload. Lines are resolved and priced exactly as on creation
 * (`POST /api/cabinet/orders`): dealer tier forced on every line, prices only
 * from the server, unpriced UV / sublimation print allowed. Stock of the old
 * lines goes back and the new lines take theirs (`syncAdminOrderStructureInTx`);
 * files the edit drops are copied to `OrderFileArchive` first.
 */
/**
 * The dealer payload as update lines: every line priced «dealer» (set before the
 * stored lines are merged in, so a NEW large-format line is complete).
 * «Резка по контуру» is saved as the form sent it: a cut, or null for none —
 * then every file is a line of its own with its copies. Only a payload without
 * the field (a page opened before dealers had the cut) keeps the stored cut: that
 * of its line, or of the line its files came from (the input only: shape,
 * radius, inset, outline). A cut line stays one line, its pieces are the copies
 * of its files; so does a studio «Пакет файлов» (one print per file) that comes
 * back as one.
 * A «Пакет файлов» of cards (made by the staff) is not the dealer's to change
 * and his wizard shows only one front and back of it: the line is saved as
 * stored, with every file, whatever the payload says of it. Files of a pack
 * named on another line stay on the pack (a line of nothing else is the pack
 * itself). Only leaving the pack and all its files out removes it.
 * A «Товар со склада» line (sold by the staff) is the same: named, it is saved
 * as stored with its goods, pieces and price; left out, it is removed.
 */
export function dealerEditStructureLines(
  preOrder: Pick<OrderWithLinesAndFiles, "orderLines">,
  lines: DealerOrderUpdateInput["lines"],
): UpdateAdminOrderInput["lines"] {
  const cutByLineId = new Map<string, LfContourCutInput>();
  for (const l of preOrder.orderLines) {
    const cutInput = storedLfContourCutInput(parseLargeFormatLineData(l.largeFormatLineData)?.contourCut);
    if (cutInput) cutByLineId.set(l.id, cutInput);
  }
  const cutByFileId = new Map<string, LfContourCutInput>();
  const lfCopies = new Map<string, number>();
  for (const l of preOrder.orderLines) {
    const cutInput = cutByLineId.get(l.id);
    for (const f of l.files) {
      if (cutInput) cutByFileId.set(f.id, cutInput);
      lfCopies.set(f.id, f.copies);
    }
  }
  /** Stored «Пакет файлов» lines without the cut: several files, one print each. */
  const lfPackLineIds = new Set(
    preOrder.orderLines
      .filter((l) => l.productType === "large_format_print" && l.files.length > 1 && !cutByLineId.has(l.id) && l.files.every((f) => f.copies === 1))
      .map((l) => l.id),
  );
  const packLines = new Map(
    preOrder.orderLines
      .filter((l) => parseBusinessCardLineData(l.businessCardLineData)?.postcard?.pack != null)
      .map((l) => [l.id, l] as const),
  );
  const packLineOfFile = new Map([...packLines.values()].flatMap((l) => l.files.map((f) => [f.id, l.id] as const)));
  const packsSent = new Set(lines.flatMap((l) => (l.orderLineId && packLines.has(l.orderLineId) ? [l.orderLineId] : [])));
  // Everything left out is taken from the stored line (`buildAdminOrderUpdateLineInputs`).
  const storedPack = (id: string): UpdateAdminOrderInput["lines"][number] => ({
    orderLineId: id,
    productType: "postcard",
    customerType: "dealer",
    files: packLines.get(id)!.files.map((f) => ({ fileId: f.id, copies: f.copies, ...(f.paperType ? { paperType: f.paperType } : {}) })),
  });
  const goodsLineIds = new Set(preOrder.orderLines.filter((l) => isStockItemProductType(l.productType)).map((l) => l.id));
  const withTier: UpdateAdminOrderInput["lines"] = lines.flatMap((l) => {
    if (l.orderLineId && goodsLineIds.has(l.orderLineId)) {
      return [{ orderLineId: l.orderLineId, productType: STOCK_ITEM_PRODUCT_TYPE, customerType: "dealer" as const, files: [] }];
    }
    if (isStockItemProductType(l.productType)) throw new AdminOrderResolveError("stock_item_staff_only");
    if (l.orderLineId && packLines.has(l.orderLineId)) return [storedPack(l.orderLineId)];
    const line = { ...l, customerType: "dealer" as const };
    const packOf = (f: (typeof l.files)[number]): string | undefined => ("fileId" in f ? packLineOfFile.get(f.fileId) : undefined);
    const packIds = [...new Set(l.files.flatMap((f) => packOf(f) ?? []))];
    if (packIds.length > 0) {
      const back = packIds.filter((id) => !packsSent.has(id));
      for (const id of back) packsSent.add(id);
      const own = l.files.filter((f) => packOf(f) == null);
      return [...back.map(storedPack), ...(own.length > 0 ? [{ ...line, files: own }] : [])];
    }
    if (l.productType !== "large_format_print") return [line];
    const files = l.files.map((f) =>
      "fileId" in f && f.copies == null && lfCopies.has(f.fileId) ? { ...f, copies: lfCopies.get(f.fileId) } : f,
    );
    const storedCut: LfContourCutInput | undefined =
      l.orderLineId != null
        ? cutByLineId.get(l.orderLineId)
        : l.files.map((f) => ("fileId" in f ? cutByFileId.get(f.fileId) : undefined)).find((x) => x != null);
    const contourCut = l.contourCut !== undefined ? l.contourCut : storedCut;
    const pieces: number = files.reduce((sum, f) => sum + (f.copies ?? 1), 0);
    return [
      {
        ...line,
        files,
        ...(contourCut !== undefined ? { contourCut } : {}),
        ...(contourCut != null && files.length > 1 ? { quantity: pieces } : {}),
      },
    ];
  });
  const photos = walkInPhotoEditLines(withTier, preOrder.orderLines);
  return expandToOneFilePerLine(
    photos.lines,
    (l) =>
      photos.whole.has(l) ||
      (l.productType === "large_format_print" &&
        l.orderLineId != null &&
        lfPackLineIds.has(l.orderLineId) &&
        l.quantity === l.files.length &&
        l.files.every((f) => f.copies === 1)),
  );
}

export async function dealerEditOrder(params: {
  orderId: string;
  actor: DealerActor;
  input: DealerOrderUpdateInput;
  hooks?: DealerModifyHooks;
}): Promise<DealerEditResult> {
  const { orderId, actor, input } = params;
  const preOrder = await loadOwnModifiableOrder(prisma, orderId, actor);
  const editCheck = {
    orderId,
    // A price preview saves nothing: it is never refused for the version.
    sent: input.dryRun ? null : input.baseVersion,
    knownLineIds: input.baseLineIds ?? input.lines.map((l) => l.orderLineId),
    viewer: { userId: actor.userId, kind: "dealer" as const },
  };
  await assertOrderNotChanged(prisma, { ...editCheck, order: preOrder });

  const structure = { lines: dealerEditStructureLines(preOrder, input.lines) };
  const lineInputs: AdminOrderLineInput[] = buildAdminOrderUpdateLineInputs(preOrder, structure).map(
    (line) => ({ ...line, customerType: "dealer" as const, designId: undefined }),
  );

  if (!input.dryRun) {
    const tooLarge = await findArtworkLargerThanOrdered(lineInputs);
    if (tooLarge) throw new DealerOrderModifyError("artwork_larger_than_ordered", null, tooLarge);
  }

  const { resolved, lfLineTotalsMdl } = await resolveOrderLines(lineInputs, {
    allowUnpricedPrint: true,
    dealerCabinet: true,
    // A saved set keeps its price (and a staff set price) when the template price changed since.
    storedGiftSetPrices: storedGiftSetPrices(preOrder.orderLines),
    storedReadySets: storedReadySets(preOrder.orderLines),
    storedStockItems: structure.lines.map((l) => storedStockItemOf(preOrder.orderLines.find((p) => p.id === l.orderLineId))),
  });
  if (!input.dryRun) await assertArtworkOfEdit(preOrder, structure.lines, resolved);
  // The studio's prices on kept lines («ручная цена», a sold sheet run) survive
  // the dealer's edit while the line is what the studio priced (a new spec → «Ждёт цены»).
  applyStoredLinePricesToResolved(preOrder, structure.lines, resolved, { dealerEdit: true });
  const lineTotalsMdl = await dealerLineTotalsMdl(resolved, lfLineTotalsMdl);
  const calculatedGoodsMdl = dealerOrderTotalMdl(lineTotalsMdl, dealerFreeLines(resolved));
  const editedPositions = resolved.map(resolvedLineSpecSource);
  /**
   * The goods price of the order after this edit. The price it has stays while
   * the positions are the same — the studio may have set it by hand; other
   * positions, or no price yet, are priced by the lines.
   */
  const goodsAfterEdit = (order: OrderWithLinesAndFiles): { goodsTotalMdl: number | null; priceKept: boolean } => {
    const stored = storedPriceToStaff(serializeOrderPrice(order.price), chargedUrgencyFeeMdl(order));
    const priceKept = stored != null && samePositions(editedPositions, order.orderLines.map(dbLineSpecSource));
    return { goodsTotalMdl: priceKept ? stored : calculatedGoodsMdl, priceKept };
  };

  // «Срочно»: the stored fee stays as it was (a later rate change never touches
  // it); turning it on takes the dealer's current rate from the database.
  const preOffer = await loadDealerUrgencyOffer(prisma, actor.studioCustomerId);
  const prePlan = planDealerUrgencyChange({ current: preOrder, wanted: input.urgent, offer: preOffer });
  if (prePlan.kind === "unavailable") throw new DealerOrderModifyError("urgency_unavailable");
  const preFee = prePlan.kind === "off" ? null : prePlan.feeMdl;
  const preState: OrderUrgencyState =
    prePlan.kind === "on" ? "dealer" : prePlan.kind === "off" ? "off" : orderUrgencyState(preOrder);
  if (input.dryRun) {
    const { goodsTotalMdl, priceKept } = goodsAfterEdit(preOrder);
    return {
      lineTotalsMdl,
      totalMdl: priceWithUrgencyFee(goodsTotalMdl, preState === "dealer" ? preFee : null),
      goodsTotalMdl,
      priceKept,
      urgency: { ...preOffer, state: preState, orderFeeMdl: preState === "dealer" ? preFee : null },
    };
  }

  const written = await prisma.$transaction(async (tx) => {
    await params.hooks?.beforeLock?.();
    const locked = await lockOwnModifiableOrder(tx, orderId, actor);
    await params.hooks?.afterLock?.();
    await assertEditKnowsMergedLinesInTx(tx, orderId, editCheck.knownLineIds);
    // Re-read under the lock: the checks, the price and the sync work on the rows as they are now.
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: ORDER_WITH_LINES_AND_FILES,
    });
    await assertOrderNotChanged(tx, { ...editCheck, order });
    const { goodsTotalMdl, priceKept } = goodsAfterEdit(order);
    // Urgency planned again on the locked row (staff may have changed 🔥 meanwhile).
    const offer = await loadDealerUrgencyOffer(tx, actor.studioCustomerId);
    const lockedUrgency = {
      isPrio: locked.is_prio,
      urgencyByDealerAt: locked.urgency_by_dealer_at,
      urgencyFee: locked.urgency_fee,
    };
    const plan = planDealerUrgencyChange({ current: lockedUrgency, wanted: input.urgent, offer });
    if (plan.kind === "unavailable") throw new DealerOrderModifyError("urgency_unavailable");
    const feeInPrice = plan.kind === "off" ? null : plan.feeMdl;
    const totalMdl = priceWithUrgencyFee(goodsTotalMdl, feeInPrice);
    const state: OrderUrgencyState =
      plan.kind === "on" ? "dealer" : plan.kind === "off" ? "off" : orderUrgencyState(lockedUrgency);
    const nextNotes = input.notes !== undefined ? input.notes?.trim() || null : order.notes;

    const { archivedFiles, changes } = await syncAdminOrderStructureInTx(
      tx,
      order,
      structure,
      resolved,
      actor.userId,
      {
        phone: order.phone,
        clientName: order.clientName,
        clientId: order.clientId,
        notes: nextNotes,
        price: totalMdl,
      },
      { archiveRemovedFiles: { reason: "dealer_edit" }, skipChangeLog: true },
    );

    const editedAt = new Date();
    await tx.order.update({
      where: { id: orderId },
      data: {
        dealerEditedAt: editedAt,
        ...(plan.kind === "on" ? dealerUrgencyOnColumns(plan.feeMdl, actor.userId, editedAt) : {}),
        ...(plan.kind === "off" ? DEALER_URGENCY_OFF_COLUMNS : {}),
      },
    });
    if (plan.kind === "on" || plan.kind === "off") {
      await tx.orderLog.create({
        data: {
          orderId,
          userId: actor.userId,
          action: plan.kind === "on" ? URGENCY_LOG_ACTIONS.dealerOn : URGENCY_LOG_ACTIONS.dealerOff,
          field: "isPrio",
          oldValue: plan.kind === "on" ? "false" : "true",
          newValue: plan.kind === "on" ? "true" : "false",
          metadata: {
            feeMdl: plan.kind === "on" ? plan.feeMdl : plan.removedFeeMdl,
            goodsTotalMdl,
          },
        },
      });
    }
    await tx.orderLog.create({
      data: {
        orderId,
        userId: actor.userId,
        action: "dealer_edited",
        field: "price",
        oldValue: locked.price == null ? null : String(serializeOrderPrice(locked.price)),
        newValue: totalMdl == null ? null : String(totalMdl),
        metadata: {
          status: locked.status,
          lineCount: resolved.length,
          // Previous versions kept in `OrderFileArchive` (staff history links them).
          archivedFiles,
          notesChanged: nextNotes !== order.notes,
          urgencyFeeMdl: feeInPrice,
          // What the dealer changed (lines, quantities, price…), for the staff history.
          changes,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    return { totalMdl, goodsTotalMdl, priceKept, state, feeInPrice, offer };
  }, HEAVY_TX_OPTIONS);

  return {
    lineTotalsMdl,
    totalMdl: written.totalMdl,
    goodsTotalMdl: written.goodsTotalMdl,
    priceKept: written.priceKept,
    urgency: {
      ...written.offer,
      state: written.state,
      orderFeeMdl: written.state === "dealer" ? written.feeInPrice : null,
    },
  };
}

/**
 * Cancel the dealer's order: soft delete (`deletedAt`, so it leaves debt,
 * boards, queues and reports everywhere at once) plus `cancelledAt` / reason /
 * who, so the cabinet keeps showing it as «Отменён» and the staff trash shows
 * why. All stock the order holds goes back. A second cancel finds the order
 * already cancelled (locked) and returns nothing twice.
 */
export async function dealerCancelOrder(params: {
  orderId: string;
  actor: DealerActor;
  reason: string;
  hooks?: DealerModifyHooks;
}): Promise<{ cancelledAt: Date }> {
  const { orderId, actor } = params;
  const reason = params.reason.trim();
  await loadOwnModifiableOrder(prisma, orderId, actor);

  return prisma.$transaction(async (tx) => {
    await params.hooks?.beforeLock?.();
    const locked = await lockOwnModifiableOrder(tx, orderId, actor);
    await params.hooks?.afterLock?.();
    const now = new Date();
    await tx.order.update({
      where: { id: orderId },
      data: {
        deletedAt: now,
        cancelledAt: now,
        cancelReason: reason,
        cancelledById: actor.userId,
      },
    });
    await returnAllStockForOrder(tx, {
      orderId,
      orderNumber: locked.order_number,
      createdById: actor.userId,
    });
    await tx.orderLog.create({
      data: {
        orderId,
        userId: actor.userId,
        action: "cancelled_by_dealer",
        field: "status",
        oldValue: locked.status,
        newValue: "CANCELLED",
        metadata: { reason },
      },
    });
    return { cancelledAt: now };
  }, HEAVY_TX_OPTIONS);
}
