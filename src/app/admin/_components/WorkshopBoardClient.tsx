"use client";

import { notebookPieceFiles } from "@/lib/notebook/notebookSides";
import { GiftSetBadge } from "@/components/orders/GiftSetBadge";
import { MentionChip } from "./MentionChip";
import { LineThreadChip } from "./commentThreads/ThreadParts";
import { onLineThreadsChanged, onOpenLineThread, requestOpenLineThread } from "@/lib/comments/openThreadEvent";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  startTransition,
  useSyncExternalStore,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  RefreshCw,
  Flame,
  ScanLine,
  Download,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Loader2,
  Layers,
  Package,
  UserCheck,
  Send,
  Info,
  Scissors,
} from "lucide-react";
import { InternalCommentsIcon } from "@/components/discussions/channelIcons";
import { Button } from "@/components/ui/button";
import { BodyPortal } from "@/components/BodyPortal";
import { Input } from "@/components/ui/input";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { cn } from "@/lib/utils";
import { StatusDropdown } from "@/app/admin/_components/StatusDropdown";
import type {
  WorkshopBoardSection,
  WorkshopBoardGroup,
  WorkshopBoardLine,
  LfRollCandidate,
  BoardSectionKey,
} from "@/lib/workshopBoard/types";
import { subcategorySection } from "@/lib/workshopBoard/types";
import { freshMugTiles, mugSectionProblems } from "@/lib/workshopBoard/mugBatchFromSection";
import { isUvDtfFacts } from "@/lib/workshopBoard/groupLines";
import { summarizeSection } from "@/lib/workshopBoard/sectionSummary";
import {
  boardSelection,
  buildQueueTree,
  effectiveSelection,
  selectionToPersist,
  showAllAfterSearchInput,
  hiddenLineCount,
  selectQueueView,
  showOnBoardTarget,
  uvDtfTarget,
  type QueueItemKey,
  type QueueItemNode,
  type QueueKey,
  type QueueSectionNode,
  type QueueViewSection,
} from "@/lib/workshopBoard/boardQueue";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { BoardQueueChips, BoardQueueSidebar } from "./workshopBoard/BoardQueue";
import { PRODUCT_TYPE_UI, SUBCATEGORY_UI, boardSectionLabel } from "./workshopBoard/productTypeUi";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import { DtfFilmLayoutButton, UvDtfFilmLayoutButton, UvDtfFilmLayoutModal } from "./workshopBoard/DtfBoardParts";
import { BoardLineFacts } from "./workshopBoard/BoardLineFacts";
import { StickerSheetDownloadButtons } from "./workshopBoard/StickerSheetBoardParts";
import { PaperGangLayoutButton, PostcardCutControl, PostcardPurcellButtons } from "./workshopBoard/PaperGangBoardParts";
import { PostcardPackDownloadButton } from "./workshopBoard/PostcardPackBoardParts";
import { SheetLayoutControl } from "./workshopBoard/SheetLayoutBoardParts";
import { pillowBatchFromSection, sectionHasPillows } from "@/lib/pillow/pillowBatch";
import { puzzleBatchFromSection, sectionHasPuzzles } from "@/lib/puzzle/puzzleBatch";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import { FileThumbnailStrip, OpenFileContext, type LightboxFile } from "./workshopBoard/BoardFiles";
import { cardScrollTop, firstVisibleBoardCard, waitForElement } from "@/lib/workshopBoard/waitForElement";
import { BOARD_HIGHLIGHT_MS, BoardOrderPanelContext, useBoardOrderPanel, type BoardOrderHighlight } from "./workshopBoard/orderPanelContext";
import { orderLinesOnBoard } from "@/lib/workshopBoard/orderOverviewAccess";
import { prepareTiles } from "@/lib/largeFormat/layoutTiles";
import { evaluateLfRollOptions } from "@/lib/largeFormat/lfRollChoice";
import { lfSheetSizeCmLabel } from "@/lib/largeFormat/lfSheet";
import { GROUP_TILE_PACK_DEFAULT_GAP_CM } from "@/lib/largeFormat/groupTilePack";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import type { OrderStatus } from "@/lib/validations";
import { DealerOrderBadge, NoPriceOrderBadge } from "./DealerOrderBadge";
import { DealerEditedBadge } from "./DealerEditedBadge";
import { DealerUrgencyBadge } from "./DealerUrgencyBadge";
import { boardLineStatus, type SettableLineStatus } from "@/lib/orderStatusFromLines";
import { isLineHeldForLayout, isLineNeedsLayout, type LayoutIssueReason } from "@/lib/layoutIssue";
import { clearLineLayoutIssue, flagLineLayoutIssue } from "@/lib/layoutIssueClient";
import { canDownloadSheetLayout } from "@/lib/workshopBoard/productionPick";
import {
  boardLineKey,
  isLegacyBoardLine,
  LineStatusRequestError,
  patchOrderLineStatus,
} from "@/lib/workshopBoard/lineStatusClient";
import { describeApiError } from "@/lib/http/apiErrorMessage";
import { toast } from "sonner";
import { orderStatusWriteNotice, readOrderStatusWriteResponse } from "@/lib/orderStatusWriteClient";
import { StatusWriteNotice, useStatusWriteNotice } from "./StatusWriteNotice";
import {
  LineLayoutIssueInfo,
  LineStatusContext,
  LineStatusControls,
  lineDoneOnBoard,
  lineStatusEditable,
  shownLineStatus,
  useLineStatus,
} from "./workshopBoard/LineStatusControls";
import type { IssueReasonKey } from "../_lib/constants";

const CommentPanel = dynamic(() => import("./CommentPanel"), { ssr: false });
const OrderOverviewDrawer = dynamic(
  () => import("./workshopBoard/OrderOverviewDrawer").then((m) => m.OrderOverviewDrawer),
  { ssr: false },
);
const IssueReasonModal = dynamic(() => import("./IssueReasonModal"), { ssr: false });
const LayoutIssueModal = dynamic(() => import("./LayoutIssueModal"), { ssr: false });
const ClearLayoutIssueDialog = dynamic(() => import("./ClearLayoutIssueDialog"), { ssr: false });
const StaffReplaceLayoutFileDialog = dynamic(() => import("./StaffReplaceLayoutFileDialog"), { ssr: false });
const SheetLayoutPlannerModal = dynamic(
  () => import("./SheetLayoutPlannerModal").then((m) => m.SheetLayoutPlannerModal),
  { ssr: false },
);
const CutLayoutModal = dynamic(
  () => import("./workshopBoard/CutLayoutModal").then((m) => m.CutLayoutModal),
  { ssr: false },
);
const LayoutPlannerModal = dynamic(
  () => import("./LayoutPlannerModal").then((m) => m.LayoutPlannerModal),
  { ssr: false },
);
const SendNotebookSectionToWorkshopModal = dynamic(
  () => import("./SendNotebookSectionToWorkshopModal"),
  { ssr: false },
);
const SendPuzzleSectionToWorkshopModal = dynamic(
  () => import("./SendPuzzleSectionToWorkshopModal"),
  { ssr: false },
);
const SendPillowSectionToWorkshopModal = dynamic(
  () => import("./SendPillowSectionToWorkshopModal"),
  { ssr: false },
);
const SendMugSectionToWorkshopModal = dynamic(
  () => import("./SendMugSectionToWorkshopModal"),
  { ssr: false },
);
const DateRangeFilter = dynamic(() =>
  import("./DateRangeFilter").then((m) => m.DateRangeFilter),
);
const FileLightbox = dynamic(
  () => import("@/components/FileLightbox").then((m) => m.FileLightbox),
  { ssr: false },
);
// Notebook and pen batch composer tools have moved to their own page at
// `/admin/workshop-batches` (see WorkshopBatchesClient). Keeping the workshop
// board focused on orders — the batch tools now also persist a 6-month history
// which would clutter this dense layout.

// ─── Types ────────────────────────────────────────────────────────────────────

interface CurrentUser {
  id: string;
  name: string;
  role: string;
}

interface WorkshopBoardClientProps {
  currentUser: CurrentUser;
}

type SavingState = { orderId: string; kind: "status" | "prio" } | null;

// ─── Line card ────────────────────────────────────────────────────────────────

function BoardLineCard({
  line,
  isWorkshop,
  saving,
  onStatusChange,
  onTogglePrio,
  onComment,
}: {
  line: WorkshopBoardLine;
  isWorkshop: boolean;
  saving: SavingState;
  onStatusChange: (orderId: string, status: string) => Promise<void>;
  onTogglePrio: (orderId: string, currentPrio: boolean) => Promise<void>;
  onComment: (orderId: string) => void;
}) {
  const { t } = useLanguageStore();
  const { setLineStatus } = useLineStatus();
  const ref = formatOrderLineItemRef(line.orderNumber, line.lineIndex, line.totalLines);
  const isSaving = saving?.orderId === line.orderId;
  const isPrioSaving = isSaving && saving?.kind === "prio";
  const isStatusSaving = isSaving && saving?.kind === "status";
  const { openOrder, highlight } = useBoardOrderPanel();
  // «Показать на доске»: the exact line opened in «Весь заказ» pulses; other lines of the order get a light ring.
  const highlighted = highlight?.orderLineId === line.orderLineId;
  const sameOrderHighlighted = !highlighted && highlight?.orderId === line.orderId;
  // UV-DTF: what the film goes on («→ блокнот», «→ кружка», «→ наклейки», «→ <изделие>»).
  const filmTarget = uvDtfTarget(line);

  const lineSummary = <BoardLineFacts line={line} />;

  // A done line of an order still on the board: kept visible, marked ✓ and de-emphasised.
  const done = lineDoneOnBoard(line);
  // «Нужен макет»: the line is paused until a new file comes.
  const needsLayout = isLineNeedsLayout(line.lineStatus);

  return (
    <div
      data-testid={`board-line-${line.orderLineId}`}
      data-line-status={line.lineStatus}
      data-board-order={line.orderId}
      data-highlighted={highlighted ? "true" : undefined}
      className={cn(
        "rounded-lg border border-gray-200 bg-white p-3 shadow-sm transition-colors",
        highlighted && "animate-pulse ring-2 ring-amber-400 ring-offset-2",
        sameOrderHighlighted && "ring-1 ring-amber-300",
        line.isPrio && !done && !needsLayout && "border-l-4 border-l-red-400 bg-red-50/30",
        line.unreadCommentCount > 0 && !line.isPrio && !done && !needsLayout && "border-l-4 border-l-blue-400",
        needsLayout && "border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/40",
        done && "border-emerald-200 bg-emerald-50/40 opacity-70 hover:opacity-100",
      )}
    >
      {/* Header row */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openOrder(line.orderId, line.orderLineId)}
            title={t.orderPanel.openWholeOrder}
            aria-label={`${t.orderPanel.openWholeOrder} ${ref}`}
            data-testid={`board-line-ref-${line.orderLineId}`}
            // Big order number so the workshop finds the order at a glance (owner, 2026-12-20);
            // the «.line/total» tail stays smaller and lighter.
            className="cursor-pointer rounded text-base font-bold leading-none tabular-nums text-gray-900 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950"
          >
            {(() => {
              const dot = ref.indexOf(".");
              if (dot < 0) return ref;
              return (
                <>
                  {ref.slice(0, dot)}
                  <span className="text-xs font-semibold text-gray-500">{ref.slice(dot)}</span>
                </>
              );
            })()}
          </button>
          {filmTarget ? (
            <span
              data-testid={`board-line-film-target-${line.orderLineId}`}
              title={t.workshopBoard.uvDtfTargetTitle}
              className="inline-flex max-w-[14rem] items-center gap-1 rounded-md border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-cyan-800"
            >
              <span aria-hidden>→</span>
              <span className="truncate">
                {filmTarget.kind === "other"
                  ? (filmTarget.name ?? t.workshopBoard.uvDtfTarget.other)
                  : t.workshopBoard.uvDtfTarget[filmTarget.kind]}
              </span>
            </span>
          ) : null}
          {line.isDealerOrder ? <DealerOrderBadge name={line.clientName} t={t} /> : null}
          {line.noPrice ? <NoPriceOrderBadge t={t} /> : null}
          {line.isPrio && (
            <span className="inline-flex items-center gap-0.5 rounded-md border border-red-200 bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 leading-none">
              <Flame className="h-2.5 w-2.5" aria-hidden />
              Срочно
            </span>
          )}
          {line.giftSet ? (
            <GiftSetBadge
              label={line.giftSet.label}
              role={line.giftSet.role}
              note={line.giftSet.packNote ?? null}
              procurement={line.giftSet.procurement ? t.giftSet.boardProcurement : null}
            />
          ) : null}
          {line.dealerEditedAt ? <DealerEditedBadge at={line.dealerEditedAt} t={t} /> : null}
          {line.dealerUrgency ? (
            <DealerUrgencyBadge orderId={line.orderId} urgency={line.dealerUrgency} t={t} allowWaive={false} />
          ) : null}
          {line.hasUnseenMention ? <MentionChip t={t} /> : null}
          {line.lineThread ? (
            <LineThreadChip
              t={t}
              count={line.lineThread.count}
              resolved={line.lineThread.resolved}
              onOpen={() =>
                requestOpenLineThread({ orderId: line.orderId, orderNumber: line.orderNumber, lineId: line.orderLineId })
              }
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Whole-order status (moves every line): ISSUE, back to the studio, … */}
          <span className="inline-flex items-center gap-1" title={t.lineStatus.orderDropdownHint}>
            <span className="text-[11px] font-medium text-gray-400">
              {t.lineStatus.orderLabel}:
            </span>
            <StatusDropdown
              order={{ id: line.orderId, status: line.status, noPrice: line.noPrice === true }}
              t={t}
              isWorkshop={isWorkshop}
              onStatusChange={onStatusChange}
              statusTriggerTestScope="board"
              isSaving={isStatusSaving}
            />
          </span>
          <button
            type="button"
            title={line.isPrio ? "Снять приоритет" : "Поставить приоритет"}
            onClick={() => { void onTogglePrio(line.orderId, line.isPrio); }}
            disabled={isPrioSaving}
            className={cn(
              "inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors",
              line.isPrio
                ? "border-red-300 bg-red-50 text-red-600 hover:bg-red-100"
                : "border-gray-200 bg-white text-gray-400 hover:border-red-200 hover:bg-red-50 hover:text-red-500",
              isPrioSaving && "opacity-60 cursor-wait",
            )}
          >
            {isPrioSaving
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <Flame className="h-3.5 w-3.5" aria-hidden />
            }
          </button>
          <button
            type="button"
            title={t.inbox.internalCommentsTitle}
            aria-label={t.inbox.internalCommentsTitle}
            onClick={() => onComment(line.orderId)}
            className={cn(
              "relative inline-flex h-7 w-7 items-center justify-center rounded-lg border bg-white transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600",
              line.unreadCommentCount > 0 ? "border-blue-200 text-blue-600" : "border-gray-200 text-gray-400",
            )}
          >
            <InternalCommentsIcon className="h-3.5 w-3.5" aria-hidden />
            {/* Same as the orders list: red = unread (the old blue unread chip next to the number duplicated it), grey = all. */}
            {line.commentCount > 0 && (
              <span
                className={cn(
                  "absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-0.5 text-[9px] font-bold",
                  line.unreadCommentCount > 0 ? "bg-red-500 text-white" : "bg-gray-200 text-gray-600",
                )}
              >
                {(() => {
                  const n = line.unreadCommentCount > 0 ? line.unreadCommentCount : line.commentCount;
                  return n > 9 ? "9+" : n;
                })()}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* This line's own production status */}
      <div className="mb-2">
        <LineStatusControls line={line} />
        <LineLayoutIssueInfo line={line} />
      </div>

      {/* Client info */}
      <p className="mb-0.5 text-xs text-gray-500">
        <a href={`tel:${line.phone}`} className="font-medium text-gray-700 hover:underline">
          {line.phone}
        </a>
        {line.clientName && (
          <span className="ml-1 text-gray-400 [overflow-wrap:anywhere]">· {line.clientName}</span>
        )}
      </p>

      {/* Created by / Sent to workshop by */}
      <p className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
        <span className="inline-flex items-center gap-1">
          <UserCheck className="h-3 w-3 shrink-0" aria-hidden />
          <span>{line.createdByName ?? <span className="italic text-gray-300">клиент</span>}</span>
        </span>
        {(line.sentToWorkshopByName ?? line.createdByName) && (
          <span className="inline-flex items-center gap-1">
            <Send className="h-3 w-3 shrink-0" aria-hidden />
            <span>{line.sentToWorkshopByName ?? line.createdByName}</span>
          </span>
        )}
      </p>

      {/* Line summary */}
      <div className="mb-2">{lineSummary}</div>

      {/* Postcards: the workshop picks guillotine / Purcell here (never the order form). */}
      {line.facts.kind === "sheet_product" && line.facts.data.postcard && !line.facts.data.postcard.wholeSheet && (
        <PostcardCutControl line={line} />
      )}

      {/* Postcards cut on the Purcell: PRINT (marks) + CUT instead of the guillotine sheet. */}
      {line.facts.kind === "sheet_product" && line.facts.data.postcard?.purcell && (
        <div className="mb-2">
          <PostcardPurcellButtons
            line={line}
            held={!canDownloadSheetLayout(line)}
            onPrinted={async () => {
              if (lineStatusEditable(line) && shownLineStatus(line) === "WAITING") await setLineStatus(line, "PRINTING");
            }}
          />
        </div>
      )}

      {/* Guillotine sheets: «Раскладка: С припусками | Стык в стык» + «Край однотонный» hint. */}
      {line.facts.kind === "sheet_product" && line.facts.data.layoutMode && <SheetLayoutControl line={line} />}

      {/* Postcard «Пакет файлов»: all its sheets, in one or several files. */}
      {line.facts.kind === "sheet_product" && line.facts.data.postcard?.pack && (
        <div className="mb-2">
          <PostcardPackDownloadButton
            line={line}
            held={!canDownloadSheetLayout(line)}
            onPrinted={async () => {
              if (lineStatusEditable(line) && shownLineStatus(line) === "WAITING") await setLineStatus(line, "PRINTING");
            }}
          />
        </div>
      )}

      {/* Business cards and flyers: build the imposed sheet the workshop prints from. */}
      {line.facts.kind === "sheet_product" && !line.facts.data.sticker && !line.facts.data.postcard?.purcell && !line.facts.data.postcard?.pack && (
        <div className="mb-2">
          <BusinessCardLayoutButton line={line} onStatusChange={onStatusChange} />
        </div>
      )}

      {/* Sticker sheets: Ricoh PRINT (one page per sheet) + CameraCut CUT. */}
      {line.facts.kind === "sheet_product" && line.facts.data.sticker && (
        <div className="mb-2">
          <StickerSheetDownloadButtons
            line={line}
            cut={line.facts.data.sticker.cut}
            held={!canDownloadSheetLayout(line)}
            onPrinted={async () => {
              if (isLegacyBoardLine(line.orderLineId)) {
                if (line.status === "SENT_TO_WORKSHOP") await onStatusChange(line.orderId, "WORKSHOP_PRINTING");
              } else if (lineStatusEditable(line) && shownLineStatus(line) === "WAITING") {
                await setLineStatus(line, "PRINTING");
              }
            }}
          />
        </div>
      )}

      {/* Files */}
      {line.files.length > 0 && (
        <div className="mb-2">
          <FileThumbnailStrip files={line.files} showCopies={line.facts.kind === "lf"} thermos={line.facts.kind === "uv" && line.facts.data.thermos === true} />
        </div>
      )}

      {/* Notes */}
      {line.notes && (
        <p className="mt-1.5 rounded bg-gray-50 px-2 py-1 text-[11px] text-gray-500 line-clamp-2" title={line.notes}>
          {line.notes}
        </p>
      )}

      {/* Created at */}
      <p className="mt-1.5 text-[10px] text-gray-400">
        {new Date(line.createdAt).toLocaleDateString("ru", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </p>
    </div>
  );
}

interface BusinessCardLayoutFile {
  downloadUrl: string;
  fileName: string;
}

type BusinessCardLayoutError = "generic" | "notRaster" | "pdfUnreadable";

function triggerDownload(file: BusinessCardLayoutFile): void {
  const link = document.createElement("a");
  link.href = file.downloadUrl;
  link.download = file.fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Builds the sheet imposition (business cards, flyers, postcards) for one line
 * on demand and downloads it as ONE PDF for the Ricoh: page 1 the front, page 2
 * the back (two-sided lines), each page the exact sheet size, ready to print
 * in duplex. The sheets are generated server-side from the
 * grid frozen on the order line, so they always match what the order was
 * priced with. A successful download marks THIS line «Печатается» when it was
 * still waiting (the order's other lines keep their status; the order status
 * is re-derived). A legacy order without lines moves as a whole, as before.
 */
function BusinessCardLayoutButton({
  line,
  onStatusChange,
}: {
  line: WorkshopBoardLine;
  onStatusChange: (orderId: string, status: string) => Promise<void>;
}) {
  const { t } = useLanguageStore();
  const { setLineStatus } = useLineStatus();
  const { orderLineId, orderId, status } = line;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<BusinessCardLayoutError | null>(null);
  // «Нужен макет»: the old file must not be imposed.
  const held = !canDownloadSheetLayout(line);

  async function build(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/workshop-board/sheet-product-layout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderLineId }),
      });
      const body = (await res.json().catch(() => ({}))) as Partial<BusinessCardLayoutFile> & {
        error?: string;
      };
      if (!res.ok || !body.downloadUrl || !body.fileName) {
        setError(
          body.error === "business_card_artwork_not_raster"
            ? "notRaster"
            : body.error === "sheet_artwork_pdf_unreadable"
              ? "pdfUnreadable"
              : "generic",
        );
        return;
      }
      triggerDownload({ downloadUrl: body.downloadUrl, fileName: body.fileName });
      if (isLegacyBoardLine(orderLineId)) {
        if (status === "SENT_TO_WORKSHOP") await onStatusChange(orderId, "WORKSHOP_PRINTING");
      } else if (lineStatusEditable(line) && shownLineStatus(line) === "WAITING") {
        await setLineStatus(line, "PRINTING");
      }
    } catch {
      setError("generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        type="button"
        disabled={busy || held}
        title={held ? t.layoutIssue.sheetDownloadHeld : undefined}
        data-testid={`line-sheet-layout-download-${orderLineId}`}
        onClick={() => void build()}
        className={cn("h-7 px-2 text-xs", held && "disabled:pointer-events-auto disabled:cursor-not-allowed")}
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        ) : (
          <Download className="h-3.5 w-3.5" aria-hidden />
        )}
        {busy ? t.admin.bcLayoutBuilding : t.admin.bcLayoutDownloadBtn}
      </Button>
      {held ? (
        <p className="mt-1 text-[11px] text-amber-800" data-testid={`line-sheet-layout-held-${orderLineId}`}>
          {t.layoutIssue.sheetDownloadHeld}
        </p>
      ) : null}
      {error ? (
        <p className="mt-1 text-[11px] text-red-600">
          {error === "notRaster"
            ? t.admin.bcLayoutNotRaster
            : error === "pdfUnreadable"
              ? t.admin.bcLayoutPdfUnreadable
              : t.admin.bcLayoutFailed}
        </p>
      ) : null}
    </>
  );
}

// ─── Group card (material / SKU) ──────────────────────────────────────────────

function BoardGroupCard({
  group,
  sectionKey,
  isWorkshop,
  saving,
  lfRollCandidates,
  onStatusChange,
  onTogglePrio,
  onComment,
  onAssembleLayout,
}: {
  group: WorkshopBoardGroup;
  /** Board section the card sits in (its product type). */
  sectionKey: BoardSectionKey;
  isWorkshop: boolean;
  saving: SavingState;
  lfRollCandidates: LfRollCandidate[];
  onStatusChange: (orderId: string, status: string) => Promise<void>;
  onTogglePrio: (orderId: string, currentPrio: boolean) => Promise<void>;
  onComment: (orderId: string) => void;
  onAssembleLayout: (group: WorkshopBoardGroup) => void;
}) {
  const { t } = useLanguageStore();
  const [collapsed, setCollapsed] = useState(false);
  const { highlight } = useBoardOrderPanel();
  // «Показать на доске»: open the group when it holds a line of that order.
  useEffect(() => {
    if (highlight && group.lines.some((l) => l.orderId === highlight.orderId)) setCollapsed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a new highlight
  }, [highlight]);
  const { aggregate, meta } = group;
  const productType = sectionKey;
  const isLf = productType === "large_format_print";
  /** Sheet material (VATMAN A1): printed sheet by sheet, no roll layout. */
  const isLfSheet = isLf && meta.lfSheet === true;
  /** The card has «Резка по контуру» lines: cut frames preview + CUT files; their frames also go on the roll layout. */
  const isLfCut = isLf && meta.lfContourCut === true;
  const [cutLayoutOpen, setCutLayoutOpen] = useState(false);
  const borderColor = PRODUCT_TYPE_UI[sectionKey].groupBorderClass;
  /** UV-DTF card of the «UV» section: film metres (the film layout button sits on the UV-DTF block). */
  const isUvDtfGroup: boolean = group.lines.some((l) => isUvDtfFacts(l.facts));

  // Cheapest-roll hint: when the family has ≥2 catalog rolls, pack the whole
  // group on each and surface the winner with its savings vs the alternative.
  const rollHint = useMemo(() => {
    if (!isLf || isLfSheet || !meta.familyKey) return null;
    const candidates = lfRollCandidates.filter(
      (c) => c.familyKey === meta.familyKey,
    );
    if (candidates.length < 2) return null;
    const tiles = prepareTiles(group.lines, new Map(), true);
    if (tiles.length === 0) return null;
    const { evaluations, best } = evaluateLfRollOptions(
      tiles,
      candidates,
      GROUP_TILE_PACK_DEFAULT_GAP_CM,
    );
    if (!best) return null;
    const runnerUp = evaluations.find((e) => e.fits && e !== best);
    if (!runnerUp) return null;
    const savingsMdl = runnerUp.costMdl - best.costMdl;
    if (savingsMdl <= 0) return null;
    return { name: best.option.name, savingsMdl };
  }, [isLf, isLfSheet, meta.familyKey, lfRollCandidates, group.lines]);

  return (
    <div className={cn("rounded-xl border border-gray-200 border-l-4 bg-white shadow-sm", borderColor)}>
      {/* Group header: title + collapse arrow on one row; layout buttons below the title on phones. */}
      <div className="flex flex-wrap items-start gap-x-2 gap-y-2 border-b border-gray-100 px-3 py-3 sm:px-4">
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex items-start gap-2">
            {/* Color swatch for mugs/notebooks: stays beside the name */}
            {group.lines[0]?.facts.kind === "mug" && meta.bodyColorHex && (
              <span
                className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded-full border border-gray-300 shadow-sm"
                style={{ backgroundColor: meta.bodyColorHex }}
                title="Цвет кружки"
              />
            )}
            {group.lines[0]?.facts.kind === "notebook" && meta.coverColorHex && (
              <span
                className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded border border-gray-300 shadow-sm"
                style={{ backgroundColor: meta.coverColorHex }}
                title="Цвет обложки"
              />
            )}
            <h3 className="min-w-0 break-words text-sm font-semibold text-gray-900" title={group.label}>
              {group.label}
            </h3>
          </div>

          {/* Sheet size for sheet materials (VATMAN A1), roll width for rolls */}
          {isLfSheet
            ? (() => {
                const f = group.lines[0]?.facts;
                const sh = f?.kind === "lf" ? f.data.sheets : undefined;
                return sh ? (
                  <p className="mt-0.5 text-[11px] text-gray-400">
                    {t.admin.lfSheet.formSheet} {lfSheetSizeCmLabel(sh)} см
                  </p>
                ) : null;
              })()
            : null}
          {isLf && !isLfSheet && meta.rollWidthMeters && (
            <p className="mt-0.5 text-[11px] text-gray-400">
              {t.workshopBoard.rollWidth(meta.rollWidthMeters)}
            </p>
          )}

          {/* Cheaper-roll recommendation for LF families with several rolls */}
          {isLf && rollHint && (
            <p className="mt-0.5 text-[11px] font-medium text-emerald-700">
              {t.workshopBoard.groupCheaperRollHint(rollHint.name, rollHint.savingsMdl)}
            </p>
          )}

          {/* Aggregate badges */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-600 leading-none">
              <Layers className="h-3 w-3 shrink-0" aria-hidden />
              {t.workshopBoard.groupLinesCount(aggregate.lineCount)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-600 leading-none">
              <Package className="h-3 w-3 shrink-0" aria-hidden />
              {t.workshopBoard.groupOrdersCount(aggregate.orderCount)}
            </span>
            {isLfSheet && aggregate.totalSheetsLabel ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 leading-none">
                {aggregate.totalSheetsLabel}
              </span>
            ) : null}
            {(isLf || isUvDtfGroup) && !isLfSheet && aggregate.totalLinearMeters !== undefined && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 leading-none">
                {t.workshopBoard.groupTotalLm(aggregate.totalLinearMeters)}
              </span>
            )}
            {/* Ordered-material tally when a family group mixes roll widths */}
            {isLf &&
              meta.materialBreakdown &&
              meta.materialBreakdown.length > 1 &&
              meta.materialBreakdown.map((entry) => (
                <span
                  key={entry.name}
                  className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-600 leading-none"
                  title={entry.name}
                >
                  {entry.name} × {entry.lineCount}
                </span>
              ))}
            {!isLf && (
              <span className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-600 leading-none">
                {t.workshopBoard.groupTotalQty(aggregate.totalQty)}
              </span>
            )}
          </div>
        </div>

        <div className="order-3 flex w-full flex-wrap items-center gap-2 empty:hidden sm:order-2 sm:w-auto">
          {/* Layout button: sheet layout for sheet materials, roll layout for rolls */}
          {isLfSheet && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => onAssembleLayout(group)}
              data-testid="lf-sheet-layout-open"
              className="h-7 px-2 text-xs"
            >
              <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t.workshopBoard.sheetLayoutCta}
            </Button>
          )}
          {isLfCut && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => setCutLayoutOpen(true)}
              data-testid="lf-cut-layout-open"
              className="h-7 px-2 text-xs"
            >
              <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t.workshopBoard.cutLayout.cta}
            </Button>
          )}
          {cutLayoutOpen && <CutLayoutModal group={group} onClose={() => setCutLayoutOpen(false)} />}
          {isLf && !isLfSheet && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              onClick={() => onAssembleLayout(group)}
              className="h-7 px-2 text-xs"
            >
              <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t.workshopBoard.assembleLayoutCta}
            </Button>
          )}
          {sectionKey === "postcard" && <PaperGangLayoutButton group={group} />}
          {productType === "dtf_apparel" && <DtfFilmLayoutButton group={group} />}
        </div>
        {/* Collapse toggle: always on the title row */}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="order-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-400 hover:bg-gray-50 hover:text-gray-600 sm:order-3"
          title={collapsed ? t.workshopBoard.groupExpand : t.workshopBoard.groupCollapse}
          aria-label={collapsed ? t.workshopBoard.groupExpand : t.workshopBoard.groupCollapse}
          aria-expanded={!collapsed}
        >
          {collapsed
            ? <ChevronDown className="h-4 w-4" aria-hidden />
            : <ChevronUp className="h-4 w-4" aria-hidden />}
        </button>
      </div>

      {/* Lines */}
      {!collapsed && (
        <div className="@container">
        <div className="grid grid-cols-1 gap-3 p-2 sm:p-3 @xl:grid-cols-2 @5xl:grid-cols-3">
          {group.lines.map((line) => (
            <BoardLineCard
              key={line.uid}
              line={line}
              isWorkshop={isWorkshop}
              saving={saving}
              onStatusChange={onStatusChange}
              onTogglePrio={onTogglePrio}
              onComment={onComment}
            />
          ))}
        </div>
        </div>
      )}
    </div>
  );
}

// ─── Queue view: one section (whole or some of its items) ────────────────────

interface BoardHandlers {
  isWorkshop: boolean;
  saving: SavingState;
  lfRollCandidates: LfRollCandidate[];
  onStatusChange: (orderId: string, status: string) => Promise<void>;
  onTogglePrio: (orderId: string, currentPrio: boolean) => Promise<void>;
  onComment: (orderId: string) => void;
  onAssembleLayout: (group: WorkshopBoardGroup) => void;
  /** «Блокноты» of «UV» (the notebooks only): the notebook sheet auto-batcher. */
  onSendNotebookSection: (section: WorkshopBoardSection) => void;
  /** «Кружки» of «Сублимация» (the mugs only): the A4 mug sheet auto-batcher. */
  onSendMugSection: (section: WorkshopBoardSection) => void;
  /** Sublimation pillows on screen: the A3 sheet auto-batcher. */
  onSendPillowSection: (section: WorkshopBoardSection) => void;
  /** Sublimation puzzles / Christmas balls on screen: their sheet auto-batcher. */
  onSendPuzzleSection: (open: { section: WorkshopBoardSection; kind: ExactFlatSheetKind }) => void;
  /** «Раскладка UV-DTF» of a section's film item: the modal sits at the board root. */
  onOpenUvDtfFilm: (section: BoardSectionKey) => void;
}

/** One film for every UV-DTF line of the item: the layout modal picks from all of them. */
function uvDtfFilmGroup(item: QueueItemNode, label: string): WorkshopBoardGroup {
  return {
    key: "uvdtf::film",
    label,
    aggregate: item.totals,
    lines: item.groups.flatMap((g) => g.lines),
    meta: {},
  };
}

function queueItemLabel(item: QueueItemKey, t: TranslationDictionary): string {
  return item === "uv_dtf" ? t.workshopBoard.queueFilm : t.workshopBoard.subcategory[item];
}

/** Chip in a header: «3 строки», «12 шт.», «≈1.20 пог.м». */
function HeaderChip({
  children,
  tone = "gray",
  phoneHidden = false,
}: {
  children: React.ReactNode;
  tone?: "gray" | "sky";
  /** Left out on phones (the queue chips already show the line count): keeps the pinned header to one row. */
  phoneHidden?: boolean;
}) {
  return (
    <span
      className={cn(
        "items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-none",
        phoneHidden ? "hidden sm:inline-flex" : "inline-flex",
        tone === "sky" ? "border-sky-200 bg-sky-50 font-semibold text-sky-800" : "border-gray-200 bg-white text-gray-600",
      )}
    >
      {children}
    </span>
  );
}

function formatSectionVolume(section: WorkshopBoardSection, t: TranslationDictionary): string {
  const { volume } = summarizeSection(section);
  switch (volume.unit) {
    case "linear_meters":
      return t.workshopBoard.groupTotalLm(volume.value);
    case "sheets":
      return t.workshopBoard.volumeSheets(volume.value);
    case "pieces":
      return t.workshopBoard.groupTotalQty(volume.value);
  }
}

/**
 * Section-wide sheet tools of «Сублимация» (pillows, puzzles, Christmas balls).
 * `section` is the part on screen, so a button shows only with its lines.
 */
function SectionSheetActions({ section, handlers }: { section: WorkshopBoardSection; handlers: BoardHandlers }) {
  const { t, locale } = useLanguageStore();
  const pt = section.key;
  const pillows = useMemo(
    () => (pt === "sublimation_print" && sectionHasPillows(section) ? pillowBatchFromSection(section) : null),
    [pt, section],
  );
  const pillowsNothing: boolean = pillows != null && pillows.tiles.length === 0 && pillows.problems.length === 0;
  const puzzles = useMemo(
    () => (pt === "sublimation_print" && sectionHasPuzzles(section) ? puzzleBatchFromSection(section) : null),
    [pt, section],
  );
  const puzzlesNothing: boolean = puzzles != null && puzzles.tiles.length === 0 && puzzles.problems.length === 0;
  const puzzleText = exactSheetDict("puzzle", locale).sheets;
  const balls = useMemo(
    () =>
      pt === "sublimation_print" && sectionHasPuzzles(section, "xmas_ball") ? puzzleBatchFromSection(section, "xmas_ball") : null,
    [pt, section],
  );
  const ballsNothing: boolean = balls != null && balls.tiles.length === 0 && balls.problems.length === 0;
  const ballText = exactSheetDict("xmas_ball", locale).sheets;
  return (
    <>
      {pillows && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={() => handlers.onSendPillowSection(section)}
          disabled={pillowsNothing}
          title={pillowsNothing ? t.pillows.sheets.nothing : undefined}
          className="h-7 px-2 text-xs disabled:pointer-events-auto disabled:cursor-not-allowed"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {t.pillows.sheets.cta(pillows.tiles.length)}
        </Button>
      )}
      {puzzles && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          data-testid="puzzle-sheets-cta"
          onClick={() => handlers.onSendPuzzleSection({ section, kind: "puzzle" })}
          disabled={puzzlesNothing}
          title={puzzlesNothing ? puzzleText.nothing : undefined}
          className="h-7 px-2 text-xs disabled:pointer-events-auto disabled:cursor-not-allowed"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {puzzleText.cta(puzzles.tiles.length)}
        </Button>
      )}
      {balls && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          data-testid="xmas-ball-sheets-cta"
          onClick={() => handlers.onSendPuzzleSection({ section, kind: "xmas_ball" })}
          disabled={ballsNothing}
          title={ballsNothing ? ballText.nothing : undefined}
          className="h-7 px-2 text-xs disabled:pointer-events-auto disabled:cursor-not-allowed"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {ballText.cta(balls.tiles.length)}
        </Button>
      )}
    </>
  );
}

/** Waiting covers / mugs of the groups: lines still waiting, not held for a layout; pieces by file copies. */
function freshTileCountOf(groups: readonly WorkshopBoardGroup[]): number {
  let n = 0;
  for (const g of groups) {
    for (const l of g.lines) {
      if (boardLineStatus(l.status, l.lineStatus) !== "SENT_TO_WORKSHOP") continue;
      if (isLineHeldForLayout(l)) continue; // «Нужен макет»: not batched
      // Pieces: a two-sided notebook's back cover file is the same notebooks.
      for (const f of notebookPieceFiles(l.files)) {
        n += Math.max(1, Math.floor(f.copies || 1));
      }
    }
  }
  return n;
}

/**
 * Tools of one queue item: «Раскладка UV-DTF» for the film (every UV-DTF line
 * of the section on one film), «Собрать» of the notebook / mug sheets.
 */
function QueueItemActions({
  node,
  item,
  handlers,
}: {
  node: QueueSectionNode;
  item: QueueItemNode;
  handlers: BoardHandlers;
}) {
  const { t } = useLanguageStore();
  const section = node.section;
  // Direct-UV notebooks go on the notebook sheet batcher (UV-DTF ones go on the film);
  // sublimation mugs on the A4 mug sheets. The batchers take only that kind, as a section of its own.
  const notebookBatch: boolean = item.item === "notebook" && section.key === "uv_print";
  const mugBatch: boolean = item.item === "mug" && section.key === "sublimation_print";
  const fresh: number = useMemo(
    () =>
      notebookBatch
        ? freshTileCountOf(item.groups.filter((g) => g.lines[0]?.facts.kind === "notebook"))
        : mugBatch
          ? // What «Собрать» prints: mug lines and sublimation lines on a stock mug.
            freshMugTiles({ ...section, groups: item.groups }).length
          : 0,
    [notebookBatch, mugBatch, item.groups, section],
  );
  /** Stock mug lines that will not go on the sheets: the dialog names them, so it opens for them too. */
  const mugProblems: number = useMemo(
    () => (mugBatch ? mugSectionProblems({ ...section, groups: item.groups }).length : 0),
    [mugBatch, item.groups, section],
  );
  const filmGroup: WorkshopBoardGroup | null = useMemo(
    () => (item.item === "uv_dtf" ? uvDtfFilmGroup(item, t.workshopBoard.queueFilm) : null),
    [item, t.workshopBoard.queueFilm],
  );
  return (
    <>
      {filmGroup && <UvDtfFilmLayoutButton group={filmGroup} onOpen={() => handlers.onOpenUvDtfFilm(section.key)} />}
      {notebookBatch && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={() => {
            const own = subcategorySection(section, "notebook", "notebook", "notebook");
            if (own) handlers.onSendNotebookSection(own);
          }}
          disabled={fresh < 2}
          title={fresh < 2 ? t.workshopBoard.sendNotebookSectionNeedMore : undefined}
          className="h-7 px-2 text-xs disabled:pointer-events-auto disabled:cursor-not-allowed"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {t.workshopBoard.sendNotebookSectionCta(fresh)}
        </Button>
      )}
      {mugBatch && (
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={() => {
            const own = subcategorySection(section, "mug", "mug", "mug");
            if (own) handlers.onSendMugSection(own);
          }}
          disabled={fresh < 1 && mugProblems === 0}
          title={fresh < 1 ? t.workshopBoard.sendMugSectionNeedMore : undefined}
          className="h-7 px-2 text-xs disabled:pointer-events-auto disabled:cursor-not-allowed"
        >
          <Send className="h-3.5 w-3.5" aria-hidden />
          {t.workshopBoard.sendMugSectionCta(fresh)}
        </Button>
      )}
    </>
  );
}

/** Line / piece / film chips of an item. */
function QueueItemChips({ item }: { item: QueueItemNode }) {
  const { t } = useLanguageStore();
  return (
    <>
      <HeaderChip phoneHidden>
        <Layers className="h-3 w-3 shrink-0" aria-hidden />
        {t.workshopBoard.groupLinesCount(item.totals.lineCount)}
      </HeaderChip>
      <HeaderChip phoneHidden>{t.workshopBoard.groupTotalQty(item.totals.totalQty)}</HeaderChip>
      {item.item === "uv_dtf" && item.totals.totalLinearMeters !== undefined && (
        <HeaderChip tone="sky">{t.workshopBoard.groupTotalLm(item.totals.totalLinearMeters)}</HeaderChip>
      )}
    </>
  );
}

/**
 * What the right side draws for one section: one header (section, or «Section
 * · Item» when one item is picked), then — for a section with several items
 * shown — a light sticky sub-header per item, then the item groups and cards.
 * No frames inside frames (owner, 2026-12-17).
 */
function QueueSectionView({ view, handlers }: { view: QueueViewSection; handlers: BoardHandlers }) {
  const { t } = useLanguageStore();
  const { node, items, section } = view;
  const pt = node.section.key;
  const ui = PRODUCT_TYPE_UI[pt];
  const SectionIcon = ui.icon;
  const single: QueueItemNode | null = items.length === 1 ? items[0]! : null;
  const renderGroup = (group: WorkshopBoardGroup) => (
    <BoardGroupCard
      key={group.key}
      group={group}
      sectionKey={pt}
      isWorkshop={handlers.isWorkshop}
      saving={handlers.saving}
      lfRollCandidates={handlers.lfRollCandidates}
      onStatusChange={handlers.onStatusChange}
      onTogglePrio={handlers.onTogglePrio}
      onComment={handlers.onComment}
      onAssembleLayout={handlers.onAssembleLayout}
    />
  );

  return (
    <section className="mb-8" data-board-section={pt} data-board-item={single?.item}>
      <div
        data-board-section-header
        className={cn(
          "mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-gray-200 pb-2 sm:gap-y-2 sm:pb-2.5",
          // No item sub-headers below: this header stays pinned while its cards scroll (under the phone chips / the admin header).
          items.length <= 1 &&
            "sticky top-[var(--board-chips-h,0px)] z-10 -mx-1 bg-gray-50 px-1 pt-1.5 lg:top-[var(--admin-header-h,4rem)]",
        )}
      >
        <div className="flex min-w-0 flex-1 basis-32 items-center gap-2 sm:basis-40">
          <span className={cn("inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg sm:h-8 sm:w-8", ui.accentTextClass)}>
            <SectionIcon className="h-4 w-4" aria-hidden />
          </span>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="break-words text-sm font-bold text-gray-900 sm:text-base">
              {boardSectionLabel(ui, t)}
              {single ? <span className="font-semibold text-gray-500"> · {queueItemLabel(single.item, t)}</span> : null}
            </h2>
            {single ? (
              <QueueItemChips item={single} />
            ) : (
              <>
                <HeaderChip phoneHidden>
                  <Layers className="h-3 w-3 shrink-0" aria-hidden />
                  {t.workshopBoard.groupLinesCount(section.totals.lineCount)}
                </HeaderChip>
                <HeaderChip tone={pt === "large_format_print" ? "sky" : "gray"}>{formatSectionVolume(section, t)}</HeaderChip>
              </>
            )}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 empty:hidden">
          <SectionSheetActions section={section} handlers={handlers} />
          {single && <QueueItemActions node={node} item={single} handlers={handlers} />}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="space-y-4">{section.groups.map(renderGroup)}</div>
      ) : (
        // One tree for one item or several: a refresh that adds / removes an item only shows or
        // hides the item sub-headers — the group cards keep their place (and their collapsed state).
        <div className={single ? "space-y-4" : "space-y-6"}>
          {items.map((item) => {
            const sub = item.item === "uv_dtf" ? null : SUBCATEGORY_UI[item.item];
            const ItemIcon = sub ? sub.icon : UvDtfIcon;
            return (
              <div key={item.key} data-board-item={single ? undefined : item.item}>
                {!single && (
                  <div
                    data-board-item-header
                    className="sticky top-[var(--board-chips-h,0px)] z-10 -mx-1 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-gray-50 px-1 py-1.5 lg:top-[var(--admin-header-h,4rem)]"
                  >
                    <div className="flex min-w-0 flex-1 basis-32 flex-wrap items-center gap-x-2 gap-y-1 sm:basis-48">
                      <span
                        className={cn(
                          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                          sub ? sub.iconClass : "bg-cyan-100 text-cyan-700",
                        )}
                      >
                        <ItemIcon className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-sm font-semibold text-gray-800">{queueItemLabel(item.item, t)}</h3>
                      <QueueItemChips item={item} />
                    </div>
                    <div className="ml-auto flex flex-wrap items-center gap-2 empty:hidden">
                      <QueueItemActions node={node} item={item} handlers={handlers} />
                    </div>
                  </div>
                )}
                <div className="space-y-4">{item.groups.map(renderGroup)}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const UvDtfIcon = PRODUCT_TYPE_ICONS.uv_dtf;

// ─── Search bar ───────────────────────────────────────────────────────────────

const LINE_STATUS_TIP_KEY = "workshop-board-line-status-tip";

function readLineStatusTipDismissed(): boolean {
  try {
    return localStorage.getItem(LINE_STATUS_TIP_KEY) === "dismissed";
  } catch {
    return false;
  }
}

function noopSubscribe(): () => void {
  return () => {};
}

/**
 * One-time tip about per-line statuses. Read after hydration (server render =
 * hidden) so the first client render matches the server markup.
 */
function LineStatusTip() {
  const { t } = useLanguageStore();
  const storedDismissed = useSyncExternalStore(noopSubscribe, readLineStatusTipDismissed, () => true);
  const [dismissedNow, setDismissedNow] = useState(false);
  if (storedDismissed || dismissedNow) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(LINE_STATUS_TIP_KEY, "dismissed");
    } catch {
      // Storage blocked: hide for this visit only.
    }
    setDismissedNow(true);
  };

  return (
    <div
      data-testid="line-status-tip"
      className="mb-4 flex flex-col gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-900 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" aria-hidden />
        <span>
          <span className="font-semibold">{t.lineStatus.boardTipTitle}</span> {t.lineStatus.boardTipText}
        </span>
      </p>
      <Button
        variant="outline"
        size="sm"
        type="button"
        data-testid="line-status-tip-dismiss"
        onClick={dismiss}
        className="h-7 shrink-0 self-end px-2 text-xs sm:self-auto"
      >
        {t.lineStatus.boardTipDismiss}
      </Button>
    </div>
  );
}

function BoardSearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const { t } = useLanguageStore();
  return (
    <div className="relative flex-1 min-w-[200px]">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t.admin.searchPlaceholder}
        className="pl-9 pr-8 h-9 text-sm"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded text-gray-400 hover:text-gray-600"
          aria-label={t.admin.clearSearch}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Height pinned at the top of the board: the admin header when it is sticky
 * (desktop; on phones / tablets it scrolls away on the board) + the queue chips.
 */
function boardStickyCoveredTop(): number {
  const header = document.querySelector<HTMLElement>("[data-admin-header]");
  const headerH = header && getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().height : 0;
  const chips = document.querySelector<HTMLElement>('[data-testid="board-queue-chips"]')?.getBoundingClientRect().height ?? 0;
  return headerH + chips;
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function WorkshopBoardClient({ currentUser }: WorkshopBoardClientProps) {
  const { t, locale } = useLanguageStore();
  const data = useWorkshopBoardStore((s) => s.data);
  const loading = useWorkshopBoardStore((s) => s.loading);
  const filters = useWorkshopBoardStore((s) => s.filters);
  const fetchBoard = useWorkshopBoardStore((s) => s.fetch);
  const setSearch = useWorkshopBoardStore((s) => s.setSearch);
  const setDateFilter = useWorkshopBoardStore((s) => s.setDateFilter);
  const setIncludeDelivered = useWorkshopBoardStore((s) => s.setIncludeDelivered);

  const isWorkshop = currentUser.role === "workshop";

  const [searchInput, setSearchInput] = useState(filters.search);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [saving, setSaving] = useState<SavingState>(null);
  const [savingLineKey, setSavingLineKey] = useState<string | null>(null);
  const [commentOrder, setCommentOrder] = useState<{ id: string; orderNumber: number; lineId?: string | null } | null>(null);
  // «Ветка · 3» chips (board cards, «Весь заказ» drawer) open the panel on that line's thread.
  useEffect(
    () => onOpenLineThread((d) => setCommentOrder({ id: d.orderId, orderNumber: d.orderNumber, lineId: d.lineId })),
    [],
  );
  // The comment panel changed a line thread: board card chips follow at once.
  useEffect(
    () =>
      onLineThreadsChanged(({ orderId, lineThreads }) => {
        useWorkshopBoardStore.setState((s) =>
          s.data
            ? {
                data: {
                  ...s.data,
                  sections: s.data.sections.map((sec) => {
                    const withThreads = (g: WorkshopBoardGroup): WorkshopBoardGroup => ({
                      ...g,
                      lines: g.lines.map((l) =>
                        l.orderId === orderId ? { ...l, lineThread: lineThreads[l.orderLineId] ?? null } : l,
                      ),
                    });
                    // Subcategories hold the groups the board draws: update them too.
                    return {
                      ...sec,
                      groups: sec.groups.map(withThreads),
                      ...(sec.subcategories
                        ? { subcategories: sec.subcategories.map((c) => ({ ...c, groups: c.groups.map(withThreads) })) }
                        : {}),
                    };
                  }),
                },
              }
            : s,
        );
      }),
    [],
  );
  // «Весь заказ» panel (opened from a card's line code) and «Показать на доске».
  const [panelOrder, setPanelOrder] = useState<{ orderId: string; orderLineId: string } | null>(null);
  const [highlight, setHighlight] = useState<BoardOrderHighlight | null>(null);
  const [issueOrderId, setIssueOrderId] = useState<string | null>(null);
  const [layoutGroup, setLayoutGroup] = useState<WorkshopBoardGroup | null>(null);
  const [lightboxFile, setLightboxFile] = useState<LightboxFile | null>(null);
  // Notebook section → "assemble & send to printer" modal. We stash the
  // *whole section* so the modal can snapshot it (status + order ids +
  // files) independently of ongoing board refreshes.
  const [sendModalSection, setSendModalSection] =
    useState<WorkshopBoardSection | null>(null);

  // Same idea for the mug section → A4 sheet auto-batcher.
  const [sendPillowModalSection, setSendPillowModalSection] =
    useState<WorkshopBoardSection | null>(null);
  const [sendPuzzleModalSection, setSendPuzzleModalSection] =
    useState<{ section: WorkshopBoardSection; kind: ExactFlatSheetKind } | null>(null);
  const [sendMugModalSection, setSendMugModalSection] =
    useState<WorkshopBoardSection | null>(null);
  // «Раскладка UV-DTF»: the section whose film is laid out. Kept here, not in the button, so a
  // board refresh that moves the button (one item ↔ several) keeps the modal and its ticks.
  const [uvDtfFilmSection, setUvDtfFilmSection] = useState<BoardSectionKey | null>(null);

  // Initial fetch
  useEffect(() => {
    fetchBoard().catch(() => {});
  }, [fetchBoard]);

  // Polling every 10s — only while the tab is visible and someone touched the
  // page in the last 20 min (a wall monitor nobody touches lets the DB sleep).
  // Any mouse move / key / touch resumes and refreshes at once.
  const pollBoard = useCallback(() => {
    startTransition(() => {
      fetchBoard(true).catch(() => {});
    });
  }, [fetchBoard]);
  const { paused: pollingPaused } = useIdlePolling(pollBoard, 10_000);

  // Debounced search
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearch(searchInput);
    }, 300);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [searchInput, setSearch]);
  /** «Очистить поиск» under «Ничего не найдено»: the box and the board at once. */
  const clearBoardSearch = useCallback(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    setSearchInput("");
    setSearchShowAll(false);
    setSearch("");
  }, [setSearch]);

  // ── Mutation handlers ──────────────────────────────────────────────────────

  const { notice: statusNotice, show: showStatusNotice, hide: hideStatusNotice } = useStatusWriteNotice();

  const handleStatusChange = useCallback(
    async (orderId: string, newStatus: string) => {
      if (newStatus === "ISSUE") {
        setIssueOrderId(orderId);
        return;
      }
      setSaving({ orderId, kind: "status" });
      try {
        const res = await fetch(`/api/orders/${orderId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus as OrderStatus }),
        });
        const outcome = await readOrderStatusWriteResponse(res);
        // «Нужен макет» lines kept (or the write refused): say so.
        showStatusNotice(orderStatusWriteNotice(t, outcome));
        // A refused write («Сначала назначьте цену заказа»…) is shown by the API error toasts.
        if (outcome.kind === "ok") await fetchBoard(true);
      } catch (error) {
        console.error("status change failed:", error);
      } finally {
        setSaving(null);
      }
    },
    [fetchBoard, showStatusNotice, t],
  );

  // One line's own status; the server re-derives the order status.
  const handleLineStatusChange = useCallback(
    async (line: WorkshopBoardLine, status: SettableLineStatus) => {
      setSavingLineKey(boardLineKey(line.orderId, line.orderLineId));
      try {
        await patchOrderLineStatus(line.orderId, [line.orderLineId], status);
      } catch (error) {
        // A refusal (4xx: «Сначала назначьте цену заказа», «ждёт макет»…) is expected: toast only.
        if (!(error instanceof LineStatusRequestError && error.status >= 400 && error.status < 500)) {
          console.error("line status change failed:", error);
        }
        // The server's reason («Сначала назначьте цену заказа», «ждёт макет»…) as the API error toasts word it.
        const msg =
          error instanceof LineStatusRequestError
            ? describeApiError({ locale, status: error.status, serverMessage: error.serverMessage })
            : null;
        toast.error(msg ? msg.title : t.lineStatus.saveFailed, msg?.description ? { description: msg.description } : undefined);
      } finally {
        await fetchBoard(true).catch(() => {});
        setSavingLineKey(null);
      }
    },
    [fetchBoard, t, locale],
  );
  // «Нужен макет»: the modal's line, POST on confirm, DELETE on «Снять отметку».
  const [layoutIssueLine, setLayoutIssueLine] = useState<WorkshopBoardLine | null>(null);
  const [layoutIssueSaving, setLayoutIssueSaving] = useState(false);
  const [layoutIssueError, setLayoutIssueError] = useState<string | null>(null);
  const openLayoutIssue = useCallback((line: WorkshopBoardLine) => {
    setLayoutIssueError(null);
    setLayoutIssueLine(line);
  }, []);
  const handleConfirmLayoutIssue = useCallback(
    async (reason: LayoutIssueReason, note: string | null) => {
      const line = layoutIssueLine;
      if (!line) return;
      setLayoutIssueSaving(true);
      setLayoutIssueError(null);
      setSavingLineKey(boardLineKey(line.orderId, line.orderLineId));
      try {
        await flagLineLayoutIssue(line.orderId, line.orderLineId, reason, note);
        setLayoutIssueLine(null);
      } catch (error) {
        console.error("layout issue flag failed:", error);
        setLayoutIssueError(t.layoutIssue.flagFailed);
      } finally {
        await fetchBoard(true).catch(() => {});
        setLayoutIssueSaving(false);
        setSavingLineKey(null);
      }
    },
    [layoutIssueLine, fetchBoard, t],
  );
  // «Снять отметку»: in-page confirm dialog → DELETE.
  const [clearLayoutLine, setClearLayoutLine] = useState<WorkshopBoardLine | null>(null);
  const [clearLayoutError, setClearLayoutError] = useState<string | null>(null);
  const openClearLayout = useCallback(async (line: WorkshopBoardLine) => {
    setClearLayoutError(null);
    setClearLayoutLine(line);
  }, []);
  const handleConfirmClearLayout = useCallback(async () => {
    const line = clearLayoutLine;
    if (!line) return;
    setClearLayoutError(null);
    setSavingLineKey(boardLineKey(line.orderId, line.orderLineId));
    try {
      await clearLineLayoutIssue(line.orderId, line.orderLineId);
      setClearLayoutLine(null);
    } catch (error) {
      console.error("layout issue clear failed:", error);
      setClearLayoutError(t.layoutIssue.clearFailed);
    } finally {
      await fetchBoard(true).catch(() => {});
      setSavingLineKey(null);
    }
  }, [clearLayoutLine, fetchBoard, t]);
  // «Заменить файл»: the staff replace dialog for this line only.
  const [replaceLayoutLine, setReplaceLayoutLine] = useState<WorkshopBoardLine | null>(null);

  const lineStatusContext = useMemo(
    () => ({
      savingKey: savingLineKey,
      setLineStatus: handleLineStatusChange,
      flagLayout: openLayoutIssue,
      clearLayout: openClearLayout,
      replaceLayoutFile: setReplaceLayoutLine,
    }),
    [savingLineKey, handleLineStatusChange, openLayoutIssue, openClearLayout],
  );

  const handleConfirmIssue = useCallback(
    async (reason: string, code: IssueReasonKey) => {
      if (!issueOrderId) return;
      setSaving({ orderId: issueOrderId, kind: "status" });
      try {
        const res = await fetch(`/api/orders/${issueOrderId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "ISSUE", issueReason: reason, issueReasonCode: code }),
        });
        if (!res.ok) throw new Error("Failed to set issue");
        setIssueOrderId(null);
        await fetchBoard(true);
      } finally {
        setSaving(null);
      }
    },
    [issueOrderId, fetchBoard],
  );

  const handleTogglePrio = useCallback(
    async (orderId: string, currentPrio: boolean) => {
      setSaving({ orderId, kind: "prio" });
      try {
        const res = await fetch(`/api/orders/${orderId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isPrio: !currentPrio }),
        });
        if (!res.ok) throw new Error("Failed to toggle prio");
        await fetchBoard(true);
      } finally {
        setSaving(null);
      }
    },
    [fetchBoard],
  );

  // ── Queue: sections and their items (left column / phone chips) ─────────

  const savedQueue = useWorkshopBoardStore((s) => s.queueSelection);
  const setQueueSelection = useWorkshopBoardStore((s) => s.setQueueSelection);

  const sections = useMemo(() => data?.sections ?? [], [data]);
  const lfRollCandidates = useMemo(() => data?.lfRollCandidates ?? [], [data]);
  const queueTree = useMemo(() => buildQueueTree(sections), [sections]);
  // «Показать все» under a search: every queue while the search is on; the saved pick comes back after it.
  const [searchShowAll, setSearchShowAll] = useState(false);
  // Rows picked earlier but gone from the board (emptied, or not found by the search) no longer filter.
  const selection: QueueKey[] = useMemo(
    () => boardSelection(queueTree, savedQueue, { searching: filters.search.trim() !== "", showAll: searchShowAll }),
    [queueTree, savedQueue, filters.search, searchShowAll],
  );
  const showingAllForSearch: boolean = searchShowAll && filters.search.trim() !== "" && effectiveSelection(queueTree, savedQueue).length > 0;
  const queueView: QueueViewSection[] = useMemo(() => selectQueueView(queueTree, selection), [queueTree, selection]);
  // An item emptied (e.g. the last pen handed over): the board shows «Все» — write that back, so a
  // new pen does not narrow the board to «Ручки» again without a click. Never during a search.
  useEffect(() => {
    const next = selectionToPersist(queueTree, savedQueue, {
      searching: filters.search.trim() !== "",
      loaded: data !== null && !loading,
    });
    if (next) setQueueSelection(next);
  }, [queueTree, savedQueue, filters.search, data, loading, setQueueSelection]);
  // «Раскладка UV-DTF»: the film of the current board (follows refreshes; closes when the film item is gone).
  const uvDtfFilm: WorkshopBoardGroup | null = useMemo(() => {
    if (!uvDtfFilmSection) return null;
    const item = queueTree.sections.find((n) => n.section.key === uvDtfFilmSection)?.items.find((i) => i.item === "uv_dtf");
    return item ? uvDtfFilmGroup(item, t.workshopBoard.queueFilm) : null;
  }, [uvDtfFilmSection, queueTree, t.workshopBoard.queueFilm]);
  useEffect(() => {
    if (uvDtfFilmSection && !uvDtfFilm && !loading) setUvDtfFilmSection(null);
  }, [uvDtfFilmSection, uvDtfFilm, loading]);
  const hiddenBySelection: number = selection.length > 0 ? hiddenLineCount(queueTree, queueView) : 0;
  const pickQueue = useCallback(
    (keys: QueueKey[]) => {
      setQueueSelection(keys);
      setSearchShowAll(false);
      // A new pick starts at its top (the queue column stays where it is).
      if (typeof window !== "undefined" && window.scrollY > 0) {
        const top = document.getElementById("board-queue-content")?.getBoundingClientRect().top ?? 0;
        const covered = boardStickyCoveredTop();
        if (top < covered) window.scrollTo({ top: window.scrollY + top - covered - 16 });
      }
    },
    [setQueueSelection],
  );

  // Find orderNumber for comment by searching board lines
  const openComment = useCallback((orderId: string) => {
    const allLines = sections.flatMap((s) => s.groups.flatMap((g) => g.lines));
    const line = allLines.find((l) => l.orderId === orderId);
    setCommentOrder(line ? { id: orderId, orderNumber: line.orderNumber } : { id: orderId, orderNumber: 0 });
  }, [sections]);

  const isEmpty = !loading && sections.length === 0;

  const panelLinesOnBoard = useMemo(
    () => (panelOrder ? orderLinesOnBoard(sections, panelOrder.orderId) : new Set<string>()),
    [sections, panelOrder],
  );
  const closePanel = useCallback(() => setPanelOrder(null), []);
  const showOrderOnBoard = useCallback(() => {
    if (!panelOrder) return;
    const { orderId, orderLineId } = panelOrder;
    setPanelOrder(null);
    // The exact line opened in «Весь заказ»; the queue switches to its item when the pick hides it.
    const target = showOnBoardTarget(queueTree, selection, orderId, orderLineId);
    if (!target) return;
    if (target.selection.join(",") !== selection.join(",")) setQueueSelection(target.selection);
    setHighlight({ orderId, orderLineId: target.orderLineId, nonce: Date.now() });
  }, [panelOrder, queueTree, selection, setQueueSelection]);
  // Scroll to the exact line's card, then let the highlight fade. A newly picked queue item or a
  // collapsed group renders in the same moment and React may draw it over several frames, so wait
  // until the card is really in the page (up to 5 s).
  useEffect(() => {
    if (!highlight) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const selector = `[data-testid="board-line-${CSS.escape(highlight.orderLineId)}"]`;
    const cancel = waitForElement(
      () => firstVisibleBoardCard(document.querySelectorAll<HTMLElement>(selector)),
      (el) => {
        // Below the sticky admin header and the board's own sticky bars (phone chips, item header).
        const scrollToCard = (behavior: ScrollBehavior) => {
          const r = el.getBoundingClientRect();
          const top = cardScrollTop({
            cardTop: r.top,
            cardHeight: r.height,
            scrollY: window.scrollY,
            viewportHeight: window.innerHeight,
            coveredTop: boardStickyCoveredTop() + 48,
          });
          window.scrollTo({ top, behavior });
        };
        scrollToCard("smooth");
        // A long smooth scroll can be cut short by cards still growing above: check and jump.
        timers.push(
          setTimeout(() => {
            const r = el.getBoundingClientRect();
            if (el.isConnected && (r.bottom < 0 || r.top > window.innerHeight)) scrollToCard("auto");
          }, 1200),
        );
        timers.push(setTimeout(() => setHighlight(null), BOARD_HIGHLIGHT_MS));
      },
      { timeoutMs: 5000, onTimeout: () => setHighlight(null) },
    );
    return () => {
      cancel();
      timers.forEach(clearTimeout);
    };
  }, [highlight]);
  const boardHandlers: BoardHandlers = useMemo(
    () => ({
      isWorkshop,
      saving,
      lfRollCandidates,
      onStatusChange: handleStatusChange,
      onTogglePrio: handleTogglePrio,
      onComment: openComment,
      onAssembleLayout: setLayoutGroup,
      onSendNotebookSection: setSendModalSection,
      onSendMugSection: setSendMugModalSection,
      onSendPillowSection: setSendPillowModalSection,
      onSendPuzzleSection: setSendPuzzleModalSection,
      onOpenUvDtfFilm: setUvDtfFilmSection,
    }),
    [isWorkshop, saving, lfRollCandidates, handleStatusChange, handleTogglePrio, openComment],
  );
  const orderPanelApi = useMemo(
    () => ({
      openOrder: (orderId: string, orderLineId: string) => setPanelOrder({ orderId, orderLineId }),
      highlight,
    }),
    [highlight],
  );

  return (
    <LineStatusContext.Provider value={lineStatusContext}>
    <BoardOrderPanelContext.Provider value={orderPanelApi}>
    <OpenFileContext.Provider value={setLightboxFile}>
      <StatusWriteNotice notice={statusNotice} onClose={hideStatusNotice} />
      {lightboxFile && (
        <FileLightbox
          fileId={lightboxFile.id}
          fileName={lightboxFile.name}
          onClose={() => setLightboxFile(null)}
        />
      )}

      {/* Issue reason modal */}
      {issueOrderId && (
        <IssueReasonModal
          onConfirm={handleConfirmIssue}
          onClose={() => setIssueOrderId(null)}
          t={t}
        />
      )}

      {/* «Нужен макет» modal (one line) */}
      {layoutIssueLine && (
        <LayoutIssueModal
          lineCode={formatOrderLineItemRef(
            layoutIssueLine.orderNumber,
            layoutIssueLine.lineIndex,
            layoutIssueLine.totalLines,
          )}
          isSubmitting={layoutIssueSaving}
          error={layoutIssueError}
          onConfirm={(reason, note) => void handleConfirmLayoutIssue(reason, note)}
          onClose={() => setLayoutIssueLine(null)}
        />
      )}
      {clearLayoutLine && (
        <ClearLayoutIssueDialog
          lineCode={formatOrderLineItemRef(clearLayoutLine.orderNumber, clearLayoutLine.lineIndex, clearLayoutLine.totalLines)}
          isSubmitting={savingLineKey === boardLineKey(clearLayoutLine.orderId, clearLayoutLine.orderLineId)}
          error={clearLayoutError}
          onConfirm={() => void handleConfirmClearLayout()}
          onClose={() => setClearLayoutLine(null)}
        />
      )}
      {replaceLayoutLine && (
        <StaffReplaceLayoutFileDialog
          target={{
            orderId: replaceLayoutLine.orderId,
            lineId: replaceLayoutLine.orderLineId,
            lineCode: formatOrderLineItemRef(
              replaceLayoutLine.orderNumber,
              replaceLayoutLine.lineIndex,
              replaceLayoutLine.totalLines,
            ),
            productType: replaceLayoutLine.productType,
            declared:
              replaceLayoutLine.facts.kind === "lf"
                ? { widthCm: replaceLayoutLine.facts.data.widthCm, heightCm: replaceLayoutLine.facts.data.heightCm }
                : null,
            artworkRule: replaceLayoutLine.facts.kind === "uv" ? (replaceLayoutLine.facts.data.artworkRule ?? null) : null,
            currentFiles: replaceLayoutLine.files.map((f) => ({ id: f.id, fileName: f.fileName, paperType: f.paperType })),
          }}
          onDone={() => fetchBoard(true).catch(() => {})}
          onClose={() => setReplaceLayoutLine(null)}
        />
      )}

      {/* Board tools: always laid out against the screen, whatever header opened them. */}
      <BodyPortal>
      {/* Sheet layout modal (sheet materials: pieces pooled on whole sheets) */}
      {layoutGroup && layoutGroup.meta.lfSheet && (
        <SheetLayoutPlannerModal
          group={layoutGroup}
          onStockChanged={() => {
            fetchBoard(true).catch(() => {});
          }}
          onClose={() => setLayoutGroup(null)}
        />
      )}

      {/* Roll layout planner modal (rolls only) */}
      {layoutGroup && !layoutGroup.meta.lfSheet && (
        <LayoutPlannerModal
          group={layoutGroup}
          rollCandidates={lfRollCandidates}
          onStockChanged={() => {
            fetchBoard(true).catch(() => {});
          }}
          onClose={() => setLayoutGroup(null)}
        />
      )}

      {/* «Раскладка UV-DTF» (opened from the film item's header) */}
      {uvDtfFilm && (
        <UvDtfFilmLayoutModal
          group={uvDtfFilm}
          onClose={() => setUvDtfFilmSection(null)}
          onLinesMoved={() => {
            fetchBoard(true).catch(() => {});
          }}
        />
      )}

      {/* Notebook auto-batcher modal */}
      {sendModalSection && (
        <SendNotebookSectionToWorkshopModal
          section={sendModalSection}
          onClose={(didWork) => {
            setSendModalSection(null);
            if (didWork) {
              fetchBoard(true).catch(() => {});
            }
          }}
        />
      )}

      {/* Mug A4 sheet auto-batcher modal */}
      {sendMugModalSection && (
        <SendMugSectionToWorkshopModal
          section={sendMugModalSection}
          onClose={(didWork) => {
            setSendMugModalSection(null);
            if (didWork) {
              fetchBoard(true).catch(() => {});
            }
          }}
        />
      )}

      {/* Pillow A3 sheet auto-batcher modal */}
      {sendPillowModalSection && (
        <SendPillowSectionToWorkshopModal
          section={sendPillowModalSection}
          onClose={(didWork) => {
            setSendPillowModalSection(null);
            if (didWork) {
              fetchBoard(true).catch(() => {});
            }
          }}
        />
      )}

      {/* Puzzle / Christmas ball sheet auto-batcher modal */}
      {sendPuzzleModalSection && (
        <SendPuzzleSectionToWorkshopModal
          key={sendPuzzleModalSection.kind}
          section={sendPuzzleModalSection.section}
          kind={sendPuzzleModalSection.kind}
          onClose={(didWork) => {
            setSendPuzzleModalSection(null);
            if (didWork) {
              fetchBoard(true).catch(() => {});
            }
          }}
        />
      )}

      </BodyPortal>

      {/* «Весь заказ» panel (comments and the file viewer open above it) */}
      {panelOrder && (
        <OrderOverviewDrawer
          orderId={panelOrder.orderId}
          focusLineId={panelOrder.orderLineId}
          linesOnBoard={panelLinesOnBoard}
          escSuspended={commentOrder !== null || lightboxFile !== null}
          onClose={closePanel}
          onShowOnBoard={showOrderOnBoard}
          onOpenComments={(id, orderNumber) => setCommentOrder({ id, orderNumber })}
        />
      )}

      {/* Comment panel */}
      {commentOrder && (
        <CommentPanel
          key={`${commentOrder.id}:${commentOrder.lineId ?? ""}`}
          orderId={commentOrder.id}
          orderNumber={commentOrder.orderNumber}
          initialLineId={commentOrder.lineId ?? null}
          t={t}
          onClose={() => {
            setCommentOrder(null);
            fetchBoard(true).catch(() => {});
          }}
        />
      )}

      <main className="mx-auto max-w-[1600px] px-4 py-6">
        {/* Page header */}
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-xl font-bold tracking-tight text-gray-900">
            {t.workshopBoard.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {pollingPaused && (
              <span className="text-xs text-gray-400" role="status">
                {t.workshopBoard.pollingPaused}
              </span>
            )}
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/workshop-batches">
                <Layers className="h-4 w-4" />
                {t.workshopBatches.navLink}
              </Link>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchBoard().catch(() => {})}
              disabled={loading}
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              {t.workshopBoard.refresh}
            </Button>
          </div>
        </div>

        <LineStatusTip />

        {/* Filters */}
        <div className="mb-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <BoardSearchInput
              value={searchInput}
              onChange={(v) => {
                setSearchInput(v);
                setSearchShowAll((on) => showAllAfterSearchInput(on, v));
              }}
            />
            <DateRangeFilter
              dateFrom={filters.dateFrom}
              dateTo={filters.dateTo}
              onChange={setDateFilter}
              locale={locale}
              t={t}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={filters.includeDelivered}
                onChange={(e) => setIncludeDelivered(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 cursor-pointer accent-amber-500"
              />
              <span className="text-xs text-gray-500">{t.workshopBoard.includeDelivered}</span>
            </label>
          </div>
        </div>

        {/* Loading skeleton */}
        {loading && !data && (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-32 animate-pulse rounded-xl bg-gray-100" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {isEmpty && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 py-20 text-center">
            <Package className="mb-3 h-10 w-10 text-gray-300" aria-hidden />
            {filters.search.trim() !== "" ? (
              <>
                <p data-testid="board-search-nothing" className="text-sm font-medium text-gray-500 [overflow-wrap:anywhere]">
                  {t.workshopBoard.searchNothingFound(filters.search.trim())}
                </p>
                <Button variant="outline" size="sm" type="button" className="mt-3" onClick={clearBoardSearch}>
                  {t.admin.clearSearch}
                </Button>
              </>
            ) : (
              <p className="text-sm font-medium text-gray-500">{t.workshopBoard.emptyBoard}</p>
            )}
          </div>
        )}

        {/* Queue on the left (desktop) or chips on top (phone / tablet); only the picked part on the right. */}
        {sections.length > 0 && (
          <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[256px_minmax(0,1fr)]">
            <BoardQueueSidebar tree={queueTree} selection={selection} onPick={pickQueue} />
            <div id="board-queue-content" className="min-w-0">
              <BoardQueueChips tree={queueTree} selection={selection} onPick={pickQueue} />
              {hiddenBySelection > 0 && filters.search ? (
                <div
                  data-testid="board-queue-hidden"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600"
                >
                  <span>{t.workshopBoard.queueHidden(hiddenBySelection)}</span>
                  <Button variant="outline" size="sm" type="button" className="h-7 px-2 text-xs" onClick={() => setSearchShowAll(true)}>
                    {t.workshopBoard.queueShowAll}
                  </Button>
                </div>
              ) : null}
              {showingAllForSearch ? (
                <p data-testid="board-queue-search-all" className="mb-4 text-xs text-gray-500">
                  {t.workshopBoard.queueSearchShowsAll}
                </p>
              ) : null}
              {queueView.map((view) => (
                <QueueSectionView key={view.node.key} view={view} handlers={boardHandlers} />
              ))}
            </div>
          </div>
        )}
      </main>
    </OpenFileContext.Provider>
    </BoardOrderPanelContext.Provider>
    </LineStatusContext.Provider>
  );
}
