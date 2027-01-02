"use client";

import { useId, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { ImageOff, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { parseAdminCopiesInput } from "./orderForms/PaperOrderForm";

/** One photo of a long line that is one row of the wizard. */
export interface PhotoPackItem {
  id: string;
  fileName: string;
  copies: number;
  /** Small picture of the stored file; null = a link. */
  thumb: string | null;
}

interface Row {
  copies: string;
  gone: boolean;
}

/**
 * «Фото по отдельности»: copies of each photo of a long line, and photos taken
 * out of it. Nothing is stored here — the caller gets what is left and it is
 * saved with the order. At least one photo stays: an empty position is deleted
 * as a row.
 */
export function PhotoPackDialog({
  photos,
  onDone,
  onClose,
}: {
  photos: readonly PhotoPackItem[];
  onDone: (left: { id: string; copies: number }[]) => void;
  onClose: () => void;
}): ReactElement {
  const t = useLanguageStore((s) => s.t);
  const c = t.photoCrop.staff.photoPack;
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<readonly Row[]>(() => photos.map((p) => ({ copies: String(p.copies), gone: false })));
  useDialogFocus(card, { open: true });
  useEscapeToClose(onClose, { topMost: true });
  useBodyScrollLock(true);

  const left = photos.flatMap((p, i) => (rows[i]!.gone ? [] : [{ id: p.id, copies: parseAdminCopiesInput(rows[i]!.copies) }]));
  const wrong: boolean = left.some((p) => p.copies === null);
  const pieces: number = left.reduce((n, p) => n + (p.copies ?? 0), 0);
  const change = (i: number, patch: Partial<Row>): void => setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-2 sm:p-4" role="dialog" aria-modal aria-labelledby={titleId} data-testid="photo-pack-dialog">
      <div ref={card} className="flex max-h-full w-full max-w-lg flex-col rounded-2xl border border-gray-200 bg-white shadow-xl">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">
            {c.title}
          </h2>
          <p className="text-sm tabular-nums text-gray-600" data-testid="photo-pack-total">
            {c.total(left.length, pieces)}
          </p>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto overscroll-contain px-4">
          {photos.map((p, i) => {
            const row = rows[i]!;
            const bad: boolean = !row.gone && parseAdminCopiesInput(row.copies) === null;
            return (
              <li key={p.id} className="flex items-center gap-3 py-2 [contain-intrinsic-size:auto_64px] [content-visibility:auto]" data-testid="photo-pack-item">
                <Thumb src={p.thumb} faded={row.gone} />
                <span className={cn("line-clamp-2 min-w-0 flex-1 break-all text-sm", row.gone ? "text-gray-400 line-through" : "text-gray-900")} title={p.fileName}>
                  {p.fileName}
                </span>
                {row.gone ? null : (
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    aria-label={c.copiesOf(p.fileName)}
                    aria-invalid={bad}
                    className={cn("h-10 w-16 shrink-0 rounded-md border px-2 text-center text-base tabular-nums sm:text-sm", bad ? "border-red-500" : "border-gray-300")}
                    value={row.copies}
                    onChange={(e) => change(i, { copies: e.target.value.replace(/\D/g, "") })}
                  />
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 w-10 shrink-0 p-0"
                  disabled={!row.gone && left.length === 1}
                  title={row.gone ? c.restore : left.length === 1 ? c.lastOne : c.remove}
                  aria-label={`${row.gone ? c.restore : c.remove}: ${p.fileName}`}
                  onClick={() => change(i, { gone: !row.gone })}
                >
                  {row.gone ? <Undo2 className="h-4 w-4" aria-hidden /> : <Trash2 className="h-4 w-4 text-red-600" aria-hidden />}
                </Button>
              </li>
            );
          })}
        </ul>
        <div className="space-y-2 border-t border-gray-100 px-4 py-3">
          {wrong ? (
            <p role="alert" className="text-sm text-red-600">
              {c.badCopies}
            </p>
          ) : (
            <p className="text-xs text-gray-500">{c.savedWithOrder}</p>
          )}
          <div className="flex gap-3">
            <Button type="button" variant="outline" className="h-10 flex-1" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button type="button" className="h-10 flex-1" disabled={wrong} onClick={() => onDone(left.map((p) => ({ id: p.id, copies: p.copies! })))} data-testid="photo-pack-done">
              {c.done}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Thumb({ src, faded }: { src: string | null; faded: boolean }): ReactElement {
  const [failed, setFailed] = useState(false);
  return (
    <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded border border-gray-200 bg-gray-50", faded && "opacity-40")}>
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed-in route, no image optimizer
        <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" onError={() => setFailed(true)} />
      ) : (
        <ImageOff className="h-4 w-4 text-gray-400" aria-hidden />
      )}
    </span>
  );
}
