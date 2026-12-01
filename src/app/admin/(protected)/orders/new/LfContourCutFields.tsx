"use client";

import { useState } from "react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import type { LfContourCutInput, LfContourCutShape } from "@/lib/largeFormat/lfContourCutTypes";
import {
  defaultLfContourCut,
  LF_CONTOUR_CUT_DEFAULT_RADIUS_MM,
  LF_CONTOUR_CUT_HINT_RU,
  LF_CONTOUR_CUT_SHAPE_RU,
  withLfContourCutShape,
} from "./lfContourCutWizard";

const SHAPES: readonly LfContourCutShape[] = ["rect", "rounded", "traced"];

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
  const [radiusStr, setRadiusStr] = useState<string>(String(value?.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM));
  return (
    <div className="space-y-1.5 rounded-md border border-gray-200 bg-gray-50/60 px-2 py-1.5" data-testid="lf-contour-cut">
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-800">
        <input
          type="checkbox"
          className="size-4 accent-gold"
          checked={value != null}
          onChange={(e) => onChange(e.target.checked ? defaultLfContourCut() : null)}
        />
        Резка по контуру
      </label>
      {value ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <MenuSelect<LfContourCutShape>
              className="min-w-[11rem] flex-1"
              value={value.shape}
              options={SHAPES.map((shape) => ({
                value: shape,
                label: shape === "rounded" ? `${LF_CONTOUR_CUT_SHAPE_RU.rounded} (радиус мм)` : LF_CONTOUR_CUT_SHAPE_RU[shape],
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
                  aria-label="Радиус скругления, мм"
                  className="w-14 rounded-md border border-gray-300 px-1.5 py-0.5 text-center text-sm tabular-nums"
                  value={radiusStr}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/[^\d.,]/g, "");
                    setRadiusStr(raw);
                    const mm = Number.parseFloat(raw.replace(",", "."));
                    if (Number.isFinite(mm) && mm > 0 && mm <= 100) onChange({ ...value, radiusMm: mm });
                  }}
                />
                мм
              </label>
            ) : null}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
            <input
              type="checkbox"
              className="size-4 accent-gold"
              checked={value.outline}
              onChange={(e) => onChange({ ...value, outline: e.target.checked })}
            />
            Чёрная обводка
          </label>
          <p className="text-[11px] leading-snug text-gray-500">{LF_CONTOUR_CUT_HINT_RU}</p>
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
}: {
  names: readonly string[];
  missingCount: number;
  notLargeFormat: boolean;
}) {
  const shown =
    names.length <= 4 ? names.join(", ") : `${names.slice(0, 3).join(", ")} … ${names[names.length - 1]}`;
  return (
    <div className="ml-7 space-y-0.5 text-[11px] leading-snug" data-testid="lf-bulk-slot">
      <p className="truncate text-gray-500" title={names.join("\n")}>
        {shown}
      </p>
      <p className="text-gray-500">Каждый файл — 1 шт., один размер на всю позицию.</p>
      {missingCount > 0 ? (
        <p className="font-medium text-amber-700">Нет в хранилище: {missingCount} — загрузите пакет заново.</p>
      ) : null}
      {notLargeFormat ? (
        <p className="font-medium text-red-600">«Пакет файлов» — только для широкоформатной печати.</p>
      ) : null}
    </div>
  );
}
