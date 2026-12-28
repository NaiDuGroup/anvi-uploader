"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { printCleanDict } from "@/lib/i18n/printClean";
import { MAX_PLACES, type PickedPrintMethod } from "@/lib/printClean/uploadCheck";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { usePickedFileCheck } from "./usePickedFileCheck";

const PickedFileDialog = dynamic(() => import("./PickedFileDialog").then((m) => m.PickedFileDialog), { ssr: false });

/**
 * Under a file just picked for UV, UV-DTF or DTF: hidden half-transparent places
 * the printer would make solid. Never blocks; nothing for a clean file.
 */
export function PickedFileNotice({
  file,
  method,
  itemHex = null,
  locale,
  sent = false,
  className,
}: {
  /** The picked file; null for one already stored. */
  file: File | null | undefined;
  /** `pickedPrintMethod`; null = not printed this way, no check. */
  method: PickedPrintMethod | null;
  /** Colour of the item, when the form knows it: one more background to look at the artwork on. */
  itemHex?: string | null;
  /** The shop has its own language; elsewhere the language of the interface. */
  locale?: string;
  /** Already on the order, it cannot be changed from this page: «write to us» instead of «upload another». */
  sent?: boolean;
  className?: string;
}) {
  const uiLocale = useLanguageStore((s) => s.locale);
  const lang = locale ?? uiLocale;
  const picked = method ? (file ?? null) : null;
  const check = usePickedFileCheck(picked);
  // The window belongs to one file: another one picked meanwhile closes it.
  const [openFor, setOpenFor] = useState<File | null>(null);
  if (!check || !picked || !method) return null;
  const copy = printCleanDict(lang).upload;
  const doubtful = check.level === "doubtful";
  const stray = check.boxes.filter((b) => b.stray).length;
  const Icon = doubtful ? AlertTriangle : Info;
  return (
    <>
      <div
        role="status"
        data-testid="picked-file-notice"
        data-level={check.level}
        className={cn(
          "flex max-w-xl items-start gap-2 rounded-lg border px-2.5 py-2 text-xs leading-snug",
          doubtful ? "border-amber-300 bg-amber-50 text-amber-950" : "border-sky-200 bg-sky-50 text-sky-950",
          className,
        )}
      >
        <Icon className={cn("mt-px h-4 w-4 shrink-0", doubtful ? "text-amber-600" : "text-sky-600")} aria-hidden />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold">{doubtful ? copy.doubtfulTitle : copy.fixableTitle}</p>
          <p>
            {doubtful ? (sent ? copy.doubtfulSent : copy.doubtful) : copy.fixable[method]}
            {stray > 0 ? ` ${check.boxes.length < MAX_PLACES ? copy.stray(stray) : copy.strayMany}` : ""}
          </p>
          <button
            type="button"
            data-testid="picked-file-show"
            aria-haspopup="dialog"
            onClick={() => setOpenFor(picked)}
            className={cn(
              "inline-flex min-h-9 items-center rounded-md border bg-white px-3 text-xs font-semibold transition-colors",
              doubtful ? "border-amber-300 hover:bg-amber-100" : "border-sky-300 hover:bg-sky-100",
            )}
          >
            {copy.show}
          </button>
        </div>
      </div>
      {openFor === picked && (
        <PickedFileDialog file={picked} check={check} method={method} itemHex={itemHex} locale={lang} onClose={() => setOpenFor(null)} />
      )}
    </>
  );
}
