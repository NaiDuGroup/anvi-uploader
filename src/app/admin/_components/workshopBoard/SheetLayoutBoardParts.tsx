"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { SHEET_WORKSHOP_LAYOUTS, type SheetWorkshopLayout } from "@/lib/sheetProduct/buttCut";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";

const LAYOUT_URL = "/api/workshop-board/sheet-layout-mode";
const EDGE_URL = "/api/workshop-board/sheet-edge";

interface EdgeSide {
  flat: boolean;
  colour: string | null;
}

interface EdgeHint {
  flat: boolean;
  front: EdgeSide;
  back: EdgeSide | null;
}

/**
 * One request per line + its files + size + cut for the whole page life
 * (board polls re-render the cards; the server caches per file too).
 */
const edgeCache = new Map<string, Promise<EdgeHint | null>>();

function edgeCacheKey(line: WorkshopBoardLine): string | null {
  if (line.facts.kind !== "sheet_product") return null;
  const d = line.facts.data;
  const files = line.files.map((f) => f.id).sort().join(",");
  return [line.orderLineId, files, d.cardTrimWidthCm, d.cardTrimHeightCm, d.cardWidthCm, d.cardHeightCm, d.sides, d.postcard?.cut ?? ""].join(":");
}

function loadEdge(orderLineId: string, key: string): Promise<EdgeHint | null> {
  let p = edgeCache.get(key);
  if (!p) {
    p = fetch(EDGE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ orderLineId }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<EdgeHint>) : null))
      .catch(() => null);
    // A failed check is asked again next time the card shows.
    void p.then((v) => {
      if (v === null) edgeCache.delete(key);
    });
    edgeCache.set(key, p);
  }
  return p;
}

/** The edge hint of a line, asked once the card is (nearly) on screen. */
function useEdgeHint(line: WorkshopBoardLine, enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const key = enabled ? edgeCacheKey(line) : null;
  const [hint, setHint] = useState<{ key: string; data: EdgeHint | null } | null>(null);
  useEffect(() => {
    if (!enabled || visible) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled, visible]);
  useEffect(() => {
    if (!visible || !key) return;
    let alive = true;
    void loadEdge(line.orderLineId, key).then((data) => {
      if (alive) setHint({ key, data });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the hint depends on
  }, [visible, key]);
  const current = hint && hint.key === key ? hint : null;
  return { ref, loading: visible && current === null, hint: current?.data ?? null, failed: current !== null && current.data === null };
}

/**
 * Board card of a business card / flyer / postcard line on the guillotine:
 * «Раскладка: С припусками | Стык в стык» + the hint «Край однотонный / не
 * однотонный». Saving reloads the board; «Скачать макет» follows the line.
 */
export function SheetLayoutControl({ line }: { line: WorkshopBoardLine }) {
  const c = useLanguageStore((st) => st.t.workshopBoard.sheetLayout);
  const stored = line.facts.kind === "sheet_product" ? (line.facts.data.layoutMode ?? null) : null;
  const applies = stored !== null && !isLegacyBoardLine(line.orderLineId) && line.files.length > 0;
  const [pending, setPending] = useState<SheetWorkshopLayout | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ref, loading, hint, failed } = useEdgeHint(line, applies);

  const save = useCallback(
    async (layout: SheetWorkshopLayout) => {
      setBusy(true);
      setError(null);
      setPending(layout);
      try {
        const res = await fetch(LAYOUT_URL, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ orderId: line.orderId, lineId: line.orderLineId, layout }),
        });
        if (!res.ok) throw new Error(String(res.status));
        await useWorkshopBoardStore.getState().fetch(true).catch(() => {});
      } catch {
        setError(c.saveFailed);
      } finally {
        setPending(null);
        setBusy(false);
      }
    },
    [line.orderId, line.orderLineId, c.saveFailed],
  );

  if (!applies) return null;
  const value: SheetWorkshopLayout = pending ?? stored ?? "bleed";
  const sideText = (s: EdgeSide): string => (s.flat && s.colour ? c.sideFlat(s.colour) : c.sideNotFlat);
  const detail = hint ? c.edgeDetail(sideText(hint.front), hint.back ? sideText(hint.back) : null) : undefined;
  const swatches = hint ? [hint.front, ...(hint.back ? [hint.back] : [])].filter((s) => s.flat && s.colour) : [];

  return (
    <div className="mb-1.5" ref={ref} data-testid={`sheet-layout-${line.orderLineId}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="inline-flex items-center gap-1.5" title={c.title}>
          <span className="text-[11px] text-gray-500">{c.label}:</span>
          <div className="inline-flex overflow-hidden rounded-md border border-gray-200" role="group" aria-label={c.label}>
            {SHEET_WORKSHOP_LAYOUTS.map((layout) => (
              <button
                key={layout}
                type="button"
                aria-pressed={value === layout}
                disabled={busy}
                data-testid={`sheet-layout-${layout}-${line.orderLineId}`}
                onClick={() => {
                  if (value !== layout) void save(layout);
                }}
                className={cn(
                  "px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-60",
                  layout === "butt" ? "border-l border-gray-200" : "",
                  value === layout
                    ? layout === "butt"
                      ? "bg-sky-50 text-sky-800"
                      : "bg-gray-100 text-gray-900"
                    : "bg-white text-gray-500 hover:bg-gray-50",
                )}
              >
                {layout === "butt" ? c.butt : c.bleed}
              </button>
            ))}
          </div>
          {busy ? <Loader2 className="h-3 w-3 animate-spin text-gray-400" aria-hidden /> : null}
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
            hint ? (hint.flat ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800") : "bg-gray-50 text-gray-400",
          )}
          title={detail}
          data-testid={`sheet-edge-${line.orderLineId}`}
          data-edge={hint ? (hint.flat ? "flat" : "not-flat") : loading ? "loading" : "unknown"}
        >
          {swatches.map((s, i) => (
            <span key={i} className="inline-block h-2.5 w-2.5 rounded-sm border border-black/15" style={{ backgroundColor: s.colour! }} aria-hidden />
          ))}
          {hint ? (hint.flat ? c.edgeFlat : c.edgeNotFlat) : loading ? c.edgeChecking : failed ? c.edgeUnknown : c.edgeChecking}
        </span>
      </div>
      {value === "butt" && hint && !hint.flat ? (
        <p className="mt-1 text-[11px] text-amber-800" data-testid={`sheet-layout-warning-${line.orderLineId}`}>
          {c.buttWarning}
        </p>
      ) : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </div>
  );
}
