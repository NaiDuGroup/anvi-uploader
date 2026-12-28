"use client";

/**
 * «Очистка файла»: a transparent PNG from an e-mail in, the clean copy for DTF /
 * UV out. Everything runs in the browser, nothing is stored.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eraser, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PrintCleanCompare,
  PrintCleanResultNote,
  PrintCleanStrengthPicker,
} from "@/components/printClean/PrintCleanParts";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { downloadBlob } from "@/lib/notebook/composeNotebookBatchPng";
import { printCleanDict } from "@/lib/i18n/printClean";
import { DEFAULT_PRINT_CLEAN_STRENGTH, type PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import { cleanPicture, decodePicture, type DecodedPicture } from "@/lib/printClean/cleanInBrowser";
import { cleanCopyName } from "@/lib/printClean/printCleanFile";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

interface Loaded {
  name: string;
  picture: DecodedPicture;
  beforeUrl: string;
}

interface Cleaned {
  blob: Blob;
  url: string;
}

export function PrintCleanTool() {
  const copy = printCleanDict(useLanguageStore((s) => s.locale));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [cleaned, setCleaned] = useState<Cleaned | null>(null);
  const [strength, setStrength] = useState<PrintCleanStrength>(DEFAULT_PRINT_CLEAN_STRENGTH);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"open" | "not_transparent" | "failed" | null>(null);
  // Only the last started file / strength may show its result.
  const turn = useRef(0);

  useEffect(() => () => void (loaded && URL.revokeObjectURL(loaded.beforeUrl)), [loaded]);
  useEffect(() => () => void (cleaned && URL.revokeObjectURL(cleaned.url)), [cleaned]);

  const run = useCallback(async (picture: DecodedPicture, next: PrintCleanStrength, mine: number): Promise<void> => {
    setBusy(true);
    // Let the spinner appear before the pixels keep the page busy.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const blob = await cleanPicture(picture, next);
      if (turn.current === mine) setCleaned({ blob, url: URL.createObjectURL(blob) });
    } catch {
      if (turn.current === mine) setError("failed");
    } finally {
      if (turn.current === mine) setBusy(false);
    }
  }, []);

  const open = useCallback(
    async (files: File[]): Promise<void> => {
      const file = files[0];
      if (!file) return;
      const mine = ++turn.current;
      setError(null);
      setCleaned(null);
      setLoaded(null);
      setStrength(DEFAULT_PRINT_CLEAN_STRENGTH);
      setBusy(true);
      try {
        const picture = await decodePicture(file);
        if (turn.current !== mine) return;
        if (!picture.transparent) {
          setError("not_transparent");
          setBusy(false);
          return;
        }
        setLoaded({ name: file.name, picture, beforeUrl: URL.createObjectURL(file) });
        await run(picture, DEFAULT_PRINT_CLEAN_STRENGTH, mine);
      } catch {
        if (turn.current !== mine) return;
        setError("open");
        setBusy(false);
      }
    },
    [run],
  );

  const choose = (next: PrintCleanStrength): void => {
    if (!loaded) return;
    setStrength(next);
    setError(null);
    void run(loaded.picture, next, ++turn.current);
  };

  return (
    <div className="max-w-4xl space-y-4" data-testid="print-clean-tool">
      <p className="max-w-[70ch] text-sm text-gray-600">{copy.toolIntro}</p>
      <FileDropzone
        accept="image/png,.png,image/webp,.webp"
        onFiles={(files) => void open(files)}
        ariaLabel={copy.drop}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 text-center transition-colors hover:border-gray-400",
          loaded ? "py-4" : "py-12",
        )}
        dragActiveClassName="border-blue-400 bg-blue-50"
      >
        <Eraser className="h-6 w-6 text-gray-400" aria-hidden />
        <span className="text-sm font-medium text-gray-800">{loaded ? copy.anotherFile : copy.drop}</span>
        <span className="text-xs text-gray-500">{copy.dropHint}</span>
      </FileDropzone>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error === "open" ? copy.tooLarge : error === "failed" ? copy.failed : copy.notTransparent}
        </p>
      )}
      {busy && (
        <p className="flex items-center gap-2 text-xs text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {copy.loading}
        </p>
      )}
      {loaded && (
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-sm font-medium text-gray-900 [overflow-wrap:anywhere]">{loaded.name}</p>
          <PrintCleanStrengthPicker value={strength} onChange={choose} disabled={busy} />
          <PrintCleanResultNote report={loaded.picture.report} strength={strength} />
          {cleaned && (
            <div className={cn(busy && "opacity-50")}>
              <PrintCleanCompare before={loaded.beforeUrl} after={cleaned.url} />
            </div>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={busy || !cleaned || strength === "off"}
              onClick={() => cleaned && downloadBlob(cleaned.blob, cleanCopyName(loaded.name))}
            >
              <Download className="h-4 w-4" aria-hidden />
              {copy.downloadClean}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
