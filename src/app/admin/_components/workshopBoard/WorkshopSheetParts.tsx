"use client";

import { useCallback, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { SHEET_FORMATS, type SheetFormat } from "@/lib/sheetProduct/sheetPrice";
import type { SheetTake, WorkshopSheetFacts } from "@/lib/sheetProduct/workshopSheet";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { shownLineStatus } from "./LineStatusControls";

const SHEET_URL = "/api/workshop-board/workshop-sheet";

function sheetFactsOf(line: WorkshopBoardLine): WorkshopSheetFacts | null {
  return line.facts.kind === "sheet_product" ? (line.facts.data.sheet ?? null) : null;
}

/**
 * Saves «Лист: A4+ | A3+» of a line, then reloads the board (sheets, preview
 * and buttons are built on the server from the line). `onSaved`: whatever else
 * shows the line (the order panel, the files of «Общий макет»).
 */
export function useSetWorkshopSheet(onSaved?: () => void) {
  const c = useLanguageStore((st) => st.t.workshopBoard.workshopSheet);
  const [busy, setBusy] = useState<{ lineId: string; sheet: SheetFormat } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setSheet = useCallback(
    async (line: WorkshopBoardLine, sheet: SheetFormat) => {
      setBusy({ lineId: line.orderLineId, sheet });
      setError(null);
      try {
        const res = await fetch(SHEET_URL, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ orderId: line.orderId, lineId: line.orderLineId, sheet }),
        });
        if (!res.ok) {
          const code = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
          setError(code === "line_finished" ? c.finished : code === "line_no_sheet_choice" ? c.noChoice : c.saveFailed);
          return;
        }
        await useWorkshopBoardStore.getState().fetch(true).catch(() => {});
        onSaved?.();
      } catch {
        setError(c.saveFailed);
      } finally {
        setBusy(null);
      }
    },
    [c, onSaved],
  );
  return { setSheet, busy, error };
}

/** «A4+ | A3+» of a line that has a choice; nothing for the others. */
export function WorkshopSheetToggle({
  line,
  ctl,
}: {
  line: WorkshopBoardLine;
  ctl: Pick<ReturnType<typeof useSetWorkshopSheet>, "setSheet" | "busy">;
}) {
  const c = useLanguageStore((st) => st.t.workshopBoard.workshopSheet);
  const facts = sheetFactsOf(line);
  if (!facts?.other || isLegacyBoardLine(line.orderLineId)) return null;
  const finished = shownLineStatus(line) === "DONE";
  const value = ctl.busy?.lineId === line.orderLineId ? ctl.busy.sheet : facts.format;
  return (
    <div className="inline-flex items-center gap-1.5" title={finished ? c.finished : c.title}>
      <div
        className="inline-flex overflow-hidden rounded-md border border-gray-200"
        role="group"
        aria-label={c.label}
        data-testid={`workshop-sheet-${line.orderLineId}`}
      >
        {SHEET_FORMATS.map((sheet) => (
          <button
            key={sheet}
            type="button"
            aria-pressed={value === sheet}
            disabled={ctl.busy !== null || finished}
            data-testid={`workshop-sheet-${sheet}-${line.orderLineId}`}
            onClick={() => {
              if (value !== sheet) void ctl.setSheet(line, sheet);
            }}
            className={cn(
              "px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-60",
              sheet === "A3+" ? "border-l border-gray-200" : "",
              value === sheet ? "bg-teal-50 text-teal-900" : "bg-white text-gray-500 hover:bg-gray-50",
            )}
          >
            {sheet}
            {facts.cheaper === sheet ? <span className="ml-1 text-[10px] font-normal text-emerald-700">{c.cheaper}</span> : null}
          </button>
        ))}
      </div>
      {ctl.busy?.lineId === line.orderLineId ? <Loader2 className="h-3 w-3 animate-spin text-gray-400" aria-hidden /> : null}
    </div>
  );
}

/**
 * «Лист: A3+ · 10 шт на листе · 20 листов», the switch when the size fits both
 * sheets, and what the other one would take.
 */
export function WorkshopSheetRow({ line, onSaved }: { line: WorkshopBoardLine; onSaved?: () => void }) {
  const c = useLanguageStore((st) => st.t.workshopBoard.workshopSheet);
  const ctl = useSetWorkshopSheet(onSaved);
  const facts = sheetFactsOf(line);
  if (!facts) return null;
  const take = (x: SheetTake): string => c.take(x.format, x.perSheet, x.sheets);
  return (
    <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
      <span className="font-medium text-gray-800" data-testid={`workshop-sheet-fact-${line.orderLineId}`}>
        {c.label}: {facts.whole ? c.whole(facts.format, facts.sheets) : take(facts)}
      </span>
      <WorkshopSheetToggle line={line} ctl={ctl} />
      {facts.other ? <span className="text-gray-500">{take(facts.other)}</span> : null}
      {ctl.error ? <p className="basis-full text-red-600">{ctl.error}</p> : null}
    </div>
  );
}
