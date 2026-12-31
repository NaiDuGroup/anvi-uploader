"use client";

import { useEffect, useRef, useState } from "react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import type { LfContourCutInput, LfContourCutShape } from "@/lib/largeFormat/lfContourCutTypes";
import { LF_CONTOUR_CUT_DEFAULT_INSET_MM, LF_CONTOUR_CUT_MAX_INSET_MM } from "@/lib/largeFormat/lfContourCut";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  LF_CONTOUR_CUT_DEFAULT_RADIUS_MM,
  reTickedLfContourCut,
  lfContourCutShapeLabel,
  withLfContourCutShape,
} from "./lfContourCutWizard";

const SHAPES: readonly LfContourCutShape[] = ["traced", "rect", "rounded"];

/** Last cut settings used in this browser session (any row): a re-ticked box starts from them. */
let sessionLastCut: LfContourCutInput | null = null;

/**
 * «Резка по контуру» of a large-format row (ORACAL MATT / GLOSS): the
 * checkbox, then the cut shape (radius for a rounded one) and «Чёрная обводка».
 */
export function LfContourCutFields({
  value,
  onChange,
}: {
  value: LfContourCutInput | null;
  onChange: (next: LfContourCutInput | null) => void;
}) {
  const c = useLanguageStore((s) => s.t.admin.newOrderPage.lfContourCut);
  const [radiusStr, setRadiusStr] = useState<string>(String(value?.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM));
  const [insetStr, setInsetStr] = useState<string>(String(value?.insetMm ?? LF_CONTOUR_CUT_DEFAULT_INSET_MM));
  // Unticking keeps the shape / radius / inset / outline: ticking again restores them.
  const rowLastRef = useRef<LfContourCutInput | null>(value);
  useEffect(() => {
    if (value) {
      rowLastRef.current = value;
      sessionLastCut = value;
    }
  }, [value]);
  return (
    <div className="space-y-1.5 rounded-md border border-gray-200 bg-gray-50/60 px-2 py-1.5" data-testid="lf-contour-cut">
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-800">
        <input
          type="checkbox"
          className="size-4 accent-gold"
          checked={value != null}
          onChange={(e) => {
            if (!e.target.checked) {
              onChange(null);
              return;
            }
            const next = reTickedLfContourCut(rowLastRef.current, sessionLastCut);
            setRadiusStr(String(next.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM));
            setInsetStr(String(next.insetMm ?? LF_CONTOUR_CUT_DEFAULT_INSET_MM));
            onChange(next);
          }}
        />
        {c.checkbox}
      </label>
      {value ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <MenuSelect<LfContourCutShape>
              ariaLabel={c.checkbox}
              className="min-w-[11rem] flex-1"
              value={value.shape}
              options={SHAPES.map((shape) => ({
                value: shape,
                label: shape === "rounded" ? `${c.shapeRounded} ${c.radiusSuffix}` : lfContourCutShapeLabel(shape, c),
              }))}
              onChange={(shape) => {
                const next = withLfContourCutShape(value, shape);
                if (next.radiusMm != null) setRadiusStr(String(next.radiusMm));
                onChange(next);
              }}
            />
            {value.shape === "rounded" ? (
              <label className="flex items-center gap-1 text-xs text-gray-600">
                R
                <input
                  inputMode="decimal"
                  aria-label={c.radiusAria}
                  className="w-14 rounded-md border border-gray-300 px-1.5 py-0.5 text-center text-sm tabular-nums"
                  value={radiusStr}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d.,]/g, "");
                    setRadiusStr(raw);
                    const mm = Number.parseFloat(raw.replace(",", "."));
                    if (Number.isFinite(mm) && mm > 0 && mm <= 100) onChange({ ...value, radiusMm: mm });
                  }}
                />
                {c.mm}
              </label>
            ) : null}
            <label className="flex items-center gap-1 text-xs text-gray-600">
              {c.inset}
              <input
                inputMode="decimal"
                aria-label={c.insetAria}
                data-testid="lf-contour-cut-inset"
                className="w-12 rounded-md border border-gray-300 px-1.5 py-0.5 text-center text-sm tabular-nums"
                value={insetStr}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d.,]/g, "");
                  setInsetStr(raw);
                  const mm = Number.parseFloat(raw.replace(",", "."));
                  if (Number.isFinite(mm) && mm >= 0 && mm <= LF_CONTOUR_CUT_MAX_INSET_MM) onChange({ ...value, insetMm: mm });
                }}
              />
              {c.mm}
            </label>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
            <input
              type="checkbox"
              className="size-4 accent-gold"
              checked={value.outline}
              onChange={(e) => onChange({ ...value, outline: e.target.checked })}
            />
            {c.outline}
          </label>
          {value.shape === "traced" ? (
            <p className="text-[11px] leading-snug text-gray-600" data-testid="lf-contour-cut-traced-hint">
              {c.tracedHint}
            </p>
          ) : null}
          <p className="text-[11px] leading-snug text-gray-500">{c.hint}</p>
        </>
      ) : null}
    </div>
  );
}

/** Under a «Пакет файлов» row's name: first and last file names, gone / wrong-type notes. */
export function LfBulkSlotNote({
  names,
  missingCount,
  notLargeFormat,
  pooledSticker = false,
  ownCopiesPieces = null,
}: {
  names: readonly string[];
  missingCount: number;
  notLargeFormat: boolean;
  /** Sticker «Пакет файлов»: copies per file are in the row's table, not «1 шт. each». */
  pooledSticker?: boolean;
  /** Pack of a stored cut line whose files have their own copies: the pieces of all of them. */
  ownCopiesPieces?: number | null;
}) {
  const c = useLanguageStore((s) => s.t.admin.newOrderPage.lfBulk);
  const shown =
    names.length <= 4 ? names.join(", ") : `${names.slice(0, 3).join(", ")} … ${names[names.length - 1]}`;
  return (
    <div className="ml-7 space-y-0.5 text-[11px] leading-snug" data-testid="lf-bulk-slot">
      <p className="truncate text-gray-500" title={names.join("\n")}>
        {shown}
      </p>
      {pooledSticker ? null : (
        <p className="text-gray-500">{ownCopiesPieces != null ? c.ownCopiesNote(ownCopiesPieces) : c.eachFileNote}</p>
      )}
      {missingCount > 0 ? (
        <p className="font-medium text-amber-700">{c.missing(missingCount)}</p>
      ) : null}
      {notLargeFormat ? (
        <p className="font-medium text-red-600">{c.lfOnly}</p>
      ) : null}
    </div>
  );
}
