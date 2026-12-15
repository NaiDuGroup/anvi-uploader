/** Fillers in both layout PDF paths, checked on rendered pixels, and what the server refuses. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import type { GroupTilePackPlacement } from "@/lib/largeFormat/groupTilePack";

vi.mock("server-only", () => ({}));
const stored = vi.hoisted(() => new Map<string, Buffer>());
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({ readOrderFileBuffer: async (key: string) => stored.get(key) ?? null }));

import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import { buildRollLayoutPdfBuffer } from "@/lib/largeFormat/rollLayoutPdf";
import { FillerFileLoadError, buildRollLayoutPdfInBrowser } from "@/lib/largeFormat/buildRollLayoutPdfClient";
import { checkLayoutFillers, lfFillerLayoutErrorBody, loadLayoutFillers } from "./fillerLayoutServer";
import { fillerFilePrints } from "./fillerService";

type Rgb = [number, number, number];
const RED: Rgb = [220, 30, 30];
const GREEN: Rgb = [30, 170, 60];
const GREY: Rgb = [120, 120, 120];
const WHITE: Rgb = [255, 255, 255];
const PX = 10;

/** Upper half red, lower half green. */
async function halves(w: number, h: number): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(y < h / 2 ? RED : GREEN, (y * w + x) * 3);
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
async function halvesPdf(w: number, h: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([w, h]);
  const c = ([r, g, b]: Rgb) => rgb(r / 255, g / 255, b / 255);
  page.drawRectangle({ x: 0, y: h / 2, width: w, height: h / 2, color: c(RED) });
  page.drawRectangle({ x: 0, y: 0, width: w, height: h / 2, color: c(GREEN) });
  return Buffer.from(await doc.save());
}
const plain = (w: number, h: number, c: Rgb) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }).png().toBuffer();

async function render(pdf: Uint8Array) {
  const { data, info } = await sharp(await pdfArtworkToPng(Buffer.from(pdf), PX * 2.54)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (xCm: number, yCm: number): Rgb => {
    const i = (Math.round(yCm * PX) * info.width + Math.round(xCm * PX)) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
}
function near(actual: Rgb, expected: Rgb, label: string) {
  for (let i = 0; i < 3; i++) expect(Math.abs(actual[i]! - expected[i]!), `${label}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(8);
}

const at = (tileId: string, xCm: number, yCm: number, widthCm: number, heightCm: number, rotated = false): GroupTilePackPlacement => ({
  tileId, label: tileId, xCm, yCm, widthCm, heightCm, rotated,
});
const row = (over: Partial<Parameters<typeof checkLayoutFillers>[0]["designs"][number]> = {}) => ({
  id: "d1", title: "Закат", materialKind: "canvas", storageKey: "library/fillers/k-a.png", fileName: "a.png",
  widthCm: 12, heightCm: 20, archivedAt: null, ...over,
});
const db = (rows: ReturnType<typeof row>[]) =>
  ({ lfFillerDesign: { findMany: async () => rows } }) as unknown as Parameters<typeof loadLayoutFillers>[0];

const CANVAS = "Panza din bumbac 1.07*20m";
const page = { widthCm: 50, heightCm: 40 };
const client = at("line::1", 0.5, 0.5, 20, 30);

beforeEach(() => stored.clear());
afterEach(() => vi.unstubAllGlobals());

describe("server path", () => {
  for (const [name, make] of [["PNG", halves], ["PDF", halvesPdf]] as const) {
    it(`canvas filler from a ${name}: the picture on its face, mirrored 4 cm over the edges`, async () => {
      const design = row({ fileName: name === "PDF" ? "a.pdf" : "a.png" });
      stored.set(design.storageKey, await make(240, 400));
      const filler = at("filler::1", 22, 1, 20, 28);
      const placements = [client, filler];
      const assets = await loadLayoutFillers(db([design]), {
        materialLabel: CANVAS, page, placements, fillers: [{ tileId: "filler::1", designId: "d1" }],
      });
      const grey = await plain(100, 150, GREY);
      const pdf = await buildRollLayoutPdfBuffer({
        printableWidthCm: page.widthCm, totalAlongCm: page.heightCm, placements,
        galleryWrapCmByTileId: new Map(placements.map((p) => [p.tileId, 4])),
        getAsset: async (tileId) => (assets.has(tileId) ? { tileId, ...(await assets.load(tileId)) } : { tileId, fileName: "c.png", buffer: grey }),
      });
      expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
      const px = await render(pdf);
      near(px(10, 15), GREY, "client piece");
      near(px(32, 8), RED, "upper half of the face");
      near(px(32, 22), GREEN, "lower half of the face");
      // Face: y 5…25, its middle at 15. Not stretched over the 4 cm margin.
      near(px(32, 14), RED, "just above the middle");
      near(px(32, 16), GREEN, "just below the middle");
      near(px(32, 1.8), RED, "mirrored top edge");
      near(px(23, 8), RED, "mirrored side edge");
      near(px(45, 10), WHITE, "free roll");
    });
  }

  it("photo paper filler: the file as it is, no margin, no mirrored edge", async () => {
    const design = row({ materialKind: "photo", widthCm: 20, heightCm: 28 });
    const bytes = await halves(200, 280);
    stored.set(design.storageKey, bytes);
    const filler = at("filler::1", 22, 1, 20, 28);
    const assets = await loadLayoutFillers(db([design]), {
      materialLabel: "PHOTO PAPER 200G 1.07*75m", page, placements: [client, filler], fillers: [{ tileId: "filler::1", designId: "d1" }],
    });
    const loaded = await assets.load("filler::1");
    expect(loaded.fileName).toBe("a.png");
    expect(Buffer.from(loaded.buffer).equals(bytes)).toBe(true);
    // The canvas footprint (12+8 × 20+8) would not fit a photo design of 20 × 28.
    await expect(
      loadLayoutFillers(db([design]), {
        materialLabel: CANVAS, page, placements: [client, filler], fillers: [{ tileId: "filler::1", designId: "d1" }],
      }),
    ).rejects.toMatchObject({ code: "design_wrong_material" });
  });

  it("names the design whose file is missing", async () => {
    const assets = await loadLayoutFillers(db([row()]), {
      materialLabel: CANVAS, page, placements: [client, at("filler::1", 22, 1, 20, 28)], fillers: [{ tileId: "filler::1", designId: "d1" }],
    });
    const error = await assets.load("filler::1").catch((e: unknown) => e);
    expect(lfFillerLayoutErrorBody(error)).toMatchObject({ status: 422, body: { error: "filler_file_missing", fillerTitle: "Закат" } });
    expect(lfFillerLayoutErrorBody(error)!.body.message).toContain("«Закат»");
  });

  it("trusts neither size, nor place, nor material from the browser", () => {
    const check = (over: Partial<Parameters<typeof checkLayoutFillers>[0]>) => {
      try {
        checkLayoutFillers({
          materialLabel: CANVAS, page, placements: [client, at("filler::1", 22, 1, 20, 28)],
          fillers: [{ tileId: "filler::1", designId: "d1" }], designs: [row()], ...over,
        });
        return "ok";
      } catch (e) {
        return lfFillerLayoutErrorBody(e)?.body.error;
      }
    };
    expect(check({})).toBe("ok");
    expect(check({ placements: [client, at("filler::1", 21, 1, 28, 20, true)] })).toBe("ok");
    expect(check({ placements: [client, at("filler::1", 21, 1, 28, 20, false)] })).toBe("filler_design_size_changed");
    expect(check({ placements: [client, at("filler::1", 22, 1, 12, 20)] })).toBe("filler_design_size_changed");
    expect(check({ placements: [client, at("filler::1", 15, 1, 20, 28)] })).toBe("filler_layout_invalid");
    expect(check({ placements: [client, at("filler::1", 22, 15, 20, 28)] })).toBe("filler_layout_invalid");
    expect(check({ placements: [client] })).toBe("filler_layout_invalid");
    expect(check({ materialLabel: "ORACAL MATT 1.27*50m" })).toBe("filler_design_wrong_material");
    expect(check({ materialLabel: "PHOTO PAPER 230g 1.27*30m" })).toBe("filler_design_wrong_material");
    expect(check({ materialLabel: "BANNER MATT 1.37*50m" })).toBe("filler_material_not_supported");
    expect(check({ designs: [] })).toBe("filler_design_not_found");
    expect(check({ designs: [row({ archivedAt: new Date() })] })).toBe("filler_design_archived");
  });
});

describe("browser path (oracal)", () => {
  const fillers = [{ tileId: "filler::1", designId: "d1", title: "Не курить", fileName: "s.png" }];
  const placements = [client, at("filler::1", 22, 1, 20, 12, true)];
  const base = { printableWidthCm: 50, totalAlongCm: 40, tiles: [{ tileId: "line::1", fileId: "f1" }], fileNamesById: new Map([["f1", "c.png"]]) };

  it("loads the filler by its design and turns it into its spot", async () => {
    const files: Record<string, Buffer> = {
      "/api/download/f1": await plain(100, 150, GREY),
      "/api/admin/library/fillers/d1/file?download=1": await halves(120, 200),
    };
    vi.stubGlobal("fetch", async (url: string) => new Response(files[url] ? new Uint8Array(files[url]) : null, { status: files[url] ? 200 : 404 }));
    const px = await render(await buildRollLayoutPdfInBrowser({ ...base, placements, fillers }));
    near(px(10, 15), GREY, "client piece");
    // 12×20 standing, red on top, turned a quarter left: red on the left half of the 20×12 spot.
    near(px(26, 7), RED, "left half");
    near(px(38, 7), GREEN, "right half");
    near(px(45, 10), WHITE, "free roll");
  });

  it("names the design whose file is missing", async () => {
    const grey = await plain(100, 150, GREY);
    vi.stubGlobal("fetch", async (url: string) => (url === "/api/download/f1" ? new Response(new Uint8Array(grey)) : new Response(null, { status: 404 })));
    const error = await buildRollLayoutPdfInBrowser({ ...base, placements, fillers }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FillerFileLoadError);
    expect((error as FillerFileLoadError).title).toBe("Не курить");
  });
});

describe("file check at upload", () => {
  it("takes PNG, JPG, TIF and PDF, refuses broken files", async () => {
    const png = await halves(40, 60);
    const files: Array<[string, Buffer]> = [
      ["a.png", png],
      ["a.jpg", await sharp(png).jpeg().toBuffer()],
      ["a.tif", await sharp(png).tiff({ compression: "lzw" }).toBuffer()],
      ["a.pdf", await halvesPdf(100, 150)],
    ];
    for (const kind of ["oracal", "canvas", "photo"] as const) {
      for (const [name, bytes] of files) expect(await fillerFilePrints(bytes, name, kind), `${kind} ${name}`).toBe(true);
      for (const name of ["x.png", "x.pdf", "x.tif"]) expect(await fillerFilePrints(Buffer.from("not a picture"), name, kind)).toBe(false);
    }
  });
});
