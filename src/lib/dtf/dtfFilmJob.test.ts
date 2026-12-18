import { inflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  buildDtfFilmPdf,
  erodeMask,
  planDtfFilm,
  splitDtfFilmJob,
  whitenFullyTransparent,
  type DtfFilmFile,
} from "./dtfFilmJob";

/** 10×10 cm canvas at 100 px/cm with a centred 4 cm disc; the rest is transparent. */
async function discPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><circle cx="500" cy="500" r="200" fill="#c00"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function photoJpg(): Promise<Buffer> {
  return sharp({ create: { width: 300, height: 200, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();
}

describe("planDtfFilm", () => {
  it("cuts transparent margins and nests copies by their outline", async () => {
    const files: Record<string, DtfFilmFile> = {
      disc: { fileName: "disc.png", buffer: await discPng() },
      photo: { fileName: "photo.jpg", buffer: await photoJpg() },
    };
    const job = await planDtfFilm({
      transfers: [
        ...[0, 1, 2, 3].map((i) => ({ tileId: `d${i}`, fileId: "disc", widthCm: 10, heightCm: 10 })),
        { tileId: "p", fileId: "photo", widthCm: 6, heightCm: 4 },
        { tileId: "x", fileId: "missing", widthCm: 5, heightCm: 5 },
      ],
      filmWidthCm: 30,
      layoutGapMm: 3,
      whiteChokeMm: 0.2,
      loadFile: async (id) => files[id] ?? null,
    });

    expect(job.unplaced).toEqual([{ tileId: "x", reason: "unreadable" }]);
    const disc = job.placements.find((p) => p.tileId === "d0")!;
    expect(disc.widthCm).toBeGreaterThan(3.9);
    expect(disc.widthCm).toBeLessThanOrEqual(4.3);
    // Four 4 cm discs with a 3 mm gap fit across a 30 cm film in one row; 10 cm canvases would not.
    expect(job.lengthCm).toBeLessThan(5);
    expect(job.placements.find((p) => p.tileId === "p")).toMatchObject({ widthCm: 6, heightCm: 4 });

    const pdf = Buffer.from(await buildDtfFilmPdf(job)).toString("latin1");
    expect(pdf).toContain("/Separation /1 ");
    expect(pdf).toContain("/Separation /2 ");
    expect(pdf).toContain("/ImageMask true");
    expect(pdf).toMatch(/\/OP true/);
  }, 30_000);

  it("never stretches a file whose proportions differ from the ordered size", async () => {
    const png = await sharp({ create: { width: 2480, height: 2953, channels: 4, background: "#c00" } })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
    const vector = await PDFDocument.create();
    vector.addPage([200, 100]);
    const pdf = Buffer.from(await vector.save());
    const job = await planDtfFilm({
      transfers: [
        { tileId: "png", fileId: "png", widthCm: 21, heightCm: 30 },
        { tileId: "pdf", fileId: "pdf", widthCm: 10, heightCm: 10 },
      ],
      filmWidthCm: 30,
      layoutGapMm: 3,
      whiteChokeMm: 0,
      loadFile: async (id) => (id === "pdf" ? { fileName: "a.pdf", buffer: pdf } : { fileName: "a.png", buffer: png }),
    });
    expect(job.unplaced).toEqual([]);
    const sides = (id: string): number[] => {
      const p = job.placements.find((x) => x.tileId === id)!;
      return [p.widthCm, p.heightCm].sort((a, b) => a - b);
    };
    expect(sides("png")[0]).toBeCloseTo(21, 1);
    expect(sides("png")[1]).toBeCloseTo(25, 1);
    expect(sides("pdf")[0]).toBeCloseTo(5, 1);
    expect(sides("pdf")[1]).toBeCloseTo(10, 1);
  }, 30_000);

  it("reports an artwork that is wider than the film", async () => {
    const job = await planDtfFilm({
      transfers: [{ tileId: "w", fileId: "photo", widthCm: 60, heightCm: 50 }],
      filmWidthCm: 30,
      layoutGapMm: 3,
      whiteChokeMm: 0,
      loadFile: async () => ({ fileName: "photo.jpg", buffer: await photoJpg() }),
    });
    expect(job.unplaced).toEqual([{ tileId: "w", reason: "too_wide" }]);
  });
});

describe("erodeMask", () => {
  it("shrinks the white by the choke on every side", () => {
    const m = new Uint8Array(25).fill(1);
    const out = erodeMask(m, 5, 5, 1);
    expect([...out]).toEqual([
      0, 0, 0, 0, 0,
      0, 1, 1, 1, 0,
      0, 1, 1, 1, 0,
      0, 1, 1, 1, 0,
      0, 0, 0, 0, 0,
    ]);
  });
});

describe("long film and cropped PDFs", () => {
  it("cuts a film over 5 m into parts between transfers", async () => {
    const photo = await sharp({ create: { width: 200, height: 400, channels: 3, background: "#f00" } }).png().toBuffer();
    const transfers = Array.from({ length: 30 }, (_, i) => ({ tileId: `t${i}`, fileId: "f", widthCm: 20, heightCm: 40 }));
    const job = await planDtfFilm({
      transfers,
      filmWidthCm: 32,
      layoutGapMm: 3,
      whiteChokeMm: 0,
      loadFile: async () => ({ fileName: "f.png", buffer: photo }),
    });
    expect(job.lengthCm).toBeGreaterThan(1000);
    const parts = splitDtfFilmJob(job, 3);
    expect(parts.length).toBe(3);
    expect(new Set(parts.flatMap((p) => p.placements.map((x) => x.tileId))).size).toBe(30);
    for (const part of parts) {
      expect(part.lengthCm).toBeLessThanOrEqual(500);
      for (const p of part.placements) {
        expect(p.yCm).toBeGreaterThanOrEqual(0);
        expect(p.yCm + p.heightCm).toBeLessThanOrEqual(part.lengthCm + 1e-6);
      }
      const { height } = (await PDFDocument.load(await buildDtfFilmPdf(part))).getPage(0).getSize();
      expect(height).toBeLessThanOrEqual(14400);
    }
  });

  it("prints only the visible (cropped) area of a vector PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).setCropBox(100, 100, 200, 100);
    const buffer = Buffer.from(await doc.save());
    const job = await planDtfFilm({
      transfers: [{ tileId: "t", fileId: "f", widthCm: 10, heightCm: 10 }],
      filmWidthCm: 32,
      layoutGapMm: 3,
      whiteChokeMm: 0,
      loadFile: async () => ({ fileName: "f.pdf", buffer }),
    });
    const sides = [job.placements[0].widthCm, job.placements[0].heightCm].sort((a, b) => a - b);
    expect(sides[0]).toBeCloseTo(5);
    expect(sides[1]).toBeCloseTo(10);
  });
});

describe("colour under transparent pixels", () => {
  /** 200×200 px: opaque red disc, transparent rest whose hidden RGB is dark grey (like a client's logo PNG). */
  async function discOnHiddenGrey(): Promise<Buffer> {
    const size = 200;
    const raw = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const inside = (x - 99.5) ** 2 + (y - 99.5) ** 2 <= 90 ** 2;
        raw.set(inside ? [200, 10, 20, 255] : [40, 40, 40, 0], i);
      }
    }
    return sharp(raw, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();
  }

  it("whitens only fully transparent pixels", () => {
    const px = Buffer.from([40, 40, 40, 0, 200, 10, 20, 255, 30, 60, 90, 128]);
    expect([...whitenFullyTransparent(px)]).toEqual([255, 255, 255, 0, 200, 10, 20, 255, 30, 60, 90, 128]);
    expect([...px.subarray(0, 4)]).toEqual([40, 40, 40, 0]);
  });

  it("puts pure white under alpha 0 in the film PDF (the RIP ignores the soft mask)", async () => {
    const buffer = await discOnHiddenGrey();
    const job = await planDtfFilm({
      transfers: [{ tileId: "t", fileId: "f", widthCm: 2, heightCm: 2 }],
      filmWidthCm: 30,
      layoutGapMm: 3,
      whiteChokeMm: 0,
      loadFile: async () => ({ fileName: "logo.png", buffer }),
    });
    const doc = await PDFDocument.load(await buildDtfFilmPdf(job));
    const images = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .filter((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of("SMask")) !== undefined);
    expect(images).toHaveLength(1);
    const img = images[0];
    const smask = doc.context.lookup(img.dict.get(PDFName.of("SMask"))) as PDFRawStream;
    const num = (d: PDFDict, k: string) => (d.get(PDFName.of(k)) as PDFNumber).asNumber();
    const w = num(img.dict, "Width");
    const h = num(img.dict, "Height");
    const rgb = inflateSync(img.contents);
    const alpha = inflateSync(smask.contents);
    expect(rgb.length).toBe(w * h * 3);
    expect(alpha.length).toBe(w * h);

    let hidden = 0;
    let opaque = 0;
    for (let i = 0; i < w * h; i++) {
      const px = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
      if (alpha[i] === 0) {
        hidden++;
        expect(px).toEqual([255, 255, 255]);
      } else if (alpha[i] === 255) {
        opaque++;
        expect(px).toEqual([200, 10, 20]);
      }
    }
    // The cropped square still has transparent corners around the disc.
    expect(hidden).toBeGreaterThan(w * h * 0.1);
    expect(opaque).toBeGreaterThan(w * h * 0.5);
  }, 30_000);
});
