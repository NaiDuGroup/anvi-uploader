import { deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSheetPagesPdf, sheetPagesPdfFileName } from "@/lib/mug/buildMugSheetsPdf";
import type { SublimationLineFacts, WorkshopBoardFile, WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";
import {
  PILLOW_MAX_PRINT_CM,
  PILLOW_SHEET_HEIGHT_CM,
  PILLOW_SHEET_WIDTH_CM,
  computePillowSheetLayout,
  pillowSheetCapacity,
} from "./composePillowSheetPng";
import { pillowBatchFromSection, pillowLineTiles, sectionHasPillows } from "./pillowBatch";

const square = (cm: number) => ({ widthCm: cm, heightCm: cm });

describe("pillow sheet layout (A3, 300 DPI)", () => {
  it("29 cm: one 29.2 cm box, centred, the design 0.1 cm inside it", () => {
    const l = computePillowSheetLayout({ count: 1, size: square(29) });
    expect([l.sheetWidthPx, l.sheetHeightPx, l.capacity, l.rotated]).toEqual([3508, 4961, 1, false]);
    const s = l.slots[0]!;
    expect([s.cutWidthPx, s.cutHeightPx, s.designWidthPx, s.designHeightPx]).toEqual([3449, 3449, 3425, 3425]);
    expect([s.cutXPx, s.cutYPx, s.designXPx, s.designYPx]).toEqual([29, 756, 41, 768]);
  });

  it("smaller sizes: as many as fit, none over the edge or over each other", () => {
    expect([29, 27, 20.5, 14, 10].map((cm) => pillowSheetCapacity(square(cm)))).toEqual([1, 1, 2, 4, 8]);
    for (const cm of [27, 20, 14, 10]) {
      const size = square(cm);
      const l = computePillowSheetLayout({ count: pillowSheetCapacity(size), size });
      l.slots.forEach((a, i) => {
        expect(a.cutXPx).toBeGreaterThanOrEqual(0);
        expect(a.cutYPx).toBeGreaterThanOrEqual(0);
        expect(a.cutXPx + a.cutWidthPx).toBeLessThanOrEqual(l.sheetWidthPx);
        expect(a.cutYPx + a.cutHeightPx).toBeLessThanOrEqual(l.sheetHeightPx);
        for (const b of l.slots.slice(i + 1)) {
          const apart =
            a.cutXPx + a.cutWidthPx <= b.cutXPx || a.cutYPx + a.cutHeightPx <= b.cutYPx || b.cutXPx + b.cutWidthPx <= a.cutXPx;
          expect(apart).toBe(true);
        }
      });
    }
  });

  it("a wide design is turned; one that fits neither way is refused, not cropped", () => {
    expect(computePillowSheetLayout({ count: 1, size: { widthCm: 40, heightCm: 25 } }).rotated).toBe(true);
    expect(pillowSheetCapacity(square(PILLOW_MAX_PRINT_CM.widthCm))).toBe(1);
    expect(pillowSheetCapacity(square(30))).toBe(0);
    expect(pillowSheetCapacity({ widthCm: 0, heightCm: 29 })).toBe(0);
    expect(() => computePillowSheetLayout({ count: 1, size: square(30) })).toThrow("does not fit an A3 sheet");
    expect(() => computePillowSheetLayout({ count: 2, size: square(29) })).toThrow("between 1 and 1");
  });
});

// ─── Board → prints ─────────────────────────────────────────────────────────

let n = 0;
const file = (paperType: string | null, copies = 1, id = `f${(n += 1)}`): WorkshopBoardFile => ({
  id,
  fileName: `${id}.png`,
  fileUrl: id,
  copies,
  color: "color",
  paperType,
  pageCount: null,
});

function line(
  facts: Partial<SublimationLineFacts>,
  files: WorkshopBoardFile[],
  over: Partial<WorkshopBoardLine> = {},
): WorkshopBoardLine {
  const id = `l${(n += 1)}`;
  return {
    uid: id,
    orderId: `o-${id}`,
    orderLineId: id,
    orderNumber: n,
    status: "SENT_TO_WORKSHOP",
    lineStatus: "WAITING",
    facts: {
      kind: "sublimation",
      data: { categoryCode: "pillows", itemName: "Подушка", quantity: 1, printSize: square(29), ...facts },
    },
    files,
    ...over,
  } as unknown as WorkshopBoardLine;
}
const section = (lines: WorkshopBoardLine[]): WorkshopBoardSection =>
  ({ key: "sublimation_print", productType: "sublimation_print", groups: [{ key: "g", lines }] }) as unknown as WorkshopBoardSection;

const sidesOf = (l: WorkshopBoardLine) => {
  const r = pillowLineTiles(l);
  if ("problem" in r) return r.problem;
  return r.tiles.map((t) => `${t.side ?? "-"}:${t.file.id}`);
};

describe("pillowLineTiles", () => {
  it("copies = quantity × sides, whatever copies the file stores", () => {
    expect(sidesOf(line({ quantity: 3 }, [file("sublimation", 1, "a")]))).toEqual(["-:a", "-:a", "-:a"]);
    const two = line({ quantity: 2, twoSided: true }, [file("sublimation:back", 2, "b"), file("sublimation:front", 2, "a")]);
    expect(sidesOf(two)).toEqual(["front:a", "front:a", "back:b", "back:b"]);
  });

  it("several pictures of one side must add up to the quantity", () => {
    expect(sidesOf(line({ quantity: 3 }, [file(null, 1, "a"), file(null, 2, "b")]))).toEqual(["-:a", "-:b", "-:b"]);
    expect(sidesOf(line({ quantity: 2 }, [file(null, 2, "a"), file(null, 2, "b")]))).toEqual(["-:a", "-:b"]);
    expect(sidesOf(line({ quantity: 5 }, [file(null), file(null)]))).toEqual({ code: "file_count", files: 2, quantity: 5 });
  });

  it("says why a line cannot be laid out", () => {
    const f = [file("sublimation")];
    expect(sidesOf(line({}, []))).toEqual({ code: "no_file" });
    expect(sidesOf(line({ twoSided: true }, [file("sublimation:front")]))).toEqual({ code: "no_back" });
    expect(sidesOf(line({ twoSided: true }, [file("sublimation:back")]))).toEqual({ code: "no_front" });
    // The size comes from the picture: what the order froze (27 cm on older ones, or nothing) does not matter.
    expect(sidesOf(line({ printSize: undefined }, [file("sublimation", 1, "s")]))).toEqual(["-:s"]);
    expect(sidesOf(line({}, f, { noPrice: true }))).toEqual({ code: "no_price" });
    expect(sidesOf(line({}, f, { lineStatus: "NEEDS_LAYOUT" }))).toEqual({ code: "held" });
    for (const fileName of ["a.pdf", "a.TIF", "a.rar", "a.psd"]) {
      expect(sidesOf(line({}, [{ ...file("sublimation"), fileName }]))).toEqual({ code: "unsupported_file", fileName });
    }
    const link = { ...file("sublimation"), fileName: "https://drive.google.com/x", fileUrl: "https://drive.google.com/x" };
    expect(sidesOf(line({}, [link]))).toMatchObject({ code: "unsupported_file" });
    expect(sidesOf(line({}, [{ ...file("sublimation", 1, "j"), fileName: "фото.JPG" }]))).toEqual(["-:j"]);
  });
});

describe("pillowBatchFromSection", () => {
  it("waiting pillows only, one print a sheet, problems apart, other blanks ignored", () => {
    const linen = line({ quantity: 2 }, [file("sublimation", 2, "linen")]);
    const small = line({ quantity: 3, printSize: square(20) }, [file("sublimation", 3, "small")]);
    const printing = line({ quantity: 4 }, [file("sublimation")], { lineStatus: "PRINTING", status: "WORKSHOP_PRINTING" });
    const noBack = line({ twoSided: true }, [file("sublimation:front")]);
    const held = line({ quantity: 5 }, [file("sublimation")], { lineStatus: "NEEDS_LAYOUT" });
    const keychain = line({ categoryCode: "keychains" }, [file("sublimation")]);
    const b = pillowBatchFromSection(section([linen, small, printing, noBack, held, keychain]));
    expect(b.sheets.map((s) => s.map((t) => t.file.id))).toEqual([["linen"], ["linen"], ["small"], ["small"], ["small"]]);
    expect(b).toMatchObject({ orderCount: 2, skippedCount: 4 });
    expect(b.problems).toEqual([
      { orderNumber: noBack.orderNumber, orderLineId: noBack.orderLineId, itemName: "Подушка", problem: { code: "no_back" } },
      // Not «уже печатаются»: it waits for the client's file.
      { orderNumber: held.orderNumber, orderLineId: held.orderLineId, itemName: "Подушка", problem: { code: "held" } },
    ]);
    expect(sectionHasPillows(section([keychain]))).toBe(false);
    expect(sectionHasPillows(section([keychain, linen]))).toBe(true);
  });
});

// ─── PDF ────────────────────────────────────────────────────────────────────

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function tinyPng(): Uint8Array {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    const crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0]))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

describe("pillow sheets PDF", () => {
  it("A3 pages; copies of one sheet are embedded once", async () => {
    const paper = { title: "Pillow sheets", widthCm: PILLOW_SHEET_WIDTH_CM, heightCm: PILLOW_SHEET_HEIGHT_CM };
    const png = tinyPng();
    const bytes = await buildSheetPagesPdf([png, png, png], paper);
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(3);
    const { width, height } = pdf.getPage(0).getSize();
    expect((width / 72) * 2.54).toBeCloseTo(29.7, 3);
    expect((height / 72) * 2.54).toBeCloseTo(42, 3);
    const images = pdf.context.enumerateIndirectObjects().filter(([, o]) => String(o).includes("/Subtype /Image"));
    expect(images).toHaveLength(1);
  });

  it("file name lists the orders", () => {
    expect(sheetPagesPdfFileName("pillow-sheets", [101, 101, 102], 3, new Date(2026, 11, 13))).toBe(
      "pillow-sheets_101_102_3p_20261213.pdf",
    );
  });
});
