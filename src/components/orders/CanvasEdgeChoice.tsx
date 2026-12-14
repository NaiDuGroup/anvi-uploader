"use client";

import { Frame, Lightbulb } from "lucide-react";
import { LF_CANVAS_EDGES, type LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «Зеркало» / «Белый»: what fills the folded sides of a canvas piece. */
export function CanvasEdgeToggle({
  value,
  onChange,
  disabled = false,
  className,
}: {
  value: LfCanvasEdge;
  onChange: (edge: LfCanvasEdge) => void;
  disabled?: boolean;
  className?: string;
}) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  return (
    <div className={cn("flex gap-1.5", className)} role="group" aria-label={c.label}>
      {LF_CANVAS_EDGES.map((edge) => (
        <button
          key={edge}
          type="button"
          aria-pressed={value === edge}
          disabled={disabled}
          data-testid={`canvas-edge-${edge}`}
          onClick={() => {
            if (value !== edge) onChange(edge);
          }}
          className={cn(
            "flex-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60",
            value === edge
              ? "border-gold bg-amber-50 text-amber-950"
              : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
          )}
        >
          {c[edge]}
        </button>
      ))}
    </div>
  );
}

/** Soft hint: the note / a file name asks for white sides while the mirror is chosen. Blocks nothing. */
export function WhiteEdgeReminder({ onSetWhite, disabled = false }: { onSetWhite: () => void; disabled?: boolean }) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-[11px] leading-snug text-amber-950"
      data-testid="canvas-edge-reminder"
    >
      <span className="flex min-w-0 flex-1 basis-40 items-start gap-1.5">
        <Lightbulb className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
        {c.reminder}
      </span>
      <button
        type="button"
        onClick={onSetWhite}
        disabled={disabled}
        className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-60"
      >
        {c.setWhite}
      </button>
    </div>
  );
}

/** «Край холста» block of an order form. */
export function CanvasEdgeField({
  value,
  reminder,
  onChange,
}: {
  value: LfCanvasEdge;
  reminder: boolean;
  onChange: (edge: LfCanvasEdge) => void;
}) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  return (
    <div className="space-y-1.5" data-testid="canvas-edge-field">
      <p className="text-[11px] font-medium text-gray-600">{c.label}</p>
      <CanvasEdgeToggle value={value} onChange={onChange} />
      <p className="text-[11px] leading-snug text-gray-500">{c.hint}</p>
      {reminder ? <WhiteEdgeReminder onSetWhite={() => onChange("white")} /> : null}
    </div>
  );
}

/** «Белый край» on a line summary; nothing for the usual mirror. */
export function WhiteEdgeBadge({ className }: { className?: string }) {
  const c = useLanguageStore((s) => s.t.canvasEdge);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-0.5 rounded-md border border-gray-400 bg-white px-1.5 py-0.5 text-[11px] font-semibold leading-none text-gray-900",
        className,
      )}
      data-testid="lf-line-white-edge-badge"
    >
      <Frame className="h-3 w-3" aria-hidden />
      {c.whiteBadge}
    </span>
  );
}
