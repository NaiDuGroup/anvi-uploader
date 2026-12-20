/**
 * Which board lines the sheet batchers of the workshop board take (mug A4,
 * pillow / puzzle / ball sheets): the LINE's own status, held lines never.
 * Kept apart from the batchers so each of them can use it. Pure.
 */

import type { WorkshopBoardSection } from "./types";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { isLineHeldForLayout } from "@/lib/layoutIssue";
import { boardLineKey } from "./lineStatusClient";

/**
 * Only LINES in this status (the line's own status in order-status words,
 * `boardLineStatus`: WAITING → SENT_TO_WORKSHOP) are eligible for the
 * auto-batcher. A line already printing or done is excluded from both compose
 * (not to waste sublimation paper) and the follow-up line status update, which
 * is what keeps a second click from reprinting the same mugs. The order's
 * status does not matter: a mug waiting in an order whose banner prints is
 * still batched.
 */
export const MUG_BATCH_ELIGIBLE_STATUS = "SENT_TO_WORKSHOP";

/**
 * The snapshot filterMugTilesReadyForBatch reads: board line key (`orderId::orderLineId`)
 * → the LINE's status in order-status words (`boardLineStatus`). A mug or
 * notebook still waiting in an order whose banner already prints is
 * SENT_TO_WORKSHOP here, so it is batched; a line already printing is not.
 */
export function mugLineStatusSnapshot(
  section: WorkshopBoardSection,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of section.groups) {
    for (const l of g.lines) {
      // «Нужен макет» lines get their own word, so they are never eligible.
      out.set(
        boardLineKey(l.orderId, l.orderLineId),
        isLineHeldForLayout(l) ? "NEEDS_LAYOUT" : boardLineStatus(l.status, l.lineStatus),
      );
    }
  }
  return out;
}
