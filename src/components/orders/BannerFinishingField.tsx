"use client";

import type { ReactNode } from "react";
import {
  computeLfFinishing,
  LF_EDGES,
  LF_EYELET_COUNT_MAX,
  LF_EYELET_MDL,
  LF_HEM_PER_METER_MDL,
  LF_POCKET_PER_METER_MDL,
} from "@/lib/largeFormat/lfFinishing";
import {
  lfEyeletsCountText,
  lfEyeletsMode,
  lfFinishingRowProblem,
  withLfEyeletCountText,
  withLfEyeletSpacing,
  withLfEyeletsMode,
  withLfHem,
  withLfPocketToggled,
  type LfFinishingRow,
} from "@/lib/largeFormat/lfFinishingWizard";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

const MODES = ["none", "corners", "spacing", "count"] as const;
const SPACINGS_CM: readonly number[] = [30, 40, 50];

function Chip({
  active,
  onClick,
  testId,
  children,
}: {
  active: boolean;
  onClick: () => void;
  testId: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "rounded-md border px-2 py-1 text-xs font-medium transition-colors max-sm:min-h-9",
        active ? "border-gold bg-amber-50 text-amber-950" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
      )}
    >
      {children}
    </button>
  );
}

/**
 * «Отделка баннера» of a large-format row: eyelets (an answer is required),
 * hem and pockets, with the price of each part for the whole line.
 */
export function BannerFinishingField({
  row,
  size,
  quantity,
  untouched = false,
  onChange,
}: {
  row: LfFinishingRow;
  /** Null while the size is not filled in: no sums yet. */
  size: { widthCm: number; heightCm: number } | null;
  quantity: number;
  /** Position not started yet: the missing answer is not shown as an error. */
  untouched?: boolean;
  onChange: (next: Required<LfFinishingRow>) => void;
}) {
  const c = useLanguageStore((s) => s.t.bannerFinishing);
  const locale = useLanguageStore((s) => s.locale);
  const num = (n: number): string => {
    const s = String(Math.round(n * 100) / 100);
    return locale === "en" ? s : s.replace(".", ",");
  };
  const mode = lfEyeletsMode(row);
  const problem = untouched ? null : lfFinishingRowProblem(row);
  const finishing = row.lfExtras?.finishing ?? null;
  const eyelets = finishing?.eyelets;
  const spacingCm: number | null = eyelets?.mode === "spacing" ? eyelets.spacingCm : null;
  const data = size ? computeLfFinishing(finishing, size.widthCm, size.heightCm, quantity) : null;
  const pieces: string = quantity > 1 ? ` × ${c.pieces(quantity)}` : "";
  const label = { none: c.none, corners: c.corners, spacing: c.perimeter, count: c.count };
  return (
    <div
      className={cn(
        "space-y-2 rounded-md border px-2 py-2",
        problem ? "border-red-300 bg-red-50/50" : "border-gray-200 bg-gray-50/60",
      )}
      data-testid="banner-finishing"
    >
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-gray-600">
          {c.eyelets} <span className="text-red-600" aria-hidden>*</span>
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={c.eyelets}>
          {MODES.map((m) => (
            <Chip key={m} active={mode === m} testId={`eyelets-${m}`} onClick={() => onChange(withLfEyeletsMode(row, m))}>
              {label[m]}
            </Chip>
          ))}
        </div>
        {mode === "spacing" ? (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={c.spacing}>
            <span className="text-[11px] text-gray-600">{c.spacing}</span>
            {/* A storefront line may carry another step (30…50 cm): shown as it is. */}
            {[...new Set([...SPACINGS_CM, ...(spacingCm != null ? [spacingCm] : [])])]
              .sort((a, b) => a - b)
              .map((cm) => (
                <Chip
                  key={cm}
                  active={spacingCm === cm}
                  testId={`eyelets-spacing-${cm}`}
                  onClick={() => onChange(withLfEyeletSpacing(row, cm))}
                >
                  {c.cm(cm)}
                </Chip>
              ))}
          </div>
        ) : null}
        {mode === "count" ? (
          <label className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
            {c.countLabel}
            <input
              inputMode="numeric"
              data-testid="eyelets-count-input"
              className="w-16 rounded-md border border-gray-300 bg-white px-1.5 py-1 text-center text-sm tabular-nums max-sm:min-h-9"
              value={lfEyeletsCountText(row)}
              onChange={(e) => onChange(withLfEyeletCountText(row, e.target.value))}
            />
          </label>
        ) : null}
        {problem ? (
          <p className="text-[11px] font-medium text-red-600" role="alert" data-testid="eyelets-problem">
            {problem === "eyelets_required" ? c.required : c.countRequired(LF_EYELET_COUNT_MAX)}
          </p>
        ) : null}
        {data?.eyelets ? (
          <p className="text-[11px] tabular-nums text-gray-600" data-testid="eyelets-sum">
            {c.pcs(data.eyelets.countPerPiece)}
            {pieces} × {num(LF_EYELET_MDL)} = {data.eyelets.totalMdl} MDL
          </p>
        ) : null}
      </div>
      <div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-gray-800">
          <input
            type="checkbox"
            className="size-4 accent-gold"
            data-testid="banner-hem"
            checked={finishing?.hem === true}
            onChange={(e) => onChange(withLfHem(row, e.target.checked))}
          />
          {c.hem}
          <span className="font-normal text-gray-500">{c.perMeter(LF_HEM_PER_METER_MDL)}</span>
        </label>
        {data?.hem ? (
          <p className="mt-1 text-[11px] tabular-nums text-gray-600" data-testid="hem-sum">
            {c.meters(num(data.hem.metersPerPiece))}
            {pieces} × {LF_HEM_PER_METER_MDL} = {data.hem.totalMdl} MDL
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-gray-600">
          {c.pockets} <span className="font-normal text-gray-500">{c.perMeter(LF_POCKET_PER_METER_MDL)}</span>
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={c.pockets}>
          {LF_EDGES.map((edge) => (
            <Chip
              key={edge}
              active={finishing?.pockets?.includes(edge) === true}
              testId={`pocket-${edge}`}
              onClick={() => onChange(withLfPocketToggled(row, edge))}
            >
              {c.edges[edge]}
            </Chip>
          ))}
        </div>
        {data?.pockets ? (
          <p className="text-[11px] tabular-nums text-gray-600" data-testid="pockets-sum">
            {c.meters(num(data.pockets.metersPerPiece))}
            {pieces} × {LF_POCKET_PER_METER_MDL} = {data.pockets.totalMdl} MDL
          </p>
        ) : null}
      </div>
      {data ? (
        <p className="border-t border-gray-200 pt-1.5 text-xs font-semibold tabular-nums text-gray-900" data-testid="finishing-total">
          {c.total(data.totalMdl)}
        </p>
      ) : null}
    </div>
  );
}
