import { describe, expect, it } from "vitest";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import {
  notebookLinesNamedPdf,
  planNotebookRun,
  NOTEBOOK_BATCH_ELIGIBLE_STATUS,
  filterTilesReadyForBatch,
  flattenNotebookSectionTiles,
  notebookFileKind,
  notebookLineStatusSnapshot,
  orderIdsToPromote,
  splitNotebookTilesBySide,
  splitNotebookTilesIntoBatches,
  type NotebookBatchTileFromSection,
} from "./notebookBatchFromSection";
import type {
  WorkshopBoardFile,
  WorkshopBoardGroup,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";

/** Minimal valid-shape file for the pure helpers. */
function file(partial: Partial<WorkshopBoardFile> = {}): WorkshopBoardFile {
  return {
    id: partial.id ?? "file-1",
    fileName: partial.fileName ?? "default.png",
    fileUrl: partial.fileUrl ?? "https://cdn/example.png",
    copies: partial.copies ?? 1,
    color: partial.color ?? "",
    paperType: partial.paperType ?? null,
    pageCount: partial.pageCount ?? null,
    orderLineId: partial.orderLineId ?? null,
  };
}

/** Minimal valid-shape line (only the fields our helpers read). */
function line(partial: {
  orderId: string;
  orderLineId?: string;
  orderNumber: number;
  status?: string;
  /** The line's own status; default: what the order status maps to (step 1). */
  lineStatus?: string;
  files: WorkshopBoardFile[];
}): WorkshopBoardLine {
  return {
    uid: `${partial.orderId}::${partial.orderLineId ?? "line-1"}`,
    orderId: partial.orderId,
    orderLineId: partial.orderLineId ?? "line-1",
    orderNumber: partial.orderNumber,
    lineIndex: 1,
    totalLines: 1,
    phone: "079999999",
    clientName: null,
    status: partial.status ?? NOTEBOOK_BATCH_ELIGIBLE_STATUS,
    lineStatus: partial.lineStatus ?? lineStatusForOrderStatus(partial.status ?? NOTEBOOK_BATCH_ELIGIBLE_STATUS),
    isPrio: false,
    unreadCommentCount: 0,
    commentCount: 0,
    createdAt: "2026-10-02T12:00:00Z",
    productType: "notebook",
    facts: {
      kind: "notebook",
      data: {
        sku: "NB-A5",
        displayName: "Notebook A5",
        imageUrl: null,
        coverColorHex: null,
        paperKind: null,
        quantity: 1,
      },
    },
    files: partial.files,
    notes: null,
    createdByName: null,
    sentToWorkshopByName: null,
  };
}

function group(key: string, lines: WorkshopBoardLine[]): WorkshopBoardGroup {
  const totalQty = lines.reduce((s, l) => s + l.files.length, 0);
  return {
    key,
    label: key,
    aggregate: {
      lineCount: lines.length,
      orderCount: new Set(lines.map((l) => l.orderId)).size,
      totalQty,
    },
    lines,
    meta: {},
  };
}

function section(groups: WorkshopBoardGroup[]): WorkshopBoardSection {
  const lineCount = groups.reduce((s, g) => s + g.lines.length, 0);
  const totalQty = groups.reduce((s, g) => s + g.aggregate.totalQty, 0);
  const orderCount = new Set(
    groups.flatMap((g) => g.lines.map((l) => l.orderId)),
  ).size;
  return {
    key: "notebook",
    productType: "notebook",
    groups,
    totals: { lineCount, orderCount, totalQty },
  };
}

describe("flattenNotebookSectionTiles", () => {
  it("walks groups → lines → files in UI order and expands copies", () => {
    const sec = section([
      group("green", [
        line({
          orderId: "ord-1",
          orderNumber: 8228,
          files: [file({ id: "f1", fileName: "8228-verde-A5.png", copies: 2 })],
        }),
      ]),
      group("blue", [
        line({
          orderId: "ord-2",
          orderNumber: 8231,
          files: [file({ id: "f2", fileName: "8231-albastru.png" })],
        }),
      ]),
    ]);

    const tiles = flattenNotebookSectionTiles(sec);
    expect(tiles).toHaveLength(3);
    // copies = 2 → two tiles for order 8228
    expect(tiles[0]).toMatchObject({ orderId: "ord-1", orderNumber: 8228 });
    expect(tiles[1]).toMatchObject({ orderId: "ord-1", orderNumber: 8228 });
    expect(tiles[2]).toMatchObject({ orderId: "ord-2", orderNumber: 8231 });
  });

  it("overrides parser orderNumber with the authoritative line.orderNumber", () => {
    const sec = section([
      group("green", [
        line({
          orderId: "ord-1",
          orderNumber: 9999, // authoritative
          // file name doesn't start with the right digits — parser would say null.
          files: [file({ fileName: "cover_verde.png" })],
        }),
      ]),
    ]);
    const tiles = flattenNotebookSectionTiles(sec);
    expect(tiles[0]!.parsed.orderNumber).toBe(9999);
    expect(tiles[0]!.parsed.color.slug).toBe("verde");
  });

  it("defaults missing/invalid copies to 1", () => {
    const sec = section([
      group("x", [
        line({
          orderId: "ord-1",
          orderNumber: 1,
          files: [
            file({ fileName: "a.png", copies: 0 }), // → 1
            file({ fileName: "b.png", copies: -5 }), // → 1
            file({ fileName: "c.png", copies: 2.9 }), // → floor = 2
          ],
        }),
      ]),
    ]);
    const tiles = flattenNotebookSectionTiles(sec);
    expect(tiles).toHaveLength(1 + 1 + 2);
  });

  it("empty section → empty list", () => {
    expect(flattenNotebookSectionTiles(section([]))).toEqual([]);
  });
});

describe("filterTilesReadyForBatch (idempotency boundary)", () => {
  function tile(
    orderId: string,
    orderNumber: number,
  ): NotebookBatchTileFromSection {
    return {
      orderId,
      orderNumber,
      orderLineId: `${orderId}-line`,
      file: file({ fileName: `${orderNumber}.png` }),
      side: "front",
      parsed: {
        orderNumber,
        baseName: `${orderNumber}`,
        color: {
          slug: "unknown",
          hex: "#777",
          label: { ro: "?", ru: "?", en: "?" },
        },
      },
    };
  }

  it("keeps only tiles whose LINE is waiting (SENT_TO_WORKSHOP in order-status words)", () => {
    const tiles = [tile("a", 1), tile("b", 2), tile("c", 3), tile("d", 4)];
    const status = new Map<string, string>([
      ["a::a-line", NOTEBOOK_BATCH_ELIGIBLE_STATUS],
      ["b::b-line", "WORKSHOP_PRINTING"],
      ["c::c-line", NOTEBOOK_BATCH_ELIGIBLE_STATUS],
      ["d::d-line", "WORKSHOP_READY"],
    ]);
    const fresh = filterTilesReadyForBatch(tiles, status);
    expect(fresh.map((t) => t.orderId)).toEqual(["a", "c"]);
  });

  it("all stale → empty output", () => {
    const tiles = [tile("a", 1), tile("b", 2)];
    const status = new Map<string, string>([
      ["a::a-line", "WORKSHOP_PRINTING"],
      ["b::b-line", "WORKSHOP_READY"],
    ]);
    expect(filterTilesReadyForBatch(tiles, status)).toEqual([]);
  });

  it("missing status in snapshot → tile dropped (defensive)", () => {
    const tiles = [tile("a", 1)];
    expect(filterTilesReadyForBatch(tiles, new Map())).toEqual([]);
  });

  it("a waiting notebook of an order whose banner prints is batched; a printing one is not", () => {
    const sec = section([
      group("NB-A5", [
        line({
          orderId: "o1",
          orderLineId: "nb-waiting",
          orderNumber: 9452,
          status: "WORKSHOP_PRINTING",
          lineStatus: "WAITING",
          files: [file({ id: "f1", fileName: "9452.png" }), file({ id: "f2", fileName: "9452b.png" })],
        }),
        line({
          orderId: "o2",
          orderLineId: "nb-printing",
          orderNumber: 9453,
          status: "WORKSHOP_PRINTING",
          lineStatus: "PRINTING",
          files: [file({ id: "f3", fileName: "9453.png" })],
        }),
      ]),
    ]);
    const fresh = filterTilesReadyForBatch(flattenNotebookSectionTiles(sec), notebookLineStatusSnapshot(sec));
    expect(fresh.map((t) => t.orderLineId)).toEqual(["nb-waiting", "nb-waiting"]);
  });
});

describe("«Нужен макет» notebooks (step 3)", () => {
  it("snapshot says NEEDS_LAYOUT and the tiles are dropped; siblings stay", () => {
    const sec = section([
      group("NB-A5", [
        line({ orderId: "o1", orderLineId: "nb-ok", orderNumber: 9751, lineStatus: "WAITING", files: [file({ id: "f1", fileName: "9751.png" })] }),
        line({ orderId: "o1", orderLineId: "nb-held", orderNumber: 9751, lineStatus: "NEEDS_LAYOUT", files: [file({ id: "f2", fileName: "9751b.png", copies: 2 })] }),
        line({ orderId: "o2", orderLineId: "nb-held-printing", orderNumber: 9752, status: "WORKSHOP_PRINTING", lineStatus: "NEEDS_LAYOUT", files: [file({ id: "f3", fileName: "9752.png" })] }),
        line({ orderId: "o3", orderLineId: "nb-other", orderNumber: 9753, lineStatus: "WAITING", files: [file({ id: "f4", fileName: "9753.png" })] }),
      ]),
    ]);
    const snap = notebookLineStatusSnapshot(sec);
    expect(snap.get("o1::nb-held")).toBe("NEEDS_LAYOUT");
    expect(snap.get("o2::nb-held-printing")).toBe("NEEDS_LAYOUT");
    expect(snap.get("o1::nb-ok")).toBe(NOTEBOOK_BATCH_ELIGIBLE_STATUS);
    const fresh = filterTilesReadyForBatch(flattenNotebookSectionTiles(sec), snap);
    expect(fresh.map((t) => t.orderLineId)).toEqual(["nb-ok", "nb-other"]);
    expect(orderIdsToPromote(fresh)).toEqual(["o1", "o3"]);
  });
});

describe("orderIdsToPromote", () => {
  function tile(orderId: string): NotebookBatchTileFromSection {
    return {
      orderId,
      orderNumber: 1,
      orderLineId: "l",
      file: file(),
      side: "front",
      parsed: {
        orderNumber: 1,
        baseName: "x",
        color: {
          slug: "unknown",
          hex: "#777",
          label: { ro: "?", ru: "?", en: "?" },
        },
      },
    };
  }

  it("dedupes and preserves first-appearance order", () => {
    expect(
      orderIdsToPromote([tile("a"), tile("b"), tile("a"), tile("c"), tile("b")]),
    ).toEqual(["a", "b", "c"]);
  });

  it("empty input → empty output", () => {
    expect(orderIdsToPromote([])).toEqual([]);
  });
});

describe("splitNotebookTilesIntoBatches (max=8)", () => {
  const MAX = 8;
  const seq = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);

  it("8 → [[8]]", () => {
    expect(splitNotebookTilesIntoBatches(seq(8), MAX)).toEqual([seq(8)]);
  });

  it("9 → [[7], [2]] (steal one so last batch is 2, not 1)", () => {
    const out = splitNotebookTilesIntoBatches(seq(9), MAX);
    expect(out.map((b) => b.length)).toEqual([7, 2]);
    // flattened preserves order (just not the exact split point)
    expect(out.flat()).toEqual(seq(9));
  });

  it("17 → [[8], [7], [2]]", () => {
    const out = splitNotebookTilesIntoBatches(seq(17), MAX);
    expect(out.map((b) => b.length)).toEqual([8, 7, 2]);
    expect(out.flat()).toEqual(seq(17));
  });

  it("25 → [[8], [8], [7], [2]]", () => {
    const out = splitNotebookTilesIntoBatches(seq(25), MAX);
    expect(out.map((b) => b.length)).toEqual([8, 8, 7, 2]);
    expect(out.flat()).toEqual(seq(25));
  });

  it("2 → [[2]] (no fix-up needed)", () => {
    expect(splitNotebookTilesIntoBatches(seq(2), MAX)).toEqual([seq(2)]);
  });

  it("1 → [[1]] (caller must gate on length >= 2; helper stays total)", () => {
    expect(splitNotebookTilesIntoBatches(seq(1), MAX)).toEqual([[1]]);
  });

  it("0 → []", () => {
    expect(splitNotebookTilesIntoBatches([], MAX)).toEqual([]);
  });

  it("16 → [[8], [8]] (clean split, no fix-up)", () => {
    const out = splitNotebookTilesIntoBatches(seq(16), MAX);
    expect(out.map((b) => b.length)).toEqual([8, 8]);
  });

  it("throws on invalid max", () => {
    expect(() => splitNotebookTilesIntoBatches([1, 2], 1)).toThrow(/max/);
    expect(() => splitNotebookTilesIntoBatches([1, 2], 0)).toThrow(/max/);
    expect(() => splitNotebookTilesIntoBatches([1, 2], 2.5)).toThrow(/max/);
  });
});

describe("two-sided notebooks (back cover)", () => {
  const sec = (): WorkshopBoardSection =>
    section([
      group("black", [
        line({
          orderId: "o1",
          orderLineId: "l1",
          orderNumber: 11717,
          files: [
            file({ id: "f1", fileName: "fata.jpg", copies: 2, paperType: "notebook:front" }),
            file({ id: "b1", fileName: "verso.jpg", copies: 2, paperType: "notebook:back" }),
          ],
        }),
        line({ orderId: "o2", orderLineId: "l2", orderNumber: 11718, files: [file({ id: "f2", fileName: "x.png", copies: 1 })] }),
      ]),
    ]);

  it("lists every front cover first, then the back covers", () => {
    const tiles = flattenNotebookSectionTiles(sec());
    expect(tiles.map((t) => `${t.file.id}:${t.side}`)).toEqual(["f1:front", "f1:front", "f2:front", "b1:back", "b1:back"]);
  });

  it("never puts back covers on the same PNG as front covers", () => {
    const batches = splitNotebookTilesBySide(flattenNotebookSectionTiles(sec()), 8);
    expect(batches.map((b) => b.map((t) => t.side))).toEqual([
      ["front", "front", "front"],
      ["back", "back"],
    ]);
  });
});

describe("cover print size and file kind for the composer", () => {
  it("carries the line's print size on every tile (absent when the snapshot has none)", () => {
    const withSize = line({ orderId: "o1", orderNumber: 1, files: [file({ copies: 2 })] });
    if (withSize.facts.kind === "notebook") Object.assign(withSize.facts.data, { printWidthCm: 14, printHeightCm: 21.4 });
    const tiles = flattenNotebookSectionTiles(
      section([group("g", [withSize, line({ orderId: "o2", orderNumber: 2, files: [file({ id: "f2" })] })])]),
    );
    expect(tiles.map((t) => t.printSize ?? null)).toEqual([{ widthCm: 14, heightCm: 21.4 }, { widthCm: 14, heightCm: 21.4 }, null]);
  });

  it("tells PNG, JPEG and PDF covers apart by their first bytes", () => {
    expect(notebookFileKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).toBe("png");
    expect(notebookFileKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(notebookFileKind(new TextEncoder().encode("%PDF-1.4\n"))).toBe("pdf");
    expect(notebookFileKind(new TextEncoder().encode("\n\n%PDF-1.7"))).toBe("pdf");
    expect(notebookFileKind(new TextEncoder().encode("II*\u0000"))).toBe("other");
  });
});

describe("planNotebookRun: the PNGs once the lines that cannot go on one are known", () => {
  type T = { orderId: string; orderLineId: string; side: "front" | "back"; n: string };
  const t = (n: string, side: "front" | "back" = "front"): T => ({ orderId: `o${n}`, orderLineId: `l${n}`, side, n });
  const keys = (...n: string[]) => new Set(n.map((x) => `o${x}::l${x}`));
  const names = (batches: T[][]) => batches.map((b) => b.map((x) => `${x.n}${x.side === "back" ? "b" : ""}`));

  it("nothing left out: the same PNGs as splitNotebookTilesBySide", () => {
    const tiles = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => t(n));
    const plan = planNotebookRun(tiles, new Set(), 8);
    expect(names(plan.batches)).toEqual(names(splitNotebookTilesBySide(tiles as never, 8) as never));
    expect(plan.alone).toEqual([]);
  });

  it("left-out lines leave no hole: the rest is split again", () => {
    const tiles = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => t(n));
    // Pre-split it was [1..7] [8, 9]; without 9 the second PNG would have had one cover.
    expect(names(planNotebookRun(tiles, keys("9"), 8).batches)).toEqual([["1", "2", "3", "4", "5", "6", "7", "8"]]);
  });

  it("a left-out two-sided line takes its back cover with it; a lone back of a printed front is a lone back", () => {
    const tiles = [t("1"), t("2"), t("3"), t("1", "back"), t("2", "back")];
    const plan = planNotebookRun(tiles, keys("2"), 8);
    expect(names(plan.batches)).toEqual([["1", "3"]]);
    expect(plan.loneBacks.map((x) => x.n)).toEqual(["1"]);
    expect(plan.alone).toEqual([]);
  });

  it("a front cover that would be alone keeps its line (back included) waiting", () => {
    const plan = planNotebookRun([t("1"), t("2"), t("1", "back"), t("2", "back")], keys("2"), 8);
    expect(plan.batches).toEqual([]);
    expect(plan.loneBacks).toEqual([]);
    expect(plan.alone.map((x) => `${x.n}${x.side}`)).toEqual(["1front", "1back"]);
  });

  it("the modal tells PDF covers by their names", () => {
    const tile = (n: string, fileName: string) => ({ orderId: `o${n}`, orderLineId: `l${n}`, file: file({ fileName }) });
    expect(notebookLinesNamedPdf([tile("1", "a.png"), tile("2", "Cover.PDF"), tile("3", "b.jpg")])).toEqual(keys("2"));
  });
});
