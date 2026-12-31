import { describe, expect, it } from "vitest";
import { isLfFileBatchLine, lfHydratedRowCopies, wizardRowFilesForLine } from "./adminOrderWizardHydrate";
import {
  allocateLineTotalByQuantity,
  lfCutGroupLineId,
  lfCutGroupQuantity,
  lfCutMergeGroups,
  lfCutMergeKey,
  lfCutSourceLine,
  type LfCutMergeAssign,
  type LfCutMergeRow,
  type LfCutSourceLine,
} from "./lfCutMergeRows";

const cut = { enabled: true as const, shape: "rounded" as const, radiusMm: 3, outline: false };

function row(over: Partial<LfCutMergeAssign> = {}): LfCutMergeAssign {
  return {
    productType: "large_format_print",
    copiesStr: "60",
    linePriceStr: "",
    lfMaterialId: null,
    lfSelectionValue: "family:ORACAL MATT",
    lfPrintWidthCmStr: "10",
    lfPrintHeightCmStr: "3,5",
    lfCustomerType: "retail",
    lfSizePresetId: null,
    lfContourCut: cut,
    ...over,
  };
}

describe("lfCutMergeGroups", () => {
  it("two cut rows with the same settings are one line; copies add up", () => {
    const assign = { a: row(), b: row({ copiesStr: "40", lfPrintHeightCmStr: "3.5" }) };
    const groups = lfCutMergeGroups([
      { id: "a", assign: assign.a },
      { id: "b", assign: assign.b },
    ]);
    expect(groups.get("a")).toEqual(["a", "b"]);
    expect(groups.get("b")).toEqual(["a", "b"]);
    expect(lfCutGroupQuantity(["a", "b"], assign)).toBe(100);
  });

  it("the same cut with keys in another order still merges", () => {
    const a = row();
    const b = row({ lfContourCut: { outline: false, radiusMm: 3, shape: "rounded", enabled: true } });
    expect(lfCutMergeKey({ id: "a", assign: a })).toBe(lfCutMergeKey({ id: "b", assign: b }));
  });

  it("non-cut rows, other sizes / materials / tiers / cuts, manual prices are not merged", () => {
    const base = { id: "a", assign: row() };
    const others: { id: string; assign: LfCutMergeAssign }[] = [
      { id: "noCut", assign: row({ lfContourCut: null }) },
      { id: "size", assign: row({ lfPrintWidthCmStr: "11" }) },
      { id: "mat", assign: row({ lfSelectionValue: "family:ORACAL GLOSS" }) },
      { id: "tier", assign: row({ lfCustomerType: "dealer" }) },
      { id: "shape", assign: row({ lfContourCut: { ...cut, radiusMm: 4 } }) },
      { id: "manual", assign: row({ linePriceStr: "100" }) },
      { id: "badCopies", assign: row({ copiesStr: "" }) },
      { id: "paper", assign: row({ productType: "paper_print" }) },
    ];
    for (const o of others) {
      expect(lfCutMergeGroups([base, o]).size, o.id).toBe(0);
    }
    // Non-cut LF rows keep today's one line per file.
    const plain = lfCutMergeGroups([
      { id: "x", assign: row({ lfContourCut: null }) },
      { id: "y", assign: row({ lfContourCut: null }) },
    ]);
    expect(plain.size).toBe(0);
  });

  it("three matching rows among others: one group in row order", () => {
    const rows = [
      { id: "1", assign: row() },
      { id: "2", assign: row({ lfContourCut: null }) },
      { id: "3", assign: row({ copiesStr: "5" }) },
      { id: "4", assign: row({ copiesStr: "7" }) },
    ];
    expect(lfCutMergeGroups(rows).get("4")).toEqual(["1", "3", "4"]);
  });
});

describe("allocateLineTotalByQuantity", () => {
  it("shares by pieces add up to the line total", () => {
    const s = allocateLineTotalByQuantity(212, [60, 40]);
    expect(s).toEqual([127.2, 84.8]);
    const odd = allocateLineTotalByQuantity(100, [1, 1, 1]);
    expect(odd.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
    expect(odd[0]).toBe(33.34);
  });
});

describe("edit hydrate of a merged cut line", () => {
  const files = [
    { id: "fb", fileName: "B.png", paperType: "large_format", copies: 40 },
    { id: "fa", fileName: "A.png", paperType: "large_format", copies: 60 },
  ];
  it("is not «Пакет файлов»: one row per file, each with its own copies", () => {
    expect(isLfFileBatchLine("large_format_print", 100, files)).toBe(false);
    const { rowFiles, lfBatchFiles } = wizardRowFilesForLine("large_format_print", files, {
      lfFileBatch: isLfFileBatchLine("large_format_print", 100, files),
    });
    expect(lfBatchFiles).toBeUndefined();
    expect(rowFiles).toHaveLength(2);
    const copies = rowFiles.map((f) => lfHydratedRowCopies({ quantity: 100, contourCut: cut }, f.copies, rowFiles.length));
    expect(copies.sort()).toEqual([40, 60]);
  });

  it("rows hydrated from it merge back into one line of 100", () => {
    const assign = {
      a: row({ copiesStr: String(lfHydratedRowCopies({ quantity: 100, contourCut: cut }, 60, 2)) }),
      b: row({ copiesStr: String(lfHydratedRowCopies({ quantity: 100, contourCut: cut }, 40, 2)) }),
    };
    const groups = lfCutMergeGroups([
      { id: "a", assign: assign.a },
      { id: "b", assign: assign.b },
    ]);
    expect(lfCutGroupQuantity(groups.get("a")!, assign)).toBe(100);
  });

  it("a single-file or non-cut line keeps the line quantity", () => {
    expect(lfHydratedRowCopies({ quantity: 100, contourCut: cut }, 1, 1)).toBe(100);
    expect(lfHydratedRowCopies({ quantity: 7 }, 3, 2)).toBe(7);
  });
});

describe("edit: stored lines are never merged with each other", () => {
  const r = (id: string, sourceOrderLineId: string | null, over: Partial<LfCutMergeAssign> = {}) => ({
    id,

    sourceOrderLineId,
    assign: row(over),
  });

  it("A50 + B50 stored as two lines → unchanged (no group)", () => {
    const groups = lfCutMergeGroups([r("a", "L1", { copiesStr: "50" }), r("b", "L2", { copiesStr: "50" })]);
    expect(groups.size).toBe(0);
  });

  it("A60 + B40 stored as two lines → unchanged (no group)", () => {
    const groups = lfCutMergeGroups([r("a", "L1", { copiesStr: "60" }), r("b", "L2", { copiesStr: "40" })]);
    expect(groups.size).toBe(0);
  });

  it("rows of one stored merged line stay one group", () => {
    const groups = lfCutMergeGroups([r("a", "L1"), r("b", "L1", { copiesStr: "40" })]);
    expect(groups.get("a")).toEqual(["a", "b"]);
  });

  it("a new row with the same settings joins the first matching stored line", () => {
    const groups = lfCutMergeGroups([
      r("a", "L1"),
      r("b", "L1", { copiesStr: "40" }),
      r("c", "L2", { copiesStr: "40" }),
      r("d", null, { copiesStr: "10" }),
    ]);
    expect(groups.get("d")).toEqual(["a", "b", "d"]);
    expect(groups.has("c")).toBe(false);
  });

  it("two new rows with the same settings merge (no stored match)", () => {
    const groups = lfCutMergeGroups([
      r("x", "L1", { lfPrintWidthCmStr: "20" }),
      r("n1", null),
      r("n2", null, { copiesStr: "40" }),
    ]);
    expect(groups.get("n1")).toEqual(["n1", "n2"]);
    expect(groups.has("x")).toBe(false);
  });

  it("a stored row whose settings changed leaves its line's group", () => {
    const groups = lfCutMergeGroups([r("a", "L1"), r("b", "L1", { lfPrintWidthCmStr: "12" })]);
    expect(groups.size).toBe(0);
  });

  it("a hydrated stored blob with derived numbers does not change the key", () => {
    const blob = { ...cut, frames: 2, feeMdl: 79, contourMeters: 26, perFrameMdl: 20 } as unknown as LfCutMergeAssign["lfContourCut"];
    const plain = lfCutMergeKey({ id: "a", assign: row() });
    expect(lfCutMergeKey({ id: "b", assign: row({ lfContourCut: blob }) })).toBe(plain);
    const blob2 = { ...cut, frames: 1, feeMdl: 50, contourMeters: 13 } as unknown as LfCutMergeAssign["lfContourCut"];
    expect(lfCutMergeKey({ id: "c", assign: row({ lfContourCut: blob2 }) })).toBe(plain);
  });
});

describe("edit: rows given «Резка по контуру» in this edit merge like new rows (#12559)", () => {
  const plain: LfCutSourceLine = { cut: false, started: false };
  const wasCut: LfCutSourceLine = { cut: true, started: false };
  const r = (
    id: string,
    sourceOrderLineId: string | null,
    sourceLine?: LfCutSourceLine,
    over: Partial<LfCutMergeAssign> = {},
  ): LfCutMergeRow => ({ id, sourceOrderLineId, sourceLine, assign: row({ copiesStr: "1", ...over }) });
  /** The lines the rows are saved as: `stored line id (or "new"): rows`. */
  const lines = (rows: LfCutMergeRow[]): string[] => {
    const groups = lfCutMergeGroups(rows);
    const byId = new Map(rows.map((x) => [x.id, x]));
    const taken = new Set<string>();
    return rows
      .filter((x) => (groups.get(x.id)?.[0] ?? x.id) === x.id)
      .map((x) => {
        const ids = groups.get(x.id) ?? [x.id];
        const lid = lfCutGroupLineId(ids.map((id) => byId.get(id)!), taken);
        if (lid) taken.add(lid);
        return `${lid ?? "new"}: ${ids.join(" ")}`;
      });
  };

  it("six stored lines, the cut ticked on each → one line on the first stored line", () => {
    const rows = ["1", "2", "3", "4", "5", "6"].map((n) => r(n, `L${n}`, plain));
    expect(lines(rows)).toEqual(["L1: 1 2 3 4 5 6"]);
    expect(lfCutGroupQuantity(["1", "2", "3", "4", "5", "6"], Object.fromEntries(rows.map((x) => [x.id, x.assign])))).toBe(6);
  });

  it("ticked one after another: rows still without the cut stay on their lines", () => {
    const rows = [r("a", "L1", plain), r("b", "L2", plain, { lfContourCut: null }), r("c", "L3", plain)];
    expect(lines(rows)).toEqual(["L1: a c", "L2: b"]);
  });

  it("another size or shape is a line of its own", () => {
    const rows = [
      r("a", "L1", plain),
      r("b", "L2", plain, { lfPrintWidthCmStr: "20" }),
      r("c", "L3", plain, { lfContourCut: { ...cut, radiusMm: 5 } }),
      r("d", "L4", plain),
    ];
    expect(lines(rows)).toEqual(["L1: a d", "L2: b", "L3: c"]);
  });

  it("lines that were cut when the order was loaded never merge with each other", () => {
    const rows = [r("a", "L1", wasCut), r("b", "L2", wasCut)];
    expect(lines(rows)).toEqual(["L1: a", "L2: b"]);
    // Also when the box was unticked and ticked again: the line had the cut before.
    expect(lfCutMergeGroups(rows).size).toBe(0);
  });

  it("newly cut rows join the first already cut line, which keeps its id wherever it stands", () => {
    const rows = [r("a", "L1", plain), r("b", "L2", wasCut), r("c", "L3", wasCut), r("d", "L4", plain)];
    expect(lines(rows)).toEqual(["L2: a b d", "L3: c"]);
  });

  it("new rows and newly cut stored rows are one line, on the stored one", () => {
    const rows = [r("n1", null), r("a", "L1", plain), r("b", "L2", plain), r("n2", null)];
    expect(lines(rows)).toEqual(["L1: n1 a b n2"]);
  });

  it("a line whose work started stays separate, and no stored line joins it", () => {
    const printing: LfCutSourceLine = { cut: false, started: true };
    const printingCut: LfCutSourceLine = { cut: true, started: true };
    expect(lines([r("a", "L1", printing), r("b", "L2", plain), r("c", "L3", plain)])).toEqual(["L1: a", "L2: b c"]);
    expect(lines([r("a", "L1", printingCut), r("b", "L2", plain)])).toEqual(["L1: a", "L2: b"]);
    expect(lines([r("a", "L1", printingCut), r("b", "L2", wasCut), r("c", "L3", plain)])).toEqual(["L1: a", "L2: b c"]);
  });

  it("a new row never joins a line whose work started: the workshop would not see its piece", () => {
    const waiting = wasCut;
    for (const cutBefore of [true, false]) {
      const started: LfCutSourceLine = { cut: cutBefore, started: true };
      expect(lines([r("a", "L1", started), r("n", null)])).toEqual(["L1: a", "new: n"]);
      expect(lines([r("a", "L1", started), r("n1", null), r("n2", null)])).toEqual(["L1: a", "new: n1 n2"]);
      // The first line that still waits takes it, wherever the row stands.
      expect(lines([r("n", null), r("a", "L1", started), r("b", "L2", waiting), r("c", "L3", waiting)])).toEqual([
        "L2: n b",
        "L1: a",
        "L3: c",
      ]);
      // Also together with rows given the cut in this edit.
      expect(lines([r("a", "L1", started), r("b", "L2", plain), r("n", null)])).toEqual(["L1: a", "L2: b n"]);
    }
    // Pieces of the started line itself stay together.
    const printing: LfCutSourceLine = { cut: true, started: true };
    expect(lines([r("a1", "L1", printing), r("a2", "L1", printing), r("n", null)])).toEqual(["L1: a1 a2", "new: n"]);
  });

  it("«Нужен макет»: a new file takes the place of a removed one, an extra one does not", () => {
    const needsLayout = (layoutFiles: number): LfCutSourceLine => ({ cut: true, started: true, layoutFiles });
    // Three files, one removed: the new one is the fix (no second minimum); the next one is an extra piece.
    expect(lines([r("a", "L1", needsLayout(3)), r("b", "L1", needsLayout(3)), r("n1", null), r("n2", null)])).toEqual([
      "L1: a b n1",
      "new: n2",
    ]);
    expect(lines([r("a", "L1", needsLayout(1)), r("n", null)])).toEqual(["L1: a", "new: n"]);
    // A stored row given another size is still on the line's list: nothing was removed.
    expect(lines([r("a", "L1", needsLayout(2)), r("b", "L1", needsLayout(2), { lfPrintWidthCmStr: "20" }), r("n", null)])).toEqual([
      "L1: a",
      "new: b",
      "new: n",
    ]);
    // A waiting line with the same settings comes first; stored files never move into a line that waits for a layout.
    expect(lines([r("a", "L1", needsLayout(2)), r("b", "L2", wasCut), r("n", null)])).toEqual(["L1: a", "L2: b n"]);
    expect(lines([r("a", "L1", needsLayout(2)), r("b", "L2", plain)])).toEqual(["L1: a", "L2: b"]);
  });

  it("a storefront line never leaves its line; a new row joins one that waits, not one already started", () => {
    expect(lines([r("a", "L1"), r("b", "L2"), r("c", "L3")])).toEqual(["L1: a", "L2: b", "L3: c"]);
    const shop: LfCutSourceLine = { ...plain, shop: true };
    expect(lines([r("a", "L1", shop), r("b", "L2", shop), r("c", "L3", { ...shop, cut: true })])).toEqual(["L1: a", "L2: b", "L3: c"]);
    expect(lines([r("a", "L1", shop), r("b", "L2", { ...shop, cut: true }), r("n", null)])).toEqual(["L1: a n", "L2: b"]);
    expect(lines([r("a", "L1", { ...shop, cut: true, started: true }), r("n", null)])).toEqual(["L1: a", "new: n"]);
  });

  it("a «Пакет файлов» row is a row of the line like the others, with the pieces of its files", () => {
    const pack = (id: string, files: number, lineId: string | null = null, source?: LfCutSourceLine): LfCutMergeRow => ({
      ...r(id, lineId, source, { copiesStr: String(files) }),
      files,
    });
    const quantity = (rows: LfCutMergeRow[]): number =>
      lfCutGroupQuantity(rows.map((x) => x.id), Object.fromEntries(rows.map((x) => [x.id, x.assign])));
    const fresh = [pack("p", 6), r("n", null)];
    expect(lines(fresh)).toEqual(["new: p n"]);
    expect(quantity(fresh)).toBe(7);
    expect(lines([pack("p1", 6), pack("p2", 12), r("n", null)])).toEqual(["new: p1 p2 n"]);
    // Stored packs: cut ones stay apart and take the new rows; newly cut ones join.
    expect(lines([pack("p", 12, "L1", wasCut), r("n", null)])).toEqual(["L1: p n"]);
    expect(lines([pack("p", 12, "L1", wasCut), pack("q", 12, "L2", wasCut)])).toEqual(["L1: p", "L2: q"]);
    expect(lines([pack("p", 12, "L1", plain), r("b", "L2", wasCut), r("n", null)])).toEqual(["L2: p b n"]);
    expect(lines([pack("p", 12, "L1", { cut: true, started: true }), r("n", null)])).toEqual(["L1: p", "new: n"]);
    // Another size, or no cut: a line of its own, as before.
    expect(lines([{ ...pack("p", 6), assign: row({ copiesStr: "6", lfPrintWidthCmStr: "20" }) }, r("n", null)])).toEqual(["new: p", "new: n"]);
    expect(lines([{ ...pack("p", 6), assign: row({ copiesStr: "6", lfContourCut: null }) }, r("n", null)])).toEqual(["new: p", "new: n"]);
    // «Нужен макет»: a pack does not fit in the place of one removed file.
    const needsLayout: LfCutSourceLine = { cut: true, started: true, layoutFiles: 3 };
    expect(lines([r("a", "L1", needsLayout), r("b", "L1", needsLayout), pack("p", 2)])).toEqual(["L1: a b", "new: p"]);
  });

  it("a row with a manual price stays on its line", () => {
    expect(lines([r("a", "L1", plain), r("b", "L2", plain, { linePriceStr: "90" }), r("c", "L3", plain)])).toEqual([
      "L1: a c",
      "L2: b",
    ]);
  });

  it("a stored line id is kept once: rows that split off one line do not take it twice", () => {
    expect(lfCutGroupLineId([{ sourceOrderLineId: "L1" }], new Set(["L1"]))).toBeNull();
    expect(lfCutGroupLineId([{ sourceOrderLineId: "L1" }, { sourceOrderLineId: "L2" }], new Set(["L1"]))).toBe("L2");
    expect(lfCutGroupLineId([{ sourceOrderLineId: null }], new Set())).toBeNull();
  });

  describe("lfCutSourceLine", () => {
    const data = (over: object = {}) => ({
      version: 1,
      materialSnapshot: { id: "m1" },
      printWidthCm: 30,
      printHeightCm: 30,
      quantity: 1,
      customerType: "retail",
      ...over,
    });
    it("reads the cut and the production status of the stored line", () => {
      expect(lfCutSourceLine({ productionStatus: "WAITING", largeFormatLineData: data() })).toEqual(plain);
      expect(lfCutSourceLine({ productionStatus: "WAITING", largeFormatLineData: data({ contourCut: { ...cut, frames: 1, feeMdl: 50 } }) })).toEqual(wasCut);
      // Another product turned into a cut line in the edit.
      expect(lfCutSourceLine({ productionStatus: "WAITING", largeFormatLineData: null })).toEqual(plain);
    });
    it("a line that waits for a layout says how many files it had; a storefront line that it is one", () => {
      const files = [{}, {}, {}];
      expect(lfCutSourceLine({ productionStatus: "NEEDS_LAYOUT", largeFormatLineData: data(), files })).toEqual({ ...plain, started: true, layoutFiles: 3 });
      expect(lfCutSourceLine({ productionStatus: "WAITING", largeFormatLineData: data(), files })).toEqual(plain);
      expect(lfCutSourceLine({ productionStatus: "WAITING", largeFormatLineData: data(), files }, { shop: true })).toEqual({ ...plain, shop: true });
    });
    it("printing, printed, waiting for a layout, or not said at all = started", () => {
      for (const productionStatus of ["PRINTING", "DONE", "NEEDS_LAYOUT", null, undefined]) {
        expect(lfCutSourceLine({ productionStatus, largeFormatLineData: data() }).started, String(productionStatus)).toBe(true);
      }
      expect(lfCutSourceLine({ productionStatus: "WAITING", layoutIssueReason: "low_quality", largeFormatLineData: data() }).started).toBe(true);
    });
  });
});
