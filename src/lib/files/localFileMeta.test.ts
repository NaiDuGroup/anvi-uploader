import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { parseJpegHead, parsePngHead } from "./localFileMeta";

describe("header parsers (browser, before upload)", () => {
  it("reads PNG size and dpi", async () => {
    const png = await sharp({ create: { width: 2480, height: 3508, channels: 4, background: "#0000" } })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
    const r = parsePngHead(new Uint8Array(png));
    expect(r?.width).toBe(2480);
    expect(r?.height).toBe(3508);
    expect(r?.dpi).toBeCloseTo(300, 0);
  });

  it("reads JPEG size and dpi", async () => {
    const jpg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#369" } })
      .withMetadata({ density: 150 })
      .jpeg()
      .toBuffer();
    expect(parseJpegHead(new Uint8Array(jpg))).toEqual({ width: 1200, height: 800, dpi: 150 });
  });

  it("two different densities are kept apart, as the picture is seen; `dpi` stays the first one", async () => {
    const make = (orientation: number) =>
      sharp({ create: { width: 1200, height: 800, channels: 3, background: "#369" } }).withMetadata({ density: 150, orientation }).jpeg().toBuffer();
    // The EXIF YResolution (tag 0x011B) of a sharp file: a rational of its own.
    const withY = (jpg: Buffer, dpi: number): Uint8Array => {
      const b = Buffer.from(jpg);
      const tiff = b.indexOf("Exif\0\0", 0, "latin1") + 6;
      const le = b.readUInt16BE(tiff) === 0x4949;
      const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
      const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
      const ifd = tiff + u32(tiff + 4);
      for (let i = 0; i < u16(ifd); i++) {
        const e = ifd + 2 + i * 12;
        if (u16(e) !== 0x011b) continue;
        const at = tiff + u32(e + 8);
        const den = u32(at + 4);
        if (le) b.writeUInt32LE(dpi * den, at);
        else b.writeUInt32BE(dpi * den, at);
      }
      return new Uint8Array(b);
    };
    expect(parseJpegHead(withY(await make(1), 300))).toEqual({ width: 1200, height: 800, dpi: 150, dpiXY: [150, 300] });
    expect(parseJpegHead(withY(await make(6), 300))).toEqual({ width: 800, height: 1200, dpi: 150, dpiXY: [300, 150] });
    expect(parseJpegHead(withY(await make(1), 150))).not.toHaveProperty("dpiXY");
    // A senseless one is no density.
    expect(parseJpegHead(withY(await make(1), 1))).not.toHaveProperty("dpiXY");
  });

  it("reads JPEG without dpi from a photo-like file", async () => {
    const jpg = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#fff" } }).jpeg().toBuffer();
    const r = parseJpegHead(new Uint8Array(jpg));
    expect(r?.width).toBe(640);
    expect(r?.height).toBe(480);
  });
});
