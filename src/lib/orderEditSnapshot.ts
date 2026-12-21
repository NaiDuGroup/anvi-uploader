/**
 * History view of a DB order line (name + quantity as the staff see it), for
 * the order edit diff (`orderEditDiff.ts`). Server side; kept apart so the
 * history drawer does not load the workshop board code.
 */
import { lineHistorySummary, type RawOrderLine } from "@/lib/workshopBoard/groupLines";
import { lfLineCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { isSublimationFilePaperType, SUBLIMATION_FILE_PAPER_TYPE } from "@/lib/sublimation/sublimationConstants";
import type { OrderLineHistorySnapshot } from "@/lib/orderEditDiff";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { sortPostcardPackFiles } from "@/lib/postcard/postcardPackFiles";
import { postcardPackSnapshot } from "@/lib/postcard/postcardPackHistory";
import { notebookLineTwoSided } from "@/lib/notebook/notebookSides";
import { printSideFromPaperType } from "@/lib/printSides";

/** A Prisma `OrderLine` with its files (the board reads only the JSON columns + files). */
interface DbLineLike {
  id: string;
  productType: string;
  files: { id: string; fileName: string; fileUrl: string; copies: number; color: string; paperType: string | null; pageCount: number | null }[];
}

export function orderLineHistorySnapshot(line: DbLineLike): OrderLineHistorySnapshot {
  // Sublimation: «front» / «back» on a file only says where it goes. The front of a pillow that got a back is
  // the same file, so the tag is left out of its key and the sides are compared on their own.
  const sublimation = line.productType === "sublimation_print" ? parseSublimationLineData((line as { sublimationLineData?: unknown }).sublimationLineData) : null;
  const canvasEdge =
    line.productType === "large_format_print"
      ? lfLineCanvasEdge(parseLargeFormatLineData((line as { largeFormatLineData?: unknown }).largeFormatLineData))
      : null;
  const cardData = line.productType === "postcard" ? parseBusinessCardLineData((line as { businessCardLineData?: unknown }).businessCardLineData) : null;
  const pack = cardData?.postcard?.pack;
  const summary = lineHistorySummary(line as unknown as RawOrderLine);
  const fileKey = (f: DbLineLike["files"][number]) => `${f.fileUrl}·${f.color}·${sublimation && isSublimationFilePaperType(f.paperType) ? SUBLIMATION_FILE_PAPER_TYPE : (f.paperType ?? "")}`;
  const filesKey = line.files.map(fileKey).sort().join("|");
  return {
    id: line.id,
    productType: line.productType,
    name: summary?.name ?? null,
    qty: summary?.qty ?? null,
    filesKey,
    // An added / removed pack names its first files: in its own order.
    files: (pack ? sortPostcardPackFiles(line.files, cardData) : line.files).map((f) => ({
      key: fileKey(f),
      name: f.fileName,
      copies: f.copies,
      // Same upload + colour = the same file, whatever its tag says (re-tag, move to another line).
      identity: `${f.fileUrl}·${f.color}`,
      side: printSideFromPaperType(f.paperType),
    })),
    optionsKey: summary?.optionsKey ?? null,
    ...(summary ? { params: summary.params, otherOptionsKey: summary.otherOptionsKey } : {}),
    ...(canvasEdge ? { canvasEdge } : {}),
    ...(pack ? { pack: postcardPackSnapshot(pack, line.files) } : {}),
    ...(sublimation ? { sides: sublimation.sides === 2 ? (2 as const) : (1 as const) } : {}),
    // Notebook: two-sided exactly when a back-cover file is on the line.
    ...(line.productType === "notebook" ? { sides: notebookLineTwoSided(line.files) ? (2 as const) : (1 as const) } : {}),
  };
}

