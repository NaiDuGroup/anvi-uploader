"use client";

import { useCallback, useMemo, useState } from "react";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { CanvasEdgeToggle, WhiteEdgeReminder } from "@/components/orders/CanvasEdgeChoice";
import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { whiteEdgeReminder } from "@/lib/orderTypeHint/whiteEdgeHint";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";

const edgeOf = (line: WorkshopBoardLine): LfCanvasEdge | null =>
  line.facts.kind === "lf" ? (line.facts.data.canvasEdge ?? null) : null;

const asksWhite = (line: WorkshopBoardLine): boolean =>
  whiteEdgeReminder(edgeOf(line), [line.notes, ...line.files.map((f) => f.fileName)]);

/**
 * «Край холста» in the layout windows: the group's lines with the edges
 * switched here (the window keeps the group it was opened with), and the
 * switch itself, saved on the order line at once — the PDF reads it from there.
 */
export function useCanvasEdgeLines(lines: WorkshopBoardLine[], onSaved?: () => void) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  const [switched, setSwitched] = useState<ReadonlyMap<string, LfCanvasEdge>>(() => new Map());
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = useMemo(() => {
    if (switched.size === 0) return lines;
    return lines.map((l): WorkshopBoardLine => {
      const canvasEdge = switched.get(l.orderLineId);
      if (!canvasEdge || l.facts.kind !== "lf") return l;
      return { ...l, facts: { kind: "lf", data: { ...l.facts.data, canvasEdge } } };
    });
  }, [lines, switched]);

  const setEdge = useCallback(
    async (line: WorkshopBoardLine, edge: LfCanvasEdge) => {
      setBusyLineId(line.orderLineId);
      setError(null);
      try {
        const res = await fetch("/api/workshop-board/canvas-edge", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: line.orderId, lineId: line.orderLineId, edge }),
        });
        if (!res.ok) throw new Error(String(res.status));
        setSwitched((prev) => new Map(prev).set(line.orderLineId, edge));
        onSaved?.();
      } catch {
        setError(c.saveFailed);
      } finally {
        setBusyLineId(null);
      }
    },
    [c.saveFailed, onSaved],
  );

  return { lines: current, setEdge, busyLineId, error };
}

/** The layout window's edge switches, one row per canvas line; lines that ask for white come first. */
export function CanvasEdgePanel({
  lines,
  busyLineId,
  error,
  onSetEdge,
}: {
  lines: readonly WorkshopBoardLine[];
  busyLineId: string | null;
  error: string | null;
  onSetEdge: (line: WorkshopBoardLine, edge: LfCanvasEdge) => void;
}) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  // Order fixed by what the texts say, not by the choice: a row does not jump when switched.
  const rows = useMemo(() => {
    const canvas = lines.filter((l) => edgeOf(l) !== null);
    const asks = (l: WorkshopBoardLine) =>
      whiteEdgeReminder("mirror", [l.notes, ...l.files.map((f) => f.fileName)]) ? 0 : 1;
    return canvas.sort((a, b) => asks(a) - asks(b));
  }, [lines]);
  if (rows.length === 0) return null;
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3" data-testid="layout-canvas-edge">
      <p className="pb-2 text-[12px] font-semibold text-gray-700">{c.label}</p>
      <div className="max-h-64 space-y-2 overflow-y-auto">
        {rows.map((line) => {
          const ref = formatOrderLineItemRef(line.orderNumber, line.lineIndex, line.totalLines);
          return (
            <div key={line.orderLineId} className="space-y-1.5" data-testid={`layout-canvas-edge-${line.orderLineId}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-[11px] font-medium text-gray-800" title={line.files.map((f) => f.fileName).join("\n")}>
                  {ref}
                </span>
                <CanvasEdgeToggle
                  className="w-40 shrink-0"
                  value={edgeOf(line) ?? "mirror"}
                  disabled={busyLineId !== null}
                  onChange={(edge) => onSetEdge(line, edge)}
                />
              </div>
              {asksWhite(line) ? (
                <WhiteEdgeReminder disabled={busyLineId !== null} onSetWhite={() => onSetEdge(line, "white")} />
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? (
        <p className="pt-2 text-[12px] text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Footer line next to «Скачать PDF»: how many laid-out lines ask for white but are mirrored. */
export function canvasEdgeAskCount(lines: readonly WorkshopBoardLine[]): number {
  return lines.filter(asksWhite).length;
}
