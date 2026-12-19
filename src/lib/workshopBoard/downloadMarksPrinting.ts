import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { boardLineKey } from "./lineStatusClient";
import type { WorkshopBoardData, WorkshopBoardLine } from "./types";

/**
 * A production layout was downloaded → the lines on it go to «Печатается».
 *
 * Already so for the Ricoh «Скачать макет», «Общий макет», sticker and
 * sublimation sheets and the UV-DTF film (2026-12-18). Owner 2026-12-19: the
 * DTF film, the ШФ roll layout («Собрать макет», incl. canvas and cut frames
 * on the roll), the VATMAN / sheet-material layout and the PRINT files of
 * «Раскладка резки» do the same — otherwise a dealer could still edit or
 * cancel a line that is already printed (dealer edits lock at «Печатается»).
 *
 * Same write as the others: `markLinesPrinting` → `PATCH /api/orders/[id]/lines/status`
 * (history, workshop permissions, «Ждёт цены» guard). Only forward: a line
 * goes only from «Ждёт»; lines printing / done, orders outside the workshop
 * phase and «Нужен макет» lines stay as they are.
 */

type StatusLine = Pick<WorkshopBoardLine, "orderId" | "orderLineId" | "status" | "lineStatus">;

/**
 * The downloaded lines that still wait, once each (first-appearance order).
 * `live`: the board's latest copy of the lines ({@link boardLinesByKey}) — a
 * layout modal may hold a copy of the group from when it opened; a line the
 * board no longer shows keeps the modal's copy.
 */
export function waitingLinesToMarkPrinting<T extends StatusLine>(
  lines: readonly T[],
  live?: ReadonlyMap<string, StatusLine>,
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const line of lines) {
    const key = boardLineKey(line.orderId, line.orderLineId);
    if (seen.has(key)) continue;
    seen.add(key);
    const now = live?.get(key) ?? line;
    if (isLineHeldForLayout(now)) continue;
    if (boardLineStatus(now.status, now.lineStatus) !== "SENT_TO_WORKSHOP") continue;
    out.push(line);
  }
  return out;
}

/** Every line of the board by `boardLineKey` (all sections, all groups). */
export function boardLinesByKey(data: Pick<WorkshopBoardData, "sections"> | null | undefined): Map<string, WorkshopBoardLine> {
  const map = new Map<string, WorkshopBoardLine>();
  for (const section of data?.sections ?? []) {
    for (const group of section.groups) {
      for (const line of group.lines) map.set(boardLineKey(line.orderId, line.orderLineId), line);
    }
  }
  return map;
}

/**
 * ШФ roll layout: the order lines on the downloaded part(s), from the placed
 * tile ids. A line tile is `${orderLineId}::${copy}`; a «Резка по контуру»
 * frame tile is `${cutFramePrefix}${frameIndex}` and stands for the lines on
 * that frame. Anything else (own filler pictures) is not an order line.
 */
export function rollLayoutLineIds(
  tileIds: Iterable<string>,
  cutFrames?: { prefix: string; lineIdsByFrame: ReadonlyMap<number, readonly string[]> } | null,
): Set<string> {
  const out = new Set<string>();
  for (const id of tileIds) {
    if (cutFrames && id.startsWith(cutFrames.prefix)) {
      const index = Number(id.slice(cutFrames.prefix.length));
      for (const lineId of cutFrames.lineIdsByFrame.get(index) ?? []) out.add(lineId);
      continue;
    }
    const sep = id.lastIndexOf("::");
    if (sep > 0) out.add(id.slice(0, sep));
  }
  return out;
}
