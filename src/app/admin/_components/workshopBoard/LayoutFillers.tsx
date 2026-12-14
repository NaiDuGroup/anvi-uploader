"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Layers, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import { LibrarySheet } from "@/app/admin/_components/library/LibrarySheet";
import { ThumbImage } from "@/app/admin/_components/library/LibraryThumb";
import { fillerNumber, fillerSizeText, fillerThumbUrl } from "@/app/admin/_components/library/fillers/fillersClient";
import { fillerCapacity, type FillerPiece } from "@/lib/lfFillers/fillerPack";
import { lfFillerMarginCm } from "@/lib/lfFillers/fillerTypes";
import { useLanguageStore } from "@/stores/useLanguageStore";
import type { FillerDownloadStatus, LayoutFillers } from "./useLayoutFillers";

const FILLER_COLOR = { fill: "#ecfdf5", line: "#6ee7b7", stroke: "#047857", text: "#064e3b" };

/** Filler tiles in the layout preview: hatched green with a dashed edge, «Склад» + title. */
export function FillerTiles({
  fillers,
  leftMarginCm,
  baseFontCm,
  onSelect,
}: {
  fillers: LayoutFillers;
  leftMarginCm: number;
  baseFontCm: number;
  onSelect: (tileId: string) => void;
}) {
  const d = useLanguageStore((s) => s.t.lfFillers);
  if (fillers.pieces.length === 0 || !fillers.kind) return null;
  const margin = lfFillerMarginCm(fillers.kind);
  return (
    <g data-testid="lf-fillers">
      <defs>
        <pattern id="lfFillerHatch" patternUnits="userSpaceOnUse" width={3} height={3} patternTransform="rotate(45)">
          <rect width={3} height={3} fill={FILLER_COLOR.fill} />
          <rect width={0.7} height={3} fill={FILLER_COLOR.line} opacity={0.55} />
        </pattern>
      </defs>
      {fillers.pieces.map((p) => {
        const x = p.xCm + leftMarginCm;
        const title = fillers.designById.get(p.designId)?.title ?? p.label;
        const short = Math.min(p.widthCm, p.heightCm);
        // The title is cut to the tile: about 0.55 of the font size per letter.
        const font = Math.min(baseFontCm, p.heightCm * 0.2, p.widthCm * 0.14);
        const room = Math.max(3, Math.floor((p.widthCm - 1) / (font * 0.8 * 0.56)));
        const shown = title.length > room ? `${title.slice(0, room - 1)}…` : title;
        const select = fillers.editable ? () => onSelect(p.tileId) : undefined;
        return (
          <g
            key={p.tileId}
            data-testid="lf-filler-tile"
            role={select ? "button" : undefined}
            tabIndex={select ? 0 : undefined}
            aria-label={select ? d.tileAria(title) : `${d.stock}: ${title}`}
            style={select ? { cursor: "pointer" } : undefined}
            onClick={select}
            onKeyDown={(e) => {
              if (select && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                select();
              }
            }}
          >
            <title>{`${d.stock}: ${title}`}</title>
            <rect
              x={x}
              y={p.yCm}
              width={p.widthCm}
              height={p.heightCm}
              fill="url(#lfFillerHatch)"
              stroke={FILLER_COLOR.stroke}
              strokeWidth={0.5}
              strokeDasharray="1.6 0.9"
              rx={0.4}
            />
            {margin > 0 && (
              <rect
                x={x + margin}
                y={p.yCm + margin}
                width={p.widthCm - 2 * margin}
                height={p.heightCm - 2 * margin}
                fill="none"
                stroke={FILLER_COLOR.stroke}
                strokeWidth={0.25}
                strokeDasharray="0.8 0.8"
              />
            )}
            {short >= 5 && (
              <g
                fill={FILLER_COLOR.text}
                textAnchor="middle"
                fontFamily="system-ui, sans-serif"
                style={{ userSelect: "none", pointerEvents: "none" }}
              >
                <text x={x + p.widthCm / 2} y={p.yCm + p.heightCm / 2 - font * 0.2} fontSize={font} fontWeight="700">
                  {d.stock}
                </text>
                <text x={x + p.widthCm / 2} y={p.yCm + p.heightCm / 2 + font} fontSize={font * 0.8}>
                  {shown}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

const STATUS_TEXT = {
  none: "notDownloaded",
  partial: "partsNotDownloaded",
  changed: "changedAfterDownload",
} as const satisfies Record<Exclude<FillerDownloadStatus, "full">, string>;

/** «Остатки рулона»: fill, how much is empty / filled, count after printing. */
export function FillersPanel({ fillers, disabled }: { fillers: LayoutFillers; disabled: boolean }) {
  const { t } = useLanguageStore();
  const d = t.lfFillers;
  const locale = t.library.meta.numberLocale;
  if (!fillers.kind || !fillers.areas) return null;
  const { pieces, areas, notice, countResult: counted, ask, downloadStatus, locked } = fillers;
  const has = pieces.length > 0;
  const m2 = (v: number) => fillerNumber(v, locale, 2);
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  const noticeText =
    notice === null
      ? null
      : typeof notice === "object"
        ? notice.error
        : notice === "layout_changed"
          ? d.layoutChanged
          : notice === "no_designs"
            ? d.reasonNoDesigns(d.kinds[fillers.kind])
            : notice === "limits_reached"
              ? d.reasonLimits
              : d.reasonNothingFits;

  return (
    <section className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-[12px] text-gray-700" data-testid="lf-fillers-panel">
      <p className="flex items-center gap-1.5 font-semibold text-gray-800">
        <Layers className="h-4 w-4 text-emerald-700" aria-hidden />
        {d.panelTitle}
      </p>
      {disabled ? null : (
        <p data-testid="lf-fillers-free">{d.free(m2(areas.freeM2), Math.round(areas.freePct))}</p>
      )}
      {has ? (
        <p className="font-medium text-emerald-800" data-testid="lf-fillers-filled">
          {d.filled(m2(areas.filledM2), Math.round(areas.filledPct), pieces.length)}
        </p>
      ) : null}
      {noticeText ? (
        <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-amber-900" role="status" data-testid="lf-fillers-notice">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {noticeText}
            {notice === "no_designs" ? (
              <>
                {" "}
                <Link href="/admin/library?tab=fillers" target="_blank" className="font-semibold underline">
                  {d.addDesigns}
                </Link>
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {locked ? null : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void fillers.fill()} disabled={disabled || fillers.filling || fillers.counting} data-testid="lf-fillers-fill">
            {fillers.filling ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {fillers.filling ? d.filling : has ? d.fillMore : d.fill}
          </Button>
          {has ? (
            <Button type="button" variant="outline" onClick={fillers.clear} disabled={fillers.counting} data-testid="lf-fillers-clear">
              {d.clearAll}
            </Button>
          ) : null}
        </div>
      )}
      {has && !locked ? (
        <>
          <p className="text-[11px] text-gray-500">{d.hint}</p>
          {downloadStatus === "changed" || downloadStatus === "partial" ? (
            <p className="font-medium text-amber-800" data-testid="lf-fillers-download-warning">
              {d[STATUS_TEXT[downloadStatus]]}
            </p>
          ) : null}
          <Button
            type="button"
            // Stands out only when the downloaded PDF is what will be counted.
            variant={downloadStatus === "full" ? "default" : "outline"}
            className="w-full"
            onClick={fillers.count} disabled={fillers.counting || fillers.filling} data-testid="lf-fillers-printed">
            {fillers.counting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
            {fillers.counting ? d.printing : d.printed}
          </Button>
        </>
      ) : null}
      {fillers.countError ? (
        <p role="alert" className="font-medium text-red-700" data-testid="lf-fillers-count-error">
          {fillers.countError}
        </p>
      ) : null}
      {counted ? (
        <div className="rounded-lg border border-emerald-300 bg-white px-2.5 py-2 text-emerald-900" role="status" data-testid="lf-fillers-counted">
          <p className="font-semibold">{counted.alreadyCounted ? d.countedBefore(counted.pieces) : d.counted(counted.pieces)}</p>
          <ul className="mt-0.5 text-[11px]">
            {counted.items.map((i) => (
              <li key={i.designId}>
                {d.countedRow(i.title, i.pieces, i.onShelf, i.stockLimit)}
                {i.onShelf > i.stockLimit ? <span className="text-amber-800">{` (${d.overLimit})`}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {locked ? (
        <>
          <p className="text-[11px] text-gray-500">{d.countedLocked}</p>
          <Button type="button" variant="outline" onClick={fillers.clear} data-testid="lf-fillers-clear">
            {d.clearAll}
          </Button>
        </>
      ) : null}
      {fillers.pending.length > 0 ? (
        <div className="space-y-1.5 border-t border-emerald-200 pt-2" data-testid="lf-fillers-pending">
          <p className="font-semibold text-gray-800">{d.pendingTitle}</p>
          {fillers.pending.map((p) => (
            <div key={p.request.printId} className="rounded-lg border border-gray-200 bg-white px-2.5 py-2">
              <p className="text-[11px]">
                {d.pendingText(when(p.savedAt), p.request.materialLabel, p.request.items.reduce((n, i) => n + i.pieces, 0))}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Button type="button" onClick={() => fillers.countPending(p)} disabled={fillers.counting}>
                  {d.printed}
                </Button>
                <Button type="button" variant="outline" onClick={() => fillers.dropPending(p)} disabled={fillers.counting}>
                  {d.pendingDrop}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <AdminConfirmDialog
        open={ask !== null}
        title={ask?.why === "repeat" ? d.repeatTitle : d.confirmAnywayTitle}
        description={
          ask?.why === "repeat"
            ? d.repeatText(ask.countedAt ? when(ask.countedAt) : "", ask.countedBy ?? null)
            : downloadStatus === "full"
              ? ""
              : d[STATUS_TEXT[downloadStatus]]
        }
        confirmLabel={ask?.why === "repeat" ? d.repeatConfirm : d.confirmAnyway}
        cancelLabel={d.cancel}
        confirmVariant="default"
        initialFocus="cancel"
        tone="neutral"
        busy={fillers.counting}
        onConfirm={fillers.confirmAsk}
        onClose={fillers.cancelAsk}
      />
    </section>
  );
}

/** Click on a filler tile: remove it, or put another design that fits this spot. */
export function FillerTileDialog({ fillers, tileId, onClose }: { fillers: LayoutFillers; tileId: string; onClose: () => void }) {
  const { t } = useLanguageStore();
  const d = t.lfFillers;
  const locale = t.library.meta.numberLocale;
  const [options] = useState(() => fillers.replacementsFor(tileId));
  const current = fillers.pieces.find((p) => p.tileId === tileId);
  const design = current ? fillers.designById.get(current.designId) : undefined;
  if (!current) return null;
  const pick = (piece: FillerPiece) => {
    fillers.replace(piece);
    onClose();
  };
  return (
    <LibrarySheet
      title={d.tileTitle}
      icon={<Layers className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden />}
      onClose={onClose}
      testId="lf-filler-dialog"
    >
      <div className="space-y-4 pb-2">
        <div className="flex items-center gap-3">
          {design ? (
            <ThumbImage src={fillerThumbUrl(design.id)} fileName={design.fileName} className="h-20 w-20 shrink-0 rounded-lg border border-gray-200" />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-gray-900">{design?.title ?? current.label}</p>
            {design ? (
              <p className="text-xs text-gray-600">
                {fillerSizeText(d, locale, design)} · {d.shelf(design.onShelf, design.stockLimit)}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            data-testid="lf-filler-remove"
            onClick={() => {
              fillers.remove(tileId);
              onClose();
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {d.remove}
          </Button>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-gray-800">{d.replaceWith}</p>
          {options.length === 0 ? (
            <p className="text-sm text-gray-500">{d.noReplacement}</p>
          ) : (
            <ul className="space-y-1.5">
              {options.map(({ design: option, piece }) => {
                const full = fillers.designById.get(option.id)!;
                const onLayout = fillers.pieces.filter((p) => p.designId === option.id).length;
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      onClick={() => pick(piece)}
                      data-testid="lf-filler-option"
                      className="flex w-full items-center gap-3 rounded-lg border border-gray-200 bg-white p-2 text-left hover:border-emerald-400 hover:bg-emerald-50"
                    >
                      <ThumbImage src={fillerThumbUrl(full.id)} fileName={full.fileName} className="h-12 w-12 shrink-0 rounded border border-gray-100" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-gray-900">{full.title}</span>
                        <span className="block text-xs text-gray-500">
                          {fillerSizeText(d, locale, full)} · {d.leftToPrint(fillerCapacity(option, onLayout))}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </LibrarySheet>
  );
}
