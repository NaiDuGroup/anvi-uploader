import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { photoPaperType } from "@/lib/storefront/printPrices";
import { ArchiveTimeError, buildLabArchive, type ArchiveLine } from "./labArchive";
import { heicIccProfile, NotConvertibleError, pictureKind, toLabJpeg } from "./labJpeg";

const RED = { r: 220, g: 30, b: 30 };
const picture = (w = 60, h = 40) => sharp({ create: { width: w, height: h, channels: 3, background: RED } });

function line(id: string, orderNumber: number, files: { key: string; copies: number; size: string; finish: string; magnet?: boolean }[]): ArchiveLine {
  return {
    id,
    orderNumber,
    labFinish: null,
    shopLineData: {
      kind: "print",
      quote: { kind: "print", mode: "photo", items: files.map((f) => ({ size: f.size, finish: f.finish, copies: f.copies, ...(f.magnet ? { magnet: true } : {}) })) },
      printItems: files.map((f) => ({ fileKey: f.key, fileName: f.key, total: 1 })),
    },
    files: files.map((f) => ({ id: f.key, fileUrl: f.key, fileName: f.key, copies: f.copies, paperType: photoPaperType(f.size) })),
  };
}

async function build(lines: ArchiveLine[], store: Record<string, Buffer>, deadline = Date.now() + 60_000) {
  const chunks: Uint8Array[] = [];
  const result = await buildLabArchive({
    root: "Peciati 30.12",
    lines,
    read: async (k) => store[k] ?? null,
    store: async (bytes) => {
      let n = 0;
      for await (const b of bytes) {
        chunks.push(b);
        n += b.length;
      }
      return n;
    },
    deadline,
  });
  const zip = result.ok ? unzipSync(Buffer.concat(chunks)) : {};
  return { result, names: Object.keys(zip).sort(), zip };
}

describe("toLabJpeg", () => {
  it("a JPG goes byte for byte, its orientation tag included", async () => {
    const jpeg = await picture().withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(await toLabJpeg(jpeg)).toBe(jpeg);
  });
  it("PNG, WebP and TIFF become upright JPGs with the same colour, transparent = white", async () => {
    for (const src of [await picture().png().toBuffer(), await picture().webp({ lossless: true }).toBuffer(), await picture().tiff().toBuffer()]) {
      const out = await toLabJpeg(src);
      expect(pictureKind(out)).toBe("jpeg");
      const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([60, 40]);
      for (const [i, v] of [RED.r, RED.g, RED.b].entries()) expect(Math.abs(data[i]! - v)).toBeLessThanOrEqual(3);
    }
    const rotated = await toLabJpeg(await picture().withMetadata({ orientation: 6 }).webp().toBuffer());
    expect(await sharp(rotated).metadata()).toMatchObject({ width: 40, height: 60 });
    const clear = await toLabJpeg(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer());
    expect([...(await sharp(clear).raw().toBuffer()).subarray(0, 3)]).toEqual([255, 255, 255]);
  });
  it("refuses text, SVG, an empty file and half a JPG", async () => {
    const jpeg = await sharp(Buffer.from(Array.from({ length: 300 * 300 * 3 }, (_, i) => (i * 7919) % 256)), { raw: { width: 300, height: 300, channels: 3 } }).jpeg().toBuffer();
    for (const bad of [Buffer.from("hello"), Buffer.alloc(0), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5" height="5"/>'), jpeg.subarray(0, jpeg.length / 2)]) {
      await expect(toLabJpeg(bad)).rejects.toBeInstanceOf(NotConvertibleError);
    }
  });
  // macOS makes the HEIC; elsewhere there is no encoder to make one with.
  it.skipIf(!existsSync("/usr/bin/sips"))("HEIC with a Display P3 profile → JPG in sRGB", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lab-heic-"));
    try {
      const png = path.join(dir, "a.png");
      const heic = path.join(dir, "a.heic");
      writeFileSync(png, await picture(640, 480).withMetadata({ icc: "p3" }).png().toBuffer());
      execFileSync("/usr/bin/sips", ["-s", "format", "heic", png, "--out", heic], { stdio: "ignore" });
      const bytes = readFileSync(heic);
      expect(pictureKind(bytes)).toBe("heic");
      const out = await toLabJpeg(bytes);
      expect(await sharp(out).metadata()).toMatchObject({ format: "jpeg", width: 640, height: 480 });
      expect(heicIccProfile(bytes)).not.toBeNull();
      const px = [...(await sharp(out).raw().toBuffer()).subarray(0, 3)];
      for (const [i, v] of [RED.r, RED.g, RED.b].entries()) expect(Math.abs(px[i]! - v)).toBeLessThanOrEqual(8);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("buildLabArchive", () => {
  it("merges orders by format and paper, saves every copy, sends polaroids only as sheets", async () => {
    const jpeg = await picture(900, 600).jpeg().toBuffer();
    const png = await picture().png().toBuffer();
    const { result, names, zip } = await build(
      [
        line("l1", 101, [
          { key: "a", copies: 3, size: "10x15", finish: "glossy" },
          { key: "b", copies: 1, size: "10x15", finish: "matte" },
        ]),
        line("l2", 102, [
          { key: "p", copies: 1, size: "10x15", finish: "glossy" },
          { key: "m", copies: 1, size: "10x15", finish: "glossy", magnet: true },
          { key: "q", copies: 3, size: "polaroid", finish: "matte" },
        ]),
      ],
      { a: jpeg, b: jpeg, p: png, m: jpeg, q: jpeg },
    );
    const root = "Peciati 30.12";
    const sheets = names.filter((n) => n.startsWith(`${root}/Polaroid 10x15 mat/102/`));
    expect(names.filter((n) => !sheets.includes(n))).toEqual([
      `${root}/10x15 gleanet/101/101-001_1.jpg`,
      `${root}/10x15 gleanet/101/101-001_2.jpg`,
      `${root}/10x15 gleanet/101/101-001_3.jpg`,
      `${root}/10x15 gleanet/102/102-001.jpg`,
      `${root}/10x15 mat/101/101-001.jpg`,
      `${root}/Magnet 10x15 gleanet/102/102-001.jpg`,
    ]);
    // Three polaroids, two on a sheet.
    expect(sheets).toHaveLength(2);
    expect(result).toMatchObject({ ok: true, files: names.length });
    for (const n of names) expect(pictureKind(Buffer.from(zip[n]!))).toBe("jpeg");
    // An original polaroid photo is not in the archive.
    for (const n of sheets) expect(Buffer.from(zip[n]!).equals(jpeg)).toBe(false);
  }, 30_000);

  it("polaroids of one order share sheets across its lines; another order, paper or finish never does", async () => {
    const jpeg = await picture(900, 600).jpeg().toBuffer();
    const one = (id: string, order: number, more: object = {}) => line(id, order, [{ key: id, copies: 1, size: "polaroid", finish: "glossy", ...more }]);
    const lines = [one("a", 101), one("b", 101), one("m", 101, { finish: "matte" }), one("c", 101), one("d", 102), one("e", 103)];
    const { names } = await build(lines, Object.fromEntries(lines.map((l) => [l.id, jpeg])));
    const count = (part: string): number => names.filter((n) => n.includes(part)).length;
    // Three glossy of order 101 → 2 sheets, its matte one → 1; the two others have their own.
    expect([count("gleanet/101/"), count("mat/101/"), count("/102/"), count("/103/"), names.length]).toEqual([2, 1, 1, 1, 5]);
  }, 30_000);

  it("polaroids inside one line of many files are paired, and its odd one with the next line of the order", async () => {
    const jpeg = await picture(900, 600).jpeg().toBuffer();
    const p = (key: string, copies = 1) => ({ key, copies, size: "polaroid", finish: "glossy" as const });
    const lines = [line("a", 101, [p("a1"), p("a2", 2), p("a3", 2)]), line("b", 101, [p("b1"), p("b2"), p("b3")])];
    const { names } = await build(lines, Object.fromEntries(["a1", "a2", "a3", "b1", "b2", "b3"].map((k) => [k, jpeg])));
    // 5 + 3 cards, two on a sheet.
    expect([names.length, names.every((n) => n.includes("gleanet/101/"))]).toEqual([4, true]);
  }, 30_000);

  it("a bad file stops the archive and every bad file of every line is named", async () => {
    const jpeg = await picture().jpeg().toBuffer();
    const { result } = await build(
      [
        line("l1", 101, [
          { key: "a", copies: 1, size: "10x15", finish: "glossy" },
          { key: "gone", copies: 1, size: "10x15", finish: "glossy" },
          { key: "txt", copies: 1, size: "10x15", finish: "glossy" },
        ]),
        line("l2", 102, [{ key: "a", copies: 1, size: "10x15", finish: "glossy" }]),
        line("l3", 103, [{ key: "txt", copies: 1, size: "polaroid", finish: "glossy" }]),
      ],
      { a: jpeg, txt: Buffer.from("not a photo") },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.fromEntries(result.blocks)).toEqual({
      l1: [
        { code: "file_missing", fileNames: ["gone"] },
        { code: "not_convertible", fileNames: ["txt"] },
      ],
      l3: [{ code: "not_convertible", fileNames: ["txt"] }],
    });
  });

  it("gives up in time and passes on a failed upload", async () => {
    const jpeg = await picture().jpeg().toBuffer();
    const lines = [line("l1", 101, [{ key: "a", copies: 1, size: "10x15", finish: "glossy" }])];
    await expect(build(lines, { a: jpeg }, Date.now() - 1)).rejects.toBeInstanceOf(ArchiveTimeError);
    await expect(
      buildLabArchive({ root: "r", lines, read: async () => jpeg, store: async () => Promise.reject(new Error("R2 down")), deadline: Date.now() + 60_000 }),
    ).rejects.toThrow("R2 down");
  });
});
