import { describe, expect, it } from "vitest";
import { isLfFileBatchLine, lfHydratedRowCopies, wizardRowFilesForLine } from "./adminOrderWizardHydrate";
import {
  allocateLineTotalByQuantity,
  lfCutGroupQuantity,
  lfCutMergeGroups,
  lfCutMergeKey,
  type LfCutMergeAssign,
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
      { id: "a", bulk: false, assign: assign.a },
      { id: "b", bulk: false, assign: assign.b },
    ]);
    expect(groups.get("a")).toEqual(["a", "b"]);
    expect(groups.get("b")).toEqual(["a", "b"]);
    expect(lfCutGroupQuantity(["a", "b"], assign)).toBe(100);
  });

  it("the same cut with keys in another order still merges", () => {
    const a = row();
    const b = row({ lfContourCut: { outline: false, radiusMm: 3, shape: "rounded", enabled: true } });
    expect(lfCutMergeKey({ id: "a", bulk: false, assign: a })).toBe(lfCutMergeKey({ id: "b", bulk: false, assign: b }));
  });

  it("non-cut rows, other sizes / materials / tiers / cuts, manual prices, bulk rows are not merged", () => {
    const base = { id: "a", bulk: false, assign: row() };
    const others: { id: string; bulk: boolean; assign: LfCutMergeAssign }[] = [
      { id: "noCut", bulk: false, assign: row({ lfContourCut: null }) },
      { id: "size", bulk: false, assign: row({ lfPrintWidthCmStr: "11" }) },
      { id: "mat", bulk: false, assign: row({ lfSelectionValue: "family:ORACAL GLOSS" }) },
      { id: "tier", bulk: false, assign: row({ lfCustomerType: "dealer" }) },
      { id: "shape", bulk: false, assign: row({ lfContourCut: { ...cut, radiusMm: 4 } }) },
      { id: "manual", bulk: false, assign: row({ linePriceStr: "100" }) },
      { id: "bulk", bulk: true, assign: row() },
      { id: "badCopies", bulk: false, assign: row({ copiesStr: "" }) },
      { id: "paper", bulk: false, assign: row({ productType: "paper_print" }) },
    ];
    for (const o of others) {
      expect(lfCutMergeGroups([base, o]).size, o.id).toBe(0);
    }
    // Non-cut LF rows keep today's one line per file.
    const plain = lfCutMergeGroups([
      { id: "x", bulk: false, assign: row({ lfContourCut: null }) },
      { id: "y", bulk: false, assign: row({ lfContourCut: null }) },
    ]);
    expect(plain.size).toBe(0);
  });

  it("three matching rows among others: one group in row order", () => {
    const rows = [
      { id: "1", bulk: false, assign: row() },
      { id: "2", bulk: false, assign: row({ lfContourCut: null }) },
      { id: "3", bulk: false, assign: row({ copiesStr: "5" }) },
      { id: "4", bulk: false, assign: row({ copiesStr: "7" }) },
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
      { id: "a", bulk: false, assign: assign.a },
      { id: "b", bulk: false, assign: assign.b },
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
    bulk: false,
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
    const plain = lfCutMergeKey({ id: "a", bulk: false, assign: row() });
    expect(lfCutMergeKey({ id: "b", bulk: false, assign: row({ lfContourCut: blob }) })).toBe(plain);
    const blob2 = { ...cut, frames: 1, feeMdl: 50, contourMeters: 13 } as unknown as LfCutMergeAssign["lfContourCut"];
    expect(lfCutMergeKey({ id: "c", bulk: false, assign: row({ lfContourCut: blob2 }) })).toBe(plain);
  });
});
