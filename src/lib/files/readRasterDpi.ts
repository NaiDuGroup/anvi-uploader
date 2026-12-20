/** Enough of a PNG / JPEG to reach `pHYs` / JFIF / EXIF (all before the image data). */
const HEADER_PROBE_BYTES = 256 * 1024;

/**
 * Resolution written in a PNG (`pHYs`) or JPEG (JFIF / EXIF) file, in the
 * browser; null when there is none or the file is something else. The batch
 * tools use it to tell what size a file was made for.
 */
export async function readRasterFileDpi(file: Blob): Promise<number | null> {
  try {
    // Loaded on demand: the header parsers' module also carries the PDF reader.
    const { parseJpegHead, parsePngHead } = await import("./localFileMeta");
    const head = new Uint8Array(await file.slice(0, HEADER_PROBE_BYTES).arrayBuffer());
    const dpi = (parsePngHead(head) ?? parseJpegHead(head))?.dpi ?? null;
    return dpi != null && dpi > 0 ? dpi : null;
  } catch {
    return null;
  }
}
