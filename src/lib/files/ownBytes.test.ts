import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ownBytes } from "./ownBytes";

describe("ownBytes", () => {
  it("a small JPEG inside a shared buffer embeds (pdf-lib alone refuses it)", async () => {
    const jpeg = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#f00" } }).jpeg().toBuffer();
    const pool = Buffer.alloc(jpeg.length + 200);
    jpeg.copy(pool, 100);
    const view = pool.subarray(100, 100 + jpeg.length);
    const doc = await PDFDocument.create();
    await expect(doc.embedJpg(view)).rejects.toThrow("SOI not found");
    expect((await doc.embedJpg(ownBytes(view))).width).toBe(30);
  });

  it("bytes that already own their buffer are not copied", () => {
    const own = new Uint8Array([1, 2, 3]);
    expect(ownBytes(own)).toBe(own);
  });
});
