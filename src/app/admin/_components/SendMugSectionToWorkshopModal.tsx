"use client";

/**
 * Modal that drives the "assemble + send to workshop" flow for the mug
 * section of `/admin/workshop-board`: takes a snapshot of the section, packs
 * the waiting mugs into as few A4 sheets as possible (2 per sheet for
 * 21×9.6, 4 for 17×7, one of each together) and hands it to the shared
 * `SheetSectionBatchModal`.
 */

import { useState } from "react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import type { WorkshopBoardSection } from "@/lib/workshopBoard/types";
import {
  flattenMugSectionTiles,
  filterMugTilesReadyForBatch,
  mugLineStatusSnapshot,
  packMugTilesIntoSheets,
  type MugBatchTileFromSection,
} from "@/lib/workshopBoard/mugBatchFromSection";
import { runMugSectionBatch } from "@/lib/workshopBoard/runMugSectionBatch";
import { SheetSectionBatchModal } from "./SheetSectionBatchModal";

interface Props {
  section: WorkshopBoardSection;
  /**
   * Called when the modal should close. `didWork === true` iff at least one
   * sheet was generated / status flipped — the parent uses this to decide
   * whether to refresh the board.
   */
  onClose: (didWork: boolean) => void;
}

interface Snapshot {
  freshTiles: MugBatchTileFromSection[];
  staleTiles: MugBatchTileFromSection[];
  sheets: MugBatchTileFromSection[][];
  freshOrderCount: number;
}

function buildSnapshot(section: WorkshopBoardSection): Snapshot {
  const allTiles = flattenMugSectionTiles(section);
  // Each LINE's own status: a waiting line of an order that already prints
  // something else is still fresh work.
  const statusByLineKey = mugLineStatusSnapshot(section);
  const fresh = filterMugTilesReadyForBatch(allTiles, statusByLineKey);
  const freshIds = new Set(fresh.map((t) => t.orderLineId));
  const stale = allTiles.filter((t) => !freshIds.has(t.orderLineId));
  const sheets = packMugTilesIntoSheets(fresh);
  const freshOrderCount = new Set(fresh.map((t) => t.orderId)).size;
  return { freshTiles: fresh, staleTiles: stale, sheets, freshOrderCount };
}

export default function SendMugSectionToWorkshopModal({ section, onClose }: Props) {
  const { t } = useLanguageStore();
  const copy = t.workshopBoard;

  // Snapshot the section once at mount — new orders landing afterwards show
  // up on the next CTA click.
  const [snapshot] = useState<Snapshot>(() => buildSnapshot(section));

  return (
    <SheetSectionBatchModal
      titleId="send-mug-modal-title"
      copy={{
        title: copy.sendMugSectionTitle,
        fresh: copy.sendMugSectionFreshStat(snapshot.freshTiles.length, snapshot.freshOrderCount),
        skipped: copy.sendMugSectionSkippedStat(snapshot.staleTiles.length),
        sheets: copy.sendMugSectionSheetStat(snapshot.sheets.length),
        geometryHint: copy.sendMugSectionGeometryHint,
        needMore: copy.sendMugSectionNeedMore,
        aspectWarnings: copy.sendMugSectionResultAspectWarnings,
      }}
      freshCount={snapshot.freshTiles.length}
      hasSkipped={snapshot.staleTiles.length > 0}
      // Turned or letterboxed files are shown before the download and before lines go to «Печатается».
      run={(onProgress, confirm) =>
        runMugSectionBatch({ tiles: snapshot.freshTiles, onProgress, confirmWarnings: confirm })
      }
      onClose={onClose}
    />
  );
}
