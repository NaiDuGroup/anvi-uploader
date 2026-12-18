import type { StudioSurfaceSpec } from "./surfaces";

/**
 * The first page of a PDF as a picture for the print area: sharp at the
 * area's own resolution, clear where the page has nothing printed. Browser
 * only; pdf.js (its build for older phones) comes when a PDF is picked.
 */
export async function pdfPagePicture(file: File, spec: Pick<StudioSurfaceSpec, "pxW" | "pxH">): Promise<{ picture: File; pages: number }> {
  // The minified build: the plain `pdf.mjs` declares its own top-level `var __webpack_exports__`, which inside the
  // strict-mode `eval` of a `next dev` (webpack) module shadows the bundler's exports object before it is set
  // («Object.defineProperty called on non-object»). The minified file has no such name; production is the same code.
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const one = page.getViewport({ scale: 1 });
    // Whole on the area at its dpi (contain), and enough when the visitor fills it instead (cover), within a phone's canvas.
    const cover: number = Math.max(spec.pxW / one.width, spec.pxH / one.height);
    const scale: number = Math.min(cover, 4096 / Math.max(one.width, one.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const canvasContext = canvas.getContext("2d");
    if (!canvasContext) throw new Error("no canvas");
    await page.render({ canvasContext, viewport, canvas, background: "rgba(0,0,0,0)" }).promise;
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error("no picture");
    return { picture: new File([blob], file.name.replace(/\.pdf$/i, "") + ".png", { type: "image/png" }), pages: pdf.numPages };
  } finally {
    await task.destroy();
  }
}
