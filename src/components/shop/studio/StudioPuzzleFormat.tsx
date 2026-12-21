"use client";

import { studioFlatT, studioPuzzleT } from "@/lib/studio/i18n.puzzle";
import { pillowToFormat, puzzleIntoSafe } from "@/lib/studio/pillowFormat";
import { PUZZLE_FORMATS, puzzleCanTurn, puzzleFormatOf, puzzleSpecs, type PuzzleFormat } from "@/lib/studio/surfaces";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import { formatPrice } from "@/lib/storefront/format";
import { inStock } from "@/lib/storefront/stock";
import type { PuzzleFormatChoice } from "@/lib/puzzle/puzzleFormats";
import type { ShopVariant } from "@/lib/storefront/types";
import { useShopLang } from "@/components/shop/ShopLangProvider";
import { PuzzleFormatCards } from "@/components/shop/PuzzleFormatCards";
import type { StudioEditorApi } from "./StudioApp";
import { useStudioHost } from "./StudioHost";

/** «29 × 40,5 см» of the blank (the print file without its bleed), in the language of the page. */
export function puzzleBlankText(spec: { widthMm: number; heightMm: number; bleedMm: number }, lang: StudioEditorApi["lang"]): string {
  const b: number = Math.max(0, spec.bleedMm) * 2;
  return shopCmSizeText((spec.widthMm - b) / 10, (spec.heightMm - b) / 10, lang);
}

/**
 * The puzzle's formats (classic, heart, magnetic) as cards with size, pieces
 * and price: another one is another print file, the design is laid out on it
 * anew (`puzzleToSize`, StudioApp). Nothing with one format only.
 */
function StudioPuzzleSizes({ api, stacked }: { api: StudioEditorApi; stacked: boolean }) {
  const walkIn = useStudioHost()?.walkIn;
  const { t: shopT } = useShopLang();
  const t = studioPuzzleT(api.lang);
  const { variants } = api.product;
  if (variants.length < 2) return null;
  const choices: PuzzleFormatChoice[] = variants.map((v: ShopVariant) => {
    // Sold out on anvi.md: named, not to be picked. On a walk-in page the order waits for the stock.
    const gone: boolean = !walkIn && !inStock(v.stock);
    const price: number | null = !walkIn ? v.price : walkIn.hidePrice ? null : (walkIn.priceOf(v, 1, 1)?.total ?? null);
    return {
      key: v.id,
      label: v.label,
      blankCm: v.blankCm ?? v.printCm ?? null,
      shape: v.shape ?? null,
      price: price != null ? formatPrice(price, api.lang) : null,
      ...(gone ? { disabled: true, disabledLabel: shopT("optionOutOfStock", { name: v.label }) } : {}),
    };
  });
  return <PuzzleFormatCards title={t("size")} choices={choices} value={api.variant?.id ?? ""} onChange={api.setVariant} note={t("sizeNote")} stacked={stacked} />;
}

/**
 * The format, then lying or upright: the same print file turned; the design is shared out over it anew (a full
 * photo still fills it). A mouse pad has this switch alone. A heart only lies: no switch, its note instead.
 */
export function StudioPuzzleFormat({
  api,
  stacked = false,
  heartNote = true,
  heartLines = false,
}: {
  api: StudioEditorApi;
  /** One under the other (the narrow tool panel). */
  stacked?: boolean;
  /** The heart's note here (off where `StudioPuzzleEdgeNote` says it already). */
  heartNote?: boolean;
  /** Beside the editor, which draws the cut (red) and the safe heart (blue): the note names them. Elsewhere it does not. */
  heartLines?: boolean;
}) {
  const t = studioFlatT(api.kind, api.lang);
  const now: PuzzleFormat = puzzleFormatOf(api.specs[0]);
  const turns: boolean = puzzleCanTurn(api.specs[0]);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StudioPuzzleSizes api={api} stacked={stacked} />
      {turns ? (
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
                  // A template design stays inside the safe line of the file turned (the magnetic card's is wide).
                  onClick={() => (on ? undefined : api.setDoc(api.doc.templateId ? puzzleIntoSafe(pillowToFormat(api.doc, specs), specs) : pillowToFormat(api.doc, specs)))}
                  // «Горизонтально» fits on a 320 px phone.
                  className={`flex min-h-12 min-w-0 items-center gap-1.5 rounded-xl border-[1.5px] px-2 py-2 text-left text-[13px] font-bold min-[360px]:gap-2.5 min-[360px]:px-3 min-[360px]:text-sm ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink) hover:border-(--ink)"}`}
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
      ) : heartNote ? (
        <p className="m-0 rounded-xl bg-[#faf3dc] px-3 py-2 text-xs leading-snug font-semibold text-[#6b5910]" data-studio-puzzle-heart>
          {studioPuzzleT(api.lang)(heartLines ? "heartNote" : "heartNoteQuick")}
        </p>
      ) : null}
    </div>
  );
}

/** What is cut off at the edge of the puzzle or the mouse pad (start, form and «Проверка»); a heart: everything outside it (no lines drawn there). */
export function StudioPuzzleEdgeNote({ api }: { api: StudioEditorApi }) {
  const mm: number = Math.round(Math.max(0, api.spec.bleedMm) * 10) / 10;
  if (api.spec.shape === "heart") {
    return (
      <p className="m-0 text-xs leading-snug text-(--muted)" data-studio-puzzle-edge>
        {studioPuzzleT(api.lang)("heartNoteQuick")}
      </p>
    );
  }
  if (!(mm > 0)) return null;
  return (
    <p className="m-0 text-xs leading-snug text-(--muted)" data-studio-puzzle-edge>
      {studioFlatT(api.kind, api.lang)("edgeNote", { mm: String(mm).replace(".", api.lang === "en" ? "." : ",") })}
    </p>
  );
}
