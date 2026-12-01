import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import type { WorkshopBoardLine } from "./types";

/**
 * Which board lines a production step may pick. «Нужен макет» lines
 * (`isLineHeldForLayout`) are never picked: the mug / notebook batches
 * (status snapshots in `mugBatchFromSection` / `notebookBatchFromSection`),
 * the DTF / UV-DTF film (`filmLineChoices`, `pickFilmLines`), the LF roll
 * planner (here) and the business-card sheet (`canDownloadSheetLayout`).
 * The server refuses them too (`line_needs_layout`).
 */

/** Large-format lines the roll planner lays out. */
export function lfPlannerLines<T extends Pick<WorkshopBoardLine, "facts" | "lineStatus">>(lines: readonly T[]): T[] {
  return lines.filter((l) => l.facts.kind === "lf" && !isLineHeldForLayout(l));
}

/** Lines of a group held for a new layout (the planner / film show «N ждут макет»). */
export function heldForLayoutCount(lines: readonly Pick<WorkshopBoardLine, "lineStatus">[]): number {
  return lines.filter((l) => isLineHeldForLayout(l)).length;
}

/** Business-card / flyer «Скачать макет» is allowed (the line is not waiting for a new file). */
export function canDownloadSheetLayout(line: Pick<WorkshopBoardLine, "lineStatus">): boolean {
  return !isLineHeldForLayout(line);
}

/**
 * Line statuses (in order-status words, `boardLineStatus`) whose print is
 * already done (or under way): the board's layouts — DTF / UV-DTF film, LF
 * roll («Собрать макет»), «Раскладка резки» — show such lines but leave them
 * unticked when they open.
 */
const ALREADY_PRINTED_STATUSES: ReadonlySet<string> = new Set([
  "WORKSHOP_PRINTING",
  "WORKSHOP_READY",
  "RETURNED_TO_STUDIO",
  "DELIVERED",
]);

/** The line is printing or printed already (not ticked into a layout by default). */
export function isLineAlreadyPrinted(line: Pick<WorkshopBoardLine, "status" | "lineStatus">): boolean {
  return ALREADY_PRINTED_STATUSES.has(boardLineStatus(line.status, line.lineStatus));
}

/** Lines a layout modal ticks when it opens: those not printed yet. */
export function defaultPickedLineIds(
  lines: readonly Pick<WorkshopBoardLine, "orderLineId" | "status" | "lineStatus">[],
): Set<string> {
  return new Set(lines.filter((l) => !isLineAlreadyPrinted(l)).map((l) => l.orderLineId));
}
