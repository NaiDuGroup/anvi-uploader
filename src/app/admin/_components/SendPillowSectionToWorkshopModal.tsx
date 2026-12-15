"use client";

/**
 * «Подушки A3» on the sublimation section of `/admin/workshop-board`: the
 * waiting pillow prints (quantity × sides) on A3 sheets, through the same
 * dialog and flow as the mugs. Lines that cannot be laid out (no file for a
 * side, size larger than A3, no price yet…) are listed with the reason and keep
 * their status.
 */

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { pillowBatchFromSection, type PillowBatch } from "@/lib/pillow/pillowBatch";
import { runPillowSectionBatch } from "@/lib/workshopBoard/runPillowSectionBatch";
import type { WorkshopBoardSection } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { usePillowQualityNotes } from "./sublimation/PillowArtworkNotes";
import { SheetSectionBatchModal } from "./SheetSectionBatchModal";
import { itemNameIn } from "@/lib/sublimation/flatSheetBatch";

interface Props {
  section: WorkshopBoardSection;
  onClose: (didWork: boolean) => void;
}

export default function SendPillowSectionToWorkshopModal({ section, onClose }: Props) {
  const { t, locale } = useLanguageStore();
  const s = t.pillows.sheets;
  // Once at mount: new orders show up on the next click.
  const [batch] = useState<PillowBatch>(() => pillowBatchFromSection(section));

  const quality = usePillowQualityNotes(batch.tiles);

  return (
    <SheetSectionBatchModal
      titleId="send-pillow-modal-title"
      copy={{
        title: s.title,
        fresh: s.fresh(batch.tiles.length, batch.orderCount),
        skipped: s.skipped(batch.skippedCount),
        sheets: s.sheetCount(batch.sheets.length),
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
              data-testid="pillow-batch-quality"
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
            data-testid="pillow-batch-problems"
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
      run={(onProgress) => runPillowSectionBatch({ tiles: batch.tiles, onProgress })}
      onClose={onClose}
    />
  );
}
