"use client";

/**
 * «Пазлы» on the sublimation section of `/admin/workshop-board`: the waiting
 * puzzle prints at the exact size of their print file, through the same
 * dialog and flow as the mug and pillow sheets. Lines that cannot be laid out
 * (file larger than its sheet, no file, no price yet…) are listed with the
 * reason and keep their status.
 */

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import { puzzleBatchFromSection, puzzleSheetCounts, type PuzzleBatch } from "@/lib/puzzle/puzzleBatch";
import { runPuzzleSectionBatch } from "@/lib/workshopBoard/runPuzzleSectionBatch";
import type { WorkshopBoardSection } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { usePuzzleQualityNotes } from "./sublimation/usePuzzleQualityNotes";
import { SheetSectionBatchModal } from "./SheetSectionBatchModal";
import { itemNameIn } from "@/lib/sublimation/flatSheetBatch";

interface Props {
  section: WorkshopBoardSection;
  onClose: (didWork: boolean) => void;
  /** Puzzles (default), Christmas balls or mouse pads: same flow, own lines, texts and history. */
  kind?: ExactFlatSheetKind;
}

export default function SendPuzzleSectionToWorkshopModal({ section, onClose, kind = "puzzle" }: Props) {
  const { locale } = useLanguageStore();
  const s = exactSheetDict(kind, locale).sheets;
  // Once at mount: new orders show up on the next click.
  const [batch] = useState<PuzzleBatch>(() => puzzleBatchFromSection(section, kind));
  const quality = usePuzzleQualityNotes(batch.tiles, kind);

  return (
    <SheetSectionBatchModal
      titleId={`send-${kind}-modal-title`}
      copy={{
        title: s.title,
        fresh: s.fresh(batch.tiles.length, batch.orderCount),
        skipped: s.skipped(batch.skippedCount),
        sheets: s.sheetCount(puzzleSheetCounts(batch.sheets)),
        geometryHint: s.geometryHint,
        needMore: s.nothing,
        aspectWarnings: s.aspectWarnings,
      }}
      freshCount={batch.tiles.length}
      hasSkipped={batch.skippedCount > 0}
      notice={
        <>
          {quality.length > 0 && (
            <div
              data-testid="puzzle-batch-quality"
              className="mb-5 max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-900"
            >
              <p className="font-semibold">{s.qualityTitle}</p>
              <ul className="mt-1 space-y-0.5">
                {quality.map((q) => (
                  <li key={q.key} className="[overflow-wrap:anywhere]">
                    №{q.orderNumber} · {q.fileName}: {q.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {batch.problems.length > 0 ? (
            <div
              data-testid="puzzle-batch-problems"
              className="mb-5 max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {s.problemsTitle}
              </p>
              <ul className="mt-1 space-y-0.5">
                {batch.problems.map((p) => (
                  <li key={`${p.orderNumber}-${p.orderLineId}`}>
                    №{p.orderNumber} · {itemNameIn(p, locale)}: {s.problem(p.problem)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      }
      run={(onProgress) => runPuzzleSectionBatch({ tiles: batch.tiles, onProgress, kind })}
      onClose={onClose}
    />
  );
}
