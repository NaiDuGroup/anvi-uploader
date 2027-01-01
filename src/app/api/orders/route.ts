import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { penLineTotalMdl } from "@/lib/pen/penLineTotal";
import { findArtworkLargerThanOrdered } from "@/lib/files/serverArtworkCheck";
import { artworkResponse, assertArtworkOfLines, assertLineArtwork } from "@/lib/files/lineArtworkServer";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { createOrderSchema, guestOrderFieldIssues, isHttpLink, zodIssuePaths } from "@/lib/validations";
import type { OrderStatus } from "@/lib/validations";
import { getSessionUser, getMaybeCustomerUser } from "@/lib/auth";
import {
  RATE_LIMITS,
  clientIpFromHeaders,
  hitRateLimit,
  rateLimitResponseInit,
} from "@/lib/rateLimit";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { orderExtraFiltersFromParams } from "@/lib/orderExtraFilterParams";
import { normalizeOrderPageLimit } from "@/lib/orderPagination";
import { OrderSubmission, type OrderAnswer } from "@/lib/orderCreate/orderReplay";
import { withCountedPages } from "@/lib/orderCreate/walkInPrintPages";
import { WALK_IN_MAX_FILES, WALK_IN_MAX_LINES, walkInLines } from "@/lib/walkIn/printPrice";
import { walkInOrderPrice } from "@/lib/walkIn/printRecord";
import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";
import { mugVariantToSnapshot, otherMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { loadMugVariant } from "@/lib/mug/mugVariant";
import { mugOrderStockQuantityFromFiles } from "@/lib/mug/mugOrderStockQuantity";
import { consumeMugLineStock } from "@/lib/mug/mugOrderStock";
import { consumeMugPrintStock } from "@/lib/sublimation/sublimationOrderStock";
import {
  notebookVariantToSnapshot,
  otherNotebookProductSnapshot,
} from "@/lib/notebook/notebookProductSnapshot";
import { notebookOrderStockQuantityFromFiles } from "@/lib/notebook/notebookOrderStockQuantity";
import { consumeNotebookLineStock } from "@/lib/notebook/notebookOrderStock";
import { loadNotebookVariant } from "@/lib/notebook/notebookVariant";
import { loadPenVariant } from "@/lib/pen/penVariant";
import {
  penVariantToSnapshot,
  otherPenProductSnapshot,
  parsePenProductSnapshot,
} from "@/lib/pen/penProductSnapshot";
import { penOrderStockQuantityFromFiles } from "@/lib/pen/penOrderStockQuantity";
import { consumePenLineStock } from "@/lib/pen/penOrderStock";
import { pickProductPrice } from "@/lib/pricing";
import { designerRunTotalMdl } from "@/lib/uv/uvItemRunPrice";
import { mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";
import {
  procurementMetaToJson,
  type OrderProcurementMetaItem,
} from "@/lib/orderProcurement";
import { orderContactFromStudioCustomer } from "@/lib/studioClient";
import {
  serializeOrderPrice,
  serializeOrderWithPrice,
  toOrderPriceDecimal,
} from "@/lib/orderPriceDecimal";
import { round2 } from "@/lib/money";
import {
  AdminOrderResolveError,
  buildOrderDenormalizedScalars,
  computeOrderProductTypeForAdmin,
  deductStockForAdminOrderLines,
  expandToOneFilePerLine,
  OrderLineLimitError,
  adminOrderDtfRunQuantities,
  assertLfFinishingOnBanner,
  resolveAdminOrderLineProducts,
  resolveLargeFormatLine,
  resolvedLineStockVariantId,
  type ResolvedAdminOrderLine,
} from "@/lib/adminOrderCreateHelpers";
import {
  groupLinesForPacking,
  resolveLargeFormatLineGroup,
} from "@/lib/largeFormat/lfCrossLinePacking";
import { withMatchedLfSizePresets } from "@/lib/largeFormat/lfSizePresetMatch";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import type { AdminOrderLineInput, CabinetOrderLineInput } from "@/lib/validations";
import type { LargeFormatCustomerType, LargeFormatLineData } from "@/lib/largeFormat/types";
import type { Prisma } from "@prisma/client";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { stickerFileSizeColumns } from "@/lib/stickerSheet/stickerSheet";
import { guardUploaderTurnstile } from "@/lib/turnstile/guard";
import {
  createWalkInThermosOrder,
  isWalkInThermosBody,
  walkInThermosGuestIssues,
  walkInThermosOrderSchema,
  type WalkInThermosContact,
} from "@/lib/orderCreate/walkInThermosOrder";
import {
  createWalkInPillowOrder,
  isWalkInPillowBody,
  walkInPillowGuestIssues,
  walkInPillowOrderSchema,
} from "@/lib/orderCreate/walkInPillowOrder";
import {
  createWalkInPuzzleOrder,
  isWalkInPuzzleBody,
  walkInPuzzleGuestIssues,
  walkInPuzzleOrderSchema,
} from "@/lib/orderCreate/walkInPuzzleOrder";
import {
  createWalkInMousePadOrder,
  isWalkInMousePadBody,
  walkInMousePadGuestIssues,
  walkInMousePadOrderSchema,
} from "@/lib/orderCreate/walkInMousePadOrder";

export async function GET(request: NextRequest) {
  const handlerStartedAt = Date.now();

  const user = await getSessionUser();
  if (!user) {
    const unauthorized = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const totalMs = Date.now() - handlerStartedAt;
    unauthorized.headers.set("Server-Timing", `ordersHandler;dur=${totalMs.toFixed(1)}`);
    unauthorized.headers.set("X-Orders-Server-Time-Ms", totalMs.toFixed(1));
    return unauthorized;
  }

  try {
    const { searchParams } = new URL(request.url);
    const statusesParam = searchParams.get("statuses")?.trim() ?? "";

    const limitRaw = searchParams.get("limit");
    const fetchStartedAt = Date.now();
    const result = await fetchOrdersData(user, {
      page: parseInt(searchParams.get("page") ?? "1", 10) || 1,
      limit: normalizeOrderPageLimit(
        limitRaw !== null ? parseInt(limitRaw, 10) : undefined,
      ),
      search: searchParams.get("search") ?? "",
      onlyMine: searchParams.get("onlyMine") === "true",
      createdBy: searchParams.get("createdBy") ?? "",
      client: searchParams.get("client") ?? "",
      hideDelivered: searchParams.get("hideDelivered") === "true",
      needsProcurementOnly: searchParams.get("needsProcurement") === "true",
      needsLayoutOnly: searchParams.get("needsLayout") === "true",
      noPriceOnly: searchParams.get("noPrice") === "true",
      statuses: statusesParam ? statusesParam.split(",") as OrderStatus[] : [],
      dateFrom: searchParams.get("dateFrom") ?? "",
      dateTo: searchParams.get("dateTo") ?? "",
      extra: orderExtraFiltersFromParams(searchParams),
      includeWorkshop: searchParams.get("includeWorkshop") !== "false",
    });
    const fetchMs = Date.now() - fetchStartedAt;
    const totalMs = Date.now() - handlerStartedAt;
    const { _timings, ...resultBody } = result;
    const response = NextResponse.json(resultBody);
    const timingParts = [
      `fetchOrdersData;dur=${fetchMs.toFixed(1)}`,
      `ordersHandler;dur=${totalMs.toFixed(1)}`,
    ];
    if (_timings) {
      for (const [label, ms] of Object.entries(_timings)) {
        timingParts.push(`${label};dur=${ms.toFixed(1)}`);
      }
    }
    response.headers.set("Server-Timing", timingParts.join(","));
    response.headers.set("X-Orders-Server-Time-Ms", totalMs.toFixed(1));
    return response;
  } catch (error) {
    console.error("Failed to fetch orders:", error);
    const totalMs = Date.now() - handlerStartedAt;
    const detail =
      error instanceof Error
        ? { message: error.message, name: error.name }
        : { message: String(error) };
    const failed = NextResponse.json(
      { error: "Failed to fetch orders", detail },
      { status: 500 },
    );
    failed.headers.set("Server-Timing", `ordersHandler;dur=${totalMs.toFixed(1)}`);
    failed.headers.set("X-Orders-Server-Time-Ms", totalMs.toFixed(1));
    return failed;
  }
}

/** Consent proof (`consentAt`, `consentVersion`) stays internal: never in the create response. */
function withoutConsent<T extends { consentAt: Date | null; consentVersion: string | null }>(
  order: T,
): Omit<T, "consentAt" | "consentVersion"> {
  const { consentAt: _at, consentVersion: _version, ...rest } = order;
  void _at;
  void _version;
  return rest;
}

type OrderCustomer = Awaited<ReturnType<typeof getMaybeCustomerUser>>;

/** Who the order is for: the cabinet session's client, else the typed phone (matched to a known client). Or the 400 to answer. */
async function resolveOrderContact(
  customer: OrderCustomer,
  typedPhone: string | undefined,
): Promise<{ phone: string; clientId: string | null | undefined; clientName: string | null | undefined } | NextResponse> {
  if (customer && customer.studioCustomer) {
    const contact = orderContactFromStudioCustomer(customer.studioCustomer);
    if (!contact.phone || contact.phone.length < 8) {
      return NextResponse.json(
        { error: "Your portal account has no valid phone. Please contact the studio." },
        { status: 400 },
      );
    }
    return { phone: contact.phone, clientId: customer.studioCustomerId, clientName: contact.clientName };
  }
  if (!typedPhone) {
    return NextResponse.json(
      { error: "Phone number is required" },
      { status: 400 },
    );
  }
  return { phone: typedPhone, clientId: await findClientIdByOrderPhone(typedPhone), clientName: undefined };
}

/**
 * What the six order pages read. The full row holds the studio's side of the
 * order (product snapshots with purchase cost, line calculations): it is for
 * staff only, never for a guest, a client or a dealer.
 */
const publicOrder: OrderAnswer = (o) => ({ id: o.id, orderNumber: o.orderNumber, publicToken: o.publicToken });
const staffOrder: OrderAnswer = (o) => serializeOrderWithPrice(withoutConsent(o));
/** The photo / document form: the price the order was saved with, for the success screen. */
const pricedPublicOrder: OrderAnswer = (o) => ({ ...publicOrder(o), price: serializeOrderPrice(o.price) });

/** Products of the walk-in Studio pages (`/thermos`, `/pillow`, `/puzzle`, `/mousepad`): each checks and creates its own order. */
interface WalkInProduct<T> {
  parse: (body: unknown) => T;
  guestIssues: (body: T) => string[];
  create: (body: T, contact: WalkInThermosContact) => Promise<{ id: string } | null>;
  invalid: string;
}
const WALK_IN_THERMOS: WalkInProduct<z.infer<typeof walkInThermosOrderSchema>> = {
  parse: (b) => walkInThermosOrderSchema.parse(b),
  guestIssues: walkInThermosGuestIssues,
  create: createWalkInThermosOrder,
  invalid: "Invalid thermos product",
};
const WALK_IN_PILLOW: WalkInProduct<z.infer<typeof walkInPillowOrderSchema>> = {
  parse: (b) => walkInPillowOrderSchema.parse(b),
  guestIssues: walkInPillowGuestIssues,
  create: createWalkInPillowOrder,
  invalid: "Invalid pillow product",
};
const WALK_IN_PUZZLE: WalkInProduct<z.infer<typeof walkInPuzzleOrderSchema>> = {
  parse: (b) => walkInPuzzleOrderSchema.parse(b),
  guestIssues: walkInPuzzleGuestIssues,
  create: createWalkInPuzzleOrder,
  invalid: "Invalid puzzle product",
};
const WALK_IN_MOUSE_PAD: WalkInProduct<z.infer<typeof walkInMousePadOrderSchema>> = {
  parse: (b) => walkInMousePadOrderSchema.parse(b),
  guestIssues: walkInMousePadGuestIssues,
  create: createWalkInMousePadOrder,
  invalid: "Invalid mouse pad product",
};

/** The caller is already rate-limited and checked (see `POST`). Zod errors go to its 400. */
async function walkInProductOrder<T extends { phone?: string; submitId?: string; consent?: { version: string } }>(
  product: WalkInProduct<T>,
  body: unknown,
  caller: { customer: OrderCustomer; isStaff: boolean },
  submission: OrderSubmission,
): Promise<NextResponse> {
  const validated = product.parse(body);
  const { customer } = caller;
  const isGuest = !caller.isStaff && !customer;
  const fields = isGuest ? product.guestIssues(validated) : [];
  if (fields.length > 0) {
    console.warn("POST /api/orders: guest validation failed:", fields);
    return NextResponse.json({ error: "Validation failed", fields }, { status: 400 });
  }
  const contact = await resolveOrderContact(customer, validated.phone);
  if (contact instanceof NextResponse) return contact;
  const earlier = await submission.earlier(validated.submitId, { accountId: customer?.id ?? null, phone: contact.phone }, publicOrder);
  if (earlier) return earlier;
  const order = await product.create(validated, {
    ...contact,
    publicToken: submission.publicToken,
    customerId: customer?.id ?? null,
    isDealer: customer?.studioCustomer?.isDealer === true,
    consent: isGuest && validated.consent ? { consentAt: new Date(), consentVersion: validated.consent.version } : null,
  });
  if (!order) return NextResponse.json({ error: product.invalid }, { status: 400 });
  return NextResponse.json(order, { status: 201 });
}

export async function POST(request: NextRequest) {
  let isStaffCaller = false;
  const submission = new OrderSubmission();
  try {
    // Public endpoint: throttle per IP unless a staff session is present.
    const staffUser = await getSessionUser();
    isStaffCaller = staffUser !== null;
    if (!staffUser) {
      const limit = await hitRateLimit(RATE_LIMITS.createOrder, clientIpFromHeaders(request.headers));
      if (!limit.allowed) {
        const { body: errBody, init } = rateLimitResponseInit(limit);
        return NextResponse.json(errBody, init);
      }
      // Turnstile only with TURNSTILE_PROTECT_UPLOADER=1 (default off — walk-in clients).
      const blocked = await guardUploaderTurnstile(request);
      if (blocked) return blocked;
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch (err) {
      console.warn("POST /api/orders: invalid JSON body:", err);
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const customer = await getMaybeCustomerUser();
    const caller = { customer, isStaff: staffUser !== null };
    if (isWalkInThermosBody(body)) return await walkInProductOrder(WALK_IN_THERMOS, body, caller, submission);
    if (isWalkInPillowBody(body)) return await walkInProductOrder(WALK_IN_PILLOW, body, caller, submission);
    if (isWalkInPuzzleBody(body)) return await walkInProductOrder(WALK_IN_PUZZLE, body, caller, submission);
    if (isWalkInMousePadBody(body)) return await walkInProductOrder(WALK_IN_MOUSE_PAD, body, caller, submission);
    const validated = createOrderSchema.parse(body);

    // Walk-in guest: no staff and no cabinet session.
    const isGuest = !staffUser && !customer;
    if (isGuest) {
      const fields = guestOrderFieldIssues(validated);
      if (fields.length > 0) {
        console.warn("POST /api/orders: guest validation failed:", fields);
        return NextResponse.json({ error: "Validation failed", fields }, { status: 400 });
      }
    }
    const isLoggedInCustomer = customer !== null;
    const isDealer = customer?.studioCustomer?.isDealer === true;
    // Consent proof is kept for guests (no staff, no cabinet session) only.
    // Old cached clients send no `consent`: the order is still accepted, unmarked.
    const guestConsent =
      !staffUser && !customer && validated.consent
        ? { consentAt: new Date(), consentVersion: validated.consent.version }
        : null;

    // Multi-position orders are a cabinet feature: the session provides the
    // contact and the pricing tier, so anonymous callers are rejected — before
    // the phone, which the cabinet form does not send.
    const cabinetCustomer = customer?.studioCustomer ? customer : null;
    if (validated.lines?.length && !cabinetCustomer) {
      return NextResponse.json(
        { error: "Multi-position orders require login", code: "lines_require_login" },
        { status: 401 },
      );
    }

    const contact = await resolveOrderContact(customer, validated.phone);
    if (contact instanceof NextResponse) return contact;
    const { phone, clientId, clientName } = contact;

    if (validated.lines?.length && cabinetCustomer) {
      const earlier = await submission.earlier(validated.submitId, { accountId: cabinetCustomer.id, phone }, publicOrder);
      if (earlier) return earlier;
      return await createCabinetMultiLineOrder({
        publicToken: submission.publicToken,
        lines: validated.lines,
        notes: validated.notes,
        customerId: cabinetCustomer.id,
        isDealer,
        phone,
        clientId: clientId ?? undefined,
        clientName: clientName ?? undefined,
      });
    }

    const submitter = { accountId: customer?.id ?? null, phone };
    // Photo / document choices of the walk-in page; a cabinet order keeps its own prices, a page opened before them sends none.
    const walkInPrint = !customer && validated.productType === "paper_print" && validated.files!.some((f) => f.print);
    const answer: OrderAnswer = staffUser && !customer ? staffOrder : walkInPrint ? pricedPublicOrder : publicOrder;
    const earlier = await submission.earlier(validated.submitId, submitter, answer);
    if (earlier) return earlier;

    // Flat body: schema guarantees `files` is present here. Each file becomes
    // its own order line, except the photos of a walk-in upload (`walkInLines`).
    const flatFiles = validated.files!;
    if (walkInPrint && flatFiles.length > WALK_IN_MAX_FILES) {
      return NextResponse.json({ error: "Too many files", code: "too_many_order_files" }, { status: 400 });
    }
    // Before any file is read: counting pages can only take a price away and make more positions.
    if (walkInPrint && walkInLines(flatFiles.map((f) => ({ ...f, link: isHttpLink(f.fileUrl) }))).length > WALK_IN_MAX_LINES) {
      return NextResponse.json({ error: "Too many positions", code: "too_many_order_lines" }, { status: 400 });
    }
    // Walk-in prints are priced here from the list; what the form showed is not read.
    // A phone of a dealer: the list is the retail one, the studio prices the order («Без цены») as before.
    const studioPrices: boolean = walkInPrint && !!clientId && (await prisma.studioCustomer.count({ where: { id: clientId, isDealer: true } })) > 0;
    const printed = walkInPrint ? walkInOrderPrice(await withCountedPages(flatFiles.map((f) => ({ ...f, link: isHttpLink(f.fileUrl) }))), { studioPrices }) : null;
    let flatPieces: Array<{
      productType: (typeof validated)["productType"];
      quantity?: number;
      files: typeof flatFiles;
    }>;
    try {
      if (printed && printed.lines.length > WALK_IN_MAX_LINES) throw new OrderLineLimitError();
      flatPieces = printed
        ? printed.lines.map(({ files }) => ({ productType: validated.productType, files }))
        : expandToOneFilePerLine([
            {
              productType: validated.productType,
              quantity: validated.quantity,
              files: flatFiles,
            },
          ]);
    } catch (err) {
      if (err instanceof OrderLineLimitError) {
        return NextResponse.json(
          { error: "Too many positions", code: err.code },
          { status: 400 },
        );
      }
      throw err;
    }

    const isMug = validated.productType === "mug";
    const isNotebook = validated.productType === "notebook";
    const isPen = validated.productType === "pen";
    const isLargeFormat = validated.productType === "large_format_print";

    /** Notebook / pen with run-size prices: the line total at this quantity. */
    let runTotalMdl: number | null = null;
    /** Mug: unified «Кружки» variant (null for «другая кружка») + frozen snapshot. */
    let mugExtras: {
      stockVariantId: string | null;
      mugProductSnapshot: Prisma.InputJsonValue;
    } | undefined;

    /** Notebook: unified «Блокноты» variant (null for «другой блокнот») + frozen snapshot. */
    let notebookExtras: {
      stockVariantId: string | null;
      notebookProductSnapshot: Prisma.InputJsonValue;
    } | undefined;

    /** Pen: unified «Ручки» variant (null for «другая ручка») + frozen snapshot. */
    let penExtras: {
      stockVariantId: string | null;
      penProductSnapshot: Prisma.InputJsonValue;
    } | undefined;

    /** Per flat piece, set only for large format (one priced line per file). */
    const lfExtrasByIndex: Array<
      | {
          largeFormatMaterialId: string;
          largeFormatLineData: Prisma.InputJsonValue;
        }
      | undefined
    > = [];

    /** Resolved LF lines, reused for stock deduction after the rows exist. */
    const lfResolvedLines: ResolvedAdminOrderLine[] = [];

    let resolvedPrice: number | undefined = printed?.total ?? undefined;

    if (isLargeFormat) {
      // Large-format ordering from the public endpoint is logged-in only: the
      // tier (retail/dealer) and price are derived server-side from the session.
      if (!isLoggedInCustomer || !customer) {
        return NextResponse.json(
          { error: "Large format requires login", code: "large_format_requires_login" },
          { status: 400 },
        );
      }
      const customerType: LargeFormatCustomerType = isDealer ? "dealer" : "retail";
      const tooLarge = await findArtworkLargerThanOrdered(
        flatPieces.map((p) => ({
          productType: "large_format_print",
          printWidthCm: validated.printWidthCm,
          printHeightCm: validated.printHeightCm,
          files: p.files,
        })),
      );
      if (tooLarge) {
        return NextResponse.json(
          { error: `Artwork ${tooLarge} is larger than the ordered size`, code: "artwork_larger_than_ordered" },
          { status: 422 },
        );
      }
      try {
        let priceSum = 0;
        for (const piece of flatPieces) {
          const file = piece.files[0]!;
          const quantity = piece.quantity ?? file.copies;
          const lf = await resolveLargeFormatLine({
            largeFormatMaterialId: validated.largeFormatMaterialId,
            materialFamilyKey: validated.materialFamilyKey,
            printWidthCm: validated.printWidthCm!,
            printHeightCm: validated.printHeightCm!,
            quantity,
            customerType,
            lfSizePresetId: validated.lfSizePresetId ?? null,
          });
          const largeFormatExtras = {
            largeFormatMaterialId: lf.largeFormatMaterialId,
            largeFormatLineData: lf.largeFormatLineData as unknown as Prisma.InputJsonValue,
          };
          lfExtrasByIndex.push(largeFormatExtras);
          lfResolvedLines.push({
            input: {
              productType: "large_format_print",
              largeFormatMaterialId: validated.largeFormatMaterialId,
              materialFamilyKey: validated.materialFamilyKey,
              printWidthCm: validated.printWidthCm!,
              printHeightCm: validated.printHeightCm!,
              quantity,
              customerType,
              lfSizePresetId: validated.lfSizePresetId ?? null,
              files: [file],
            },
            largeFormatExtras,
          });
          priceSum += lf.totalSellPriceMdl;
        }
        resolvedPrice = priceSum;
      } catch (err) {
        if (err instanceof AdminOrderResolveError) {
          return NextResponse.json(
            { error: "Failed to price large format line", code: err.message },
            { status: 400 },
          );
        }
        throw err;
      }
    }

    if (isMug) {
      if (validated.mugOther) {
        mugExtras = {
          stockVariantId: null,
          mugProductSnapshot: otherMugProductSnapshot() as unknown as Prisma.InputJsonValue,
        };
      } else {
        // `mugProductId` carries the mug variant id (a legacy mug id still resolves).
        const p = await loadMugVariant(prisma, validated.mugProductId, { activeOnly: true });
        if (!p) {
          return NextResponse.json({ error: "Invalid mug product" }, { status: 400 });
        }
        mugExtras = {
          stockVariantId: p.id,
          mugProductSnapshot: mugVariantToSnapshot(p) as unknown as Prisma.InputJsonValue,
        };
        // Per piece; run-size tiers by the line quantity (× quantity below).
        const unit = mugUnitPriceMdl(
          {
            sellPrice: p.sellPrice == null ? null : Number(p.sellPrice.toString()),
            dealerPrice:
              p.dealerPrice == null ? null : Number(p.dealerPrice.toString()),
            priceTiers: p.priceTiers,
          },
          mugOrderStockQuantityFromFiles(flatFiles),
          isDealer ? "dealer" : "retail",
        );
        if (unit != null) {
          resolvedPrice = unit;
        }
      }
    }

    if (isNotebook) {
      if (validated.notebookOther) {
        notebookExtras = {
          stockVariantId: null,
          notebookProductSnapshot:
            otherNotebookProductSnapshot() as unknown as Prisma.InputJsonValue,
        };
      } else {
        // `notebookProductId` carries the notebook variant id (a legacy notebook id still resolves).
        const p = await loadNotebookVariant(prisma, validated.notebookProductId, { activeOnly: true });
        if (!p) {
          return NextResponse.json(
            { error: "Invalid notebook product" },
            { status: 400 },
          );
        }
        notebookExtras = {
          stockVariantId: p.id,
          notebookProductSnapshot:
            notebookVariantToSnapshot(p) as unknown as Prisma.InputJsonValue,
        };
        const tier = pickProductPrice(
          {
            sellPrice: p.sellPrice == null ? null : Number(p.sellPrice.toString()),
            dealerPrice:
              p.dealerPrice == null ? null : Number(p.dealerPrice.toString()),
          },
          isDealer,
        );
        if (tier.displayPrice != null) {
          resolvedPrice = tier.displayPrice;
        }
        // A card with run-size prices: the run's total, as the shop and the order wizard count it.
        runTotalMdl =
          designerRunTotalMdl(
            "notebook",
            { priceTiers: p.priceTiers, dealerPrice: p.dealerPrice == null ? null : Number(p.dealerPrice.toString()) },
            notebookOrderStockQuantityFromFiles(flatFiles),
            isDealer ? "dealer" : "retail",
          )?.total ?? null;
      }
    }

    if (isPen) {
      if (validated.penOther) {
        penExtras = {
          stockVariantId: null,
          penProductSnapshot:
            otherPenProductSnapshot() as unknown as Prisma.InputJsonValue,
        };
      } else {
        // `penProductId` carries the pen variant id (a legacy pen id still resolves).
        const p = await loadPenVariant(prisma, validated.penProductId, { activeOnly: true });
        if (!p) {
          return NextResponse.json(
            { error: "Invalid pen product" },
            { status: 400 },
          );
        }
        penExtras = {
          stockVariantId: p.id,
          penProductSnapshot:
            penVariantToSnapshot(p) as unknown as Prisma.InputJsonValue,
        };
        const tier = pickProductPrice(
          {
            sellPrice: p.sellPrice == null ? null : Number(p.sellPrice.toString()),
            dealerPrice:
              p.dealerPrice == null ? null : Number(p.dealerPrice.toString()),
          },
          isDealer,
        );
        if (tier.displayPrice != null) {
          resolvedPrice = tier.displayPrice;
        }
        // A card with run-size prices: the run's total, as the shop and the order wizard count it.
        runTotalMdl =
          designerRunTotalMdl(
            "pen",
            { priceTiers: p.priceTiers, dealerPrice: p.dealerPrice == null ? null : Number(p.dealerPrice.toString()) },
            penOrderStockQuantityFromFiles(flatFiles),
            isDealer ? "dealer" : "retail",
          )?.total ?? null;
      }
    }

    const mugVariantIdForStock =
      isMug && mugExtras && !validated.mugOther ? mugExtras.stockVariantId : null;
    const mugStockQty =
      mugVariantIdForStock != null
        ? mugOrderStockQuantityFromFiles(flatFiles)
        : 0;

    const notebookVariantIdForStock =
      isNotebook && notebookExtras && !validated.notebookOther
        ? notebookExtras.stockVariantId
        : null;
    const notebookStockQty =
      notebookVariantIdForStock != null
        ? notebookOrderStockQuantityFromFiles(flatFiles)
        : 0;

    const penVariantIdForStock =
      isPen && penExtras && !validated.penOther
        ? penExtras.stockVariantId
        : null;
    const penStockQty =
      penVariantIdForStock != null
        ? penOrderStockQuantityFromFiles(flatFiles)
        : 0;

    if (runTotalMdl != null) {
      resolvedPrice = runTotalMdl;
    } else if (typeof resolvedPrice === "number") {
      if (isMug && mugVariantIdForStock != null) {
        resolvedPrice = round2(resolvedPrice * mugStockQty);
      } else if (isNotebook && notebookVariantIdForStock != null) {
        resolvedPrice = round2(resolvedPrice * notebookStockQty);
      } else if (isPen && penVariantIdForStock != null) {
        resolvedPrice = round2(resolvedPrice * penStockQty);
      } else {
        resolvedPrice = round2(resolvedPrice);
      }
    }

    // An exact layout size (mug / notebook / pen of the catalog): another file is refused.
    // Guests and clients must send a file whose size can be read; staff and dealers may send any.
    if (isMug || isNotebook || isPen) {
      await assertLineArtwork(
        {
          productType: validated.productType,
          mugProductSnapshot: mugExtras?.mugProductSnapshot,
          notebookProductSnapshot: notebookExtras?.notebookProductSnapshot,
          penProductSnapshot: penExtras?.penProductSnapshot,
        },
        flatFiles,
        { strict: !staffUser && !isDealer },
      );
    }

    let orderStatusOverride: OrderStatus | undefined;
    let isWorkshopOverride: boolean | undefined;
    if (isLoggedInCustomer) {
      if (isDealer) {
        orderStatusOverride = "SENT_TO_WORKSHOP";
        isWorkshopOverride = true;
      } else {
        orderStatusOverride = "NEW";
        isWorkshopOverride = false;
      }
    }

    const order = await prisma.$transaction(async (tx) => {
      const o = await tx.order.create({
        data: {
          phone,
          // Finish and both sides of what has no price.
          notes: printed?.note ? [validated.notes, printed.note].filter(Boolean).join("\n") : validated.notes,
          productType: validated.productType,
          mugLayoutData: isMug && validated.mugLayoutData
            ? (validated.mugLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
            : undefined,
          // Order-level mug FK points at the legacy table; the variant lives on the lines.
          ...(mugExtras ? { mugProductSnapshot: mugExtras.mugProductSnapshot } : {}),
          notebookLayoutData: isNotebook && validated.notebookLayoutData
            ? (validated.notebookLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
            : undefined,
          // Order-level notebook FK points at the legacy table; the variant lives on the lines.
          ...(notebookExtras ? { notebookProductSnapshot: notebookExtras.notebookProductSnapshot } : {}),
          penLayoutData: isPen && validated.penLayoutData
            ? (validated.penLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
            : undefined,
          // Order-level pen FK points at the legacy table; the variant lives on the lines.
          ...(penExtras ? { penProductSnapshot: penExtras.penProductSnapshot } : {}),
          ...(typeof resolvedPrice === "number"
            ? { price: toOrderPriceDecimal(resolvedPrice) ?? undefined }
            : {}),
          ...(orderStatusOverride ? { status: orderStatusOverride } : {}),
          ...(isWorkshopOverride !== undefined ? { isWorkshop: isWorkshopOverride } : {}),
          ...(clientName ? { clientName } : {}),
          ...(customer
            ? {
                createdBy: customer.id,
                ...(isDealer ? { sentToWorkshopBy: customer.id } : {}),
              }
            : {}),
          clientId: clientId ?? undefined,
          publicToken: submission.publicToken,
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          ...(guestConsent ?? {}),
        },
      });

      // Two queries whatever the number of positions and files: an upload may have hundreds.
      const newLines: Prisma.OrderLineCreateManyInput[] = [];
      const newFiles: Prisma.FileCreateManyInput[] = [];
      for (let i = 0; i < flatPieces.length; i++) {
        const piece = flatPieces[i]!;
        const lineId = randomUUID();
        const lfExtras = lfExtrasByIndex[i];
        const print = printed?.lines[i];
        newLines.push({
          id: lineId,
          orderId: o.id,
          sortOrder: i,
          productType: validated.productType,
          ...newLineProductionFields(o.status),
          ...(isMug
            ? {
                mugLayoutData: validated.mugLayoutData
                  ? (validated.mugLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
                  : undefined,
                stockVariantId: mugExtras?.stockVariantId ?? null,
                mugProductSnapshot: mugExtras?.mugProductSnapshot,
              }
            : {}),
          ...(isNotebook
            ? {
                notebookLayoutData: validated.notebookLayoutData
                  ? (validated.notebookLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
                  : undefined,
                stockVariantId: notebookExtras?.stockVariantId ?? null,
                notebookProductSnapshot: notebookExtras?.notebookProductSnapshot,
              }
            : {}),
          ...(isPen
            ? {
                penLayoutData: validated.penLayoutData
                  ? (validated.penLayoutData as unknown as import("@prisma/client").Prisma.InputJsonValue)
                  : undefined,
                stockVariantId: penExtras?.stockVariantId ?? null,
                penProductSnapshot: penExtras?.penProductSnapshot,
              }
            : {}),
          ...(lfExtras
            ? {
                largeFormatMaterialId: lfExtras.largeFormatMaterialId,
                largeFormatLineData: lfExtras.largeFormatLineData,
              }
            : {}),
          ...(print?.record ? { shopLineData: print.record as Prisma.InputJsonValue, manualUnitPriceMdl: print.unitPriceMdl } : {}),
        });
        for (const file of piece.files) {
          newFiles.push({
            orderId: o.id,
            orderLineId: lineId,
            fileName: file.fileName,
            fileUrl: file.fileUrl,
            copies: file.copies,
            color: file.color,
            paperType: file.paperType,
            pageCount: file.pageCount,
          });
        }
      }
      await tx.orderLine.createMany({ data: newLines });
      await tx.file.createMany({ data: newFiles });

      let needsProcurement = false;
      let procurementMeta: Prisma.InputJsonValue | undefined;

      if (isMug) {
        // Every printed mug uses Epson paper / tape / ink by the `mugs` norm (never blocks).
        const printedMugLines = await tx.orderLine.findMany({
          where: { orderId: o.id },
          orderBy: { sortOrder: "asc" },
          select: { id: true, files: { select: { copies: true, paperType: true } } },
        });
        for (const line of printedMugLines) {
          await consumeMugPrintStock(tx, {
            quantity: mugOrderStockQuantityFromFiles(line.files),
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderLineId: line.id,
            createdById: customer?.id ?? null,
          });
        }
      }

      if (mugVariantIdForStock && mugStockQty > 0) {
        // One ledger movement per line, so returns can be traced back to it.
        const mugLines = await tx.orderLine.findMany({
          where: { orderId: o.id },
          orderBy: { sortOrder: "asc" },
          select: { id: true, files: { select: { copies: true, paperType: true } } },
        });
        const mugIssues: OrderProcurementMetaItem[] = [];
        for (const line of mugLines) {
          const issue = await consumeMugLineStock(tx, {
            variantId: mugVariantIdForStock,
            quantity: mugOrderStockQuantityFromFiles(line.files),
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderLineId: line.id,
            createdById: customer?.id ?? null,
            snapshot: mugExtras?.mugProductSnapshot,
          });
          if (issue) mugIssues.push(issue);
        }
        if (mugIssues.length > 0) {
          needsProcurement = true;
          procurementMeta = procurementMetaToJson(
            mugIssues.length === 1 ? mugIssues[0]! : mugIssues,
          );
        }
      } else if (notebookVariantIdForStock && notebookStockQty > 0) {
        // One ledger movement per line, so returns can be traced back to it.
        const nbLines = await tx.orderLine.findMany({
          where: { orderId: o.id },
          orderBy: { sortOrder: "asc" },
          select: { id: true, files: { select: { copies: true, paperType: true } } },
        });
        const nbIssues: OrderProcurementMetaItem[] = [];
        for (const line of nbLines) {
          const issue = await consumeNotebookLineStock(tx, {
            variantId: notebookVariantIdForStock,
            quantity: notebookOrderStockQuantityFromFiles(line.files),
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderLineId: line.id,
            createdById: customer?.id ?? null,
            snapshot: notebookExtras?.notebookProductSnapshot,
          });
          if (issue) nbIssues.push(issue);
        }
        if (nbIssues.length > 0) {
          needsProcurement = true;
          procurementMeta = procurementMetaToJson(
            nbIssues.length === 1 ? nbIssues[0]! : nbIssues,
          );
        }
      } else if (penVariantIdForStock && penStockQty > 0) {
        // One ledger movement per line, so returns can be traced back to it.
        const penLines = await tx.orderLine.findMany({
          where: { orderId: o.id },
          orderBy: { sortOrder: "asc" },
          select: { id: true, files: { select: { copies: true, paperType: true } } },
        });
        const penIssues: OrderProcurementMetaItem[] = [];
        for (const line of penLines) {
          const issue = await consumePenLineStock(tx, {
            variantId: penVariantIdForStock,
            quantity: penOrderStockQuantityFromFiles(line.files),
            orderId: o.id,
            orderNumber: o.orderNumber,
            orderLineId: line.id,
            createdById: customer?.id ?? null,
            snapshot: penExtras?.penProductSnapshot,
          });
          if (issue) penIssues.push(issue);
        }
        if (penIssues.length > 0) {
          needsProcurement = true;
          procurementMeta = procurementMetaToJson(
            penIssues.length === 1 ? penIssues[0]! : penIssues,
          );
        }
      } else if (isLargeFormat && lfResolvedLines.length > 0 && customer) {
        // Reuse the admin roll + ink deduction pipeline. It reads the persisted
        // largeFormatLineData (linear meters, ink ml) and soft-fails into
        // procurement metadata when roll/ink stock is insufficient.
        const lfStock = await deductStockForAdminOrderLines(tx, {
          orderId: o.id,
          orderNumber: o.orderNumber,
          createdById: customer.id,
          resolved: lfResolvedLines,
        });
        needsProcurement = lfStock.needsProcurement;
        procurementMeta = lfStock.procurementMeta;
      }

      // Photos are made at the photo lab.
      if (printed) await settleOrderPlacesInTx(tx, o.id, { userId: customer?.id ?? "client", newLineIds: "all", created: true });

      await renameGeneratedLayoutsInTx(tx, o.id);

      let out = await tx.order.findUniqueOrThrow({
        where: { id: o.id },
        include: {
          files: true,
          orderLines: {
            orderBy: { sortOrder: "asc" },
            include: { files: true },
          },
        },
      });

      if (needsProcurement && procurementMeta) {
        out = await tx.order.update({
          where: { id: o.id },
          data: {
            needsProcurement: true,
            procurementMeta,
          },
          include: {
            files: true,
            orderLines: {
              orderBy: { sortOrder: "asc" },
              include: { files: true },
            },
          },
        });
      }

      await tx.orderLog.create({
        data: {
          orderId: out.id,
          userId: customer?.id ?? "client",
          action: "order_created",
        },
      });

      return out;
    }, HEAVY_TX_OPTIONS);

    return NextResponse.json(answer(order), { status: 201 });
  } catch (error) {
    // The same submission was being saved at the same moment: its transaction won, this one left nothing.
    const earlier = await submission.afterError(error);
    if (earlier) return earlier;
    if (error instanceof ArtworkSizeError) return artworkResponse(error.problem);
    console.error("Failed to create order:", error);
    if (error instanceof ZodError) {
      // Field paths only: the issues carry the submitted values.
      return NextResponse.json(
        { error: "Validation failed", fields: zodIssuePaths(error) },
        { status: 400 }
      );
    }
    // Internal error text (Prisma, SQL) only for staff; logged above for everyone.
    const detail = isStaffCaller && error instanceof Error ? error.message : undefined;
    return NextResponse.json(
      { error: "Failed to create order", ...(detail ? { detail } : {}) },
      { status: 500 }
    );
  }
}

/**
 * Cabinet multi-position order: N `OrderLine`s in one order, resolved through
 * the shared admin pipeline. The retail/dealer tier is always derived from
 * the session (never accepted from the client). Auto-price is the sum of the
 * priceable lines (catalog mug/notebook SKUs × quantity, large format); when
 * any line has no catalog price (paper, "Other" SKU) the order price is left
 * unset for the studio to fill in.
 */
async function createCabinetMultiLineOrder(params: {
  publicToken: string;
  lines: CabinetOrderLineInput[];
  notes: string | undefined;
  customerId: string;
  isDealer: boolean;
  phone: string;
  clientId: string | undefined;
  clientName: string | undefined;
}): Promise<NextResponse> {
  const customerType: LargeFormatCustomerType = params.isDealer ? "dealer" : "retail";

  let lines: CabinetOrderLineInput[];
  try {
    lines = expandToOneFilePerLine(params.lines);
  } catch (err) {
    if (err instanceof OrderLineLimitError) {
      return NextResponse.json(
        { error: "Too many positions", code: err.code },
        { status: 400 },
      );
    }
    throw err;
  }

  // Price follows the declared size: refuse artwork that prints bigger than that.
  const tooLarge = await findArtworkLargerThanOrdered(lines);
  if (tooLarge) {
    return NextResponse.json(
      { error: `Artwork ${tooLarge} is larger than the ordered size`, code: "artwork_larger_than_ordered" },
      { status: 422 },
    );
  }

  const resolved: ResolvedAdminOrderLine[] = new Array(lines.length);
  let priceSum = 0;
  let allLinesPriced = true;

  try {
    // Convert cabinet lines to admin lines.
    const adminLines: AdminOrderLineInput[] = lines.map((line) => ({
      ...line,
      customerType:
        line.productType === "large_format_print" ||
        isSheetProductType(line.productType)
          ? customerType
          : undefined,
    }));

    // Group LF lines by material family for cross-line packing.
    // A custom size on the material's price list is billed as that preset, on its own (not pooled).
    const lfGroups = groupLinesForPacking(await withMatchedLfSizePresets(adminLines));

    // Track which lines have been resolved via cross-line packing.
    const resolvedIndices = new Set<number>();

    // Resolve every LF family group (single or multi) through the group path
    // so all family lines share the same cheapest-roll + proportional-LM +
    // group-minimum logic.
    for (const [, lineIndices] of lfGroups) {
      if (lineIndices.length < 1) continue;

      const groupInputs = lineIndices.map((i) => ({
        lineIndex: i,
        input: adminLines[i]!,
      }));
      const groupResults = await resolveLargeFormatLineGroup(groupInputs);

      for (let j = 0; j < lineIndices.length; j++) {
        const lineIndex = lineIndices[j]!;
        const result = groupResults[j]!;
        const line = adminLines[lineIndex]!;

        resolved[lineIndex] = {
          input: line,
          largeFormatExtras: {
            largeFormatMaterialId: result.largeFormatMaterialId,
            largeFormatLineData:
              result.largeFormatLineData as unknown as Prisma.InputJsonValue,
          },
        };
        priceSum += result.totalSellPriceMdl;
        resolvedIndices.add(lineIndex);
      }
    }

    // Resolve non-LF lines individually.
    const dtfRuns = adminOrderDtfRunQuantities(adminLines);
    for (let i = 0; i < adminLines.length; i++) {
      if (resolvedIndices.has(i)) continue;

      const line = adminLines[i]!;
      const r = await resolveAdminOrderLineProducts(line, dtfRuns[i]);
      resolved[i] = r;

      if (line.productType === "mug" && !line.mugOther && r.mugExtras?.stockVariantId) {
        // Catalog prices of the mug variant the line was resolved to.
        const p = await loadMugVariant(prisma, r.mugExtras.stockVariantId);
        const qty = mugOrderStockQuantityFromFiles(line.files);
        // Run-size tiers by the line quantity; without tiers sell / dealer price as before.
        const unit = p
          ? mugUnitPriceMdl(
              {
                sellPrice: p.sellPrice == null ? null : Number(p.sellPrice.toString()),
                dealerPrice:
                  p.dealerPrice == null ? null : Number(p.dealerPrice.toString()),
                priceTiers: p.priceTiers,
              },
              qty,
              params.isDealer ? "dealer" : "retail",
            )
          : null;
        if (unit != null && qty > 0) {
          priceSum += unit * qty;
        } else {
          allLinesPriced = false;
        }
      } else if (
        line.productType === "notebook" &&
        !line.notebookOther &&
        r.notebookExtras?.stockVariantId
      ) {
        // Catalog prices of the notebook variant the line was resolved to.
        const v = await loadNotebookVariant(prisma, r.notebookExtras.stockVariantId);
        const tier = v
          ? pickProductPrice(
              {
                sellPrice: v.sellPrice == null ? null : Number(v.sellPrice.toString()),
                dealerPrice:
                  v.dealerPrice == null ? null : Number(v.dealerPrice.toString()),
              },
              params.isDealer,
            )
          : null;
        const qty = notebookOrderStockQuantityFromFiles(line.files);
        if (tier?.displayPrice != null && qty > 0) {
          priceSum += tier.displayPrice * qty;
        } else {
          allLinesPriced = false;
        }
      } else if (line.productType === "pen" && !line.penOther && r.penExtras?.stockVariantId) {
        // Prices come from the snapshot frozen off the pen variant.
        const snap = parsePenProductSnapshot(r.penExtras.penProductSnapshot);
        const tier = snap
          ? pickProductPrice({ sellPrice: snap.sellPrice, dealerPrice: snap.dealerPrice }, params.isDealer)
          : null;
        const qty = penOrderStockQuantityFromFiles(line.files);
        if (tier?.displayPrice != null && qty > 0) {
          priceSum += penLineTotalMdl(tier.displayPrice, qty);
        } else {
          allLinesPriced = false;
        }
      } else if (isSheetProductType(line.productType) && r.businessCardExtras) {
        const data = r.businessCardExtras
          .businessCardLineData as unknown as BusinessCardLineData;
        priceSum += data.totalSellPriceMdl;
      } else if (line.productType === "large_format_print" && r.largeFormatExtras) {
        // Not in a shared roll layout (alone on its roll, or a preset size): its own price.
        priceSum += (r.largeFormatExtras.largeFormatLineData as unknown as LargeFormatLineData).totalSellPrice;
      } else {
        allLinesPriced = false;
      }
    }
    for (const r of resolved) {
      if (r.largeFormatExtras) {
        assertLfFinishingOnBanner(r.largeFormatExtras.largeFormatLineData as unknown as LargeFormatLineData);
      }
    }
  } catch (err) {
    if (err instanceof AdminOrderResolveError) {
      return NextResponse.json(
        { error: "Failed to resolve order line", code: err.message },
        { status: 400 },
      );
    }
    throw err;
  }

  const orderProductType = computeOrderProductTypeForAdmin(resolved);
  const denorm = buildOrderDenormalizedScalars(orderProductType, resolved);
  const resolvedPrice = allLinesPriced && priceSum > 0 ? round2(priceSum) : undefined;

  // An exact layout size: another file is refused (clients must send one whose size can be read).
  await assertArtworkOfLines(resolved, { strict: !params.isDealer });

  const orderStatusOverride: OrderStatus = params.isDealer ? "SENT_TO_WORKSHOP" : "NEW";

  const order = await prisma.$transaction(async (tx) => {
    const o = await tx.order.create({
      data: {
        phone: params.phone,
        notes: params.notes,
        ...denorm,
        ...(typeof resolvedPrice === "number"
          ? { price: toOrderPriceDecimal(resolvedPrice) ?? undefined }
          : {}),
        status: orderStatusOverride,
        isWorkshop: params.isDealer,
        createdBy: params.customerId,
        ...(params.isDealer ? { sentToWorkshopBy: params.customerId } : {}),
        ...(params.clientName ? { clientName: params.clientName } : {}),
        clientId: params.clientId,
        publicToken: params.publicToken,
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      },
    });

    for (let i = 0; i < resolved.length; i++) {
      const r = resolved[i]!;
      const li = r.input;
      await tx.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i,
          productType: li.productType,
          ...newLineProductionFields(o.status),
          mugLayoutData:
            li.productType === "mug" && li.mugLayoutData != null
              ? (li.mugLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          mugProductSnapshot: r.mugExtras?.mugProductSnapshot ?? undefined,
          notebookLayoutData:
            li.productType === "notebook" && li.notebookLayoutData != null
              ? (li.notebookLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          notebookProductSnapshot:
            r.notebookExtras?.notebookProductSnapshot ?? undefined,
          penLayoutData:
            li.productType === "pen" && li.penLayoutData != null
              ? (li.penLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          // Mugs, pens and notebooks reference the unified variant only.
          stockVariantId: resolvedLineStockVariantId(r) ?? undefined,
          penProductSnapshot: r.penExtras?.penProductSnapshot ?? undefined,
          largeFormatMaterialId:
            li.productType === "large_format_print"
              ? r.largeFormatExtras?.largeFormatMaterialId
              : undefined,
          largeFormatLineData:
            li.productType === "large_format_print"
              ? r.largeFormatExtras?.largeFormatLineData
              : undefined,
          sheetPaperId:
            isSheetProductType(li.productType)
              ? r.businessCardExtras?.sheetPaperId
              : undefined,
          businessCardLineData:
            isSheetProductType(li.productType)
              ? r.businessCardExtras?.businessCardLineData
              : undefined,
          files: {
            create: li.files.map((file) => ({
              orderId: o.id,
              fileName: file.fileName,
              fileUrl: file.fileUrl,
              copies: file.copies,
              color: file.color,
              paperType: file.paperType,
              pageCount: file.pageCount,
              // Sticker «Пакет файлов» of mixed sizes: each design's own size.
              ...stickerFileSizeColumns(r.businessCardExtras?.businessCardLineData, file.stickerSize),
            })),
          },
        },
      });
    }

    const stockRes = await deductStockForAdminOrderLines(tx, {
      orderId: o.id,
      orderNumber: o.orderNumber,
      createdById: params.customerId,
      resolved,
    });

    await renameGeneratedLayoutsInTx(tx, o.id);

    let out = await tx.order.findUniqueOrThrow({
      where: { id: o.id },
      include: {
        files: true,
        orderLines: {
          orderBy: { sortOrder: "asc" },
          include: { files: true },
        },
      },
    });

    if (stockRes.needsProcurement && stockRes.procurementMeta) {
      out = await tx.order.update({
        where: { id: o.id },
        data: {
          needsProcurement: true,
          procurementMeta: stockRes.procurementMeta,
        },
        include: {
          files: true,
          orderLines: {
            orderBy: { sortOrder: "asc" },
            include: { files: true },
          },
        },
      });
    }

    await tx.orderLog.create({
      data: {
        orderId: out.id,
        userId: params.customerId,
        action: "order_created",
      },
    });

    return out;
  }, HEAVY_TX_OPTIONS);

  return NextResponse.json(publicOrder(order), { status: 201 });
}
