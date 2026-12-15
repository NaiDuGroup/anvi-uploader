"use client";

import { studioPuzzleT } from "@/lib/studio/i18n.puzzle";
import { pillowToFormat } from "@/lib/studio/pillowFormat";
import { PUZZLE_FORMATS, puzzleFormatOf, puzzleSpecs, type PuzzleFormat } from "@/lib/studio/surfaces";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import type { StudioEditorApi } from "./StudioApp";

/** «29 × 40,5 см» of the blank (the print file without its bleed), in the language of the page. */
export function puzzleBlankText(spec: { widthMm: number; heightMm: number; bleedMm: number }, lang: StudioEditorApi["lang"]): string {
  const b: number = Math.max(0, spec.bleedMm) * 2;
  return shopCmSizeText((spec.widthMm - b) / 10, (spec.heightMm - b) / 10, lang);
}

/** Lying or upright: the same print file turned; the design is shared out over it anew (a full photo still fills it). */
export function StudioPuzzleFormat({ api, stacked = false }: { api: StudioEditorApi; /** One under the other (the narrow tool panel). */ stacked?: boolean }) {
  const t = studioPuzzleT(api.lang);
  const now: PuzzleFormat = puzzleFormatOf(api.specs[0]);
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-studio-puzzle-formats={now}>
      <b className="text-sm">{t("format")}</b>
      <div role="group" aria-label={t("format")} className={`grid max-w-[460px] gap-1.5 ${stacked ? "" : "grid-cols-2"}`}>
        {PUZZLE_FORMATS.map((f) => {
          const specs = puzzleSpecs(api.specs, f);
          const spec = specs[0]!;
          const on: boolean = f === now;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              data-studio-puzzle-format={f}
              onClick={() => (on ? undefined : api.setDoc(pillowToFormat(api.doc, specs)))}
              className={`flex min-h-12 min-w-0 items-center gap-2.5 rounded-xl border-[1.5px] px-3 py-2 text-left text-sm font-bold ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink) hover:border-(--ink)"}`}
            >
              <span aria-hidden="true" className="flex h-5 w-5 flex-none items-center justify-center">
                <span className="rounded-[2px] border-2 border-current" style={{ width: (20 * spec.widthMm) / Math.max(spec.widthMm, spec.heightMm), height: (20 * spec.heightMm) / Math.max(spec.widthMm, spec.heightMm) }} />
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span>{t(f)}</span>
                <span className={`text-[11px] font-semibold ${on ? "text-white/80" : "text-(--muted)"}`}>{puzzleBlankText(spec, api.lang)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="m-0 text-xs leading-snug text-(--muted)">{t("formatNote")}</p>
    </div>
  );
}

/** What is cut off at the edge of the puzzle (start, form and «Проверка»). */
export function StudioPuzzleEdgeNote({ api }: { api: StudioEditorApi }) {
  const mm: number = Math.round(Math.max(0, api.spec.bleedMm) * 10) / 10;
  if (!(mm > 0)) return null;
  return (
    <p className="m-0 text-xs leading-snug text-(--muted)" data-studio-puzzle-edge>
      {studioPuzzleT(api.lang)("edgeNote", { mm: String(mm).replace(".", api.lang === "en" ? "." : ",") })}
    </p>
  );
}
