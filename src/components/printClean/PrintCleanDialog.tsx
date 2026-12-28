"use client";

import { useEffect, useState } from "react";
import { Download, Eraser, Loader2, X } from "lucide-react";
import { BodyPortal } from "@/components/BodyPortal";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { claimEscape } from "@/lib/dialogStack";
import { useFileMeta } from "@/lib/files/useFileMeta";
import { printCleanDict } from "@/lib/i18n/printClean";
import { DEFAULT_PRINT_CLEAN_STRENGTH, type PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import { canHaveTransparency } from "@/lib/printClean/printCleanFile";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { PrintCleanCompare, PrintCleanResultNote, PrintCleanStrengthPicker, useStoredCompare } from "./PrintCleanParts";

/** Before / after of an order file and its clean copy for the printer. */
function PrintCleanDialog({ fileId, fileName, onClose }: { fileId: string; fileName: string; onClose: () => void }) {
  useBodyScrollLock();
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const [strength, setStrength] = useState<PrintCleanStrength>(DEFAULT_PRINT_CLEAN_STRENGTH);
  const { data, error, loading } = useStoredCompare(fileId, strength);

  useEffect(() => {
    // The file viewer under this window leaves Esc alone while it is open (`onOpenChange`).
    const onKey = (e: KeyboardEvent): void => {
      if (claimEscape(e)) onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <BodyPortal>
      <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          data-testid="print-clean-dialog"
          className="max-h-[92dvh] w-full max-w-3xl space-y-3 overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-gray-900">{copy.title}</h2>
              <p className="mt-0.5 text-xs text-gray-700 [overflow-wrap:anywhere]">{fileName}</p>
              <p className="mt-0.5 text-[11px] text-gray-500">{copy.hint}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={copy.close}
              className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          {error ? (
            <p className="py-6 text-sm text-red-600">{error === "failed" ? copy.failed : copy.notTransparent}</p>
          ) : (
            <>
              <PrintCleanStrengthPicker value={strength} onChange={setStrength} />
              {data && <PrintCleanResultNote report={data.report} strength={strength} />}
              {loading && (
                <p className="flex items-center gap-2 text-xs text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {copy.loading}
                </p>
              )}
              {data && (
                <div className={cn(loading && "opacity-50")}>
                  <PrintCleanCompare before={data.before} after={data.after} />
                </div>
              )}
              <div className="flex justify-end">
                {strength === "off" || loading || !data ? (
                  <Button type="button" disabled>
                    <Download className="h-4 w-4" aria-hidden />
                    {copy.downloadClean}
                  </Button>
                ) : (
                  <Button asChild>
                    <a href={`/api/download/${fileId}/clean?strength=${strength}`}>
                      <Download className="h-4 w-4" aria-hidden />
                      {copy.downloadClean}
                    </a>
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </BodyPortal>
  );
}

/** «Скачать чистый для печати» of a transparent picture on a UV line; nothing for other files. */
export function PrintCleanButton({
  fileId,
  fileName,
  tone = "light",
  onOpenChange,
}: {
  fileId: string;
  fileName: string;
  /** "dark" for the header of the file viewer. */
  tone?: "light" | "dark";
  onOpenChange?: (open: boolean) => void;
}) {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const possible = canHaveTransparency(fileName);
  const meta = useFileMeta(possible ? fileId : null);
  const [open, setOpen] = useState(false);
  if (!meta?.uv || meta.metaStatus === "missing") return null;
  const change = (next: boolean): void => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <>
      <button
        type="button"
        data-testid="print-clean-open"
        aria-label={copy.downloadClean}
        title={copy.downloadClean}
        onClick={() => change(true)}
        className={cn(
          "inline-flex items-center gap-1 text-left text-[11px] font-medium",
          tone === "dark"
            ? "rounded-md bg-white/10 px-2 py-1.5 text-white hover:bg-white/20"
            : "mt-0.5 text-blue-600 hover:underline",
        )}
      >
        {tone === "dark" ? (
          <>
            {/* On a phone the icon alone: the file name needs the room. */}
            <Eraser className="h-4 w-4 shrink-0" aria-hidden />
            <span className="hidden sm:inline">{copy.downloadClean}</span>
          </>
        ) : (
          <>
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {copy.downloadClean}
          </>
        )}
      </button>
      {open && <PrintCleanDialog fileId={fileId} fileName={fileName} onClose={() => change(false)} />}
    </>
  );
}
