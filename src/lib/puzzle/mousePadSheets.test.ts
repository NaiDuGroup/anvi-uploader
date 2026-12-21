import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { MOUSE_PAD, mousePadAttributes, parseMousePadArgs } from "../../../scripts/seed-mouse-pads";
import { artworkProblem, lineArtworkRule } from "@/lib/files/lineArtwork";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import { installSheetCanvas, readPicture, readPng, testPicture } from "@/lib/mug/sheetCanvasTestKit";
import { cmToPx } from "@/lib/printDimensions";
import { exactFlatSheetKind, flatSheetCardSpec, flatSheetProfile, takesAnyPicture, type FlatSheetFormat, type SizeCm } from "@/lib/sublimation/flatSheet";
import { computeFlatSheetLayout } from "@/lib/sublimation/flatSheetLayout";
import { stockItemPrintArea } from "@/lib/uv/stockItems";
import { puzzleSheetsProduct } from "@/lib/workshopBoard/runPuzzleSectionBatch";
import type { SublimationLineFacts, WorkshopBoardFile, WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";
import { checkExactArtwork } from "./puzzleArtwork";
import {
  PUZZLE_SHEET_DPI,
  puzzleBatchFromSection,
  puzzleSheetCapacity,
  puzzleSheetCounts,
  puzzleSheetGeometry,
  sectionHasPuzzles,
  type PuzzleTile,
} from "./puzzleBatch";
import { orderFormArtworkTexts, puzzleArtworkTexts, puzzleSizesText } from "./puzzleText";

const PAD: SizeCm = { widthCm: 24, heightCm: 20 };
/** The file of order #11978: 24 × 20 cm at 300 dpi. */
const LYING = { width: 2835, height: 2362 };
const STANDING = { width: 2362, height: 2835 };

describe("mouse pad card", () => {
  it("23,5 × 19,5 + 2,5 mm bleed = 24 × 20 file on A4", () => {
    const attrs = mousePadAttributes();
    expect(stockItemPrintArea(attrs)).toEqual(PAD);
    expect(flatSheetCardSpec(attrs)).toEqual({ blank: { widthCm: 23.5, heightCm: 19.5 }, bleedMm: 2.5, sheet: "a4" });
    expect(MOUSE_PAD.supplierCode).toBe("SB-MP23-195-05");
  });

  it("profile: exact size, dealer price required, the picture is not free (puzzles, balls, pillows are)", () => {
    expect(flatSheetProfile("mouse_pads")).toMatchObject({ kind: "mouse_pad", sizing: "exact", dealerPriceRequired: true, picture: "exact" });
    expect(exactFlatSheetKind("mouse_pads")).toBe("mouse_pad");
    expect(["pillows", "puzzles", "xmas_balls", "mouse_pads", "keychains"].map(takesAnyPicture)).toEqual([true, true, true, false, false]);
  });

  it("the words are about the pad in every language", () => {
    expect(puzzleSizesText({ widthCm: 23.5, heightCm: 19.5 }, PAD, "ru", "mouse_pad")).toBe("коврик 23,5 × 19,5 см, файл 24 × 20 см");
    expect(puzzleSizesText({ widthCm: 23.5, heightCm: 19.5 }, PAD, "ro", "mouse_pad")).toBe("mousepad 23,5 × 19,5 cm, fișier 24 × 20 cm");
    expect(puzzleSizesText({ widthCm: 23.5, heightCm: 19.5 }, PAD, "en", "mouse_pad")).toBe("pad 23.5 × 19.5 cm, file 24 × 20 cm");
    for (const locale of ["ru", "ro", "en"]) {
      const d = exactSheetDict("mouse_pad", locale);
      const said = [
        ...Object.values(d.stock),
        ...Object.values(d.artwork),
        ...Object.values(d.sheets),
      ].map((v) => (typeof v === "function" ? v.toString() : v)).join(" ");
      expect(said).not.toMatch(/пазл|шар|вставк|puzzle|glob|ball|insert/i);
    }
  });
});

describe("the picture against 24 × 20: the exact layout size rule", () => {
  const rule = lineArtworkRule({
    productType: "sublimation_print",
    sublimationLineData: { source: "stock", item: { categoryCode: "mouse_pads", itemId: "i" }, printSize: PAD },
  })!;
  const meta = (pixelWidth: number, pixelHeight: number) => ({ metaStatus: "ok", pixelWidth, pixelHeight }) as FileMetaJson;

  it("24 × 20 passes either way round, other proportions are refused", () => {
    expect(rule.size).toEqual(PAD);
    expect(artworkProblem(meta(LYING.width, LYING.height), rule.size, rule)).toBeNull();
    expect(artworkProblem(meta(STANDING.width, STANDING.height), rule.size, rule)).toBeNull();
    expect(artworkProblem(meta(3000, 2000), rule.size, rule)).toMatchObject({ reason: "proportions", needed: PAD });
    expect(artworkProblem(meta(2000, 2000), rule.size, rule)).toMatchObject({ reason: "proportions" });
  });

  it("a standing picture is turned and said so; an exact one has no notes", () => {
    const p = exactSheetDict("mouse_pad", "ru");
    const notes = (w: number, h: number) => puzzleArtworkTexts({ pixelWidth: w, pixelHeight: h }, PAD, p, "ru", { kind: "mouse_pad" });
    expect(checkExactArtwork(LYING, PAD, { kind: "mouse_pad" })).toMatchObject({ fit: "exact", turned: false, dpi: 300 });
    expect(notes(LYING.width, LYING.height)).toEqual([]);
    expect(notes(STANDING.width, STANDING.height)).toEqual(["Картинка лежит боком — повёрнуто"]);
  });
});

describe("mouse pad order form", () => {
  const p = exactSheetDict("mouse_pad", "ru");
  const notes = (pixelWidth: number, pixelHeight: number): string[] =>
    orderFormArtworkTexts({ metaStatus: "ok", pixelWidth, pixelHeight } as FileMetaJson, PAD, p, "ru", { kind: "mouse_pad" });
  const cropped = "Пропорции чуть другие, чем у файла 24 × 20 см: по краям обрежется 3 %";

  it("a file the exact rule lets through but the sheet cuts (24,6 × 20) is said in the form, not only on the board", () => {
    expect(notes(2906, 2362)).toEqual([cropped]);
    expect(notes(2362, 2906)).toEqual(["Картинка лежит боком — повёрнуто", cropped]);
    // Within 2 %: nothing is cut.
    expect(notes(2846, 2362)).toEqual([]);
  });

  it("a refused file and a small one have no second note: the line under the file name says it", () => {
    expect(notes(2953, 2362)).toEqual([]);
    expect(notes(3000, 1500)).toEqual([]);
    expect(notes(945, 787)).toEqual([]);
  });
});

describe("sheets", () => {
  it("one pad on A4 (turned), two on A3 (lying), apart and inside the sheet, exactly 24 × 20 cm", () => {
    expect([puzzleSheetCapacity(PAD, "a4"), puzzleSheetCapacity(PAD, "a3")]).toEqual([1, 2]);
    const a4 = computeFlatSheetLayout({ count: 1, size: PAD, geometry: puzzleSheetGeometry("a4"), dpi: PUZZLE_SHEET_DPI });
    expect(a4.rotated).toBe(true);
    expect([a4.slots[0]!.designWidthPx, a4.slots[0]!.designHeightPx]).toEqual([cmToPx(20, 300), cmToPx(24, 300)]);
    const a3 = computeFlatSheetLayout({ count: 2, size: PAD, geometry: puzzleSheetGeometry("a3"), dpi: PUZZLE_SHEET_DPI });
    expect(a3.rotated).toBe(false);
    const [one, two] = a3.slots;
    expect(two!.designYPx).toBeGreaterThanOrEqual(one!.designYPx + one!.designHeightPx + cmToPx(0.2, 300));
    for (const [l, slots] of [[a4, a4.slots], [a3, a3.slots]] as const) {
      for (const s of slots) {
        expect(Math.min(s.designXPx, s.designYPx)).toBeGreaterThanOrEqual(0);
        expect(s.designXPx + s.designWidthPx).toBeLessThanOrEqual(l.sheetWidthPx);
        expect(s.designYPx + s.designHeightPx).toBeLessThanOrEqual(l.sheetHeightPx);
      }
    }
  });
});

// ─── The PDF itself ─────────────────────────────────────────────────────────

// Draws whole 300 dpi sheets: over the default 5 s on a busy machine.
describe("the PDF of the «Коврики» button", { timeout: 30_000 }, () => {
  let restore: () => void;
  beforeAll(() => {
    restore = installSheetCanvas();
  });
  afterAll(() => restore());

  const tile = (sheet: FlatSheetFormat): PuzzleTile => ({
    orderId: "o",
    orderNumber: 11978,
    orderLineId: "l",
    side: null,
    file: { id: "f", fileName: "p.png", fileUrl: "k", copies: 1, color: "color", paperType: null, pageCount: null },
    printSize: PAD,
    sheet,
  });

  /** Page size and every picture's drawn size, cm, with the first picture's pixels. */
  async function sheetPdf(file: File, sheet: FlatSheetFormat, count: number) {
    const product = puzzleSheetsProduct(1e12, "mouse_pad");
    const book = await product.startBook();
    await book.add(Array(count).fill(file), Array(count).fill(tile(sheet)));
    const pdf = await PDFDocument.load(await book.build());
    expect(pdf.getPageCount()).toBe(1);
    const page = pdf.getPage(0);
    const cm = (pt: number) => Math.round((pt / 72) * 2.54 * 1000) / 1000;
    const raw = page.node.Contents()!;
    const streams = (raw instanceof PDFArray ? raw.asArray().map((r) => pdf.context.lookup(r)) : [raw]) as PDFRawStream[];
    const ops = streams.map((st) => new TextDecoder().decode(decodePDFRawStream(st).decode())).join("\n");
    const drawn = [...ops.matchAll(/([\d.]+) 0 0 ([\d.]+) [\d.-]+ [\d.-]+ cm/g)].map((m) => [cm(Number(m[1])), cm(Number(m[2]))]);
    const pics = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const image = pdf.context.lookup(pics.values()[0]) as PDFRawStream;
    return { page: [cm(page.getWidth()), cm(page.getHeight())], drawn, image, ops, product };
  }

  it("A4: one picture, 20 × 24 cm as it lies on the sheet, no lines drawn; both ways round", async () => {
    for (const [w, h] of [[LYING.width, LYING.height], [STANDING.width, STANDING.height]] as const) {
      const r = await sheetPdf(await testPicture(w, h, "p.png"), "a4", 1);
      expect(r.page).toEqual([21, 29.7]);
      expect(r.drawn).toEqual([[20, 24]]);
      expect(r.ops).not.toMatch(/\b(re|l|S|s)\b(?=\s|$)/);
      expect([r.image.dict.get(PDFName.of("Width"))!.toString(), r.image.dict.get(PDFName.of("Height"))!.toString()]).toEqual(["2362", "2835"]);
      expect(r.product.pdfFileName([11978], 1)).toContain("mouse-pad-sheets");
    }
  });

  it("A3 from the card: two pictures of 24 × 20 cm on one page", async () => {
    const r = await sheetPdf(await testPicture(LYING.width, LYING.height, "p.png"), "a3", 2);
    expect(r.page).toEqual([29.7, 42]);
    expect(r.drawn).toEqual([[24, 20], [24, 20]]);
  });

  it("the picture fills the whole print; a wrong one that is already on a line is fitted whole, never cropped unsaid", async () => {
    const { prepareFlatSheetImage } = await import("@/lib/sublimation/flatSheetPdf");
    const prepare = async (w: number, h: number) => {
      const image = await prepareFlatSheetImage(await testPicture(w, h, "p.png"), {
        sizeOf: () => PAD,
        geometry: puzzleSheetGeometry("a4"),
        dpi: PUZZLE_SHEET_DPI,
        placement: (px) => {
          const c = checkExactArtwork(px, PAD, { kind: "mouse_pad" })!;
          return { turned: c.turned, fit: c.fit };
        },
      });
      const raw = await readPng(image.bytes);
      return { image, pic: readPicture(raw, { x: 0, y: 0, w: raw.width, h: raw.height }) };
    };
    const lying = await prepare(LYING.width, LYING.height);
    expect(lying.pic.cover.w).toBeGreaterThan(0.99);
    expect(lying.pic.cover.h).toBeGreaterThan(0.99);
    expect(lying.pic.mirrored).toBe(false);
    expect(lying.pic.up).not.toBe("up");
    const standing = await prepare(STANDING.width, STANDING.height);
    expect(standing.pic.up).toBe("up");
    expect(standing.pic.mirrored).toBe(false);
    const wrong = await prepare(3000, 1500);
    expect(wrong.image.aspectOff).toBe(true);
    expect(Math.min(wrong.pic.cover.w, wrong.pic.cover.h)).toBeLessThan(0.75);
  });
});

// ─── Board → prints ─────────────────────────────────────────────────────────

let n = 0;
const file = (id = `f${(n += 1)}`): WorkshopBoardFile => ({ id, fileName: `${id}.jpg`, fileUrl: id, copies: 1, color: "color", paperType: "sublimation", pageCount: null });

function line(facts: Partial<SublimationLineFacts>, files: WorkshopBoardFile[], over: Partial<WorkshopBoardLine> = {}): WorkshopBoardLine {
  const id = `l${(n += 1)}`;
  return {
    uid: id,
    orderId: "o-1",
    orderLineId: id,
    orderNumber: 11978,
    status: "SENT_TO_WORKSHOP",
    lineStatus: "WAITING",
    facts: { kind: "sublimation", data: { categoryCode: "mouse_pads", itemName: "Коврик", quantity: 1, printSize: PAD, sheet: "a4", ...facts } },
    files,
    ...over,
  } as unknown as WorkshopBoardLine;
}
const section = (lines: WorkshopBoardLine[]): WorkshopBoardSection =>
  ({ key: "sublimation_print", productType: "sublimation_print", groups: [{ key: "g", lines }] }) as unknown as WorkshopBoardSection;

describe("pad batch from the board", () => {
  it("pads, puzzles and balls go to their own batches; 3 pads = 3 A4 sheets or 2 A3 sheets", () => {
    const pads = line({ quantity: 3 }, [file("pad")]);
    const puzzle = line({ categoryCode: "puzzles", printSize: { widthCm: 29.6, heightCm: 41.1 }, sheet: "a3" }, [file("p")]);
    const ball = line({ categoryCode: "xmas_balls", printSize: { widthCm: 5.4, heightCm: 5.4 } }, [file("b")]);
    const s = section([pads, puzzle, ball]);
    const b = puzzleBatchFromSection(s, "mouse_pad");
    expect(b.tiles.map((t) => t.file.id)).toEqual(["pad", "pad", "pad"]);
    expect(puzzleSheetCounts(b.sheets)).toEqual({ a4: 3 });
    expect(puzzleBatchFromSection(s).tiles.map((t) => t.file.id)).toEqual(["p"]);
    expect(puzzleBatchFromSection(s, "xmas_ball").tiles.map((t) => t.file.id)).toEqual(["b"]);
    expect([sectionHasPuzzles(section([pads])), sectionHasPuzzles(section([pads]), "xmas_ball")]).toEqual([false, false]);
    const onA3 = puzzleBatchFromSection(section([line({ quantity: 3, sheet: "a3" }, [file()])]), "mouse_pad");
    expect(onA3.sheets.map((x) => x.length)).toEqual([2, 1]);
    const ru = exactSheetDict("mouse_pad", "ru").sheets;
    expect(ru.cta(3)).toBe("Коврики · 3 принта");
    expect(ru.sheetCount(puzzleSheetCounts(b.sheets))).toBe("Будет собрано: 1 PDF · 3 листа A4");
  });

  it("a dealer's pad without a price stays out, with the reason", () => {
    const b = puzzleBatchFromSection(section([line({}, [file()], { noPrice: true })]), "mouse_pad");
    expect(b.tiles).toEqual([]);
    expect(b.problems.map((p) => p.problem.code)).toEqual(["no_price"]);
  });
});

describe("seed arguments", () => {
  it("reads the owner's numbers; a typo or an unreadable value is an error", () => {
    expect(parseMousePadArgs(["--price", "99,50", "--count", "12", "--apply"])).toEqual({ sellPrice: 99.5, dealerPrice: null, onShelf: 12, apply: true });
    expect(parseMousePadArgs([])).toEqual({ sellPrice: null, dealerPrice: null, onShelf: null, apply: false });
    expect(parseMousePadArgs(["--dealer-price", "70", "--count", "0"])).toMatchObject({ dealerPrice: 70, onShelf: 0 });
    for (const bad of [["--price"], ["--price", "0"], ["--price", "--apply"], ["--count", "1.5"], ["--count", "-3"], ["--dealer", "5"]]) {
      expect(() => parseMousePadArgs(bad), bad.join(" ")).toThrow();
    }
  });
});
