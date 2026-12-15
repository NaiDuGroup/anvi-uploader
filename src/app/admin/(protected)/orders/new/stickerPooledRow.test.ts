import { describe, expect, it } from "vitest";
import { pooledCopiesFromPaths, pooledPathTail, pooledSizeFromPaths, withPooledCopies } from "./stickerPooledRow";

// Prod #11669: 4 folders, 15 + 4 + 8 + 6 JPEGs → 15·1 + 4·2 + 8·4 + 6·5 = 85 stickers 10×9 cm.
const folders: Array<[string, number]> = [
  ["10x9cm, 1 buc fiecare, 15 modele", 15],
  ["10x9cm, 2 buc de fiecare, 4 modele", 4],
  ["10x9cm, 4 buc fiecare, 8 modele", 8],
  ["10x9cm, 5 buc fiecare, 6 modele", 6],
];
const paths = folders.flatMap(([dir, n]) => Array.from({ length: n }, (_, i) => `comanda/${dir}/IMG_${i + 1}.jpg`));

describe("sticker «Пакет файлов» row", () => {
  it("reads the copies from the folders: 85 pieces, nothing to check", () => {
    const { copies, guessed } = pooledCopiesFromPaths(paths);
    expect(copies.reduce((s, c) => s + c, 0)).toBe(85);
    expect(guessed.every((g) => !g)).toBe(true);
  });

  it("a file name without copies defaults to 1 and is flagged", () => {
    const { copies, guessed } = pooledCopiesFromPaths(["logo.png", "flag x3.png", "dir/5 шт/a.png"]);
    expect(copies).toEqual([1, 3, 5]);
    expect(guessed).toEqual([true, false, false]);
  });

  it("finds one size stated in the names; disagreeing names give none", () => {
    expect(pooledSizeFromPaths(paths)).toEqual({ widthMm: 100, heightMm: 90 });
    expect(pooledSizeFromPaths(["a.png"])).toBeNull();
    expect(pooledSizeFromPaths(["10x9cm/a.png", "5x5cm/b.png"])).toBeNull();
    expect(pooledSizeFromPaths(["10x9cm/a.png", "b.png"])).toEqual({ widthMm: 100, heightMm: 90 });
  });

  it("shows the file with its folder", () => {
    expect(pooledPathTail("comanda/10x9cm, 2 buc/IMG_1.jpg")).toBe("10x9cm, 2 buc/IMG_1.jpg");
    expect(pooledPathTail("a.png")).toBe("a.png");
  });

  it("a typed copies value clears the «check» flag of that file only", () => {
    const r = withPooledCopies(3, [1, 2], [true, false, true], 0, 4);
    expect(r).toEqual({ copies: [4, 2, 1], guessed: [false, false, true] });
    expect(withPooledCopies(2, [1, 1], [true, true], 1, 0)).toEqual({ copies: [1, 1], guessed: [true, true] });
  });
});
