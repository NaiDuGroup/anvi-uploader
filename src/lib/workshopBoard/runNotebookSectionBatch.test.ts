import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseNotebookColorFromFileName } from "@/lib/notebook/parseNotebookColorFromFileName";
import type { NotebookBatchTileFromSection } from "./notebookBatchFromSection";

const composed: Array<{ names: string[]; printSizesCm: unknown }> = [];
vi.mock("@/lib/notebook/composeNotebookBatchPng", () => ({
  composeNotebookBatchPng: vi.fn(async (files: File[], options: { printSizesCm?: unknown }) => {
    composed.push({ names: files.map((f) => f.name), printSizesCm: options.printSizesCm });
    return {
      blob: new Blob(["png"]),
      plan: files.map((f) => ({ warnings: f.name.startsWith("lying") ? [{ kind: "turned" }] : [] })),
    };
  }),
  downloadBlob: vi.fn(),
}));
vi.mock("@/lib/workshopBatches/uploadClient", () => ({ uploadWorkshopBatch: vi.fn(async () => undefined) }));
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

function tile(line: string, fileId: string, fileName: string): NotebookBatchTileFromSection {
  return {
    orderId: `o-${line}`,
    orderNumber: Number(line),
    orderLineId: `l-${line}`,
    file: { id: fileId, fileName, fileUrl: "", copies: 1, color: "color", paperType: null, pageCount: null },
    side: "front",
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
      vi.fn(async (url: string) => new Response(url.endsWith("/pdf") ? PDF : PNG, { status: 200 })),
    );
  });

  it("leaves a line with a PDF cover out (it keeps waiting) and composes the others at their print size", async () => {
    const tiles = [tile("101", "a", "a.png"), tile("102", "pdf", "cover.pdf"), tile("103", "b", "lying.png")];
    const result = await runNotebookSectionBatch({ tilesInBatches: [tiles], onProgress: () => {} });

    expect(composed).toEqual([{ names: ["a.png", "lying.png"], printSizesCm: [A5, A5] }]);
    expect(result.batchesGenerated).toBe(1);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut).toEqual([{ orderNumber: 102, orderLineId: "l-102", fileName: "cover.pdf", reason: "pdf" }]);
    expect(result.tileNotices).toEqual([{ orderNumber: 103, fileName: "lying.png", copies: 1, warnings: [{ kind: "turned" }] }]);
    // Only the printed lines go «Печатается».
    expect(marked).toEqual([["l-101", "l-103"]]);
  });

  it("does not count a batch of PDF lines only as a failed layout", async () => {
    const result = await runNotebookSectionBatch({
      tilesInBatches: [[tile("101", "a", "a.png"), tile("104", "c", "c.png")], [tile("102", "pdf", "x.pdf"), tile("105", "pdf", "y.pdf")]],
      onProgress: () => {},
    });
    expect(result.batchesGenerated).toBe(1);
    expect(result.batchesFailed).toBe(0);
    expect(result.leftOut.map((l) => l.orderNumber)).toEqual([102, 105]);
    expect(marked).toEqual([["l-101", "l-104"]]);
  });

  it("marks nothing when every cover is a PDF", async () => {
    const result = await runNotebookSectionBatch({
      tilesInBatches: [[tile("102", "pdf", "x.pdf"), tile("105", "pdf", "y.pdf")]],
      onProgress: () => {},
    });
    expect(result.batchesGenerated).toBe(0);
    expect(result.statusesUpdated).toBe(0);
    expect(marked).toEqual([]);
  });
});
