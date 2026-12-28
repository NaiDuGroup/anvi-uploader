/** File-name rules of the cleanup, for the server and the browser. */

/** Pictures a cleanup makes sense for (JPG has no transparency, a PDF is not a raster). */
export function canHaveTransparency(fileName: string): boolean {
  return /\.(png|webp|tiff?|avif|gif)$/i.test(fileName);
}

/** `12387 logo.png` → `12387 logo_print.png`. */
export function cleanCopyName(fileName: string): string {
  return `${fileName.replace(/\.[^./\\]+$/, "") || "file"}_print.png`;
}
