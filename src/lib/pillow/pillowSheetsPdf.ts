"use strict";

/**
 * Pillow A3 sheets as a PDF: the flat-sheet PDF (`sublimation/flatSheetPdf.ts`)
 * on A3 with the pillow geometry; the print size comes from the picture.
 */

import {
  FlatSheetPdf,
  prepareFlatSheetImage,
  type FlatSheetPdfImage,
} from "@/lib/sublimation/flatSheetPdf";
import { PILLOW_SHEET_DPI, PILLOW_SHEET_GEOMETRY } from "./composePillowSheetPng";
import { pillowArtworkSize } from "./pillowArtwork";

export type PillowPdfImage = FlatSheetPdfImage;

export function preparePillowImage(file: File): Promise<PillowPdfImage> {
  return prepareFlatSheetImage(file, {
    sizeOf: (px) => pillowArtworkSize(px)!,
    geometry: PILLOW_SHEET_GEOMETRY,
    dpi: PILLOW_SHEET_DPI,
  });
}

export const PillowPdf = {
  create: (): Promise<FlatSheetPdf> => FlatSheetPdf.create("Pillow sheets", PILLOW_SHEET_GEOMETRY, PILLOW_SHEET_DPI),
};
