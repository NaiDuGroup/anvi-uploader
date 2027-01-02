import { sortPostcardPackFiles } from "@/lib/postcard/postcardPackFiles";

export type AdminOrderFileRow = {
  id: string;
  orderLineId?: string | null;
  fileName: string;
  fileUrl: string;
  copies: number;
  color: string;
  paperType: string | null;
  pageCount: number | null;
};

export type AdminOrderLineGroup = {
  id: string;
  productType: string;
  mugProductSnapshot?: unknown;
  notebookProductSnapshot?: unknown;
  penProductSnapshot?: unknown;
  mugLayoutData?: unknown;
  notebookLayoutData?: unknown;
  penLayoutData?: unknown;
  largeFormatLineData?: unknown;
  businessCardLineData?: unknown;
  /** Sheet lines: the workshop's «Лист» (null = the default). */
  workshopSheet?: string | null;
  dtfLineData?: unknown;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  /** Sublimation / UV stock item: storage key of its photo on the stock card (`fillStockLinePhotoKeys`). */
  stockItemPhotoKey?: string | null;
  /** Storefront line snapshot (`ShopPrintLineSummary` reads photo / document print options). */
  shopLineData?: unknown;
  /** «Набор» (`OrderLine.setData`). */
  setData?: unknown;
  /** «Другое изделие» (`OrderLine.customItemData`): name, comment, pieces. */
  customItemData?: unknown;
  /** «Товар со склада» (`OrderLine.stockItemData`): the goods, comment, pieces. */
  stockItemData?: unknown;
  /** `OrderLine.productionStatus`; absent on the synthetic legacy line. */
  productionStatus?: string;
  /** Where the line is made and how far its photos are (`photoLab/linePlace.ts`). */
  workPlace?: string | null;
  labStatus?: string | null;
  labError?: unknown;
  labShipmentId?: string | null;
  labShipment?: { readyAt: string | null } | null;
  /** «Нужен макет» details (only while `productionStatus` is NEEDS_LAYOUT). */
  layoutIssueReason?: string | null;
  layoutIssueNote?: string | null;
  layoutIssueAt?: string | null;
  /** Last fix of a flagged line (ISO): «✓ Макет исправлен». */
  layoutFixedAt?: string | null;
  /** Step 4: the owner replaced the file of the waiting line (ISO) + who ("dealer" | "client"). */
  ownerReplacedAt?: string | null;
  ownerReplacedRole?: string | null;
  files: AdminOrderFileRow[];
};

/** One screen row: either real `OrderLine`s or a single synthetic line for legacy orders. */
export function lineGroupsFromOrder(order: {
  productType: string;
  files: AdminOrderFileRow[];
  mugProductSnapshot?: unknown;
  notebookProductSnapshot?: unknown;
  penProductSnapshot?: unknown;
  mugLayoutData?: unknown;
  notebookLayoutData?: unknown;
  penLayoutData?: unknown;
  orderLines?: AdminOrderLineGroup[];
}): AdminOrderLineGroup[] {
  if (order.orderLines && order.orderLines.length > 0) {
    const filesByLine = new Map<string, AdminOrderFileRow[]>();
    for (const f of order.files) {
      if (!f.orderLineId) continue;
      const list = filesByLine.get(f.orderLineId);
      if (list) {
        list.push(f);
      } else {
        filesByLine.set(f.orderLineId, [f]);
      }
    }
    return order.orderLines.map((line) => ({
      ...line,
      files: sortPostcardPackFiles(filesByLine.get(line.id) ?? [], line.businessCardLineData),
    }));
  }
  return [
    {
      id: "legacy",
      productType: order.productType,
      mugProductSnapshot: order.mugProductSnapshot,
      notebookProductSnapshot: order.notebookProductSnapshot,
      penProductSnapshot: order.penProductSnapshot,
      mugLayoutData: order.productType === "mug" ? order.mugLayoutData : undefined,
      notebookLayoutData:
        order.productType === "notebook" ? order.notebookLayoutData : undefined,
      penLayoutData: order.productType === "pen" ? order.penLayoutData : undefined,
      files: order.files,
    },
  ];
}

export function formatOrderLineItemRef(
  orderNumber: number,
  lineIndex: number,
  totalLines: number,
): string {
  return `#${String(orderNumber).padStart(4, "0")}.${lineIndex}/${totalLines}`;
}
