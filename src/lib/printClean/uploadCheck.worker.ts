/**
 * Looks at one picked picture off the page's thread: the page stays alive while
 * tens of millions of dots are read. One worker per file, closed after it, so its
 * memory goes back at once.
 */
import { cleanAlphaInPlace } from "./cleanAlpha";
import { findPrintProblems } from "./printProblems";
import { drawRegion, type CheckAnswer, type CheckedPixels, type CheckRequest } from "./uploadCheck";

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<CheckRequest>) => void) | null;
  postMessage: (message: CheckAnswer, transfer?: Transferable[]) => void;
};

const STRIP_ROWS = 512;
let kept: CheckedPixels | null = null;

async function readPixels(file: Blob, maxPixels: number): Promise<{ px: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    if (width * height > maxPixels) throw new Error("too large");
    const px = new Uint8ClampedArray(width * height * 4);
    // In strips: phones refuse a canvas of the whole picture.
    const canvas = new OffscreenCanvas(width, Math.min(STRIP_ROWS, height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no canvas");
    for (let y = 0; y < height; y += STRIP_ROWS) {
      const rows = Math.min(STRIP_ROWS, height - y);
      ctx.clearRect(0, 0, width, canvas.height);
      ctx.drawImage(bitmap, 0, y, width, rows, 0, 0, width, rows);
      px.set(ctx.getImageData(0, 0, width, rows).data, y * width * 4);
    }
    return { px, width, height };
  } finally {
    bitmap.close();
  }
}

/** 1 for every dot that is printed after the cleanup (a file the cleanup leaves alone: every dot there is). */
function keptDots(px: Uint8ClampedArray, width: number, height: number, dpi: number | null): Uint8Array {
  const copy = px.slice();
  cleanAlphaInPlace(copy, width, height, { dpi });
  const dots = new Uint8Array(width * height);
  for (let i = 0; i < dots.length; i++) dots[i] = copy[i * 4 + 3]! > 0 ? 1 : 0;
  return dots;
}

scope.onmessage = (e) => {
  const req = e.data;
  if (req.type === "check") {
    void readPixels(req.file, req.maxPixels)
      .then(({ px, width, height }) => {
        const { level, boxes, mask } = findPrintProblems(px, width, height, req.dpi);
        if (req.keep) kept = { px, width, height, mask, kept: keptDots(px, width, height, req.dpi) };
        scope.postMessage({ type: "checked", check: { level, boxes, width, height } });
      })
      .catch(() => scope.postMessage({ type: "failed" }));
    return;
  }
  if (!kept) return scope.postMessage({ type: "failed" });
  const pixels = drawRegion(kept, req.view, req.region, req.width, req.height, req.marks);
  scope.postMessage({ type: "drawn", id: req.id, width: req.width, height: req.height, pixels }, [pixels.buffer]);
};
