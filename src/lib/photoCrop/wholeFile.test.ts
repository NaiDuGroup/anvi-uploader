import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { fileReader } from "./multiFrame";
import { fileEnd } from "./wholeFile";

const end = (...parts: Uint8Array[]) => fileEnd(fileReader(new Blob(parts as BlobPart[])), parts.reduce((n, p) => n + p.length, 0));
const noise = Buffer.from(Array.from({ length: 300 * 300 * 3 }, (_, i) => (i * 7919 + (i >> 3) * 31) % 256));
const picture = () => sharp(noise, { raw: { width: 300, height: 300, channels: 3 } });
const film = new TextEncoder().encode("\0\0\0\x18ftypmp42 a film of a motion photo");

describe("pictures that end too early", () => {
  it("JPEG: cut anywhere it has no end; what follows the picture does not matter", async () => {
    for (const progressive of [false, true]) {
      const b = new Uint8Array(await picture().jpeg({ progressive }).withExif({ IFD0: { Model: "x" } }).toBuffer());
      expect(await end(b)).toBe("whole");
      // A motion photo, an MPF file with its second picture (even if that one is cut), zeros of a card.
      for (const tail of [film, b, b.slice(0, 5000), new Uint8Array(4096)]) expect(await end(b, tail)).toBe("whole");
      for (const part of [0.1, 0.5, 0.9]) {
        const cut = b.slice(0, Math.floor(b.length * part));
        expect(await end(cut), String(part)).toBe("noEnd");
        // The place was kept for the whole file, the rest never came.
        expect(await end(cut, new Uint8Array(20_000)), String(part)).toBe("noEnd");
      }
      expect(await end(b.slice(0, -2))).toBe("noEnd");
    }
  });

  it("the small picture in the EXIF has an end of its own: it is not taken for the end of the photo", async () => {
    const small = new Uint8Array(await picture().resize(40).jpeg().toBuffer());
    const b = new Uint8Array(await picture().jpeg().toBuffer());
    const app1 = new Uint8Array([0xff, 0xe1, (small.length + 2) >> 8, (small.length + 2) & 255]);
    const withThumb = [b.slice(0, 2), app1, small];
    expect(await end(...withThumb, b.slice(2), film)).toBe("whole");
    expect(await end(...withThumb, b.slice(2, 9000))).toBe("noEnd");
  });

  it("PNG: cut in the picture for sure, without the last chunk perhaps whole", async () => {
    const b = new Uint8Array(await picture().png().toBuffer());
    expect([await end(b), await end(b, film), await end(b.slice(0, b.length >> 1)), await end(b.slice(0, -12))]).toEqual(["whole", "whole", "cut", "noEnd"]);
  });

  it("WebP by its size; other files are not judged", async () => {
    const b = new Uint8Array(await picture().webp().toBuffer());
    expect([await end(b), await end(b, film), await end(b.slice(0, b.length >> 1)), await end(film), await end(new Uint8Array())]).toEqual(["whole", "whole", "noEnd", "whole", "whole"]);
  });
});
