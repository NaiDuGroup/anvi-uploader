import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fileReader, hasMoreFrames, isTiff } from "./multiFrame";

const more = (b: Uint8Array): Promise<boolean> => hasMoreFrames(fileReader(new Blob([b as BlobPart])));

/** A TIFF of directories only: per page, its NewSubfileType. */
function tiff(pages: readonly number[], { le = true, big = false, cut = 0 } = {}): Uint8Array {
  const [count, entry, offset] = big ? [8, 20, 8] : [2, 12, 4];
  const start: number = big ? 16 : 8;
  const size: number = count + entry + offset;
  const b = new Uint8Array(start + pages.length * size);
  const v = new DataView(b.buffer);
  const put = (at: number, x: number) => (big ? v.setBigUint64(at, BigInt(x), le) : v.setUint32(at, x, le));
  b.set(le ? [0x49, 0x49] : [0x4d, 0x4d]);
  v.setUint16(2, big ? 43 : 42, le);
  if (big) v.setUint16(4, 8, le);
  put(big ? 8 : 4, start);
  pages.forEach((subfile, i) => {
    const at: number = start + i * size;
    if (big) put(at, 1);
    else v.setUint16(at, 1, le);
    v.setUint16(at + count, 254, le);
    v.setUint16(at + count + 2, 4, le);
    v.setUint32(at + count + (big ? 12 : 8), subfile, le);
    put(at + count + entry, i + 1 < pages.length ? at + size : 0);
  });
  return b.subarray(0, b.length - cut);
}

describe("files of several pictures", () => {
  it("a TIFF of several pages, whatever its byte order and kind; previews are not pages", async () => {
    for (const le of [true, false])
      for (const big of [true, false]) {
        const head = tiff([0], { le, big });
        expect(isTiff(head)).toBe(true);
        expect(await more(head)).toBe(false);
        expect(await more(tiff([0, 0, 0], { le, big }))).toBe(true);
        expect(await more(tiff([0, 1, 1], { le, big }))).toBe(false);
        expect(await more(tiff([1, 0, 0], { le, big }))).toBe(true);
        // Its list of pages cannot be read: better not touched.
        expect(await more(tiff([0], { le, big, cut: 3 }))).toBe(true);
      }
  });

  it("written by a real program", async () => {
    const page = { create: { width: 40, height: 60, channels: 3 as const, background: "#a33" } };
    expect(await more(await sharp(page).tiff().toBuffer())).toBe(false);
    const strip = await sharp({ create: { ...page.create, height: 180 } }).raw().toBuffer();
    const frames = () => sharp(strip, { raw: { width: 40, height: 180, channels: 3, pageHeight: 60 } } as sharp.SharpOptions);
    for (const [one, many] of [
      [sharp(page).gif(), frames().gif()],
      [sharp(page).webp(), frames().webp()],
    ] as const) {
      expect(await more(await one.toBuffer())).toBe(false);
      const b = await many.toBuffer();
      // Equal frames can be merged by the encoder.
      expect(await more(b)).toBe(((await sharp(b).metadata()).pages ?? 1) > 1);
    }
  });

  it("an animated PNG, a HEIC sequence; ordinary pictures are single", async () => {
    const page = sharp({ create: { width: 40, height: 60, channels: 3, background: "#a33" } });
    const png = new Uint8Array(await page.clone().png().toBuffer());
    expect(await more(png)).toBe(false);
    const actl = (n: number) => [0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, n, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(await more(Uint8Array.from([...png.subarray(0, 33), ...actl(2), ...png.subarray(33)]))).toBe(true);
    expect(await more(Uint8Array.from([...png.subarray(0, 33), ...actl(1), ...png.subarray(33)]))).toBe(false);
    const heif = (...brands: string[]) => Uint8Array.from([0, 0, 0, 8 + brands.length * 4, ...Buffer.from(`ftyp${brands.join("")}`)]);
    expect(await more(heif("heic", "\0\0\0\0", "mif1", "heic"))).toBe(false);
    expect(await more(heif("msf1", "\0\0\0\0", "hevc"))).toBe(true);
    expect(await more(new Uint8Array(await page.clone().jpeg().toBuffer()))).toBe(false);
    expect(await more(new Uint8Array(0))).toBe(false);
  });
});
