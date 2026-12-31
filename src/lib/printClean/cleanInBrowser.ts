/** «Очистка файла» in the browser: the picture never leaves the device. */
import { injectPngPhysChunk, dpiToPixelsPerMeter } from "@/lib/notebook/pngPhysChunk";
import { readRasterFileDpi } from "@/lib/files/readRasterDpi";
import { canHaveTransparency } from "./printCleanFile";
import { DEFAULT_PRINT_CLEAN_STRENGTH, cleanAlphaInPlace, inspectAlpha, type PrintCleanReport, type PrintCleanStrength } from "./cleanAlpha";

export interface DecodedPicture {
  width: number;
  height: number;
  /** As the file came; never changed. */
  pixels: Uint8ClampedArray;
  dpi: number | null;
  report: PrintCleanReport;
  transparent: boolean;
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no canvas");
  return { canvas, ctx };
}

/** Throws when the browser cannot decode the picture or hold it in a canvas. */
export async function decodePicture(file: File): Promise<DecodedPicture> {
  const dpi = await readRasterFileDpi(file);
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const { canvas, ctx } = canvasOf(width, height);
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    canvas.width = 0;
    let transparent = false;
    let any = false;
    for (let i = 3; i < pixels.length && !(transparent && any); i += 4) {
      if (pixels[i] < 255) transparent = true;
      if (pixels[i] > 0) any = true;
    }
    // Phones give back an empty canvas instead of an error when the picture is too large.
    if (!any) throw new Error("empty canvas");
    return { width, height, pixels, dpi, transparent, report: inspectAlpha(pixels, width, height, dpi) };
  } finally {
    bitmap.close();
  }
}

/** The cleaned picture as a PNG with the dpi of the file. */
export async function cleanPicture(pic: DecodedPicture, strength: PrintCleanStrength): Promise<Blob> {
  const { canvas, ctx } = canvasOf(pic.width, pic.height);
  const image = ctx.createImageData(pic.width, pic.height);
  image.data.set(pic.pixels);
  cleanAlphaInPlace(image.data, pic.width, pic.height, { strength, dpi: pic.dpi, report: pic.report });
  ctx.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  canvas.width = 0;
  if (!blob) throw new Error("no png");
  if (!pic.dpi) return blob;
  const bytes = injectPngPhysChunk(new Uint8Array(await blob.arrayBuffer()), dpiToPixelsPerMeter(pic.dpi));
  return new Blob([new Uint8Array(bytes)], { type: "image/png" });
}

/**
 * The file as the UV sheet should get it: hidden spots gone, every dot printed or empty.
 * A picture without transparency, one the cleanup would erase, and one the browser
 * cannot hold come back untouched (the sheet then prints them as before).
 */
export async function cleanFileForPrint(file: File): Promise<File> {
  if (!canHaveTransparency(file.name) && file.type !== "image/png" && file.type !== "image/webp") return file;
  try {
    const pic = await decodePicture(file);
    if (!pic.report.semiTransparent || pic.report.faint) return file;
    return new File([await cleanPicture(pic, DEFAULT_PRINT_CLEAN_STRENGTH)], file.name, { type: "image/png" });
  } catch (error) {
    console.warn(`cleanFileForPrint: ${file.name} is used as it is`, error);
    return file;
  }
}
