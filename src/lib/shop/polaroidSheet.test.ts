import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PolaroidSheets, renderPolaroidCard, renderPolaroidSheet } from "./polaroidSheet";

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

/** Upper half red, lower half blue. */
async function photo(width: number, height: number, orientation?: number): Promise<Buffer> {
  const blue = await sharp({ create: { width, height: height / 2, channels: 3, background: BLUE } }).png().toBuffer();
  const img = sharp({ create: { width, height, channels: 3, background: RED } }).composite([{ input: blue, left: 0, top: height / 2 }]);
  return (orientation ? img.withMetadata({ orientation }) : img).jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** «red» / «blue» / «white» at a point given in cm. */
async function at(img: Buffer, xCm: number, yCm: number): Promise<string> {
  const p = (cm: number): number => Math.round((cm / 2.54) * 300);
  const [r, g, b] = await sharp(img).extract({ left: p(xCm), top: p(yCm), width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  if (r! > 240 && g! > 240 && b! > 240) return "white";
  return r! > 200 ? "red" : b! > 200 ? "blue" : `${r},${g},${b}`;
}

describe("polaroid sheets", () => {
  it("two portrait cards on 15×10 at 300 dpi, the wide margin at the bottom", async () => {
    const card = await renderPolaroidCard(await photo(600, 800), {});
    const sheet = await renderPolaroidSheet(card, card);
    expect(await sharp(sheet).metadata()).toMatchObject({ format: "jpeg", width: 1772, height: 1181, density: 300 });
    for (const x of [0, 7.5]) {
      expect(await at(sheet, x + 3.75, 0.25)).toBe("white");
      expect(await at(sheet, x + 3.75, 0.7)).toBe("red");
      expect(await at(sheet, x + 3.75, 8.3)).toBe("blue");
      expect(await at(sheet, x + 3.75, 8.8)).toBe("white");
      expect(await at(sheet, x + 0.25, 4)).toBe("white");
      expect(await at(sheet, x + 0.7, 2)).toBe("red");
    }
  });

  it("landscape cards: tops to the outer edges, the wide margins meet in the middle", async () => {
    const card = await renderPolaroidCard(await photo(1200, 800), {});
    expect(card.landscape).toBe(true);
    const sheet = await renderPolaroidSheet(card, card);
    expect(await at(sheet, 0.25, 5)).toBe("white");
    expect(await at(sheet, 0.7, 5)).toBe("red");
    expect(await at(sheet, 5.8, 5)).toBe("blue");
    expect(await at(sheet, 6.2, 5)).toBe("white");
    expect(await at(sheet, 8.8, 5)).toBe("white");
    expect(await at(sheet, 9.2, 5)).toBe("blue");
    expect(await at(sheet, 14.3, 5)).toBe("red");
    expect(await at(sheet, 14.75, 5)).toBe("white");
  });

  it("the chosen card wins over the photo's orientation; a photo turned by EXIF is seen upright", async () => {
    expect((await renderPolaroidCard(await photo(600, 800), { card: "landscape" })).landscape).toBe(true);
    expect((await renderPolaroidCard(await photo(1200, 800), { card: "portrait" })).landscape).toBe(false);
    expect((await renderPolaroidCard(await photo(1200, 800, 6), {})).landscape).toBe(false);
  });

  it("whole: nothing is cut, white where the photo does not reach", async () => {
    const wide = await photo(1200, 400);
    const filled = await renderPolaroidCard(wide, { card: "portrait" });
    const whole = await renderPolaroidCard(wide, { card: "portrait", whole: true });
    expect(await at(filled.png, 3.75, 0.8)).toBe("red");
    // 6.5 cm wide → 2.17 cm high in the middle of the 8 cm window.
    expect(await at(whole.png, 3.75, 0.8)).toBe("white");
    expect(await at(whole.png, 3.75, 4)).toBe("red");
    expect(await at(whole.png, 3.75, 5)).toBe("blue");
    expect(await at(whole.png, 0.7, 4)).toBe("red");
    expect(await at(whole.png, 6.8, 5)).toBe("blue");
  });

  it("copies go together, odd ones in pairs, the last one alone; an unreadable photo takes no place", async () => {
    const out: string[] = [];
    const last: { jpeg?: Buffer } = {};
    const set = new PolaroidSheets("M", (path, jpeg) => {
      out.push(path);
      last.jpeg = jpeg;
    });
    const p = await photo(60, 80);
    await set.add(p, {}, 5);
    await expect(set.add(Buffer.from("not a photo"), {}, 1)).rejects.toThrow();
    await set.add(p, {}, 1);
    await set.add(p, {}, 2);
    await set.add(p, {}, 1);
    await set.finish();
    expect(out).toEqual(["M/2buc_polaroid_01.jpg", "M/polaroid_02.jpg", "M/polaroid_03.jpg", "M/polaroid_04.jpg"]);
    expect(await at(last.jpeg!, 3.75, 2)).toBe("red");
    expect(await at(last.jpeg!, 11.25, 2)).toBe("white");
  });
});
