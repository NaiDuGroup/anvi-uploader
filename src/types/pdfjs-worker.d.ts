/** Main-thread pdf.js worker, assigned to `globalThis.pdfjsWorker` in Node. */
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}

/** The minified browser build: the same API as `pdf.mjs` (its types). */
declare module "pdfjs-dist/legacy/build/pdf.min.mjs" {
  export * from "pdfjs-dist/legacy/build/pdf.mjs";
}

/** The minified modern build: the same API as `pdf.mjs` (its types). */
declare module "pdfjs-dist/build/pdf.min.mjs" {
  export * from "pdfjs-dist";
}
