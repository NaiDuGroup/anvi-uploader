import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { naturalCompare } from "@/lib/largeFormat/lfCutFrames";
import { buildLibraryKey } from "@/lib/library/libraryKeys";
import { otherMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { otherNotebookProductSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import { parseNotebookColorFromFileName } from "@/lib/notebook/parseNotebookColorFromFileName";
import { suggestLineTypes, parseHintPrefill } from "@/lib/orderTypeHint/orderTypeHint";
import { otherPenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { shopOrderFileKey } from "@/lib/shop/orderRules";
import { buildUploadKey, sanitizeUploadFileName } from "@/lib/uploads/uploadScopePolicy";
import {
  generatedLayoutOfKey,
  orderLayoutBaseName,
  orderLineLayoutItem,
  renameGeneratedLayoutsInTx,
} from "./generatedLayoutName";

const T = 1796997067130;
const upload = (name: string, id = "aB3_-xYz") => buildUploadKey("uploads", sanitizeUploadFileName(name), T, id);
const NB = { kind: "notebook", side: null } as const;
const FRUTI = { name: "Blocnotes FRUTI oliv", sku: "NB1604S1903" };

const line = (patch: Record<string, unknown>) => ({
  productType: "paper_print",
  mugProductSnapshot: null,
  notebookProductSnapshot: null,
  penProductSnapshot: null,
  dtfLineData: null,
  uvLineData: null,
  sublimationLineData: null,
  ...patch,
});
const notebookSnapshot = { ...otherNotebookProductSnapshot(), isOther: undefined, sku: FRUTI.sku, nameRo: FRUTI.name };
const dtf = (garment: Record<string, unknown>, sizes: unknown[] = []) => ({
  version: 1,
  sizes,
  zones: [],
  consumption: {},
  pricing: {},
  costs: {},
  garment,
});

describe("generatedLayoutOfKey", () => {
  it.each([
    [`mug-layout-${T}.png`, "mug", null],
    [`notebook-layout-${T}.png`, "notebook", null],
    [`pen-layout-${T}.png`, "pen", null],
    [`thermos-layout-${T}.png`, "thermos", null],
    [`card-front-${T}.png`, "card", "front"],
    [`flyer-back-${T}.png`, "flyer", "back"],
    [`pillow-layout-${T}.png`, "pillow", null],
    [`pillow-front-${T}.png`, "pillow", "front"],
    [`pillow-back-${T}.png`, "pillow", "back"],
    [`apparel-tricou-dogo-back-${T}.png`, "apparel", "back"],
  ])("%s in uploads/, shop-orders/ and library/", (name, kind, side) => {
    const expected = { kind, side, originalName: name };
    expect(generatedLayoutOfKey(upload(name))).toEqual(expected);
    expect(generatedLayoutOfKey(shopOrderFileKey(upload(name)))).toEqual(expected);
    expect(generatedLayoutOfKey(buildLibraryKey(null, name, "aB3_-xYz01"))).toEqual(expected);
    expect(generatedLayoutOfKey(buildLibraryKey("0f8fad5b-d9cb-469f-a165-70867728950e", name, "aB3_-xYz01"))).toEqual(expected);
  });

  it.each([
    upload("logo.png"),
    upload("11437-1_logo.png"),
    upload("11437-1_notebook.png"),
    upload(`my-mug-layout-${T}.png`),
    upload(`mug-layout-${T} (1).png`),
    upload("mug-layout-1.png"),
    upload(`mug-photo-${T}-0.jpg`),
    upload(`mug-studio-photo-${T}.png`),
    buildLibraryKey(null, `my-mug-layout-${T}.png`, "aB3_-xYz01"),
    `https://example.com/uploads/${T}-aB3_-xYz-mug-layout-${T}.png`,
    `mug-layout-${T}.png`,
  ])("not ours: %s", (key) => {
    expect(generatedLayoutOfKey(key)).toBeNull();
  });
});

describe("orderLayoutBaseName", () => {
  const nb = (name: string, sku: string | null = null) => orderLayoutBaseName(NB, 11437, 1, { name, sku });

  it("order-line, item, SKU, side", () => {
    expect(orderLayoutBaseName(NB, 11437, 1, FRUTI)).toBe("11437-1_blocnotes-fruti-oliv_NB1604S1903");
    expect(orderLayoutBaseName({ kind: "apparel", side: "front" }, 11437, 2, { name: "Tricou DOGO alb", sku: "CA6502-01" })).toBe(
      "11437-2_tricou-dogo-alb_CA6502-01_front",
    );
  });

  it("no item: the kind", () => {
    expect(orderLayoutBaseName({ kind: "card", side: "back" }, 11437, 3, null)).toBe("11437-3_card_back");
    expect(orderLayoutBaseName(NB, 11437, 4, null)).toBe("11437-4_notebook");
    expect(nb("—", "—")).toBe("11437-1_notebook");
  });

  it("Romanian letters (comma and cedilla, composed or not) and Cyrillic become ASCII", () => {
    expect(nb("Cană roșie țâșnitoare ĂÎ")).toBe("11437-1_cana-rosie-tasnitoare-ai");
    expect(nb("roşie ţâră")).toBe("11437-1_rosie-tara");
    expect(nb("roșie".normalize("NFD"))).toBe("11437-1_rosie");
    expect(nb("Чёрный Ёж й")).toBe("11437-1_cernii-ej-i");
    expect(nb('Cană 14×21 / "A5" : *? ·', "S1/KB_320 ml")).toBe("11437-1_cana-14-21-a5_S1-KB-320-ml");
  });

  it("the SKU is written once and keeps its case", () => {
    expect(nb("Cană S1-KB-320 albă", "S1-KB-320")).toBe("11437-1_cana-alba_S1-KB-320");
    expect(nb("NB1604S1903", "NB1604S1903")).toBe("11437-1_notebook_NB1604S1903");
    expect(nb("Cana Clara", "CL")).toBe("11437-1_cana-clara_CL");
  });

  it("a long item is cut between words", () => {
    expect(nb("Cană cu interior și mâner colorat 330 ml — albastră")).toBe("11437-1_cana-cu-interior-si-maner-colorat-330-ml");
    expect(nb("Cană cu interior și mâner colorat 1330 ml")).toBe("11437-1_cana-cu-interior-si-maner-colorat-1330");
    expect(nb("x".repeat(80))).toBe(`11437-1_${"x".repeat(40)}`);
  });
});

describe("orderLineLayoutItem", () => {
  it("Romanian name and SKU of the snapshot; a gift set SKU is not shown", () => {
    expect(orderLineLayoutItem(line({ productType: "notebook", notebookProductSnapshot: notebookSnapshot }))).toEqual(FRUTI);
    const set = { ...notebookSnapshot, sku: "GIFT-SET-THERMOS-BLACK" };
    expect(orderLineLayoutItem(line({ productType: "notebook", notebookProductSnapshot: set }))).toEqual({ ...FRUTI, sku: null });
  });

  it.each([
    ["Tricou DOGO PREMIUM alb", "белый", "Tricou DOGO PREMIUM alb"],
    ["Tricou polo AUSTRAL", "тёмно-синий", "Tricou polo AUSTRAL bleumarin"],
    ["Tricou polo TAMIL alb/negru", "белый/чёрный", "Tricou polo TAMIL alb/negru"],
    ["Geantă NAPA neagră", "чёрный", "Geantă NAPA neagră"],
    ["Body SWEET", "лиловый", "Body SWEET lilovii"],
  ])("apparel: %s + %s", (name, colorName, expected) => {
    const dtfLineData = dtf({ name, names: { ro: name, ru: "", en: "" }, colorName });
    expect(orderLineLayoutItem(line({ productType: "dtf_apparel", dtfLineData }))?.name).toBe(expected);
  });

  it("null for «Другая…» items, paper and unreadable data", () => {
    const none = [
      line({ productType: "mug", mugProductSnapshot: otherMugProductSnapshot() }),
      line({ productType: "notebook", notebookProductSnapshot: otherNotebookProductSnapshot() }),
      line({ productType: "pen", penProductSnapshot: otherPenProductSnapshot() }),
      line({ productType: "mug" }),
      line({ productType: "dtf_apparel" }),
      line({ productType: "uv_print" }),
      line({ productType: "sublimation_print" }),
      line({}),
    ];
    expect(none.map(orderLineLayoutItem)).toEqual(none.map(() => null));
  });
});

describe("renameGeneratedLayoutsInTx", () => {
  type Row = { id: string; fileName: string; fileUrl: string; orderLineId: string };
  const fakeTx = (files: Row[]) => {
    const update = vi.fn(async ({ where, data }: { where: { id: string }; data: { fileName: string } }) => {
      files.find((f) => f.id === where.id)!.fileName = data.fileName;
    });
    const findLines = vi.fn(async () => [
      { id: "l1", ...line({ productType: "notebook", notebookProductSnapshot: notebookSnapshot }) },
      { id: "l2", ...line({ productType: "notebook", notebookProductSnapshot: otherNotebookProductSnapshot() }) },
    ]);
    const tx = {
      file: { findMany: async () => files.map((f) => ({ ...f })), update },
      order: { findUniqueOrThrow: async () => ({ orderNumber: 11437 }) },
      orderLine: { findMany: findLines },
    } as unknown as Prisma.TransactionClient;
    return { tx, update, findLines };
  };
  const row = (id: string, orderLineId: string, made: number, fileName = `notebook-layout-${made}.png`): Row => ({
    id,
    orderLineId,
    fileName,
    fileUrl: upload(`notebook-layout-${made}.png`),
  });

  it("numbers same-named files by the time they were made; a rerun writes nothing", async () => {
    const files = [row("a", "l1", T + 2), row("b", "l1", T), row("c", "l2", T), row("d", "l1", T + 1)];
    const { tx, update } = fakeTx(files);
    await renameGeneratedLayoutsInTx(tx, "o");
    const base = "11437-1_blocnotes-fruti-oliv_NB1604S1903";
    expect(files.map((f) => f.fileName)).toEqual([`${base}_3.png`, `${base}.png`, "11437-2_notebook.png", `${base}_2.png`]);
    update.mockClear();
    files.reverse();
    expect((await renameGeneratedLayoutsInTx(tx, "o")).size).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });

  it("an uploaded file keeps its name, even one that looks like ours", async () => {
    const own: Row = { id: "u", orderLineId: "l2", fileName: "11437-2_notebook.png", fileUrl: upload("11437-2_notebook.png") };
    const files = [own, row("a", "l2", T)];
    const { tx } = fakeTx(files);
    expect([...(await renameGeneratedLayoutsInTx(tx, "o"))]).toEqual([["a", "11437-2_notebook_2.png"]]);
    expect(files[0]!.fileName).toBe("11437-2_notebook.png");
  });

  it("nothing generated: one read, no write", async () => {
    const { tx, update, findLines } = fakeTx([{ id: "u", orderLineId: "l1", fileName: "logo.png", fileUrl: upload("logo.png") }]);
    expect((await renameGeneratedLayoutsInTx(tx, "o")).size).toBe(0);
    expect(findLines).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe("readers of the new name", () => {
  it.each([
    ["11437-1_blocnotes-ardak-albastru_NB8091S105.png", "albastru"],
    ["11437-1_carnet-negru-a5_S3-CBL-A5.png", "negru"],
    ["11437-12_carnet-verde-a5_S3-ZBL-320.png", "verde"],
    ["11437-1_blocnotes-fruti-oliv_NB1604S1903_2.png", "unknown"],
    ["11437-1_notebook.png", "unknown"],
  ])("notebook batch parser: %s", (name, slug) => {
    const p = parseNotebookColorFromFileName(name);
    expect([p.orderNumber, p.color.slug]).toEqual([11437, slug]);
  });

  it("type hints read the product, and no quantity or size from the numbers", () => {
    const hint = (fileName: string) => suggestLineTypes({ fileNames: [fileName], notes: null }).map((h) => h.target);
    expect(hint("11437-1_blocnotes-fruti-oliv_NB1604S1903.png")).toEqual(hint("blocnotes fruti.png"));
    expect(hint("11437-1_cana-buks-alba_TZ2000S101.png")).toEqual(["mug"]);
    expect(parseHintPrefill("postcard", { fileNames: ["11437-1_cana-alba-320-ml_S1-KB-320_2.png"], notes: null })).toEqual({});
  });

  it("lines sort by number", () => {
    expect(["11437-10_mug.png", "11437-2_mug.png"].sort(naturalCompare)).toEqual(["11437-2_mug.png", "11437-10_mug.png"]);
  });
});
