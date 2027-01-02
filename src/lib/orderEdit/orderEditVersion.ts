import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";

/**
 * Content version of an order: a hash of what the order FORM edits. The form
 * gets it when it opens and sends it back with the save; when the order no
 * longer has it, somebody else edited the order meanwhile and the save would
 * silently undo that (`orderEditGuard.ts` answers 409 `order_changed`).
 *
 * What counts, by who writes the column:
 *
 * COUNTS (somebody's edit)
 * - order: client, notes, price; the dealer's urgency (who asked, the fee); phone
 *   and name only while no client is linked.
 * - line: its type, place and set (`setGroupId`, `setData`), the item of a mug /
 *   notebook / pen, their layouts, manual price, name and pieces of «Другое
 *   изделие», the buyer's view of a storefront line, and the line JSON (sizes,
 *   material, zones, run, sell prices, «Край холста»).
 * - file: id (a replaced file is a new row), key, copies, colour, format, sticker size.
 *
 * DOES NOT COUNT
 * - phone and name of a linked client: every write of the order, a status click
 *   included, copies them from the client's card, and so does the save.
 * - 🔥 (`isPrio`): the workshop switches it on the board, no save of the form
 *   undoes it, and «Выдан» takes it off by itself.
 * - statuses of the order and its lines, «Нужен макет», approval, workshop flags,
 *   payment, delivery / tracking, procurement, dates, messages, history.
 * - `workshopCut` / `workshopLayout` / `workshopSheet`: chosen on the board, the
 *   form neither shows nor writes them.
 * - `stockVariantId` of rolls and sheet papers: filled in by the stock write-off
 *   (`materialOrderStock.ts`); the material itself is in the line JSON. Other
 *   print lines name their item in the JSON too.
 * - costs, profit, consumption, roll layout and the confirmed sheet pool inside
 *   the line JSON ({@link IGNORED_LINE_KEYS}): rewritten by «Подтвердить печать».
 * - `File.pageCount` and the file facts: read from storage when somebody merely
 *   looks at the file. `File.fileName`: generated layouts are renamed by the
 *   server. `designId`: a changed design comes with a new file.
 *
 * Line JSON is taken whole minus the ignored keys, not field by field: a
 * setting added later and forgotten here must cause a needless question, not a
 * silent loss.
 */

/** Changes with the content of the hash: forms opened before a release are then saved as if they had none. */
const VERSION_PREFIX = "v1";

export const ORDER_EDIT_VERSION_SELECT = {
  phone: true,
  clientId: true,
  clientName: true,
  notes: true,
  price: true,
  urgencyByDealerAt: true,
  urgencyFee: true,
  orderLines: {
    select: {
      id: true,
      sortOrder: true,
      productType: true,
      stockVariantId: true,
      mugProductId: true,
      mugLayoutData: true,
      notebookProductId: true,
      notebookLayoutData: true,
      penProductId: true,
      penLayoutData: true,
      largeFormatLineData: true,
      businessCardLineData: true,
      dtfLineData: true,
      uvLineData: true,
      sublimationLineData: true,
      customItemData: true,
      stockItemData: true,
      shopLineData: true,
      manualUnitPriceMdl: true,
      setGroupId: true,
      setData: true,
      files: {
        select: {
          id: true,
          fileUrl: true,
          copies: true,
          color: true,
          paperType: true,
          stickerWidthMm: true,
          stickerHeightMm: true,
        },
      },
    },
  },
} satisfies Prisma.OrderSelect;

/** The order as the version reads it: a row of {@link ORDER_EDIT_VERSION_SELECT} or any fuller one. */
export type OrderEditVersionRow = Prisma.OrderGetPayload<{ select: typeof ORDER_EDIT_VERSION_SELECT }>;

/** Keys of the line JSON that are results, not settings (at any depth). */
const IGNORED_LINE_KEYS = new Set([
  "layout",
  "sheetLayout",
  "sheetPool",
  "billingRoll",
  "productionRoll",
  "consumption",
  "marginPercent",
  "usefulAreaSqm",
  "writtenOffAreaSqm",
  "materialEfficiencyPct",
]);
const IGNORED_LINE_KEY = /cost|profit|^inkMl/i;

/** The same JSON always gives the same text: keys sorted, empty values dropped. */
function canonical(value: unknown, skip: (key: string) => boolean): unknown {
  if (Array.isArray(value)) return value.map((v) => canonical(v, skip));
  if (value == null || typeof value !== "object") return value ?? null;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v == null || skip(key)) continue;
    out[key] = canonical(v, skip);
  }
  return out;
}

const lineJson = (v: unknown) => canonical(v, (key) => IGNORED_LINE_KEYS.has(key) || IGNORED_LINE_KEY.test(key));
const plainJson = (v: unknown) => canonical(v, () => false);
const money = (v: { toString(): string } | null): number | null => (v == null ? null : Number(v.toString()));
const text = (v: string | null): string | null => v?.trim() || null;

/** Types whose item is only in the columns, not in a line JSON. */
const ITEM_IN_COLUMNS = new Set(["mug", "notebook", "pen", "stock_item"]);

function contentHash(o: OrderEditVersionRow): string {
  const lines = [...o.orderLines].sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1));
  const seen = {
    order: [
      o.clientId,
      o.clientId ? null : [o.phone, text(o.clientName)],
      text(o.notes),
      money(o.price),
      o.urgencyByDealerAt != null,
      money(o.urgencyFee),
    ],
    lines: lines.map((l) => [
      l.id,
      l.productType,
      ITEM_IN_COLUMNS.has(l.productType)
        ? [l.stockVariantId, l.mugProductId, l.notebookProductId, l.penProductId]
        : null,
      [l.mugLayoutData, l.notebookLayoutData, l.penLayoutData].map(plainJson),
      [
        l.largeFormatLineData,
        l.businessCardLineData,
        l.dtfLineData,
        l.uvLineData,
        l.sublimationLineData,
        l.customItemData,
        l.shopLineData,
        l.setData,
        // Only where there is one: the versions of all other orders stay what they were.
        ...(l.stockItemData != null ? [l.stockItemData] : []),
      ].map(lineJson),
      l.manualUnitPriceMdl,
      l.setGroupId,
      [...l.files]
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((f) => [f.id, f.fileUrl, f.copies, f.color, f.paperType, f.stickerWidthMm, f.stickerHeightMm]),
    ]),
  };
  return createHash("sha256").update(JSON.stringify(seen)).digest("base64url");
}

/**
 * The version sent to the form. `lastEditLogId`: the newest history entry of an
 * edit at that moment. It is not compared, it only tells later whether the
 * history knows who made the change (some writes leave no entry).
 */
export function orderEditVersion(order: OrderEditVersionRow, lastEditLogId: string | null): string {
  return [VERSION_PREFIX, contentHash(order), lastEditLogId ?? ""].join(".");
}

export interface SentEditVersion {
  hash: string;
  lastEditLogId: string | null;
}

/** Null: not a version of this release (nothing to compare with). */
export function parseOrderEditVersion(sent: string | null | undefined): SentEditVersion | null {
  const [prefix, hash, logId] = (sent ?? "").split(".");
  if (prefix !== VERSION_PREFIX || !hash) return null;
  return { hash, lastEditLogId: logId || null };
}

/** The order still holds what the form was opened with. */
export function orderEditVersionMatches(order: OrderEditVersionRow, sent: SentEditVersion): boolean {
  return contentHash(order) === sent.hash;
}
