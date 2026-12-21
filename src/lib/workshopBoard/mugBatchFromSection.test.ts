import { describe, expect, it } from "vitest";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import { MUG_SHEET_SLOTS } from "@/lib/mug/composeMugSheetPng";
import {
  MUG_BATCH_ELIGIBLE_STATUS,
  filterMugTilesReadyForBatch,
  flattenMugSectionTiles,
  mugLineStatusSnapshot,
  mugOrderIdsToPromote,
  mugTilesOfPrintedLines,
  splitMugTilesIntoSheets,
  packMugTilesIntoSheets,
  freshMugTiles,
  mugSectionProblems,
  stockMugLineTiles,
  type MugBatchTileFromSection,
} from "./mugBatchFromSection";
import type {
  SublimationLineFacts,
  WorkshopBoardFile,
  WorkshopBoardGroup,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";

/** Minimal valid-shape file for the pure helpers. */
function file(partial: Partial<WorkshopBoardFile> = {}): WorkshopBoardFile {
  return {
    id: partial.id ?? "file-1",
    fileName: partial.fileName ?? "cana.png",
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
  /** Mug print area from the snapshot; omitted = old snapshot. */
  print?: { widthCm: number; heightCm: number };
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
    status: partial.status ?? MUG_BATCH_ELIGIBLE_STATUS,
    lineStatus: partial.lineStatus ?? lineStatusForOrderStatus(partial.status ?? MUG_BATCH_ELIGIBLE_STATUS),
    isPrio: false,
    unreadCommentCount: 0,
    commentCount: 0,
    createdAt: "2026-10-02T12:00:00Z",
    productType: "mug",
    facts: {
      kind: "mug",
      data: {
        sku: "CANA-ALB",
        displayName: "Кружка белая",
        imageUrl: null,
        bodyColorHex: null,
        handleColorHex: null,
        quantity: 1,
        ...(partial.print
          ? {
              printWidthCm: partial.print.widthCm,
              printHeightCm: partial.print.heightCm,
            }
          : {}),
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
    key: "mug",
    productType: "mug",
    groups,
    totals: { lineCount, orderCount, totalQty },
  };
}

function tile(
  orderId: string,
  orderNumber: number,
): MugBatchTileFromSection {
  return { orderId, orderNumber, orderLineId: "line-1", file: file() };
}

describe("flattenMugSectionTiles", () => {
  it("walks groups → lines → files in UI order and expands copies", () => {
    const sec = section([
      group("CANA-ALB", [
        line({
          orderId: "ord-1",
          orderNumber: 8228,
          files: [file({ id: "f1", copies: 2 })],
        }),
      ]),
      group("CANA-NEAGRA", [
        line({
          orderId: "ord-2",
          orderNumber: 8231,
          files: [file({ id: "f2" })],
        }),
      ]),
    ]);

    const tiles = flattenMugSectionTiles(sec);
    expect(tiles).toHaveLength(3);
    expect(tiles[0]).toMatchObject({ orderId: "ord-1", orderNumber: 8228 });
    expect(tiles[1]).toMatchObject({ orderId: "ord-1", orderNumber: 8228 });
    expect(tiles[2]).toMatchObject({ orderId: "ord-2", orderNumber: 8231 });
  });

  it("treats zero / negative copies as one tile", () => {
    const sec = section([
      group("CANA-ALB", [
        line({
          orderId: "ord-1",
          orderNumber: 8228,
          files: [file({ id: "f1", copies: 0 }), file({ id: "f2", copies: -3 })],
        }),
      ]),
    ]);

    expect(flattenMugSectionTiles(sec)).toHaveLength(2);
  });
});

describe("filterMugTilesReadyForBatch (line status)", () => {
  it("keeps only tiles whose LINE is still waiting to print", () => {
    const tiles = [tile("ord-1", 8228), tile("ord-2", 8231)];
    const statuses = new Map([
      ["ord-1::line-1", MUG_BATCH_ELIGIBLE_STATUS],
      ["ord-2::line-1", "WORKSHOP_PRINTING"],
    ]);

    const fresh = filterMugTilesReadyForBatch(tiles, statuses);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.orderId).toBe("ord-1");
  });

  it("drops tiles whose line is missing from the snapshot", () => {
    expect(filterMugTilesReadyForBatch([tile("ord-1", 8228)], new Map())).toEqual(
      [],
    );
  });

  it("includes a waiting mug of an order whose banner is printing (order WORKSHOP_PRINTING)", () => {
    const sec = section([
      group("CANA-ALB", [
        line({
          orderId: "ord-9452",
          orderLineId: "mug-line",
          orderNumber: 9452,
          status: "WORKSHOP_PRINTING",
          lineStatus: "WAITING",
          files: [file({ id: "f-mug" })],
        }),
        line({
          orderId: "ord-9460",
          orderLineId: "mug-printing",
          orderNumber: 9460,
          status: "WORKSHOP_PRINTING",
          lineStatus: "PRINTING",
          files: [file({ id: "f-printing" })],
        }),
        line({
          orderId: "ord-9470",
          orderLineId: "mug-done",
          orderNumber: 9470,
          status: "WORKSHOP_PRINTING",
          lineStatus: "DONE",
          files: [file({ id: "f-done" })],
        }),
        line({
          orderId: "ord-9480",
          orderLineId: "mug-needs-layout",
          orderNumber: 9480,
          status: "SENT_TO_WORKSHOP",
          lineStatus: "NEEDS_LAYOUT",
          files: [file({ id: "f-nl" })],
        }),
      ]),
    ]);
    const snapshot = mugLineStatusSnapshot(sec);
    expect(snapshot.get("ord-9452::mug-line")).toBe("SENT_TO_WORKSHOP");
    const fresh = filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), snapshot);
    // Step 3: a «Нужен макет» mug is never batched (its own snapshot word).
    expect(snapshot.get("ord-9480::mug-needs-layout")).toBe("NEEDS_LAYOUT");
    expect(fresh.map((t) => t.orderLineId)).toEqual(["mug-line"]);
  });

  it("excludes every line of a finished order, whatever the line says", () => {
    const sec = section([
      group("CANA-ALB", [
        line({
          orderId: "ord-1",
          orderNumber: 1,
          status: "RETURNED_TO_STUDIO",
          lineStatus: "WAITING",
          files: [file()],
        }),
      ]),
    ]);
    expect(filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), mugLineStatusSnapshot(sec))).toEqual([]);
  });

  it("keys lines per order, so legacy lines of two orders do not collide", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "a", orderLineId: "legacy", orderNumber: 1, status: "SENT_TO_WORKSHOP", files: [file()] }),
        line({ orderId: "b", orderLineId: "legacy", orderNumber: 2, status: "WORKSHOP_PRINTING", files: [file()] }),
      ]),
    ]);
    const fresh = filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), mugLineStatusSnapshot(sec));
    expect(fresh.map((t) => t.orderId)).toEqual(["a"]);
  });
});

describe("«Нужен макет» mugs (step 3)", () => {
  it("a flagged mug of a multi-mug order is skipped, its sibling mug and other orders are batched", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "o1", orderLineId: "m1", orderNumber: 9751, status: "SENT_TO_WORKSHOP", lineStatus: "WAITING", files: [file({ id: "a", copies: 2 })] }),
        line({ orderId: "o1", orderLineId: "m2", orderNumber: 9751, status: "SENT_TO_WORKSHOP", lineStatus: "NEEDS_LAYOUT", files: [file({ id: "b", copies: 3 })] }),
        line({ orderId: "o2", orderLineId: "m3", orderNumber: 9752, status: "SENT_TO_WORKSHOP", lineStatus: "WAITING", files: [file({ id: "c" })] }),
      ]),
    ]);
    const snap = mugLineStatusSnapshot(sec);
    expect(snap.get("o1::m2")).toBe("NEEDS_LAYOUT");
    expect(snap.get("o1::m1")).toBe(MUG_BATCH_ELIGIBLE_STATUS);
    const fresh = filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), snap);
    expect(fresh.map((t) => t.orderLineId)).toEqual(["m1", "m1", "m3"]);
    expect(mugOrderIdsToPromote(fresh)).toEqual(["o1", "o2"]);
  });

  it("a flagged mug of a printing order is skipped too", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "o1", orderLineId: "m1", orderNumber: 1, status: "WORKSHOP_PRINTING", lineStatus: "NEEDS_LAYOUT", files: [file()] }),
      ]),
    ]);
    expect(filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), mugLineStatusSnapshot(sec))).toEqual([]);
  });

  it("once fixed (back to WAITING) the mug is batched again", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "o1", orderLineId: "m1", orderNumber: 1, status: "SENT_TO_WORKSHOP", lineStatus: "WAITING", files: [file()] }),
      ]),
    ]);
    expect(filterMugTilesReadyForBatch(flattenMugSectionTiles(sec), mugLineStatusSnapshot(sec))).toHaveLength(1);
  });
});

describe("mugOrderIdsToPromote", () => {
  it("dedupes by order, preserving first-appearance order", () => {
    const tiles = [
      tile("ord-2", 8231),
      tile("ord-1", 8228),
      tile("ord-2", 8231),
    ];
    expect(mugOrderIdsToPromote(tiles)).toEqual(["ord-2", "ord-1"]);
  });
});

describe("mugTilesOfPrintedLines", () => {
  const t = (orderId: string, orderLineId: string) => ({ ...tile(orderId, 1), orderLineId });

  it("keeps every tile when nothing failed", () => {
    const tiles = [t("o1", "l1"), t("o1", "l1"), t("o2", "l2")];
    expect(mugTilesOfPrintedLines(tiles, new Set())).toEqual(tiles);
  });

  it("drops the whole line of a failed tile, other lines and orders stay", () => {
    const tiles = [t("o1", "l1"), t("o1", "l1"), t("o1", "l3"), t("o2", "l2")];
    const out = mugTilesOfPrintedLines(tiles, new Set([1]));
    expect(out.map((x) => `${x.orderId}/${x.orderLineId}`)).toEqual(["o1/l3", "o2/l2"]);
  });

  it("keys legacy lines (empty line id) per order", () => {
    const tiles = [t("o1", ""), t("o2", "")];
    expect(mugTilesOfPrintedLines(tiles, new Set([0])).map((x) => x.orderId)).toEqual(["o2"]);
  });
});

describe("splitMugTilesIntoSheets", () => {
  it("chunks by the sheet slot count", () => {
    expect(splitMugTilesIntoSheets([1, 2, 3, 4], MUG_SHEET_SLOTS)).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it("leaves a lone trailing tile on its own sheet", () => {
    expect(splitMugTilesIntoSheets([1, 2, 3], MUG_SHEET_SLOTS)).toEqual([
      [1, 2],
      [3],
    ]);
    expect(splitMugTilesIntoSheets([1], MUG_SHEET_SLOTS)).toEqual([[1]]);
  });

  it("returns nothing for an empty input", () => {
    expect(splitMugTilesIntoSheets([], MUG_SHEET_SLOTS)).toEqual([]);
  });

  it("rejects a nonsensical slot count", () => {
    expect(() => splitMugTilesIntoSheets([1], 0)).toThrow(/integer >= 1/);
    expect(() => splitMugTilesIntoSheets([1], 1.5)).toThrow(/integer >= 1/);
  });
});

describe("packMugTilesIntoSheets", () => {
  const BIG = { widthCm: 21, heightCm: 9.6 };
  const SMALL = { widthCm: 17, heightCm: 7 };
  const t = (id: string, printSize?: { widthCm: number; heightCm: number }) => ({
    id,
    printSize,
  });

  it("takes each line's print size from its snapshot, default 21 x 9.6", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "o1", orderNumber: 1, files: [file({ id: "f1" })] }),
        line({
          orderId: "o2",
          orderLineId: "small",
          orderNumber: 2,
          print: SMALL,
          files: [file({ id: "f2" })],
        }),
      ]),
    ]);
    expect(flattenMugSectionTiles(sec).map((x) => x.printSize)).toEqual([BIG, SMALL]);
  });

  it("a print size typed the other way round (9.6 × 21) is read as 21 × 9.6: 2 per A4, as the standard mug", () => {
    const sec = section([
      group("CANA-ALB", [
        line({ orderId: "o1", orderNumber: 1, print: { widthCm: 9.6, heightCm: 21 }, files: [file({ id: "f1" })] }),
        line({ orderId: "o2", orderLineId: "l2", orderNumber: 2, files: [file({ id: "f2" })] }),
      ]),
    ]);
    const tiles = flattenMugSectionTiles(sec);
    expect(tiles.map((x) => x.printSize)).toEqual([BIG, BIG]);
    expect(packMugTilesIntoSheets(tiles).map((sh) => sh.length)).toEqual([2]);
  });

  const ids = (tiles: { id: string; printSize?: unknown }[]) =>
    packMugTilesIntoSheets(tiles as ReturnType<typeof t>[]).map((sh) => sh.map((x) => x.id));
  const many = (prefix: string, n: number, size?: { widthCm: number; heightCm: number }) =>
    Array.from({ length: n }, (_, i) => t(`${prefix}${i + 1}`, size));

  it("puts one standard and one 180 ml mug on ONE sheet (owner's case)", () => {
    expect(ids([t("b1"), t("s1", SMALL)])).toEqual([["b1", "s1"]]);
    expect(ids([t("s1", SMALL), t("b1", BIG)])).toEqual([["s1", "b1"]]);
  });

  it("1 standard + 5 small → 2 sheets: 4 small, then standard + small", () => {
    expect(ids([t("b1"), ...many("s", 5, SMALL)])).toEqual([
      ["b1", "s5"],
      ["s1", "s2", "s3", "s4"],
    ]);
  });

  it("3 standard + 1 small → 2 sheets", () => {
    expect(ids([t("b1"), t("b2"), t("s1", SMALL), t("b3")])).toEqual([
      ["b1", "b2"],
      ["s1", "b3"],
    ]);
  });

  it("2 standard + 2 small → 2 sheets of one size each (mixing would not save one)", () => {
    expect(ids([t("b1"), t("s1", SMALL), t("b2"), t("s2", SMALL)])).toEqual([
      ["b1", "b2"],
      ["s1", "s2"],
    ]);
  });

  it("never needs more sheets than one size per sheet, and saves exactly the shared tails", () => {
    for (let big = 0; big <= 9; big += 1) {
      for (let small = 0; small <= 13; small += 1) {
        const tiles = [...many("b", big), ...many("s", small, SMALL)];
        const sheets = packMugTilesIntoSheets(tiles);
        const before = Math.ceil(big / 2) + Math.ceil(small / 4);
        // A sheet holds at most one of each next to the other: only an odd
        // standard tail and a small tail of 1 can share.
        const saved = big % 2 === 1 && small % 4 === 1 ? 1 : 0;
        expect(sheets.length, `${big} big + ${small} small`).toBe(before - saved);
        // Every tile exactly once.
        expect(sheets.flat().map((x) => x.id).sort()).toEqual(tiles.map((x) => x.id).sort());
        for (const sheet of sheets) {
          const b = sheet.filter((x) => !x.printSize).length;
          const s = sheet.length - b;
          expect(b <= 2 && s <= 4 && (b === 0 || s === 0 || (b === 1 && s === 1))).toBe(true);
        }
      }
    }
  });

  it("keeps one size on its own sheets exactly as before", () => {
    expect(ids(many("s", 9, SMALL))).toEqual([
      ["s1", "s2", "s3", "s4"],
      ["s5", "s6", "s7", "s8"],
      ["s9"],
    ]);
  });

  it("keeps the old 2-up split for default-size mugs", () => {
    const ids = packMugTilesIntoSheets([t("a"), t("b"), t("c")]).map((sh) =>
      sh.map((x) => x.id),
    );
    expect(ids).toEqual([["a", "b"], ["c"]]);
    expect(packMugTilesIntoSheets([])).toEqual([]);
  });
});

describe("sublimation lines on a stock mug go on the mug sheets", () => {
  const STD = { widthCm: 21, heightCm: 9.6 };
  /** A `sublimation_print` line on a «mugs» stock item, as groupLines builds it. */
  function stockMug(
    id: string,
    orderNumber: number,
    facts: Partial<SublimationLineFacts>,
    files: WorkshopBoardFile[],
    over: Partial<WorkshopBoardLine> = {},
  ): WorkshopBoardLine {
    return {
      ...line({ orderId: `o-${id}`, orderLineId: id, orderNumber, files }),
      productType: "sublimation_print",
      facts: {
        kind: "sublimation",
        data: {
          source: "stock",
          variantId: "v-mug",
          itemName: "Кружка МС001",
          sku: "MC001",
          colorHex: null,
          categoryCode: "mugs",
          quantity: 1,
          fileCount: files.length,
          mugPrintSize: STD,
          ...facts,
        },
      },
      ...over,
    };
  }
  /** An uploaded file (a stored key, not a link: links are not pictures to lay out). */
  const sf = (over: Partial<WorkshopBoardFile> = {}) => file({ fileUrl: "orders/o/mug.png", ...over });
  const tilesOf = (l: WorkshopBoardLine) => {
    const res = stockMugLineTiles(l);
    if (!("tiles" in res)) throw new Error(`problem ${JSON.stringify(res.problem)}`);
    return res.tiles;
  };

  it("one file prints on every mug of the line, at the print area frozen on the line", () => {
    const tiles = tilesOf(stockMug("s1", 7001, { quantity: 3 }, [sf({ id: "a" })]));
    expect(tiles.map((t) => [t.file.id, t.printSize, t.orderLineId])).toEqual([
      ["a", STD, "s1"],
      ["a", STD, "s1"],
      ["a", STD, "s1"],
    ]);
    // Labelled as every other mug.
    expect(tiles.map((t) => [t.label?.copy, t.label?.mugName])).toEqual([["1 из 3", "Кружка МС001"], ["2 из 3", "Кружка МС001"], ["3 из 3", "Кружка МС001"]]);
    // A size typed the other way round is read as the wrap (fix «9.6 × 21»).
    expect(tilesOf(stockMug("s2", 7002, { mugPrintSize: { widthCm: 9.6, heightCm: 21 } }, [sf()]))[0]!.printSize).toEqual(STD);
  });

  it("several files: one per mug when they add up, else said", () => {
    expect(tilesOf(stockMug("s1", 1, { quantity: 2 }, [sf({ id: "a" }), sf({ id: "b" })])).map((t) => t.file.id)).toEqual(["a", "b"]);
    expect(stockMugLineTiles(stockMug("s1", 1, { quantity: 3 }, [sf({ id: "a" }), sf({ id: "b" })]))).toEqual({
      problem: { code: "file_count", files: 2, quantity: 3 },
    });
  });

  it("what cannot be laid out cleanly is named, never guessed", () => {
    const problem = (l: WorkshopBoardLine) => ("problem" in stockMugLineTiles(l) ? (stockMugLineTiles(l) as { problem: { code: string } }).problem.code : null);
    expect(problem(stockMug("s1", 1, { mugPrintSize: undefined }, [sf()]))).toBe("no_size");
    expect(problem(stockMug("s1", 1, { twoSided: true }, [sf()]))).toBe("two_sided");
    expect(problem(stockMug("s1", 1, {}, [sf({ fileName: "mug.pdf" })]))).toBe("unsupported_file");
    expect(problem(stockMug("s1", 1, {}, []))).toBe("no_file");
    expect(problem(stockMug("s1", 1, {}, [sf()], { noPrice: true }))).toBe("no_price");
  });

  it("flatten, fresh and problems: in board order with the mug lines; lines already printing are skipped", () => {
    const sec = section([
      group("CANA-ALB", [line({ orderId: "o1", orderLineId: "mug", orderNumber: 1, files: [file({ id: "m", copies: 2 })] })]),
      group("subl::v-mug", [
        stockMug("s1", 2, { quantity: 2 }, [sf({ id: "s" })]),
        stockMug("pdf", 3, {}, [sf({ id: "p", fileName: "mug.pdf" })]),
        stockMug("busy", 4, { quantity: 5 }, [sf({ id: "b" })], { status: "WORKSHOP_PRINTING", lineStatus: "PRINTING" }),
      ]),
    ]);
    expect(flattenMugSectionTiles(sec).map((t) => t.file.id)).toEqual(["m", "m", "s", "s", "b", "b", "b", "b", "b"]);
    expect(freshMugTiles(sec).map((t) => t.file.id)).toEqual(["m", "m", "s", "s"]);
    expect(packMugTilesIntoSheets(freshMugTiles(sec)).map((sh) => sh.map((t) => t.file.id))).toEqual([
      ["m", "m"],
      ["s", "s"],
    ]);
    expect(mugSectionProblems(sec)).toEqual([
      { orderNumber: 3, orderLineId: "pdf", itemName: "Кружка МС001", problem: { code: "unsupported_file", fileName: "mug.pdf" } },
    ]);
  });
});

describe("label tabs of the prints", () => {
  it("count «i из n» over all files × copies of the line, per line", () => {
    const a = line({ orderId: "o1", orderLineId: "a", orderNumber: 11741, files: [file({ id: "f1", copies: 2 }), file({ id: "f2" })] });
    const b = { ...line({ orderId: "o1", orderLineId: "b", orderNumber: 11741, files: [file({ id: "f3" })] }), lineIndex: 2, totalLines: 2 };
    const labels = flattenMugSectionTiles(section([group("CANA-ALB", [a, b])])).map((t) => [t.label?.copy, t.label?.ref]);
    expect(labels).toEqual([
      ["1 из 3", "#11741.1"],
      ["2 из 3", "#11741.1"],
      ["3 из 3", "#11741.1"],
      ["1 из 1", "#11741.2"],
    ]);
  });

  it("dealer orders show the dealer, retail orders «#order client»; mug name from the snapshot", () => {
    const dealer = {
      ...line({ orderId: "o1", orderNumber: 7, files: [file()] }),
      isDealerOrder: true,
      dealerName: "Color Cloud",
      clientName: "Мария",
    };
    const retail = { ...line({ orderId: "o2", orderLineId: "r", orderNumber: 8, files: [file()] }), clientName: "Иван" };
    const [d, r] = flattenMugSectionTiles(section([group("CANA-ALB", [dealer, retail])]));
    expect(d!.label).toMatchObject({ title: "COLOR CLOUD", mugName: "Кружка белая", photoUrl: null });
    expect(r!.label).toMatchObject({ title: "#8 Иван" });
  });

  it("the mug photo key becomes a fetchable URL (same-origin proxy without a CDN)", () => {
    const l = line({ orderId: "o1", orderNumber: 7, files: [file()] });
    if (l.facts.kind === "mug") l.facts.data.imageUrl = "catalog/mugs/cana.jpg";
    const [t] = flattenMugSectionTiles(section([group("CANA-ALB", [l])]));
    expect(t!.label?.photoUrl).toContain("cana.jpg");
  });
});
