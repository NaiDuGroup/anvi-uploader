import { paperPrintSizeCm } from "@/lib/files/declaredPrintSize";
import type { CropMode, PaperCm } from "./geometry";

/** The sheet of a stored `File.paperType` («A4», «other:18x24»); null when the size is not known. */
export function paperOfType(paperType: string): PaperCm | null {
  return paperPrintSizeCm(paperType);
}

/** A4 and larger are often scanned documents: never cut without being asked. Photo sizes fill the sheet. */
export function defaultCropMode(paperType: string): CropMode {
  return /^A[0-4]$/.test(paperType) ? "whole" : "fill";
}

/** «18x24» / «A4» — the size in the ready file's name. */
export function paperNamePart(paperType: string): string {
  return paperType.replace(/^other:/, "");
}

/** «33323.HEIC» on 18×24 → «33323_18x24.jpg». */
export function readyFileName(name: string, paperType: string, ext: "jpg" | "png" = "jpg"): string {
  const base: string = name.replace(/\.[a-z0-9]{1,5}$/i, "").trim() || "photo";
  return `${base}_${paperNamePart(paperType)}.${ext}`;
}
