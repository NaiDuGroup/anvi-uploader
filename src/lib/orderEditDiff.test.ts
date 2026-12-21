import { describe, expect, it } from "vitest";
import {
  diffOrderEdit,
  MAX_NOTES_CHARS,
  notesDelta,
  parseOrderEditChanges,
  type OrderHistorySnapshot,
  type OrderLineHistorySnapshot,
} from "./orderEditDiff";
import { orderLineHistorySnapshot } from "./orderEditSnapshot";

const line = (over: Partial<OrderLineHistorySnapshot> = {}): OrderLineHistorySnapshot => ({
  id: "l1",
  productType: "mug",
  name: "Cană albă 330 ml",
  qty: 10,
  filesKey: "a.png·color·",
  optionsKey: "{}",
  ...over,
});

const snap = (over: Partial<OrderHistorySnapshot> = {}): OrderHistorySnapshot => ({
  lines: [line()],
  price: 340,
  phone: "+37360000000",
  clientId: null,
  clientName: "Ion",
  notes: null,
  ...over,
});

describe("diffOrderEdit", () => {
  it("no change → []", () => {
    expect(diffOrderEdit(snap(), snap())).toEqual([]);
  });

  it("whitespace-only notes / client name and price 340 vs 340.00 are not changes", () => {
    expect(diffOrderEdit(snap({ notes: "" }), snap({ notes: "  " }))).toEqual([]);
    expect(diffOrderEdit(snap({ price: 340 }), snap({ price: 340.001 }))).toEqual([]);
  });

  it("quantity and price", () => {
    const after = snap({ lines: [line({ qty: 12 })], price: 380 });
    expect(diffOrderEdit(snap(), after)).toEqual([
      { kind: "line_qty", name: "Cană albă 330 ml", type: "mug", from: 10, to: 12 },
      { kind: "price", from: 340, to: 380 },
    ]);
  });

  it("a quantity change does not also report the derived options", () => {
    const after = snap({ lines: [line({ qty: 12, optionsKey: '{"sheets":2}' })] });
    expect(diffOrderEdit(snap(), after).map((c) => c.kind)).toEqual(["line_qty"]);
  });

  it("added and removed lines", () => {
    const after = snap({ lines: [line({ id: "l2", name: null, productType: "paper_print", qty: 5 })] });
    expect(diffOrderEdit(snap(), after)).toEqual([
      { kind: "line_removed", name: "Cană albă 330 ml", type: "mug", qty: 10 },
      { kind: "line_added", name: null, type: "paper_print", qty: 5 },
    ]);
  });

  it("file replaced, options changed, product swapped", () => {
    expect(diffOrderEdit(snap(), snap({ lines: [line({ filesKey: "b.png·color·" })] }))).toEqual([
      { kind: "line_files", name: "Cană albă 330 ml", type: "mug" },
    ]);
    expect(diffOrderEdit(snap(), snap({ lines: [line({ optionsKey: '{"w":2}' })] }))).toEqual([
      { kind: "line_options", name: "Cană albă 330 ml", type: "mug" },
    ]);
    expect(diffOrderEdit(snap(), snap({ lines: [line({ name: "Cană neagră" })] }))).toEqual([
      { kind: "line_product", name: "Cană neagră", type: "mug", fromName: "Cană albă 330 ml" },
    ]);
  });

  it("files with names: added / removed / copies of a multi-file line", () => {
    const f = (key: string, name: string, copies: number) => ({ key, name, copies });
    const before = snap({ lines: [line({ filesKey: "a|b", files: [f("a", "A.png", 60), f("b", "B.png", 40)] })] });
    const removedB = snap({ lines: [line({ filesKey: "a", files: [f("a", "A.png", 60)] })] });
    expect(diffOrderEdit(before, removedB)).toEqual([
      { kind: "line_files", name: "Cană albă 330 ml", type: "mug", removed: ["B.png"] },
    ]);
    const addedD = snap({
      lines: [line({ filesKey: "a|b|d", files: [f("a", "A.png", 70), f("b", "B.png", 40), f("d", "D.png", 10)] })],
    });
    expect(diffOrderEdit(before, addedD)).toEqual([
      {
        kind: "line_files",
        name: "Cană albă 330 ml",
        type: "mug",
        added: ["D.png"],
        copies: [{ name: "A.png", from: 60, to: 70 }],
      },
    ]);
    // Copies moved between files, same files: still reported.
    const moved = snap({ lines: [line({ filesKey: "a|b", files: [f("a", "A.png", 50), f("b", "B.png", 50)] })] });
    expect(diffOrderEdit(before, moved)[0]).toMatchObject({ kind: "line_files", copies: [
      { name: "A.png", from: 60, to: 50 },
      { name: "B.png", from: 40, to: 50 },
    ] });
    // Unchanged → nothing.
    expect(diffOrderEdit(before, before)).toEqual([]);
  });

  it("zone files (DTF front/back) follow the line qty: no per-file copies entry", () => {
    const f = (key: string, name: string, copies: number) => ({ key, name, copies });
    const before = snap({ lines: [line({ qty: 10, filesKey: "a|b", files: [f("a", "front.png", 10), f("b", "back.png", 10)] })] });
    const after = snap({ lines: [line({ qty: 20, filesKey: "a|b", files: [f("a", "front.png", 20), f("b", "back.png", 20)] })] });
    const kinds = diffOrderEdit(before, after).map((c) => c.kind);
    expect(kinds).toContain("line_qty");
    expect(kinds).not.toContain("line_files");
  });

  it("client, phone, notes", () => {
    const after = snap({ clientId: "c1", clientName: "SRL Alfa", phone: "+37369999999", notes: "urgent" });
    expect(diffOrderEdit(snap(), after)).toEqual([
      { kind: "client", from: "Ion", to: "SRL Alfa" },
      { kind: "phone", from: "+37360000000", to: "+37369999999" },
      { kind: "notes", added: "urgent" },
    ]);
  });
});

describe("details stored since 2026-12-21", () => {
  const f = (name: string) => ({ key: name, name, copies: 1, identity: name });

  it("added / removed lines name their files; positions only when the order has several lines", () => {
    const before = snap({ lines: [line({ files: [f("a.png")] })] });
    const after = snap({
      lines: [line({ id: "x", files: [f("b.png")] }), line({ id: "y", files: [f("c.png")], productType: "pen", name: "Pix" })],
    });
    expect(diffOrderEdit(before, after)).toEqual([
      { kind: "line_removed", name: "Cană albă 330 ml", type: "mug", qty: 10, files: ["a.png"] },
      { kind: "line_added", name: "Cană albă 330 ml", type: "mug", qty: 10, pos: 1, files: ["b.png"] },
      { kind: "line_added", name: "Pix", type: "pen", qty: 10, pos: 2, files: ["c.png"] },
    ]);
  });

  it("readable options are named even when the quantity changed too; others only flagged", () => {
    const b = line({ params: { size: "9×5" }, otherOptionsKey: "1" });
    const a = line({ qty: 20, optionsKey: "x", params: { size: "8.5×5.5" }, otherOptionsKey: "2" });
    expect(diffOrderEdit(snap({ lines: [b] }), snap({ lines: [a] }))).toEqual([
      { kind: "line_qty", name: "Cană albă 330 ml", type: "mug", from: 10, to: 20 },
      { kind: "line_options", name: "Cană albă 330 ml", type: "mug", params: [{ key: "size", from: "9×5", to: "8.5×5.5" }], more: true },
    ]);
  });

  it("another product type: its old options mean nothing for the new one", () => {
    const b = line({ params: { size: "9×5" } });
    const a = line({ productType: "flyer", name: "A4+ 150gr", params: { size: "21×14.8" } });
    expect(diffOrderEdit(snap({ lines: [b] }), snap({ lines: [a] }))).toEqual([
      { kind: "line_product", name: "A4+ 150gr", type: "flyer", fromName: "Cană albă 330 ml", fromType: "mug" },
    ]);
  });

  it("notes: only the lines that differ, cut when long", () => {
    expect(notesDelta("a\nb", " b \r\n a\n")).toEqual({});
    expect(notesDelta("a\nb\nb", "a\nb\nc")).toEqual({ added: "c", removed: "b" });
    expect(notesDelta(null, "x".repeat(1000)).added).toHaveLength(MAX_NOTES_CHARS);
  });
});

describe("parseOrderEditChanges", () => {
  it("keeps known kinds only; old rows → []", () => {
    expect(parseOrderEditChanges(null)).toEqual([]);
    expect(parseOrderEditChanges({})).toEqual([]);
    expect(parseOrderEditChanges({ changes: "x" })).toEqual([]);
    expect(parseOrderEditChanges({ changes: [{ kind: "notes" }, { kind: "costPrice", from: 1 }, null] })).toEqual([
      { kind: "notes" },
    ]);
  });
});

describe("orderLineHistorySnapshot", () => {
  it("paper line: name from the paper type, quantity = copies, files key ignores copies", () => {
    const base = {
      id: "l1",
      sortOrder: 0,
      productType: "paper_print",
      mugProductSnapshot: null,
      notebookProductSnapshot: null,
      penProductSnapshot: null,
      largeFormatLineData: null,
      files: [
        { id: "f1", fileName: "a.pdf", fileUrl: "uploads/a.pdf", copies: 3, color: "color", paperType: "A4", pageCount: 1 },
      ],
    };
    const a = orderLineHistorySnapshot(base);
    expect(a.qty).toBe(3);
    expect(a.name).toBeTruthy();
    const b = orderLineHistorySnapshot({ ...base, files: [{ ...base.files[0]!, copies: 5 }] });
    expect(b.qty).toBe(5);
    expect(b.filesKey).toBe(a.filesKey);
    // Copies are no option; the print colour is.
    expect(b.params).toEqual(a.params);
    const bw = orderLineHistorySnapshot({ ...base, files: [{ ...base.files[0]!, color: "bw" }] });
    expect([a.params, bw.params]).toEqual([{ colorMode: "color" }, { colorMode: "bw" }]);
  });

  it("unreadable line → name / qty null", () => {
    const s = orderLineHistorySnapshot({ id: "x", productType: "mug", files: [] });
    expect(s).toMatchObject({ name: null, qty: null, optionsKey: null });
  });
});

describe("sides of a sublimation line", () => {
  const FILE = { pageCount: 1, color: "color", copies: 2 };
  const row = (sides: 1 | 2) => ({
    id: "p",
    productType: "sublimation_print",
    sublimationLineData: {
      version: 1, quantity: 2, consumption: {}, pricing: {}, costs: {}, source: "stock", sides,
      item: { variantId: "v", sku: "P", categoryCode: "pillows", name: "Pernă", names: { ro: "Pernă", ru: "Подушка", en: "Pillow" }, variantLabel: null },
    },
    files: [
      { ...FILE, id: "1", fileName: "front.png", fileUrl: "uploads/f", paperType: sides === 2 ? "sublimation:front" : "sublimation" },
      ...(sides === 2 ? [{ ...FILE, id: "2", fileName: "back.png", fileUrl: "uploads/b", paperType: "sublimation:back" }] : []),
    ],
  });
  const of = (sides: 1 | 2) => snap({ lines: [orderLineHistorySnapshot(row(sides))] });

  it("a back added or removed: the sides and that file only, not the front again", () => {
    const ref = { name: of(1).lines[0]!.name, type: "sublimation_print" };
    expect(ref.name).toContain("Подушка");
    expect(diffOrderEdit(of(1), of(2))).toEqual([{ kind: "line_sides", ...ref, to: 2 }, { kind: "line_files", ...ref, added: ["back.png"] }]);
    expect(diffOrderEdit(of(2), of(1))).toEqual([{ kind: "line_sides", ...ref, to: 1 }, { kind: "line_files", ...ref, removed: ["back.png"] }]);
    expect(diffOrderEdit(of(2), of(2))).toEqual([]);
    expect(parseOrderEditChanges({ changes: diffOrderEdit(of(1), of(2)) })).toHaveLength(2);
  });
});

describe("files kept by identity (re-tag, move between lines)", () => {
  const F = { pageCount: 1, color: "color", copies: 1 };
  const notebook = (files: { id: string; fileName: string; fileUrl: string; paperType: string }[]) => ({
    id: "nb",
    productType: "notebook",
    notebookProductSnapshot: null,
    files: files.map((f) => ({ ...F, ...f })),
  });
  const paper = { id: "pp", productType: "paper_print", files: [{ ...F, id: "v0", fileName: "verso.jpg", fileUrl: "uploads/verso", paperType: "A4" }] };
  const fatta = { id: "f0", fileName: "fatta.jpg", fileUrl: "uploads/fatta", paperType: "notebook_layout" };

  it("re-tag only (notebook_layout → notebook:front): no removed + added", () => {
    const before = snap({ lines: [orderLineHistorySnapshot(notebook([fatta]))] });
    const after = snap({ lines: [orderLineHistorySnapshot(notebook([{ ...fatta, id: "f1", paperType: "notebook:front" }]))] });
    expect(diffOrderEdit(before, after)).toEqual([]);
  });

  it("re-tag to the other side is told as a side change", () => {
    const front = { ...fatta, paperType: "notebook:front" };
    const other = { id: "o", fileName: "o.jpg", fileUrl: "uploads/o", paperType: "notebook:back" };
    const before = snap({ lines: [orderLineHistorySnapshot(notebook([front, other]))] });
    const after = snap({
      lines: [orderLineHistorySnapshot(notebook([{ ...front, paperType: "notebook:back" }, { ...other, paperType: "notebook:front" }]))],
    });
    expect(diffOrderEdit(before, after)).toEqual([
      {
        kind: "line_files",
        name: null,
        type: "notebook",
        sides: [
          { name: "fatta.jpg", to: "back" },
          { name: "o.jpg", to: "front" },
        ],
      },
    ]);
  });

  it("#11717: front re-tagged, back moved in from a removed paper line", () => {
    const before = snap({ lines: [orderLineHistorySnapshot(notebook([fatta])), orderLineHistorySnapshot(paper)] });
    const after = snap({
      lines: [
        orderLineHistorySnapshot(
          notebook([
            { ...fatta, id: "f1", paperType: "notebook:front" },
            { id: "v1", fileName: "verso.jpg", fileUrl: "uploads/verso", paperType: "notebook:back" },
          ]),
        ),
      ],
    });
    const paperName = before.lines[1]!.name;
    expect(diffOrderEdit(before, after)).toEqual([
      { kind: "line_sides", name: null, type: "notebook", to: 2 },
      {
        kind: "line_files",
        name: null,
        type: "notebook",
        moved: [{ name: "verso.jpg", side: "back", from: { name: paperName, type: "paper_print" } }],
      },
      { kind: "line_removed", name: paperName, type: "paper_print", qty: 1 },
    ]);
  });

  it("move between two kept lines: told once, on the line it went to", () => {
    const pp2 = { ...paper, files: [...paper.files, { ...F, id: "k", fileName: "keep.pdf", fileUrl: "uploads/keep", paperType: "A4" }] };
    const before = snap({ lines: [orderLineHistorySnapshot(notebook([fatta])), orderLineHistorySnapshot(pp2)] });
    const after = snap({
      lines: [
        orderLineHistorySnapshot(notebook([fatta, { id: "v1", fileName: "verso.jpg", fileUrl: "uploads/verso", paperType: "notebook:back" }])),
        orderLineHistorySnapshot({ ...pp2, files: [pp2.files[1]!] }),
      ],
    });
    const files = diffOrderEdit(before, after).filter((c) => c.kind === "line_files");
    expect(files).toEqual([
      expect.objectContaining({ type: "notebook", moved: [expect.objectContaining({ name: "verso.jpg", side: "back" })] }),
    ]);
  });

  it("a real delete and a real add are still told", () => {
    const one = snap({ lines: [orderLineHistorySnapshot(notebook([fatta]))] });
    const other = { id: "n", fileName: "new.jpg", fileUrl: "uploads/new", paperType: "notebook_layout" };
    const two = snap({ lines: [orderLineHistorySnapshot(notebook([fatta, other]))] });
    expect(diffOrderEdit(one, two)).toEqual([{ kind: "line_files", name: null, type: "notebook", added: ["new.jpg"] }]);
    expect(diffOrderEdit(two, one)).toEqual([{ kind: "line_files", name: null, type: "notebook", removed: ["new.jpg"] }]);
    // A new upload in place of the old one (other url) is a replace, not a re-tag.
    const replaced = snap({ lines: [orderLineHistorySnapshot(notebook([other]))] });
    expect(diffOrderEdit(one, replaced)).toEqual([
      { kind: "line_files", name: null, type: "notebook", added: ["new.jpg"], removed: ["fatta.jpg"] },
    ]);
  });
});
