import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Windows (staff, cabinet, shop and its Studio) close by their ✕ / cancel button only: a click
 * beside the window used to throw away everything set up in it.
 * Viewers of photos, files, a catalog card or the 3D shirt, where nothing can be lost, still close that way.
 */
const VIEWERS = ["CabinetFilePreviewModal.tsx", "LayoutPreviewWithZoom.tsx", "FileLightbox.tsx", "StockPhotoLightbox.tsx", "ProductDetailSheet.tsx", "ApparelRotate.tsx"];
const SRC_DIR = path.resolve(__dirname, "..");

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return tsxFiles(full);
    return e.name.endsWith(".tsx") && !VIEWERS.includes(e.name) ? [full] : [];
  });
}

/** Opening tag around `index`, up to its closing «>» outside braces. */
function tagAt(source: string, index: number): string {
  const start = source.lastIndexOf("<", index);
  let depth = 0;
  let end = start;
  for (; end < source.length; end++) {
    const c = source[end];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) break;
  }
  return source.slice(start, end + 1);
}

describe("modal backdrops", () => {
  it("do not close a window on a click beside it", () => {
    const closing: string[] = [];
    for (const file of ["app", "components"].flatMap((d) => tsxFiles(path.join(SRC_DIR, d)))) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("fixed inset-0")) continue;
      for (const m of source.matchAll(/(fixed|absolute) inset-0/g)) {
        const tag = tagAt(source, m.index);
        // Full-screen layer, or an empty layer under the window.
        if (m[1] === "absolute" && !tag.endsWith("/>")) continue;
        const handler = /onClick=\{([\s\S]*)/.exec(tag)?.[1] ?? "";
        if (handler !== "" && !handler.startsWith("(e) => e.stopPropagation()}")) {
          closing.push(`${path.relative(SRC_DIR, file)}: ${tag.slice(0, 80)}`);
        }
      }
    }
    expect(closing).toEqual([]);
  });
});
