import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => [] as string[]);
const upload = vi.hoisted(() => ({ uploadWorkshopBatch: vi.fn() }));
const status = vi.hoisted(() => ({ markLinesPrinting: vi.fn() }));
vi.mock("@/lib/notebook/composeNotebookBatchPng", () => ({ downloadBlob: (_b: Blob, name: string) => void log.push(`download ${name}`) }));
vi.mock("@/lib/workshopBatches/uploadClient", () => upload);
vi.mock("./lineStatusClient", async (original) => ({ ...(await original<typeof import("./lineStatusClient")>()), ...status }));
vi.mock("@/lib/mug/composeMugSheetPng", async (original) => ({
  ...(await original<typeof import("@/lib/mug/composeMugSheetPng")>()),
  loadImageBitmap: async (f: File) => {
    if (f.name.startsWith("broken")) throw new Error("cannot decode");
    return { width: 10, height: 10 };
  },
  disposeBitmap: () => {},
}));
vi.mock("@/lib/workshopBatches/limits", () => ({ WORKSHOP_BATCH_MAX_BYTES: 1000 }));

import {
  runSheetSectionBatch,
  type SheetBatchProduct,
  type SheetBatchTile,
  type SheetTileWarning,
} from "./runSheetSectionBatch";

const tile = (order: number, fileName: string, over: Partial<SheetBatchTile> = {}): SheetBatchTile => ({
  orderId: `o${order}`,
  orderNumber: order,
  orderLineId: `l${order}`,
  file: { id: `id-${fileName}`, fileName, fileUrl: "k", copies: 1, color: "color", paperType: null, pageCount: null },
  ...over,
});

let pdfBytes = 10;
let sheetsPerBook = Infinity;
let printed: string[][] = [];
const product: SheetBatchProduct<SheetBatchTile> = {
  historyKind: "pillow",
  split: (tiles) => tiles.map((t) => [t]),
  startBook: () => {
    const book: string[] = [];
    return {
      add: async (_files, sheet) => {
        if (sheet.some((t) => t.file.fileName === "nocompose.png")) throw new Error("canvas");
        if (book.length >= sheetsPerBook) return "full";
        book.push(...sheet.map((t) => t.file.fileName));
        // «turned-…» files come back as warnings for the operator (as mug sheets do).
        const warnings: SheetTileWarning[] = sheet
          .filter((t) => t.file.fileName.startsWith("turned"))
          .map((t) => ({ orderNumber: t.orderNumber, orderLineId: t.orderLineId, fileId: t.file.id, fileName: t.file.fileName, kind: "turned", direction: "ccw" }));
        return { aspectWarnings: 1, warnings, unlabeled: sheet.filter((t) => t.file.fileName.startsWith("nolabel")).length };
      },
      build: async () => {
        if (pdfBytes < 0) throw new Error("pdf");
        printed.push(book);
        return new Uint8Array(pdfBytes);
      },
    };
  },
  pdfFileName: (orders, pages) => `x_${[...new Set(orders)].join("_")}_${pages}p.pdf`,
};
const run = (
  tiles: SheetBatchTile[],
  reread: () => Promise<SheetBatchTile[]> = async () => tiles,
  confirmWarnings?: (w: readonly SheetTileWarning[]) => Promise<boolean>,
) => runSheetSectionBatch({ product, tiles, rereadTiles: reread, onProgress: (p) => void log.push(p.stage), confirmWarnings });
const marked = () => status.markLinesPrinting.mock.calls.flatMap((c) => (c[0] as SheetBatchTile[]).map((t) => t.orderNumber));
const steps = () => log.filter((s, i) => /^(download|mark|upload |confirm)/.test(s) && log.indexOf(s) === i);
/** The operator's answer, logged with the files named in the question. */
const answering = (yes: boolean) => async (w: readonly SheetTileWarning[]) => {
  log.push(`confirm ${w.map((x) => x.fileName).join(",")}`);
  return yes;
};

beforeEach(() => {
  log.length = 0;
  printed = [];
  pdfBytes = 10;
  sheetsPerBook = Infinity;
  status.markLinesPrinting.mockReset().mockImplementation(async (tiles: SheetBatchTile[]) => {
    log.push("mark");
    return { updated: new Set(tiles.map((t) => t.orderId)).size, failed: 0 };
  });
  upload.uploadWorkshopBatch.mockReset().mockImplementation(async (a: { fileName: string }) => void log.push(`upload ${a.fileName}`));
  vi.stubGlobal("fetch", async (url: string) =>
    url.includes("missing") ? { ok: false, status: 502 } : { ok: true, blob: async () => new Blob(["x"]) },
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe("runSheetSectionBatch", () => {
  it("hands the file over, marks the lines, and only then uploads to the history", async () => {
    const r = await run([tile(1, "a.png"), tile(2, "b.png")]);
    expect(steps()).toEqual(["download x_1_2_2p.pdf", "mark", "upload x_1_2_2p.pdf"]);
    expect(r).toMatchObject({ sheetsGenerated: 2, statusesUpdated: 2, leftOut: [] });
    expect(r.files.map((f) => f.history)).toEqual(["saved"]);
  });

  it("a line with one bad side is left out whole, named, and keeps waiting", async () => {
    const r = await run([tile(1, "front.png"), tile(1, "broken-back.png"), tile(2, "b.png"), tile(3, "missing.png"), tile(3, "missing.png")]);
    expect(printed).toEqual([["b.png"]]);
    expect(marked()).toEqual([2]);
    expect(r.leftOut).toEqual([
      { orderNumber: 3, orderLineId: "l3", fileName: "missing.png", reason: "download" },
      { orderNumber: 1, orderLineId: "l1", fileName: "broken-back.png", reason: "unreadable" },
    ]);
  });

  it("a sheet that cannot be composed takes its line out of the whole PDF", async () => {
    const r = await run([tile(1, "front.png"), tile(2, "b.png"), tile(1, "nocompose.png")]);
    expect(printed).toEqual([["b.png"]]);
    expect(marked()).toEqual([2]);
    expect(r.leftOut).toEqual([{ orderNumber: 1, orderLineId: "l1", fileName: null, reason: "compose" }]);
    expect(r.aspectWarnings).toBe(1);
    expect(r.unlabeledTiles).toBe(0);
  });

  it("counts prints that went without a label tab, only from the sheets that were printed", async () => {
    const r = await run([tile(1, "nolabel-a.png"), tile(2, "nolabel-b.png"), tile(2, "c.png"), tile(3, "nolabel-x.png"), tile(3, "nocompose.png")]);
    expect(r.unlabeledTiles).toBe(2);
  });

  it("the PDF fails: nothing is handed over, marked or uploaded", async () => {
    pdfBytes = -1;
    const r = await run([tile(1, "a.png")]);
    expect(steps()).toEqual([]);
    expect(r).toMatchObject({ sheetsGenerated: 0, sheetsFailed: 1, files: [] });
  });

  it("drops lines another worker started — before the run and while it was building", async () => {
    const all = [tile(1, "a.png"), tile(2, "b.png"), tile(3, "c.png")];
    let reads = 0;
    const r = await run(all, async () => ((reads += 1) === 1 ? all.slice(1) : all.slice(2)));
    expect(printed).toEqual([["c.png"]]);
    expect(marked()).toEqual([3]);
    expect(r.leftOut.map((l) => [l.orderNumber, l.reason])).toEqual([[1, "changed"], [2, "changed"]]);
  });

  it("a line whose file was replaced meanwhile is not printed with the old one", async () => {
    const r = await run([tile(1, "old.png")], async () => [tile(1, "new.png")]);
    expect(printed).toEqual([]);
    expect(r).toMatchObject({ sheetsGenerated: 0, leftOut: [{ orderNumber: 1, reason: "changed" }] });
  });

  it("stops when the board cannot be read", async () => {
    await expect(run([tile(1, "a.png")], async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    expect(steps()).toEqual([]);
  });

  it("warnings are shown before anything is handed over or marked; «Скачать всё равно» goes on", async () => {
    const r = await run([tile(1, "turned-a.png"), tile(1, "turned-a.png"), tile(2, "b.png")], undefined, answering(true));
    expect(steps()).toEqual(["confirm turned-a.png", "download x_1_2_3p.pdf", "mark", "upload x_1_2_3p.pdf"]);
    // Copies of one file are named once.
    expect(r.warnings).toEqual([
      { orderNumber: 1, orderLineId: "l1", fileId: "id-turned-a.png", fileName: "turned-a.png", kind: "turned", direction: "ccw" },
    ]);
    expect(r).toMatchObject({ cancelled: false, sheetsGenerated: 3, statusesUpdated: 2 });
  });

  it("«Отмена» at the warnings: nothing is downloaded, marked or uploaded", async () => {
    const r = await run([tile(1, "turned-a.png"), tile(2, "b.png")], undefined, answering(false));
    expect(steps()).toEqual(["confirm turned-a.png"]);
    expect(status.markLinesPrinting).not.toHaveBeenCalled();
    expect(upload.uploadWorkshopBatch).not.toHaveBeenCalled();
    expect(r).toMatchObject({ cancelled: true, sheetsGenerated: 0, statusesUpdated: 0, files: [] });
  });

  it("no warnings: the operator is not asked, the flow is unchanged", async () => {
    const r = await run([tile(1, "a.png")], undefined, answering(false));
    expect(steps()).toEqual(["download x_1_1p.pdf", "mark", "upload x_1_1p.pdf"]);
    expect(r).toMatchObject({ cancelled: false, warnings: [] });
  });

  it("a rebuild after another worker took a line does not ask again about what was agreed", async () => {
    const all = [tile(1, "turned-a.png"), tile(2, "b.png")];
    let reads = 0;
    // Read 1: before the run; read 2: after the first build — line 2 was started meanwhile.
    const r = await run(all, async () => ((reads += 1) === 2 ? all.slice(0, 1) : all), answering(true));
    expect(steps()).toEqual(["confirm turned-a.png", "download x_1_1p.pdf", "mark", "upload x_1_1p.pdf"]);
    expect(r.leftOut.map((l) => [l.orderNumber, l.reason])).toEqual([[2, "changed"]]);
  });

  it("splits into files that fit; a file over the limit is never uploaded; a failed upload is said", async () => {
    sheetsPerBook = 2;
    const r = await run([1, 2, 3].map((n) => tile(n, `${n}.png`)));
    expect(steps()).toEqual([
      "download x_1_2_2p_part-1-of-2.pdf",
      "download x_3_1p_part-2-of-2.pdf",
      "mark",
      "upload x_1_2_2p_part-1-of-2.pdf",
      "upload x_3_1p_part-2-of-2.pdf",
    ]);
    expect(r.files.map((f) => f.sheets)).toEqual([2, 1]);

    log.length = 0;
    pdfBytes = 1001;
    sheetsPerBook = Infinity;
    const big = await run([tile(1, "a.png")]);
    expect(big.files[0]!.history).toBe("too_big");
    expect(steps()).toEqual(["download x_1_1p.pdf", "mark"]);

    pdfBytes = 10;
    upload.uploadWorkshopBatch.mockRejectedValue(new Error("502"));
    expect((await run([tile(1, "a.png")])).files[0]!.history).toBe("failed");
  });
});
