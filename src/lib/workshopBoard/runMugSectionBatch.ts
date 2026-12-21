"use strict";

/**
 * "Assemble & send to workshop" button on the mug section of
 * `/admin/workshop-board`: A4 mug sheets through the shared
 * `runSheetSectionBatch` (fetch → compose → warnings to confirm → one PDF →
 * line statuses → history). A file turned a quarter (its top may be on either
 * side) and a letterboxed file are named to the operator before the download.
 */

import {
  composeMugSheetPng,
  type MugSheetTileTurn,
  type MugSheetTileWarning,
} from "@/lib/mug/composeMugSheetPng";
import { buildMugSheetsPdf, buildMugSheetsPdfFileName, type SheetPdfPage } from "@/lib/mug/buildMugSheetsPdf";
import {
  loadMugLabelPhoto,
  mugUnlabeledCount,
  renderMugLabelTabPng,
  type MugLabelTab,
  type MugSheetOverlay,
  type MugSheetTabContent,
} from "@/lib/mug/mugSheetLabel";
import { freshMugTiles, packMugTilesIntoSheets, type MugBatchTileFromSection } from "./mugBatchFromSection";
import { fetchBoardSection } from "./fetchBoardSection";
import { subcategorySection } from "./types";
import {
  runSheetSectionBatch,
  type MugBatchProgress,
  type MugBatchRunResult,
  type SheetBatchProduct,
  type SheetTileWarning,
} from "./runSheetSectionBatch";

export type { MugBatchProgress, MugBatchRunResult, MugBatchStage } from "./runSheetSectionBatch";

/**
 * What the operator must see about one composed sheet, named by its tiles:
 * every turned file (its top may be on either side) and every letterboxed one.
 */
export function mugSheetWarnings(
  sheet: readonly MugBatchTileFromSection[],
  composed: { turned: readonly MugSheetTileTurn[]; warnings: readonly MugSheetTileWarning[] },
): SheetTileWarning[] {
  const named = (index: number) => {
    const tile = sheet[index]!;
    return {
      orderNumber: tile.orderNumber,
      orderLineId: tile.orderLineId,
      fileId: tile.file.id,
      fileName: tile.file.fileName,
      ...(tile.printSize ? { printSize: tile.printSize } : {}),
    };
  };
  return [
    ...composed.turned.map((t) => ({ ...named(t.index), kind: "turned" as const, direction: t.direction })),
    ...composed.warnings.map((w) => ({ ...named(w.index), kind: "letterbox" as const, aspectRatio: w.aspectRatio })),
  ];
}

/**
 * Mug blank photos for the tabs, one download per photo for the whole run
 * (the runner may start the sheets over, or split the PDF: every book shares
 * them). Closed when the run is over.
 */
type PhotoCache = Map<string, Promise<ImageBitmap | null>>;

const mugSheets = (photos: PhotoCache): SheetBatchProduct<MugBatchTileFromSection> => ({
  historyKind: "mug",
  split: packMugTilesIntoSheets,
  startBook: () => {
    const pages: SheetPdfPage[] = [];
    /**
     * Sheets already composed, by the files on them: copies of one design are
     * not drawn again. The sheet image carries only the tab outlines; the
     * words of each tab («2 из 3» differs per copy) are small pictures laid
     * over it in the PDF, so the copies still share one big image there.
     */
    const composed = new Map<
      string,
      { png: Uint8Array; turned: MugSheetTileTurn[]; warnings: MugSheetTileWarning[]; tabs: (MugLabelTab | null)[]; dpi: number; widthPx: number; heightPx: number }
    >();
    const photoOf = (url: string | null): Promise<ImageBitmap | null> => {
      if (!url) return Promise.resolve(null);
      let p = photos.get(url);
      if (!p) {
        p = loadMugLabelPhoto(url);
        photos.set(url, p);
      }
      return p;
    };
    return {
      add: async (files, sheet) => {
        const labels: (MugSheetTabContent | null)[] = await Promise.all(
          sheet.map(async (t) => (t.label ? { ...t.label, photo: await photoOf(t.label.photoUrl) } : null)),
        );
        const key = JSON.stringify(sheet.map((t) => [t.file.id, t.printSize ?? null, t.label != null]));
        let page = composed.get(key);
        if (!page) {
          // Each file at its own print size: a sheet may hold mugs of two sizes.
          const designSizes = sheet.map((t) => t.printSize);
          const { blob, warnings, turned, tabs, dpi, widthPx, heightPx } = await composeMugSheetPng(files, {
            designSizes,
            labels,
            labelContent: "frame-only",
          });
          page = { png: new Uint8Array(await blob.arrayBuffer()), turned, warnings, tabs, dpi, widthPx, heightPx };
          composed.set(key, page);
        }
        const overlays: MugSheetOverlay[] = [];
        for (const [i, tab] of page.tabs.entries()) {
          const label = labels[i];
          if (tab && label) overlays.push(await renderMugLabelTabPng(tab, label, page.dpi));
        }
        pages.push({ png: page.png, sheetWidthPx: page.widthPx, sheetHeightPx: page.heightPx, overlays });
        return {
          aspectWarnings: page.warnings.length,
          warnings: mugSheetWarnings(sheet, page),
          unlabeled: mugUnlabeledCount(page.tabs, labels),
        };
      },
      build: () => buildMugSheetsPdf(pages),
    };
  },
  pdfFileName: buildMugSheetsPdfFileName,
});

export async function runMugSectionBatch(args: {
  readonly tiles: readonly MugBatchTileFromSection[];
  readonly onProgress: (p: MugBatchProgress) => void;
  /** Turned or letterboxed files: shown before the download, the operator goes on or stops. */
  readonly confirmWarnings?: (warnings: readonly SheetTileWarning[]) => Promise<boolean>;
}): Promise<MugBatchRunResult> {
  const photos: PhotoCache = new Map();
  try {
    return await runSheetSectionBatch({
      ...args,
      product: mugSheets(photos),
      rereadTiles: async () => {
        // Mugs are the «Кружки» subcategory of «Сублимация» (2026-12-17).
        const subl = await fetchBoardSection("sublimation_print");
        const section = subl ? subcategorySection(subl, "mug", "mug", "mug") : null;
        return section ? freshMugTiles(section) : [];
      },
    });
  } finally {
    // Every book of the run (also those dropped when the sheets started over) is done with them.
    for (const p of photos.values()) void p.then((bitmap) => bitmap?.close?.());
  }
}
