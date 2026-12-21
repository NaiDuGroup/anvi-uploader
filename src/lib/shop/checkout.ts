import "server-only";
import type { Prisma } from "@prisma/client";
import { nanoid } from "nanoid";
import {
  AdminOrderResolveError,
  buildOrderDenormalizedScalars,
  computeOrderProductTypeForAdmin,
  type ResolvedAdminOrderLine,
} from "@/lib/adminOrderCreateHelpers";
import { findClientIdByOrderPhone } from "@/lib/findClientByOrderPhone";
import { dtfZoneFilePaperType } from "@/lib/dtf/dtfConstants";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { round2 } from "@/lib/money";
import { createOrderWithResolvedLines, resolveOrderLines } from "@/lib/orderCreate/orderLines";
import { artworkSourceOfResolved, assertLineArtwork } from "@/lib/files/lineArtworkServer";
import type { LineArtworkSource } from "@/lib/files/lineArtwork";
import { studioPenZoneCm } from "@/lib/studio/penZone";
import { stockItemPrintArea } from "@/lib/uv/stockItems";
import type { OwnFileStudioKind } from "@/lib/storefront/ownFileLine";
import { ARTWORK_SIZE_CODE, ArtworkSizeError } from "@/lib/files/lineArtwork";
import { findSubmittedOrder, isPublicTokenTaken, type Submitted } from "@/lib/orderCreate/orderReplay";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { promoSnapshot, promoStaffNoteRu, type PromoApplied } from "./promo/promoCore";
import { applyShopPromo } from "./promo/promoServer";
import { prisma } from "@/lib/prisma";
import { publicDtfEngineInput, quotePublicLines, type PublicQuoteLineResult } from "@/lib/publicQuote/publicQuote";
import { parsePublicQuoteLine, type PublicQuoteLineInput } from "@/lib/publicQuote/publicQuoteSchema";
import { SHOP_BC_PRESET_ID, shopBcRequiredZones } from "@/lib/storefront/businessCards";
import { kindNeedsFile } from "@/lib/storefront/fileRules";
import { shopPrintPrice, type ShopPrintQuote } from "@/lib/storefront/printPrices";
import { shopT } from "@/lib/storefront/i18n";
import { SHOP_LEGAL_VERSION } from "@/lib/storefront/legalTexts.generated";
import { describeQuoteLine, lineMadeToOrderDays, type ShopLineLabels } from "@/lib/storefront/lineLabels";
import { loadShopLineLabels } from "@/lib/storefront/lineLabelsServer";
import type { ShopQuoteLine } from "@/lib/storefront/types";
import { uvLineInputSchema } from "@/lib/uv/uvLineInput";
import type { AdminOrderLineInput, FileInput } from "@/lib/validations";
import { ORDER_STAFF_NOTES_MAX } from "@/lib/orderNotesLimit";
import {
  printStaffSummaryRu,
  ruPlural,
  shopPrintFiles,
  shopPrintFilesProblem,
  shopPrintItemRecords,
  type ShopPrintItemRecord,
} from "./printLine";
import {
  applyPrintPageFacts,
  readPrintPageFacts,
  shopPrintFileTypeProblem,
  SHOP_PRINT_COUNT_BUDGET_BYTES,
  type PrintPagesSource,
} from "./printPageCheck";
import {
  SHOP_CHECKOUT_MAX_FILES_PER_LINE,
  SHOP_MIN_PAYABLE_MDL,
  SHOP_ORDER_FILE_PREFIX,
  type ShopDeliveryMethod,
} from "./constants";
import {
  checkoutFieldErrors,
  shopCheckoutRequestSchema,
  type ShopCheckoutLine,
  type ShopCheckoutRequest,
} from "./checkoutSchema";
import { replayShopCheckout } from "./checkoutReplay";
import { resolveShopBusinessCardLine } from "./businessCardShop";
import { psFilesProblem, psLinePath, psPaperFiles, resolveShopPrintSheetLine } from "./printShopLine";
import { uvStickersFilesProblem, uvStickersStaffSummaryRu } from "@/lib/storefront/printShop/uvStickers";
import type { PsQuoteLine } from "@/lib/storefront/printShop/pricing";
import { psStaffShortRu, psStaffSummaryRu } from "@/lib/storefront/printShop/text";
import { uvZoneFilePaperType } from "@/lib/uv/uvConstants";
import { pillowFilesProblem } from "@/lib/pillow/pillowArtwork";
import { MOUSE_PADS_CATEGORY_CODE, PILLOWS_CATEGORY_CODE, PUZZLES_CATEGORY_CODE, SUBLIMATION_FILE_PAPER_TYPE, SUBLIMATION_SIDES, sublimationSideFilePaperType } from "@/lib/sublimation/sublimationConstants";
import { resolveShopLfLine, ShopLfLineError } from "./largeFormatShop";
import { shopLfStaffSummaryRu, type ShopLfQuote } from "@/lib/storefront/largeFormat";
import { shopDeliveryPriceMdl } from "./delivery";
import { SHOP_TEST_ORDER_NOTE_PREFIX } from "./orderFlags";
import {
  PaymentAlreadyPaidError,
  PaymentNotConfiguredError,
  resolvePaymentProvider,
  unpaidOrderWhere,
  type StartPaymentResult,
} from "./payment";
import { findOrCreateShopCustomer } from "./account/customers";
import { loadReusableShopFiles } from "./account/data";
import { copyUploadToShopOrders, readShopFileIfSmall } from "./shopFiles";
import { applyShopDesign, ownFileProblem, shopDesignApprovalProblem, studioFileProblem, studioOnlyEditor } from "./designLine";
import { shopStockCheckEnabled } from "./stockSwitch";
import { dtfGarmentStockItemId, shopDtfItemLimitError, type ShopDtfItemRow } from "./dtfItemLimits";
import { shopUvItemZoneError, withCardPrintNorms, type ShopUvItemRow } from "./uvItemZones";
import type { ShopEditorKind, ShopStudioFile } from "@/lib/storefront/design";
import { shopUvItemProductForSku, type ShopProductConfig } from "@/lib/storefront/catalogConfig";
import { loadShopProductConfigs } from "@/lib/storefront/shopConfigServer";
import {
  dtfStockItemIds,
  findStockShortage,
  shopStockDemands,
  type StockShortage,
} from "./stockCheck";

/**
 * Storefront checkout: validate the cart, re-price every line on the server
 * (`quotePublicLines`, retail — client prices are never read), create one
 * `Order` (source 'shop', status NEW, payment pending) with one `OrderLine`
 * per cart line through the admin order pipeline (same snapshots, stock
 * deduction and procurement flags as a staff-entered order), then start the
 * payment.
 *
 * No way to pay (no real provider and the caller may not use the fake one —
 * production without a tester pass) → 503 `payment_unavailable` before any
 * write: no order, no file copies, no stock.
 *
 * While the fake `test` payment provider is used (`isTestPaymentAllowed`
 * — Vercel previews run on the production database) the order is a TEST
 * order: `paymentProvider='test'`, notes start with «[ТЕСТ сайт]», no stock is
 * deducted, no procurement flag is set and it is not linked to a registry
 * client (so it never shows in a real client's cabinet or debt).
 *
 * With `SHOP_STOCK_CHECK=1` every line must fit in stock (`checkShopStock`,
 * test orders too; off by default — balances not trusted yet): otherwise
 * 422 `line_unavailable` with `reason: "out_of_stock"` and the pieces left.
 */

type Env = Readonly<Record<string, string | undefined>>;

export interface ShopCheckoutResponse {
  status: number;
  body: Record<string, unknown>;
}

/** What a storefront cart line looked like to the customer (`OrderLine.shopLineData`). */
export interface ShopLineData {
  kind: PublicQuoteLineInput["kind"];
  title: string;
  optionsText?: string;
  note?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** The validated quote input the line was priced from. */
  quote: PublicQuoteLineInput;
  /** Made in the storefront's editor (the layout is on the order line). */
  editor?: ShopEditorKind;
  /** Made in ANVI Studio: the customer's approval and the approved preview (small JPEG data URL). */
  studio?: { approvedAt: string; checks: string[]; docId: string; preview?: string; templateId?: string; variantId?: string };
  /** «Repetă comanda»: the variant the reused Studio file was made for (no design on the line). */
  studioFile?: ShopStudioFile;
  /** Photo / document printing: each file with its price, in the quote items' order. */
  printItems?: ShopPrintItemRecord[];
}

type LineOk = Extract<PublicQuoteLineResult, { ok: true }>;

/** Upload copies run this many at a time. */
const FILE_COPY_BATCH = 5;

/** Line kinds whose piece count lives in the files' copies (mug / notebook / pen). */
const QTY_IN_FILES: ReadonlySet<string> = new Set(["mug", "notebook", "pen"]);

const DELIVERY_LABEL_RU: Record<ShopDeliveryMethod, string> = {
  pickup: "Самовывоз",
  courier_chisinau: "Курьер по Кишинёву",
  courier_moldova: "Курьер по Молдове",
};

/** A sublimation file: the side it is for on a two-sided line (pillows), else the plain tag, as the studio wizard saves them. */
function sublimationFilePaperType(zone: string | undefined): string {
  const side = SUBLIMATION_SIDES.find((s) => s === zone);
  return side ? sublimationSideFilePaperType(side) : SUBLIMATION_FILE_PAPER_TYPE;
}

/**
 * Order files of one line. For mug / notebook / pen the order pipeline reads
 * the piece count from the files' copies, so the first file carries the run
 * (the others one copy each). DTF files carry their print zone
 * (`paperType = dtf:<zoneId>`, as the studio wizard saves them) so the admin
 * and the workshop show which transfer each file is; an unknown zone falls
 * back to the first one. Business-card files carry their face
 * (`business_card_front` / `business_card_back`, as the studio wizard saves
 * them) so the imposition puts the front on page 1. Pillow files of a
 * two-sided line carry their side (`sublimation:front` / `sublimation:back`)
 * for the A3 print sheets.
 */
export function shopLineFiles(
  kind: PublicQuoteLineInput["kind"],
  files: readonly { fileKey: string; fileName: string; zone?: string }[],
  quantity: number,
  dtfZoneIds: readonly string[] = [],
  uvZoneIds: readonly string[] = [],
): FileInput[] {
  return files.map((f, i) => {
    const zone: string | undefined =
      kind === "dtf" ? (f.zone && dtfZoneIds.includes(f.zone) ? f.zone : dtfZoneIds[0]) : undefined;
    // UV-DTF stickers: each design file carries its zone (`uv:<zoneId>`), as the studio wizard saves it.
    const uvZone: string | undefined =
      kind === "uv" && uvZoneIds.length ? (f.zone && uvZoneIds.includes(f.zone) ? f.zone : uvZoneIds[i]) : undefined;
    const paperType: string | undefined =
      kind === "businessCard" || kind === "sheetShop"
        ? f.zone === "back"
          ? BUSINESS_CARD_BACK_PAPER_TYPE
          : BUSINESS_CARD_FRONT_PAPER_TYPE
        : zone
          ? dtfZoneFilePaperType(zone)
          : uvZone
            ? uvZoneFilePaperType(uvZone)
            : kind === "sublimation"
              ? sublimationFilePaperType(f.zone)
              : undefined;
    return {
      fileName: f.fileName,
      fileUrl: f.fileKey,
      copies: QTY_IN_FILES.has(kind) && i === 0 ? Math.max(1, quantity - (files.length - 1)) : 1,
      color: "color" as const,
      ...(paperType ? { paperType } : {}),
    };
  });
}

/**
 * Admin order-line input for a priced storefront line (retail tier), or a
 * reason it cannot be ordered online. Mirrors how the public quote builds
 * each engine's input, so the order resolves to the quoted price.
 */
export function shopLineToAdminInput(
  line: PublicQuoteLineInput,
  priced: LineOk,
  files: FileInput[],
): AdminOrderLineInput | { error: "not_orderable" | "invalid" } {
  const base = { customerType: "retail" as const, files };
  switch (line.kind) {
    case "mug":
      return { ...base, productType: "mug", mugProductId: line.productId };
    case "notebook":
      return { ...base, productType: "notebook", notebookProductId: line.productId };
    case "pen":
      return { ...base, productType: "pen", penProductId: line.productId };
    case "dtf": {
      const dtf = publicDtfEngineInput(line);
      if ("error" in dtf) return { error: "invalid" };
      return { ...base, productType: "dtf_apparel", dtf };
    }
    case "uv": {
      const uv = uvLineInputSchema.safeParse({
        source: line.source,
        ...(line.technique ? { technique: line.technique } : {}),
        ...(line.variantId ? { variantId: line.variantId } : {}),
        quantity: line.quantity,
        zones: line.zones,
      });
      if (!uv.success) return { error: "invalid" };
      return { ...base, productType: "uv_print", uv: uv.data };
    }
    case "sublimation":
      // Sublimation blank (not a mug): the wizard's stock line, print included in the blank price.
      return {
        ...base,
        // One side: nothing to tell apart, whatever the cart said.
        ...(line.sides === 2 ? {} : { files: files.map((f) => ({ ...f, paperType: SUBLIMATION_FILE_PAPER_TYPE })) }),
        productType: "sublimation_print",
        sublimation: { source: "stock", variantId: line.variantId, quantity: line.quantity, ...(line.sides === 2 ? { sides: 2 as const } : {}) },
      };
    case "businessCard":
      if (line.pricing === "shopPack") {
        // The paper is the shop default, filled in when the pack is resolved (`resolveShopBusinessCardLine`).
        return {
          ...base,
          productType: "business_card",
          cardSides: line.sides,
          cardPresetId: SHOP_BC_PRESET_ID,
          quantity: priced.quantity,
        };
      }
      return {
        ...base,
        productType: line.productType,
        sheetPaperId: line.sheetPaperId,
        cardSides: line.sides,
        cardPresetId: line.cardPresetId,
        cardTrimWidthCm: line.cardTrimWidthCm,
        cardTrimHeightCm: line.cardTrimHeightCm,
        // The quoted run (raised to whole sheets).
        quantity: priced.quantity,
      };
    case "stockItem":
      // A plain item without print has no order-line kind in the studio
      // pipeline yet (no snapshot / stock path) — not sold online in the pilot.
      return { error: "not_orderable" };
    case "print":
      // Photo / document printing: a print.anvi.md paper order line (files carry the options).
      return { ...base, productType: "paper_print" };
    case "sheetShop": {
      const ps = line as PsQuoteLine;
      // Paper products (sticker sheets, desk calendars): a paper print line, the files carry format and copies.
      if (psLinePath(ps) === "paper") return { ...base, productType: "paper_print" };
      // Sheet products: a flyer line; paper, size and the shop price come from `resolveShopPrintSheetLine`.
      return { ...base, productType: "flyer", cardSides: ps.sides, quantity: priced.quantity };
    }
    case "largeFormat":
      // Resolved by `resolveShopLfLine` in the checkout (roll, size, finishing, set) — this is its file carrier.
      return { ...base, productType: "large_format_print", quantity: priced.quantity };
  }
}

/** Per cart line, for the staff note: the priced pieces and the options in Russian (null = keep the customer's text). */
export interface ShopStaffNoteLine {
  quantity: number;
  /** The line name in Russian (RU catalog / dictionary); null = keep the customer's title. */
  titleRu?: string | null;
  optionsRu?: string | null;
  /** A note built by the shop (business-card file labels) in Russian; null = keep the customer's note. */
  noteRu?: string | null;
  /** Replaces «N шт.». */
  qtyRu?: string | null;
  /** The whole line in Russian (print lines: `printStaffSummaryRu`); replaces title / options / count. */
  summaryRu?: string | null;
  /** A shorter `summaryRu` for a long note. */
  shortRu?: string | null;
}

/** The staff order notes limit (admin editor + order update schemas). */
export const SHOP_STAFF_NOTE_MAX = ORDER_STAFF_NOTES_MAX;
/** A line row is not clipped below this (then the last rows are counted instead: «…и ещё N позиций»). */
const STAFF_ROW_MIN = 32;
const STAFF_HEAD_MAX = 160;
const STAFF_HEAD_SHORT = 60;

function clipText(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** A staff-note row: the full text, its short form and the pieces («— 2 шт.») a clipped row keeps. */
export interface StaffNoteRow {
  full: string;
  short: string;
  /** Kept intact at the end of a clipped row; `body` is what gets clipped before it. */
  qty?: { body: string; suffix: string };
}

/** A row clipped to `max`: the description gives way, the pieces («— N шт.») stay whole. */
function clipRow(text: string, row: StaffNoteRow, max: number): string {
  if (text.length <= max) return text;
  if (!row.qty) return clipText(text, max);
  const room: number = max - row.qty.suffix.length;
  if (room < 4) return clipText(text, max);
  return `${clipText(row.qty.body, room)}${row.qty.suffix}`;
}

/** Largest cap c with Σ min(len, c) ≤ budget (Infinity when everything fits). */
function rowCap(lengths: readonly number[], budget: number): number {
  if (lengths.reduce((a, b) => a + b, 0) <= budget) return Infinity;
  let lo = 0;
  let hi = Math.max(0, ...lengths);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (lengths.reduce((a, l) => a + Math.min(l, mid), 0) <= budget) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Head + one row per line within `limit`: full rows; else the longest rows
 * in their short form; else a shorter head (delivery); else every row clipped to a common length; else the
 * first rows and «…и ещё N позиций» — a line is never dropped silently.
 */
export function fitStaffNote(
  headRaw: string,
  rows: readonly StaffNoteRow[],
  limit: number = SHOP_STAFF_NOTE_MAX,
): string {
  let head: string = clipText(headRaw, STAFF_HEAD_MAX);
  const join = (rs: readonly string[]): string => [head, ...rs].join("\n");
  const cur: string[] = rows.map((r) => r.full);
  if (join(cur).length <= limit) return join(cur);
  const longest: number[] = rows.map((_, i) => i).sort((a, b) => cur[b]!.length - cur[a]!.length);
  for (const i of longest) {
    if (rows[i]!.short.length < cur[i]!.length) cur[i] = rows[i]!.short;
    if (join(cur).length <= limit) return join(cur);
  }
  // The delivery is in the order's own fields: its text gives way before the lines do.
  head = clipText(headRaw, STAFF_HEAD_SHORT);
  if (join(cur).length <= limit) return join(cur);
  const clip = (i: number, cap: number): string => clipRow(cur[i]!, rows[i]!, cap);
  const cap: number = rowCap(cur.map((r) => r.length), limit - head.length - rows.length);
  if (cap >= STAFF_ROW_MIN) return join(cur.map((_, i) => clip(i, cap)));
  for (let k = rows.length - 1; k >= 0; k--) {
    const rest: number = rows.length - k;
    const tail = `…и ещё ${rest} ${ruPlural(rest, ["позиция", "позиции", "позиций"])}`;
    const c: number = rowCap(cur.slice(0, k).map((r) => r.length), limit - head.length - k - 1 - tail.length);
    if (k === 0 || c >= STAFF_ROW_MIN) {
      return [head, ...cur.slice(0, k).map((_, i) => clip(i, c)), tail].join("\n");
    }
  }
  return clipText(join(cur), limit);
}

/**
 * Order notes for staff, in Russian (the studio language): delivery + one row
 * per cart line with its pieces (≤ SHOP_STAFF_NOTE_MAX chars, the notes editor limit). Names,
 * options and shop-made notes are the Russian ones (RU catalog / dictionary)
 * whatever the checkout language; the customer's text only when unknown.
 */
export function buildShopStaffNotes(
  req: ShopCheckoutRequest,
  opts: {
    test?: boolean;
    /** «Оплата при получении» in the head line (the order is not paid online). */
    payOnDelivery?: boolean;
    lines?: readonly (ShopStaffNoteLine | null | undefined)[];
    /** Promo code line («Промокод X: −50 MDL»), kept whole at the end. */
    promo?: string | null;
  } = {},
): string {
  const d = req.delivery;
  const delivery = [DELIVERY_LABEL_RU[d.method], d.city, d.address].filter(Boolean).join(", ");
  const head = `Сайт · ${opts.payOnDelivery ? "Оплата при получении · " : ""}${delivery}${d.note ? ` (${d.note})` : ""}`;
  const rows = req.lines.map((l, i) => {
    const info = opts.lines?.[i];
    const n = `${i + 1}) `;
    const note: string | undefined = info?.noteRu != null ? info.noteRu.trim() : l.note;
    const noteText: string | undefined = note ? `прим.: ${note}` : undefined;
    if (info?.summaryRu) {
      return {
        full: n + [info.summaryRu, noteText].filter(Boolean).join(" — "),
        short: n + (info.shortRu ?? info.summaryRu),
      };
    }
    const title: string = info?.titleRu?.trim() || l.title;
    const options: string | undefined = info?.optionsRu != null ? info.optionsRu.trim() : l.optionsText;
    const qty: string | undefined = info ? (info.qtyRu ?? `${info.quantity} шт.`) : undefined;
    const row: StaffNoteRow = {
      full: n + [title, options, qty, noteText].filter(Boolean).join(" — "),
      short: n + [title, qty].filter(Boolean).join(" — "),
    };
    if (qty) row.qty = { body: n + [title, options, noteText].filter(Boolean).join(" — "), suffix: ` — ${qty}` };
    return row;
  });
  const fullHead: string = opts.test ? `${SHOP_TEST_ORDER_NOTE_PREFIX} ${head}` : head;
  if (!opts.promo) return fitStaffNote(fullHead, rows);
  const promo: string = clipText(opts.promo, 120);
  return `${fitStaffNote(fullHead, rows, SHOP_STAFF_NOTE_MAX - promo.length - 1)}\n${promo}`;
}

/** Russian business-card file labels («Файл лицевой стороны: a.png; Файл оборотной стороны: b.pdf»), or null without files. */
export function shopBcFilesNoteRu(files: readonly { fileName: string; zone?: string }[]): string | null {
  if (files.length === 0) return null;
  const t = shopT("ru");
  return files.map((f) => `${f.zone === "back" ? t("bcFileBack") : t("bcFileFront")}: ${f.fileName}`).join("; ");
}

/**
 * Russian DTF per-zone file labels («Спереди: a.png; Сзади: b.png»; an item's own zone names from the RU
 * catalog), or null without zoned files. The cart's note has them in the customer's language («Față: …»).
 */
export function shopDtfFilesNoteRu(
  files: readonly { fileName: string; zone?: string }[],
  itemZonesRu?: Readonly<Record<string, string>> | null,
): string | null {
  const zoned = files.filter((f) => f.zone);
  if (zoned.length === 0) return null;
  const t = shopT("ru");
  const label = (zone: string): string =>
    itemZonesRu?.[zone] ?? (zone === "back" ? t("zoneBack") : t("zoneFront"));
  return zoned.map((f) => `${label(f.zone!)}: ${f.fileName}`).join("; ");
}

/** No catalog: business cards still have their dictionary name. */
const NO_LABELS: ShopLineLabels = { variants: {}, garments: {}, prints: {} };

/**
 * Russian name / options / note of each priced line from the live RU catalog
 * (null per field when unknown). Business cards come from the RU dictionary
 * even without the catalog. Never throws.
 */
export async function staffNoteLines(
  lines: readonly {
    input: PublicQuoteLineInput;
    priced: { quantity: number };
    source?: ShopCheckoutLine;
    /** Print documents: how each item's page count was set (`printPageCheck.ts`). */
    pageSources?: readonly PrintPagesSource[];
  }[],
): Promise<ShopStaffNoteLine[]> {
  let labels: ShopLineLabels | null = null;
  try {
    labels = await loadShopLineLabels("ru");
  } catch {
    labels = null;
  }
  const t = shopT("ru");
  return lines.map(({ input, priced, source, pageSources }) => {
    const bc: boolean =
      input.kind === "businessCard" || input.kind === "print" || input.kind === "sheetShop" || input.kind === "largeFormat";
    let text: { title: string; optionsText: string } | null = null;
    try {
      text = labels || bc ? describeQuoteLine(input as ShopQuoteLine, labels ?? NO_LABELS, t) : null;
    } catch {
      text = null;
    }
    // Option at a balance of 0: the staff see it has to be brought in («под заказ +N дн.»).
    const mto: number | null = labels ? lineMadeToOrderDays(input as ShopQuoteLine, labels) : null;
    const optionsRu: string | null =
      text?.optionsText != null && mto != null
        ? [text.optionsText, `под заказ +${mto} дн.`].filter(Boolean).join(" · ")
        : (text?.optionsText ?? null);
    const out: ShopStaffNoteLine = { quantity: priced.quantity, titleRu: text?.title ?? null, optionsRu };
    if (input.kind === "businessCard" && input.pricing === "shopPack") {
      out.noteRu = shopBcFilesNoteRu(source?.files ?? []);
    }
    if (input.kind === "dtf" && source?.note) {
      // The cart's note is the zone file list in the customer's language («Față: a.png»): rebuilt in Russian.
      const zonesRu = labels?.garments[(input as Extract<ShopQuoteLine, { kind: "dtf" }>).garmentId]?.zones ?? null;
      const noteRu: string | null = shopDtfFilesNoteRu(source?.files ?? [], zonesRu);
      if (noteRu) out.noteRu = noteRu;
    }
    if (input.kind === "sheetShop") {
      out.summaryRu = psStaffSummaryRu(input as PsQuoteLine);
      out.shortRu = psStaffShortRu(input as PsQuoteLine);
      if (psLinePath(input as PsQuoteLine) === "sheet") out.noteRu = shopBcFilesNoteRu(source?.files ?? []);
    }
    if (input.kind === "uv" && input.source === "stickers") {
      out.summaryRu = uvStickersStaffSummaryRu(input, source?.files ?? []);
      out.shortRu = uvStickersStaffSummaryRu(input, [], { short: true });
    }
    if (input.kind === "largeFormat") {
      // Material, size, finishing / roll-up set for the workshop.
      out.summaryRu = shopLfStaffSummaryRu(input as ShopLfQuote);
      out.shortRu = shopLfStaffSummaryRu(input as ShopLfQuote, { short: true });
    }
    if (input.kind === "print") {
      // One summary; the files with their options are the `File` rows / `ShopPrintLineSummary`.
      const customerPages: number = (pageSources ?? []).filter((s) => s === "customer").length;
      out.summaryRu = printStaffSummaryRu(input as ShopPrintQuote, { customerPages });
      out.shortRu = printStaffSummaryRu(input as ShopPrintQuote, { short: true, customerPages });
    }
    return out;
  });
}

function invalid(fieldErrors: Record<string, string>): ShopCheckoutResponse {
  return { status: 400, body: { error: "invalid_input", fieldErrors } };
}

/**
 * First cart line asking for more than its stock variant holds (lines of one
 * variant add up), or null. Reads balances only; never writes.
 */
export async function checkShopStock(lines: readonly PublicQuoteLineInput[]): Promise<StockShortage | null> {
  const itemIds: string[] = dtfStockItemIds(lines);
  const dtfVariants = itemIds.length
    ? await prisma.stockVariant.findMany({
        where: { itemId: { in: itemIds }, isActive: true },
        select: { id: true, itemId: true, options: true, label: true, sortOrder: true },
      })
    : [];
  const sublimationIds: string[] = lines.flatMap((l) => (l.kind === "sublimation" ? [l.variantId] : []));
  const assembled = sublimationIds.length
    ? await prisma.stockVariant.findMany({
        where: { id: { in: sublimationIds }, componentVariantId: { not: null } },
        select: { id: true, componentVariantId: true, componentQuantity: true },
      })
    : [];
  const demands = shopStockDemands(
    lines,
    dtfVariants,
    new Map(assembled.map((v) => [v.id, { variantId: v.componentVariantId!, quantity: v.componentQuantity }])),
  );
  if (demands.length === 0) return null;
  const rows = await prisma.stockVariant.findMany({
    where: { id: { in: [...new Set(demands.map((d) => d.variantId))] } },
    select: { id: true, stockQuantity: true },
  });
  const balances = new Map<string, number | null>(
    rows.map((r) => [r.id, r.stockQuantity == null ? null : Number(r.stockQuantity.toString())]),
  );
  return findStockShortage(demands, balances);
}

interface PreparedLine {
  input: PublicQuoteLineInput;
  priced: LineOk;
  source: ShopCheckoutLine;
  /** Print documents: how each item's page count was set (after `checkPrintPages`). */
  pageSources?: PrintPagesSource[];
  /** Mug / notebook / pen / thermos / mouse pad: the kind its design must be; its files are measured even when an editor made them. */
  studioEditor?: OwnFileStudioKind;
  /**
   * UV pens: the zone ANVI Studio draws (`studioPenZoneCm`) when it is not the card's print area (a card of
   * 4 × 1.5 cm on a pen is drawn on the 4 × 0.6 barrel): a file the Studio made is measured against it.
   */
  studioZoneCm?: { widthCm: number; heightCm: number };
}

/** A document line whose real page count changed its price (the 409 `price_changed` answer). */
export interface ShopPriceChange {
  index: number;
  /** Real pages per item, in the items' order. */
  pages: number[];
  /** Per item: the pages were read by the server (false: the customer's, e.g. Word). */
  counted: boolean[];
  /** The line's new total, lei. */
  total: number;
}

/**
 * Document print line: the real page count of every stored PDF (images: 1)
 * replaces the customer's, and the line is re-priced when it changed. Word /
 * big PDFs keep the declared count (`pageSources` «customer»). Other lines
 * are returned as they are.
 */
export async function checkPrintPages(
  line: PreparedLine,
  files: readonly { fileKey: string; fileName: string }[],
  read?: Parameters<typeof readPrintPageFacts>[1],
  budget: { left: number } = { left: SHOP_PRINT_COUNT_BUDGET_BYTES },
): Promise<{ line: PreparedLine; change: Omit<ShopPriceChange, "index"> | null } | { error: "invalid" }> {
  const { input } = line;
  if (input.kind !== "print" || input.mode !== "doc") return { line, change: null };
  const quote = input as Extract<ShopPrintQuote, { mode: "doc" }>;
  const checked = applyPrintPageFacts(quote, await readPrintPageFacts(files, read ?? readShopFileIfSmall, budget));
  if (!checked.changed) return { line: { ...line, pageSources: checked.sources }, change: null };
  const price = shopPrintPrice(checked.quote);
  if (!price || price.total <= 0) return { error: "invalid" };
  const priced: LineOk = {
    ...line.priced,
    quantity: price.quantity,
    total: price.total,
    unitPrice: round2(price.total / price.quantity),
  };
  return {
    line: { ...line, input: checked.quote as PublicQuoteLineInput, priced, pageSources: checked.sources },
    change:
      price.total !== line.priced.total
        ? {
            pages: checked.quote.items.map((d) => d.pages),
            counted: checked.sources.map((s) => s === "counted"),
            total: price.total,
          }
        : null,
  };
}

/**
 * Validate and price a checkout body. Returns the error response, or the
 * priced lines with the totals. No writes.
 */
export async function priceShopCheckout(
  raw: unknown,
  env: Env = process.env,
): Promise<
  | { ok: false; response: ShopCheckoutResponse }
  | {
      ok: true;
      req: ShopCheckoutRequest;
      lines: PreparedLine[];
      subtotal: number;
      deliveryPrice: number;
      total: number;
      /** Applied promo code (server-priced); null without one. */
      promo: PromoApplied | null;
    }
> {
  const parsed = shopCheckoutRequestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, response: invalid(checkoutFieldErrors(parsed.error)) };
  const req = parsed.data;

  // UV items print the way their card says now, whatever an older cart (or a crafted one) holds.
  const uvItems = await loadShopUvItems(req.lines.map((l) => l.quote));
  const products: readonly ShopProductConfig[] = uvItems.size > 0 ? await loadShopProductConfigs() : [];
  for (const l of req.lines) l.quote = withCardPrintNorms(l.quote, uvItems, products);

  const quote = await quotePublicLines(
    req.lines.map((l) => l.quote),
    req.locale,
  );
  const pillowVariants = await loadPillowVariantIds(req.lines.map((l) => l.quote));
  // Puzzles: one picture, never a PDF (the sheets lay out pictures only).
  const puzzleVariants = await loadPillowVariantIds(req.lines.map((l) => l.quote), PUZZLES_CATEGORY_CODE);
  // Mouse pads: likewise, and the picture has the exact shape of the print file (measured below, whatever made it).
  const mousePadVariants = await loadPillowVariantIds(req.lines.map((l) => l.quote), MOUSE_PADS_CATEGORY_CODE);
  const lines: PreparedLine[] = [];
  for (let i = 0; i < req.lines.length; i++) {
    const q = quote.lines[i];
    const p = parsePublicQuoteLine(req.lines[i]!.quote);
    if (!q || !q.ok || !p.ok) {
      return {
        ok: false,
        response: {
          status: 422,
          body: {
            error: "line_unavailable",
            index: i,
            reason: q && !q.ok ? q.reason : "invalid",
            ...(q && !q.ok ? { code: q.code } : {}),
          },
        },
      };
    }
    if (p.line.kind === "stockItem") {
      return { ok: false, response: { status: 422, body: { error: "line_unavailable", index: i, reason: "not_orderable" } } };
    }
    // ANVI Studio lines: the customer must have approved the design («Verifică designul»).
    const approval = shopDesignApprovalProblem(req.lines[i]!.design, p.line as ShopQuoteLine);
    if (approval) {
      return { ok: false, response: { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: approval } } };
    }
    // Mug / notebook / pen / thermos: a design skips the size check of its file, so it must be a real one.
    const uvItem = p.line.kind === "uv" && p.line.source === "stock" && p.line.variantId ? uvItems.get(p.line.variantId) : undefined;
    const uvConfig = uvItem ? shopUvItemProductForSku(uvItem.sku, products) : null;
    const studioEditor: OwnFileStudioKind | null = studioOnlyEditor(
      p.line.kind,
      p.line.kind === "sublimation" && mousePadVariants.has(p.line.variantId) ? "mousepad" : (uvConfig?.studioKind ?? null),
    );
    const studioZoneCm =
      uvItem && uvConfig?.studioKind === "pen"
        ? studioPenZoneCm(uvConfig.studioPenShape ?? "pen", stockItemPrintArea(uvItem.attributes), uvConfig.fallbackPrintAreaCm)
        : null;
    const forged = ownFileProblem({ editor: studioEditor, quoteKind: p.line.kind, design: req.lines[i]!.design });
    if (forged) {
      return { ok: false, response: { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: forged } } };
    }
    if (kindNeedsFile(p.line.kind) && !(req.lines[i]!.files?.length)) {
      return { ok: false, response: invalid({ [`lines.${i}.files`]: "required" }) };
    }
    if (p.line.kind === "print") {
      // One file per item, in the items' order.
      const problem =
        shopPrintFilesProblem(p.line as ShopPrintQuote, req.lines[i]!.files ?? []) ??
        // Photos: images only; documents: PDF, Word / ODT / RTF or images (by the stored key and the name).
        shopPrintFileTypeProblem(p.line as ShopPrintQuote, req.lines[i]!.files ?? []);
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    } else if (p.line.kind === "largeFormat" && (req.lines[i]!.files?.length ?? 0) > 1) {
      // One artwork per wide-format line (its copies are the pieces), as the wizard splits them.
      return { ok: false, response: invalid({ [`lines.${i}.files`]: "too_many" }) };
    } else if ((req.lines[i]!.files?.length ?? 0) > SHOP_CHECKOUT_MAX_FILES_PER_LINE) {
      return { ok: false, response: invalid({ [`lines.${i}.files`]: "too_big" }) };
    }
    if (p.line.kind === "businessCard" && p.line.pricing === "shopPack") {
      const problem = shopBcFilesProblem(p.line.sides, req.lines[i]!.files ?? []);
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    }
    if (p.line.kind === "sheetShop") {
      const problem = psFilesProblem(p.line as PsQuoteLine, req.lines[i]!.files ?? []);
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    }
    if (p.line.kind === "sublimation" && pillowVariants.has(p.line.variantId)) {
      const problem = pillowFilesProblem(
        p.line.sides ?? 1,
        (req.lines[i]!.files ?? []).map((f) => ({ fileName: f.fileName, fileKey: f.fileKey, side: f.zone })),
      );
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    } else if (p.line.kind === "sublimation" && (puzzleVariants.has(p.line.variantId) || mousePadVariants.has(p.line.variantId))) {
      const problem = pillowFilesProblem(
        1,
        (req.lines[i]!.files ?? []).map((f) => ({ fileName: f.fileName, fileKey: f.fileKey })),
      );
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    } else if (p.line.kind === "sublimation" && p.line.sides === 2) {
      const problem = shopBcFilesProblem("two", req.lines[i]!.files ?? []);
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    }
    if (p.line.kind === "uv" && p.line.source === "stickers") {
      const problem = uvStickersFilesProblem(p.line.zones, req.lines[i]!.files ?? []);
      if (problem) return { ok: false, response: invalid({ [`lines.${i}.files`]: problem }) };
    }
    lines.push({
      input: p.line,
      priced: q,
      source: req.lines[i]!,
      ...(studioEditor ? { studioEditor } : {}),
      ...(studioZoneCm ? { studioZoneCm: { widthCm: studioZoneCm.widthCm, heightCm: studioZoneCm.heightCm } } : {}),
    });
  }

  const limitError =
    (await checkShopDtfItemLimits(lines.map((l) => l.input))) ?? checkShopUvItemZones(lines.map((l) => l.input), uvItems, products);
  if (limitError) {
    return {
      ok: false,
      response: {
        status: 422,
        body: { error: "line_unavailable", index: limitError.index, reason: "invalid", code: limitError.code },
      },
    };
  }

  const short = shopStockCheckEnabled(env) ? await checkShopStock(lines.map((l) => l.input)) : null;
  if (short) {
    return {
      ok: false,
      response: {
        status: 422,
        body: {
          error: "line_unavailable",
          index: short.index,
          reason: "out_of_stock",
          code: "out_of_stock",
          available: short.available,
          ...(short.size ? { size: short.size } : {}),
        },
      },
    };
  }

  const subtotal = round2(lines.reduce((s, l) => s + l.priced.total, 0));
  const deliveryPrice = shopDeliveryPriceMdl(req.delivery.method, env);
  let promo: PromoApplied | null = null;
  if (req.promoCode) {
    // The server decides the discount; anything the browser sent about it is ignored.
    const applied = await priceShopPromo(req, lines, deliveryPrice);
    if (!applied.ok) {
      return {
        ok: false,
        response: {
          status: 422,
          body: {
            error: "promo_invalid",
            reason: applied.reason,
            ...(applied.minOrderMdl != null ? { minOrderMdl: applied.minOrderMdl } : {}),
          },
        },
      };
    }
    promo = applied;
  }
  const discount: number = promo?.discount ?? 0;
  const total: number = round2(subtotal + deliveryPrice - discount);
  // Never a 0-lei order (the gateways refuse it). The promo cap already keeps ≥ SHOP_MIN_PAYABLE_MDL; this is the backstop.
  if (total <= 0 || (promo && total < SHOP_MIN_PAYABLE_MDL)) {
    return {
      ok: false,
      response: promo
        ? { status: 422, body: { error: "promo_invalid", reason: "min_payable", minOrderMdl: SHOP_MIN_PAYABLE_MDL } }
        : invalid({}),
    };
  }
  return { ok: true, req, lines, subtotal, deliveryPrice, total, promo };
}

/** The checkout's promo code over its priced lines (product / category from each line's quote). */
export function priceShopPromo(
  req: Pick<ShopCheckoutRequest, "promoCode" | "customer">,
  lines: readonly { input: PublicQuoteLineInput; priced: { total: number } }[],
  deliveryPrice: number,
) {
  return applyShopPromo({
    code: req.promoCode,
    lines: lines.map((l) => ({ quote: l.input, total: l.priced.total })),
    deliveryPrice,
    email: req.customer.email ?? null,
  });
}

/**
 * Business-card pack: one file per printed face (front; back when
 * double-sided). A file without a zone is the front. «required» when a face
 * has no file, «too_many» when a file is extra (a back for a one-sided card).
 */
export function shopBcFilesProblem(
  sides: "one" | "two",
  files: readonly { zone?: string }[],
): "required" | "too_many" | null {
  const zones: string[] = files.map((f) => (f.zone === "back" ? "back" : "front"));
  const need = shopBcRequiredZones(sides);
  if (need.some((z) => !zones.includes(z))) return "required";
  if (zones.length !== need.length || new Set(zones).size !== zones.length) return "too_many";
  return null;
}

/**
 * Bags / toys: the first line asking for a side or a print size its item
 * cannot take (see `shopDtfItemLimitError`), or null.
 */
async function checkShopDtfItemLimits(
  inputs: readonly PublicQuoteLineInput[],
): Promise<{ index: number; code: string } | null> {
  const dtf = inputs.flatMap((l, index) => (l.kind === "dtf" ? [{ line: l, index }] : []));
  if (dtf.length === 0) return null;
  const itemIds: string[] = [...new Set(dtf.map((d) => dtfGarmentStockItemId(d.line.garmentId)))];
  const presetIds: string[] = [...new Set(dtf.flatMap((d) => d.line.zones.flatMap((z) => (z.presetId ? [z.presetId] : []))))];
  const [products, items, presets] = await Promise.all([
    loadShopProductConfigs(),
    prisma.stockItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, sku: true, attributes: true } }),
    presetIds.length
      ? prisma.printPricePreset.findMany({ where: { id: { in: presetIds } }, select: { id: true, widthCm: true, heightCm: true } })
      : Promise.resolve([]),
  ]);
  const itemById = new Map<string, ShopDtfItemRow>(items.map((i) => [i.id, { sku: i.sku, attributes: i.attributes }]));
  const presetById = new Map(presets.map((p) => [p.id, { widthCm: Number(p.widthCm), heightCm: Number(p.heightCm) }]));
  for (const d of dtf) {
    const code = shopDtfItemLimitError(
      d.line,
      itemById.get(dtfGarmentStockItemId(d.line.garmentId)) ?? null,
      (id) => presetById.get(id) ?? null,
      products,
    );
    if (code) return { index: d.index, code };
  }
  return null;
}

/** Which of the cart's sublimation blanks are pillows (a file per side, pictures only), or of `code` (puzzles, mouse pads). */
async function loadPillowVariantIds(quotes: readonly unknown[], code: string = PILLOWS_CATEGORY_CODE): Promise<Set<string>> {
  const ids: string[] = quotes.flatMap((raw) => {
    const p = parsePublicQuoteLine(raw);
    return p.ok && p.line.kind === "sublimation" ? [p.line.variantId] : [];
  });
  if (ids.length === 0) return new Set();
  const rows = await prisma.stockVariant.findMany({
    where: { id: { in: [...new Set(ids)] }, item: { category: { code } } },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

/** Item cards of the cart's UV stock lines, by variant id. */
async function loadShopUvItems(quotes: readonly unknown[]): Promise<Map<string, ShopUvItemRow>> {
  const ids: string[] = quotes.flatMap((raw) => {
    const p = parsePublicQuoteLine(raw);
    return p.ok && p.line.kind === "uv" && p.line.source === "stock" && p.line.variantId ? [p.line.variantId] : [];
  });
  if (ids.length === 0) return new Map();
  const variants = await prisma.stockVariant.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, item: { select: { sku: true, attributes: true } } },
  });
  return new Map(variants.map((v) => [v.id, v.item]));
}

/** UV items whose print size comes from the line: the first one not sent at the size the shop sells (`shopUvItemZoneError`), or null. */
function checkShopUvItemZones(
  inputs: readonly PublicQuoteLineInput[],
  items: ReadonlyMap<string, ShopUvItemRow>,
  products: readonly ShopProductConfig[],
): { index: number; code: string } | null {
  for (let index = 0; index < inputs.length; index++) {
    const l = inputs[index]!;
    if (l.kind !== "uv" || l.source !== "stock" || !l.variantId) continue;
    const code = shopUvItemZoneError(l, items.get(l.variantId) ?? null, products);
    if (code) return { index, code };
  }
  return null;
}

export interface ShopCheckoutOptions {
  /** Caller holds a tester pass or a staff session (may use the test payment in production). */
  tester?: boolean;
  /**
   * «Оплата только при получении» is on (`isShopPayOnDelivery`): no online
   * payment, the order (`paymentProvider='on_delivery'`) goes straight to work.
   */
  payOnDelivery?: boolean;
  /**
   * Signed-in storefront account (`shop_session`): the order is linked to it
   * and its stored files (`shop-orders/…`, «Repetă comanda») may be reused.
   * Without it the order is linked to the account of the checkout e-mail
   * (found or created — never signed in from here).
   */
  customerId?: string | null;
}

/**
 * Account the new order belongs to: the signed-in one, else the account of
 * the checkout e-mail (created on first use, seeded with name / phone /
 * delivery). No e-mail and no session → a guest order (null). Never throws.
 */
export async function resolveCheckoutCustomerId(req: ShopCheckoutRequest, sessionCustomerId?: string | null): Promise<string | null> {
  if (sessionCustomerId) return sessionCustomerId;
  if (!req.customer.email) return null;
  try {
    const d = req.delivery;
    const c = await findOrCreateShopCustomer(req.customer.email, {
      name: req.customer.name,
      phone: req.customer.phone,
      delivery: { method: d.method, ...(d.city ? { city: d.city } : {}), ...(d.address ? { address: d.address } : {}) },
      locale: req.locale,
    });
    return c.id;
  } catch (e) {
    console.error("[shop-checkout] account link failed:", e);
    return null;
  }
}

/** The line's rule view with its main UV zone of another size (a UV pen's Studio barrel). Pure. */
export function withMainUvZone(source: LineArtworkSource, size: { widthCm: number; heightCm: number }): LineArtworkSource {
  const d = source.uvLineData as { zones?: Record<string, unknown>[] } | null | undefined;
  if (!d || !Array.isArray(d.zones) || d.zones.length === 0) return source;
  return { ...source, uvLineData: { ...d, zones: [{ ...d.zones[0], widthCm: size.widthCm, heightCm: size.heightCm }, ...d.zones.slice(1)] } };
}

/** Order pipeline for every line not already resolved (business-card packs), in cart order. */
async function resolveShopOrderLines(
  lineInputs: AdminOrderLineInput[],
  preResolved: ReadonlyMap<number, ResolvedAdminOrderLine>,
): Promise<ResolvedAdminOrderLine[]> {
  const rest: number[] = lineInputs.map((_, i) => i).filter((i) => !preResolved.has(i));
  const { resolved: restResolved } = rest.length
    ? await resolveOrderLines(rest.map((i) => lineInputs[i]!))
    : { resolved: [] as ResolvedAdminOrderLine[] };
  return lineInputs.map((_, i) => preResolved.get(i) ?? restResolved[rest.indexOf(i)]!);
}

/**
 * Full checkout, one order per `submitId`: the same form sent again after a
 * lost answer gets the order it already made ({@link replayShopCheckout}) —
 * asked before prices, promo, stock, files and the account, which that order
 * may have used up. 409 `submit_conflict`: it is another buyer's.
 */
export async function runShopCheckout(
  raw: unknown,
  env: Env = process.env,
  opts: ShopCheckoutOptions = {},
): Promise<ShopCheckoutResponse> {
  const parsed = shopCheckoutRequestSchema.safeParse(raw);
  const submitId: string | undefined = parsed.success ? parsed.data.submitId : undefined;
  if (!parsed.success || !submitId) return placeShopOrder(raw, env, opts, nanoid(21));
  const { customer } = parsed.data;
  const find = () => findSubmittedOrder(submitId, { shopCustomerId: opts.customerId ?? null, phone: customer.phone, email: customer.email ?? null });
  const replay = async (found: Submitted): Promise<ShopCheckoutResponse | null> =>
    found !== "conflict" && "order" in found ? replayShopCheckout(found.order, env, opts) : null;
  const conflict: ShopCheckoutResponse = { status: 409, body: { error: "submit_conflict" } };

  const first = await find();
  if (first === "conflict") return conflict;
  if ("order" in first) return replayShopCheckout(first.order, env, opts);
  let refused: ShopCheckoutResponse;
  try {
    refused = await placeShopOrder(raw, env, opts, first.token);
    if (typeof refused.body.orderId === "string") return refused;
  } catch (e) {
    if (!isPublicTokenTaken(e)) throw e;
    // The same submission was saved at the same moment: that order is the answer. The stored
    // files stay: a copy has the key of its upload, so they are that order's own files.
    const now = await find();
    if (now === "conflict") return conflict;
    const placed = await replay(now);
    if (!placed) throw e;
    return placed;
  }
  // Refused for what the same submission, saved meanwhile, has used up itself (the promo code, the last pieces).
  return (await replay(await find())) ?? refused;
}

/** Price, copy files, create the order, start the payment. */
async function placeShopOrder(raw: unknown, env: Env, opts: ShopCheckoutOptions, publicToken: string): Promise<ShopCheckoutResponse> {
  const provider = resolvePaymentProvider(env, { tester: opts.tester, payOnDelivery: opts.payOnDelivery });
  if (!provider) return { status: 503, body: { error: "payment_unavailable" } };

  const priced = await priceShopCheckout(raw, env);
  if (!priced.ok) return priced.response;
  const { req, lines, subtotal, deliveryPrice, total, promo } = priced;

  // «Repetă comanda»: the signed-in owner's stored files are reused as they are. A file the Studio made for
  // another colour / size is refused (the stored order says so) — before any file is copied.
  const reusable = await loadReusableShopFiles(
    opts.customerId,
    lines.flatMap((l) => (l.source.files ?? []).map((f) => f.fileKey)),
  );
  const studioFiles: (ShopStudioFile | undefined)[] = lines.map((l) =>
    (l.source.files ?? []).map((f) => reusable.get(f.fileKey)?.[0]).find((x) => x != null),
  );
  for (let i = 0; i < lines.length; i++) {
    const problem = studioFileProblem(studioFiles[i], lines[i]!.input as ShopQuoteLine);
    if (problem) return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: problem } };
  }

  // Copy every upload out of the 180-day `uploads/` lifecycle.
  const lineInputs: AdminOrderLineInput[] = [];
  const shopLineData: Prisma.InputJsonValue[] = [];
  /** Business-card packs, resolved here (shop price, default paper) instead of by the order pipeline. */
  const preResolved = new Map<number, ResolvedAdminOrderLine>();
  /** Document lines whose real page count changed the price: answered together, before any order write. */
  const priceChanges: ShopPriceChange[] = [];
  /** PDF bytes read for page counts in this checkout. */
  const countBudget = { left: SHOP_PRINT_COUNT_BUDGET_BYTES };
  /** `shop-orders/` copy made here → the buyer's upload it was copied from (the size check reads the upload). */
  const uploadOfCopy = new Map<string, string>();
  for (let i = 0; i < lines.length; i++) {
    const { source } = lines[i]!;
    const copied: { fileKey: string; fileName: string; zone?: string }[] = [];
    const sourceFiles = source.files ?? [];
    // A few copies at a time (a print line may carry 50 files), order kept.
    for (let start = 0; start < sourceFiles.length; start += FILE_COPY_BATCH) {
      const batch = sourceFiles.slice(start, start + FILE_COPY_BATCH);
      const keys = await Promise.all(
        batch.map(async (f) =>
          f.fileKey.startsWith(SHOP_ORDER_FILE_PREFIX)
            ? reusable.has(f.fileKey)
              ? f.fileKey
              : null
            : await copyUploadToShopOrders(f.fileKey),
        ),
      );
      for (let j = 0; j < batch.length; j++) {
        const f = batch[j]!;
        const key = keys[j];
        if (!key) return { status: 400, body: { error: "file_not_found", index: i, fileKey: f.fileKey } };
        if (key !== f.fileKey) uploadOfCopy.set(key, f.fileKey);
        copied.push({ fileKey: key, fileName: f.fileName, ...(f.zone ? { zone: f.zone } : {}) });
      }
    }
    // Documents: the server's page count (the declared one is never trusted).
    const pagesChecked = await checkPrintPages(lines[i]!, copied, undefined, countBudget);
    if ("error" in pagesChecked) {
      return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: "print_invalid" } };
    }
    lines[i] = pagesChecked.line;
    if (pagesChecked.change) priceChanges.push({ index: i, ...pagesChecked.change });
    const { input, priced: q, pageSources } = pagesChecked.line;
    const zoneIds: string[] = input.kind === "dtf" ? input.zones.map((z) => z.id) : [];
    const uvZoneIds: string[] = input.kind === "uv" && input.source === "stickers" ? input.zones.map((z) => z.id) : [];
    const lineFiles: FileInput[] =
      input.kind === "print"
        ? shopPrintFiles(input as ShopPrintQuote, copied)
        : input.kind === "sheetShop" && psLinePath(input as PsQuoteLine) === "paper"
          ? psPaperFiles(input as PsQuoteLine, copied)
          : shopLineFiles(input.kind, copied, q.quantity, zoneIds, uvZoneIds);
    const shopInput = shopLineToAdminInput(input, q, lineFiles);
    if ("error" in shopInput) {
      return { status: 422, body: { error: "line_unavailable", index: i, reason: shopInput.error } };
    }
    let adminInput: AdminOrderLineInput = shopInput;
    if (input.kind === "largeFormat") {
      try {
        const lf = await resolveShopLfLine(input, lineFiles);
        // Same pipeline as the quote a moment ago; a catalog change in between is not charged silently.
        if (lf.totalMdl !== q.total) {
          return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: "price_changed" } };
        }
        preResolved.set(i, lf.resolved);
        adminInput = lf.resolved.input;
      } catch (e) {
        if (e instanceof ShopLfLineError) {
          return { status: 422, body: { error: "line_unavailable", index: i, reason: e.reason, code: e.code } };
        }
        throw e;
      }
    }
    if (input.kind === "businessCard" && input.pricing === "shopPack") {
      try {
        const bc = await resolveShopBusinessCardLine(input);
        const withPaper: AdminOrderLineInput = { ...adminInput, sheetPaperId: bc.sheetPaperId };
        preResolved.set(i, {
          input: withPaper,
          businessCardExtras: {
            sheetPaperId: bc.sheetPaperId,
            businessCardLineData: bc.businessCardLineData as unknown as Prisma.InputJsonValue,
            sheetsUsed: bc.sheetsUsed,
          },
        });
      } catch (e) {
        if (e instanceof AdminOrderResolveError) {
          return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: e.message } };
        }
        throw e;
      }
    }
    if (input.kind === "sheetShop" && psLinePath(input as PsQuoteLine) === "sheet") {
      try {
        const ps = await resolveShopPrintSheetLine(input as PsQuoteLine);
        const withPaper: AdminOrderLineInput = { ...adminInput, sheetPaperId: ps.sheetPaperId };
        preResolved.set(i, {
          input: withPaper,
          businessCardExtras: {
            sheetPaperId: ps.sheetPaperId,
            businessCardLineData: ps.businessCardLineData as unknown as Prisma.InputJsonValue,
            sheetsUsed: ps.sheetsUsed,
          },
        });
      } catch (e) {
        if (e instanceof AdminOrderResolveError) {
          return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: e.message } };
        }
        throw e;
      }
    }
    // Shop-mode editor: the studio layout JSON + the editor's file paper type.
    lineInputs.push(applyShopDesign(adminInput, source.design));
    const data: ShopLineData = {
      kind: input.kind,
      title: source.title,
      ...(source.optionsText ? { optionsText: source.optionsText } : {}),
      ...(source.note ? { note: source.note } : {}),
      quantity: q.quantity,
      unitPrice: q.unitPrice,
      total: q.total,
      quote: input,
      ...(source.design ? { editor: source.design.editor } : {}),
      ...(source.design?.studio
        ? {
            studio: {
              approvedAt: source.design.studio.approvedAt,
              checks: source.design.studio.checks,
              docId: source.design.studio.docId,
              ...(source.design.studio.preview ? { preview: source.design.studio.preview } : {}),
              ...(source.design.studio.templateId ? { templateId: source.design.studio.templateId } : {}),
              ...(source.design.studio.variantId ? { variantId: source.design.studio.variantId } : {}),
            },
          }
        : studioFiles[i]
          ? { studioFile: studioFiles[i] }
          : {}),
      ...(input.kind === "print"
        ? { printItems: shopPrintItemRecords(copied, shopPrintPrice(input as ShopPrintQuote)?.itemTotals ?? [], pageSources) }
        : {}),
    };
    shopLineData.push(data as unknown as Prisma.InputJsonValue);
  }

  if (priceChanges.length) {
    // The customer saw a price for the declared pages: show the new one and let them confirm (no order yet).
    const newSubtotal: number = round2(lines.reduce((s, l) => s + l.priced.total, 0));
    // The promo is re-priced on the new amounts (0 when it no longer applies; the next submit says why).
    const newPromo = promo ? await priceShopPromo(req, lines, deliveryPrice) : null;
    const newDiscount: number = newPromo?.ok ? newPromo.discount : 0;
    return {
      status: 409,
      body: {
        error: "price_changed",
        reason: "print_pages",
        lines: priceChanges,
        subtotal: newSubtotal,
        deliveryPrice,
        ...(promo ? { discount: newDiscount } : {}),
        total: round2(newSubtotal + deliveryPrice - newDiscount),
      },
    };
  }

  let resolved: ResolvedAdminOrderLine[];
  try {
    resolved = await resolveShopOrderLines(lineInputs, preResolved);
  } catch (e) {
    if (e instanceof AdminOrderResolveError) {
      return { status: 422, body: { error: "line_unavailable", index: null, reason: "invalid", code: e.message } };
    }
    throw e;
  }
  // Exact layout sizes (mugs, notebooks, pens, thermoses and other UV items, cards…): the file must be the
  // print's own size and readable (PDF, PNG, JPG), as on every other way in (`lineArtwork.ts`).
  // A file the card / flyer / garment editors made is drawn on the editor's zone: not measured again. Mugs,
  // notebooks, pens, thermoses and mouse pads are measured whatever made them (a design sent with a raw file must not
  // bypass the rule): their editors draw the print area itself — a UV pen's Studio barrel (`studioZoneCm`).
  for (let i = 0; i < resolved.length; i++) {
    const line = lines[i];
    const editorMade: boolean = !!(line?.source.design || studioFiles[i]);
    if (editorMade && !line?.studioEditor) continue;
    try {
      // Measured on the upload itself: the same submission sent twice at once writes the same copy meanwhile.
      const files = resolved[i]!.input.files.map((f) => ({ ...f, fileUrl: uploadOfCopy.get(f.fileUrl) ?? f.fileUrl }));
      const source = artworkSourceOfResolved(resolved[i]!);
      await assertLineArtwork(editorMade && line?.studioZoneCm ? withMainUvZone(source, line.studioZoneCm) : source, files, { strict: true });
    } catch (e) {
      if (e instanceof ArtworkSizeError) {
        return { status: 422, body: { error: "line_unavailable", index: i, reason: "invalid", code: ARTWORK_SIZE_CODE, artwork: e.problem } };
      }
      throw e;
    }
  }

  const isTest = provider.name === "test";
  const clientId = isTest ? null : await findClientIdByOrderPhone(req.customer.phone);
  const denorm = buildOrderDenormalizedScalars(computeOrderProductTypeForAdmin(resolved), resolved);
  const shopCustomerId = await resolveCheckoutCustomerId(req, opts.customerId);

  const order = await createOrderWithResolvedLines({
    order: {
      phone: req.customer.phone,
      clientName: req.customer.name,
      clientId: clientId ?? undefined,
      notes: buildShopStaffNotes(req, {
        test: isTest,
        payOnDelivery: provider.name === "on_delivery",
        lines: await staffNoteLines(lines),
        promo: promo ? promoStaffNoteRu(promo) : null,
      }),
      price: toOrderPriceDecimal(total) ?? undefined,
      ...denorm,
      status: "NEW",
      isWorkshop: false,
      publicToken,
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
      source: "shop",
      paymentStatus: "pending",
      paymentProvider: provider.name,
      customerName: req.customer.name,
      customerEmail: req.customer.email ?? null,
      deliveryMethod: req.delivery.method,
      deliveryCity: req.delivery.city ?? null,
      deliveryAddress: req.delivery.address ?? null,
      deliveryNote: req.delivery.note ?? null,
      deliveryPriceMdl: toOrderPriceDecimal(deliveryPrice),
      shopCustomerId,
      shopLocale: req.locale,
      // Consent proof: `acceptTerms` is required by the schema, so every shop order ticked the checkbox.
      consentAt: new Date(),
      consentVersion: SHOP_LEGAL_VERSION,
      ...(promo
        ? {
            promoCodeId: promo.promoId,
            promoCode: promo.code,
            promoDiscountMdl: toOrderPriceDecimal(promo.discount),
            promoData: promoSnapshot(promo),
          }
        : {}),
    },
    resolved,
    actorId: null,
    shopLineData,
    skipStock: isTest,
  });

  const summary = {
    orderId: order.id,
    orderNumber: order.orderNumber,
    publicToken: order.publicToken,
    total,
    deliveryPrice,
    subtotal,
    ...(promo ? { discount: promo.discount, promoCode: promo.code } : {}),
  };

  let started: StartPaymentResult;
  try {
    started = await provider.startPayment({
      orderId: order.id,
      orderNumber: order.orderNumber,
      publicToken: order.publicToken,
      amountMdl: total,
      customer: { name: req.customer.name, phone: req.customer.phone, email: req.customer.email },
      locale: req.locale,
      description: `ANVI #${order.orderNumber}`,
      // Paynet: the attempt number before the call, the full link + ref after it (before the redirect).
      // Only while unpaid (never over a settled payment): false → already paid.
      persist: async ({ paymentMeta, paymentRef }) => {
        const r = await prisma.order.updateMany({
          where: unpaidOrderWhere(order.id),
          data: { paymentMeta: paymentMeta as unknown as Prisma.InputJsonValue, ...(paymentRef ? { paymentRef } : {}) },
        });
        return r.count === 1;
      },
    }, env);
  } catch (e) {
    if (e instanceof PaymentNotConfiguredError) {
      return { status: 503, body: { error: "payment_not_configured", ...summary } };
    }
    if (e instanceof PaymentAlreadyPaidError) {
      // Settled meanwhile: no payment page, the order page shows it paid.
      return { status: 201, body: { ...summary, payment: { provider: provider.name, redirectUrl: `/shop/comanda/${encodeURIComponent(order.publicToken)}` } } };
    }
    if (provider.name !== "paynet") throw e;
    // Paynet down / refused: the order exists (pending), so the customer goes to its page and pays from there.
    console.error(`[shop-checkout] Paynet start failed for order ${order.orderNumber}:`, e);
    return {
      status: 201,
      body: {
        ...summary,
        payment: { provider: provider.name, redirectUrl: `/shop/comanda/${encodeURIComponent(order.publicToken)}?pay=error` },
      },
    };
  }
  if (started.paymentRef) {
    await prisma.order.updateMany({ where: unpaidOrderWhere(order.id), data: { paymentRef: started.paymentRef } });
  }

  return {
    status: 201,
    body: { ...summary, payment: { provider: started.provider, redirectUrl: started.redirectUrl } },
  };
}
