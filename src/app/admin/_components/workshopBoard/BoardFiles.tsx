"use client";

import { createContext, useContext, useState } from "react";
import { FileThumb } from "@/components/FileThumb";
import { FileMetaLine } from "@/components/FileMetaLine";
import { ThermosLidHint } from "@/components/ThermosLidHint";
import { PrintCleanButton } from "@/components/printClean/PrintCleanDialog";
import type { WorkshopBoardFile } from "@/lib/workshopBoard/types";
import { printSideFromPaperType } from "@/lib/printSides";
import { lineFileCopiesSummary } from "@/lib/workshopBoard/fileCopiesSummary";
import { useLanguageStore } from "@/stores/useLanguageStore";

export interface LightboxFile {
  id: string;
  name: string;
}

/** Opens a board file in the shared viewer; provided by `WorkshopBoardClient`. */
export const OpenFileContext = createContext<(file: LightboxFile) => void>(() => {});

// ─── File Thumbnail strip ─────────────────────────────────────────────────────

const THUMBNAILS_SHOWN = 4;

function isExternalUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://");
}

export function FileThumbnailStrip({
  files,
  showCopies = false,
  foldLong = false,
  thermos = false,
}: {
  files: WorkshopBoardFile[];
  /** Per-file copies («A ×70 · B ×40») — wide format and paper (DTF/UV zones print the line qty each). */
  showCopies?: boolean;
  /** Photos of a walk-in order: a list of more than ten opens with the button. */
  foldLong?: boolean;
  /** A thermos line: its link files say which end is the lid too (stored files know it themselves). */
  thermos?: boolean;
}) {
  const { t } = useLanguageStore();
  const openFile = useContext(OpenFileContext);
  const [allNames, setAllNames] = useState(false);
  const shown = files.slice(0, THUMBNAILS_SHOWN);
  const firstHidden = files[THUMBNAILS_SHOWN];
  // Link files point outside our storage, so the viewer can't show them: open the link itself.
  const open = (f: WorkshopBoardFile): void => {
    if (isExternalUrl(f.fileUrl)) window.open(f.fileUrl, "_blank", "noopener,noreferrer");
    else openFile({ id: f.id, name: f.fileName });
  };
  // A run with several artworks (cut line): how many of each file to print.
  const copies = showCopies ? lineFileCopiesSummary(files) : null;
  // With different copies the printer needs every file listed, not only the ones with a thumbnail.
  const listed = (copies && !(foldLong && files.length > 10)) || allNames ? files : shown;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        {shown.map((f) => (
          <div key={f.id} title={f.fileName}>
            <FileThumb fileId={f.id} fileName={f.fileName} onClick={() => open(f)} />
          </div>
        ))}
        {firstHidden && (
          <button
            type="button"
            onClick={() => open(firstHidden)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-gray-200 bg-gray-50 text-[10px] font-semibold text-gray-500 transition-colors hover:bg-gray-100"
          >
            +{files.length - THUMBNAILS_SHOWN}
          </button>
        )}
      </div>
      {/* Full names, wrapped and selectable: people write print parameters into the file name. */}
      <ul className="space-y-1 text-[10px] leading-tight" data-testid="board-file-names">
        {listed.map((f) => {
          // Two-sided pillows and notebooks: which side the file prints on.
          const side = printSideFromPaperType(f.paperType);
          return (
          <li key={f.id} className="min-w-0">
            <p className="text-[11px] font-medium leading-snug text-gray-800 [overflow-wrap:anywhere]">
              {side && (
                <span className="mr-1 rounded bg-amber-100 px-1 font-semibold text-amber-900">
                  {t.sublimation.editor.sides[side]}
                </span>
              )}
              {f.fileName}
              {copies && <span className="whitespace-nowrap font-semibold"> ×{f.copies}</span>}
            </p>
            {!isExternalUrl(f.fileUrl) && <FileMetaLine fileId={f.id} className="block truncate" />}
            <ThermosLidHint fileId={f.id} link={isExternalUrl(f.fileUrl)} thermos={thermos} className="mt-0.5" />
            {!isExternalUrl(f.fileUrl) && <PrintCleanButton fileId={f.id} fileName={f.fileName} />}
          </li>
          );
        })}
      </ul>
      {listed.length < files.length && (
        <button
          type="button"
          onClick={() => setAllNames(true)}
          className="text-[11px] font-medium text-blue-600 hover:underline"
        >
          {t.cabinet.ordersFilesShowAll(files.length)}
        </button>
      )}
    </div>
  );
}
