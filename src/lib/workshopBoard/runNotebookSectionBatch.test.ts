import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseNotebookColorFromFileName } from "@/lib/notebook/parseNotebookColorFromFileName";
import type { NotebookBatchTileFromSection } from "./notebookBatchFromSection";

const composed: Array<{ names: string[]; printSizesCm: unknown }> = [];
vi.mock("@/lib/notebook/composeNotebookBatchPng", () => ({
  NOTEBOOK_BATCH_MAX_FILES: 8,
  composeNotebookBatchPng: vi.fn(async (files: File[], options: { printSizesCm?: unknown }) => {
    if (files.some((f) => f.name.startsWith("broken"))) throw new Error("decode failed");
    composed.push({ names: files.map((f) => f.name), printSizesCm: options.printSizesCm });
    return {
      blob: new Blob(["png"]),
      plan: files.map((f) => ({ warnings: f.name.startsWith("lying") ? [{ kind: "turned" }] : [] })),
    };
  }),
  downloadBlob: vi.fn(),
}));
vi.mock("@/lib/workshopBatches/uploadClient", () => ({ uploadWorkshopBatch: vi.fn(async () => undefined) }));
const cleanFileForPrint = vi.fn(async (file: File) => file);
vi.mock("@/lib/printClean/cleanInBrowser", () => ({ cleanFileForPrint: (file: File) => cleanFileForPrint(file) }));
const marked: string[][] = [];
vi.mock("./lineStatusClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lineStatusClient")>()),
  markLinesPrinting: vi.fn(async (tiles: { orderLineId: string }[]) => {
    marked.push([...new Set(tiles.map((t) => t.orderLineId))]);
    return { updated: 1, failed: 0 };
  }),
}));

const { runNotebookSectionBatch } = await import("./runNotebookSectionBatch");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = new TextEncoder().encode("%PDF-1.7\n");
const A5 = { widthCm: 14, heightCm: 21.4 };

function tile(line: string, fileId: string, fileName: string, side: "front" | "back" = "front"): NotebookBatchTileFromSection {
  return {
    orderId: `o-${line}`,
    orderNumber: Number(line),
    orderLineId: `l-${line}`,
    file: { id: fileId, fileName, fileUrl: "", copies: 1, color: "color", paperType: null, pageCount: null },
    side,
    parsed: parseNotebookColorFromFileName(fileName),
    printSize: A5,
  };
}

describe("runNotebookSectionBatch", () => {
  beforeEach(() => {
    composed.length = 0;
    marked.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.endsWith("/gone") ? new Response("", { status: 404 }) : new Response(url.endsWith("/pdf") ? PDF : PNG, { status: 200 }),
      ),
    );
  });

  it("leaves a line with a PDF cover out (it keeps waiting) and composes the others at their print size", async () => {
    const tiles = [tile("101", "a", "a.png"), tile("102", "pdf", "cover.pdf"), tile("103", "b", "lying.png")];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });

    expect(composed).toEqual([{ names: ["a.png", "lying.png"], printSizesCm: [A5, A5] }]);
    expect(result.batchesGenerated).toBe(1);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut).toEqual([{ orderNumber: 102, orderLineId: "l-102", fileName: "cover.pdf", reason: "pdf" }]);
    expect(result.tileNotices).toEqual([{ orderNumber: 103, fileName: "lying.png", copies: 1, warnings: [{ kind: "turned" }] }]);
    // Only the printed lines go «Печатается».
    expect(marked).toEqual([["l-101", "l-103"]]);
  });

  it("puts the cleaned cover on the sheet, cleaning each file once", async () => {
    cleanFileForPrint.mockClear();
    cleanFileForPrint.mockImplementation(async (file) => new File([file], `clean-${file.name}`));
    try {
      const tiles = [tile("101", "a", "a.png"), tile("101", "a", "a.png"), tile("103", "b", "b.png")];
      await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    } finally {
      cleanFileForPrint.mockImplementation(async (file) => file);
    }
    expect(composed[0].names).toEqual(["clean-a.png", "clean-a.png", "clean-b.png"]);
    expect(cleanFileForPrint).toHaveBeenCalledTimes(2);
  });

  it("splits again after the left-out lines: valid covers of different batches share one PNG, nothing counted as failed", async () => {
    // As the modal used to pre-split 9 covers: [7] [2]; the second PNG would have held one cover only.
    const tiles = [
      ...["201", "202", "203", "204", "205", "206"].map((n) => tile(n, `f${n}`, `${n}.png`)),
      tile("207", "pdf", "207.pdf"),
      tile("208", "f208", "208.png"),
      tile("209", "pdf", "209.pdf"),
    ];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    expect(composed.map((c) => c.names)).toEqual([["201.png", "202.png", "203.png", "204.png", "205.png", "206.png", "208.png"]]);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut.map((l) => [l.orderNumber, l.reason])).toEqual([
      [207, "pdf"],
      [209, "pdf"],
    ]);
    expect(marked).toEqual([["l-201", "l-202", "l-203", "l-204", "l-205", "l-206", "l-208"]]);
  });

  it("two-sided A (PNG/PNG) next to B (PNG/PDF) and a one-sided C: A and C print, B waits", async () => {
    const tiles = [
      tile("301", "aF", "a-front.png"),
      tile("302", "bF", "b-front.png"),
      tile("303", "cF", "c-front.png"),
      tile("301", "aB", "a-back.png", "back"),
      tile("302", "pdf", "b-back.pdf", "back"),
    ];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    // Fronts on one PNG; A's back is the run's only back cover: printed from its own file, as before.
    expect(composed.map((c) => c.names)).toEqual([["a-front.png", "c-front.png"]]);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut).toEqual([{ orderNumber: 302, orderLineId: "l-302", fileName: "b-back.pdf", reason: "pdf" }]);
    expect(marked).toEqual([["l-301", "l-303"]]);
  });

  it("the only cover left to print is named «alone» (a PNG needs two), not «layouts failed», and keeps waiting", async () => {
    const tiles = [
      tile("401", "aF", "a-front.png"),
      tile("402", "bF", "b-front.png"),
      tile("401", "aB", "a-back.png", "back"),
      tile("402", "pdf", "b-back.pdf", "back"),
    ];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    expect(composed).toEqual([]);
    expect(result.batchesGenerated).toBe(0);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut).toEqual([
      { orderNumber: 402, orderLineId: "l-402", fileName: "b-back.pdf", reason: "pdf" },
      { orderNumber: 401, orderLineId: "l-401", fileName: "a-front.png", reason: "alone" },
    ]);
    // A's back is not «printed from its own file» while its front waits.
    expect(marked).toEqual([]);
  });

  it("a PNG that fails names its lines «compose»; a line with a cover on it is never marked, even if its other side printed", async () => {
    const tiles = [
      tile("501", "aF", "a-front.png"),
      tile("502", "bF", "b-front.png"),
      tile("501", "aB", "broken-a-back.png", "back"),
      tile("503", "cB", "c-back.png", "back"),
    ];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    expect(composed.map((c) => c.names)).toEqual([["a-front.png", "b-front.png"]]);
    expect(result.batchesGenerated).toBe(1);
    expect(result.batchesFailed).toBe(1);
    expect(result.leftOut.map((l) => [l.orderNumber, l.reason])).toEqual([
      [501, "compose"],
      [503, "compose"],
    ]);
    expect(marked).toEqual([["l-502"]]);
  });

  it("a cover that did not download keeps its whole line out of the PNGs (never printed in part)", async () => {
    const tiles = [tile("601", "aF", "a-front.png"), tile("601", "gone", "a-back.png", "back"), tile("602", "b", "b.png"), tile("603", "c", "c.png")];
    const result = await runNotebookSectionBatch({ tiles, onProgress: () => {} });
    expect(result.fetchFailures).toBe(1);
    expect(composed.map((c) => c.names)).toEqual([["b.png", "c.png"]]);
    expect(marked).toEqual([["l-602", "l-603"]]);
  });

  it("does not count a batch of PDF lines only as a failed layout", async () => {
    const result = await runNotebookSectionBatch({
      tiles: [tile("101", "a", "a.png"), tile("104", "c", "c.png"), tile("102", "pdf", "x.pdf"), tile("105", "pdf", "y.pdf")],
      onProgress: () => {},
    });
    expect(result.batchesGenerated).toBe(1);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut.map((l) => l.orderNumber)).toEqual([102, 105]);
    expect(marked).toEqual([["l-101", "l-104"]]);
  });

  it("marks nothing when every cover is a PDF", async () => {
    const result = await runNotebookSectionBatch({
      tiles: [tile("102", "pdf", "x.pdf"), tile("105", "pdf", "y.pdf")],
      onProgress: () => {},
    });
    expect(result.batchesGenerated).toBe(0);
    expect(result.statusesUpdated).toBe(0);
    expect(marked).toEqual([]);
  });
});
