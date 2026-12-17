"use client";

import { heartSvgPath, type PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { PUZZLE_PIECES, puzzleGrid } from "@/lib/studio/puzzleMockup";
import { puzzleFormatLabel, type PuzzleFormatChoice } from "@/lib/puzzle/puzzleFormats";

/** Largest outline (px) in a card: the largest blank of the formats shown. */
const ICON_PX = 34;

/** The blank drawn at its proportions, the larger formats larger: a heart, or a rectangle with its edge. */
function FormatOutline({ choice, largestCm }: { choice: PuzzleFormatChoice; largestCm: number }) {
  const b = choice.blankCm;
  const k: number = b && largestCm > 0 ? ICON_PX / largestCm : 0;
  const w: number = b ? Math.max(10, b.widthCm * k) : ICON_PX * 0.75;
  const h: number = b ? Math.max(10, b.heightCm * k) : ICON_PX;
  return (
    <svg aria-hidden="true" width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="flex-none overflow-visible">
      {choice.shape === "heart" ? (
        <path d={heartSvgPath(1, 1, w - 2, h - 2)} fill="currentColor" fillOpacity={0.12} stroke="currentColor" strokeWidth={1.6} />
      ) : (
        <rect x={1} y={1} width={w - 2} height={h - 2} rx={2} fill="currentColor" fillOpacity={0.12} stroke="currentColor" strokeWidth={1.6} />
      )}
    </svg>
  );
}

/**
 * The formats of the photo puzzle, one card each: the blank drawn to scale,
 * the name, the size, the pieces and the price (anvi.md product page, the
 * Studio, the walk-in /puzzle).
 */
export function PuzzleFormatCards({
  title,
  choices,
  value,
  onChange,
  note,
  stacked = false,
}: {
  title: string;
  choices: readonly PuzzleFormatChoice[];
  value: string;
  onChange: (key: string) => void;
  /** Under the cards (what a switch does). */
  note?: string;
  /** One under the other, a row each (the narrow tool panel). */
  stacked?: boolean;
}) {
  const largest: number = Math.max(0, ...choices.map((c) => Math.max(c.blankCm?.widthCm ?? 0, c.blankCm?.heightCm ?? 0)));
  return (
    <div className="flex min-w-0 flex-col gap-2" data-puzzle-sizes>
      <b className="text-[15px]">{title}</b>
      <div role="group" aria-label={title} className={`grid max-w-[560px] gap-2 ${stacked ? "" : "grid-cols-3"}`}>
        {choices.map((c) => {
          const on: boolean = c.key === value;
          const l = puzzleFormatLabel(c.label);
          if (stacked) {
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                aria-label={c.disabled ? (c.disabledLabel ?? c.label) : undefined}
                disabled={c.disabled}
                data-puzzle-size={c.shape ?? c.key}
                onClick={() => (on ? undefined : onChange(c.key))}
                className={`flex min-h-14 min-w-0 items-center gap-2.5 rounded-xl border-[1.5px] px-2.5 py-2 text-left text-[13px] leading-snug disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-(--gold) bg-[#faf3dc]" : "border-(--line2) bg-white hover:border-(--ink)"}`}
              >
                <span className="flex w-9 flex-none items-center justify-center text-(--ink)">
                  <FormatOutline choice={c} largestCm={largest} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b>{l.name || l.size}</b>
                  <span className="text-[11px] text-(--muted)">{[l.name ? l.size : "", l.pieces].filter(Boolean).join(" · ")}</span>
                </span>
                {c.price != null ? <span className="flex-none text-[12px] font-bold">{c.price}</span> : null}
              </button>
            );
          }
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              aria-label={c.disabled ? (c.disabledLabel ?? c.label) : undefined}
              disabled={c.disabled}
              data-puzzle-size={c.shape ?? c.key}
              onClick={() => (on ? undefined : onChange(c.key))}
              className={`flex min-h-[124px] min-w-0 flex-col items-center justify-start gap-1 rounded-xl border-[1.5px] px-1.5 pt-2.5 pb-2 text-center text-[13px] leading-snug disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-(--gold) bg-[#faf3dc]" : "border-(--line2) bg-white hover:border-(--ink)"}`}
            >
              <span className="flex h-[38px] items-end justify-center text-(--ink)">
                <FormatOutline choice={c} largestCm={largest} />
              </span>
              <b className="max-w-full break-words">{l.name || l.size}</b>
              {l.name ? <span className="text-[11px] text-(--muted)">{l.size}</span> : null}
              {l.pieces ? <span className="text-[11px] text-(--muted)">{l.pieces}</span> : null}
              {c.price != null ? <span className="mt-auto text-[12px] font-bold">{c.price}</span> : null}
            </button>
          );
        })}
      </div>
      {note ? <p className="m-0 text-xs leading-snug text-(--muted)">{note}</p> : null}
    </div>
  );
}

/**
 * A puzzle format that has no photos yet, drawn: its outline at the blank's
 * proportions with the cut of its pieces, the size under it. Laid over the
 * empty first picture of the product gallery.
 */
export function PuzzleOutlinePicture({ variant }: { variant: { label: string; blankCm?: { widthCm: number; heightCm: number }; printCm?: { widthCm: number; heightCm: number }; shape?: PuzzleShape; pieces?: number } }) {
  const b = variant.blankCm ?? variant.printCm ?? { widthCm: 3, heightCm: 4 };
  const side = 300;
  const k: number = (side * 0.72) / Math.max(b.widthCm, b.heightCm);
  const w: number = b.widthCm * k;
  const h: number = b.heightCm * k;
  const x: number = (side - w) / 2;
  const y: number = (side - h) / 2 - 10;
  const { cols, rows } = puzzleGrid(w, h, variant.pieces ?? PUZZLE_PIECES, variant.shape ?? null);
  const clip = `puzzle-outline-${variant.shape ?? "rect"}`;
  const outline = variant.shape === "heart" ? <path d={heartSvgPath(x, y, w, h)} /> : <rect x={x} y={y} width={w} height={h} rx={3} />;
  const l = puzzleFormatLabel(variant.label);
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" data-shop-puzzle-outline={variant.shape ?? "rect"}>
      <svg viewBox={`0 0 ${side} ${side}`} className="h-full w-full" role="img" aria-label={variant.label}>
        <defs>
          <clipPath id={clip}>{outline}</clipPath>
        </defs>
        <g fill="#ffffff" stroke="none" style={{ filter: "drop-shadow(0 4px 8px rgba(20,33,61,0.18))" }}>
          {outline}
        </g>
        <g clipPath={`url(#${clip})`} stroke="rgba(20,33,61,0.16)" strokeWidth={0.8}>
          {Array.from({ length: cols - 1 }, (_, i) => (
            <line key={`c${i}`} x1={x + ((i + 1) * w) / cols} y1={y} x2={x + ((i + 1) * w) / cols} y2={y + h} />
          ))}
          {Array.from({ length: rows - 1 }, (_, i) => (
            <line key={`r${i}`} x1={x} y1={y + ((i + 1) * h) / rows} x2={x + w} y2={y + ((i + 1) * h) / rows} />
          ))}
        </g>
        <g fill="none" stroke="rgba(20,33,61,0.45)" strokeWidth={1.4}>
          {outline}
        </g>
        <text x={side / 2} y={y + h + 26} textAnchor="middle" fontSize={13} fontWeight={700} fill="rgba(20,33,61,0.7)">
          {[l.size, l.pieces].filter(Boolean).join(" · ")}
        </text>
      </svg>
    </div>
  );
}
