import { describe, expect, it } from "vitest";
import {
  parsePooledSizeCm,
  pooledCopiesFromPaths,
  pooledCopiesFromSheets,
  pooledSheetsFromPaths,
  pooledSheetsFromStored,
  pooledPathTail,
  pooledSizeCmText,
  pooledSizeFromPaths,
  pooledSizesFromPaths,
  pooledSizesFromStored,
  samePooledDesigns,
  withPooledCopies,
  withPooledSize,
} from "./stickerPooledRow";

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

  it("#11730 folders of three sizes: the most common size is the row's, the others are the files' own", () => {
    const picked = [
      ...Array.from({ length: 10 }, (_, i) => `11730/10x9cm/m${i + 1}.png`),
      "11730/7x11cm, 8 buc/b1.png",
      "11730/7x11cm, 8 buc/b2.png",
      "11730/9x13 cm/c1.png",
      "11730/9x13 cm/c2.png",
      "11730/logo.png",
    ];
    const { sizes, rowSize } = pooledSizesFromPaths(picked);
    expect(rowSize).toEqual({ widthMm: 100, heightMm: 90 });
    expect(sizes.slice(0, 10).every((x) => x === null)).toBe(true);
    expect(sizes[10]).toEqual({ widthMm: 70, heightMm: 110 });
    expect(sizes[12]).toEqual({ widthMm: 90, heightMm: 130 });
    // A file whose name states no size follows the row.
    expect(sizes[14]).toBeNull();
    expect(pooledSizesFromPaths(["a.png", "b.png"])).toEqual({ sizes: [null, null], rowSize: null });
    expect(pooledSizesFromPaths(["5x5cm/a.png", "5x5cm/b.png"])).toEqual({ sizes: [null, null], rowSize: { widthMm: 50, heightMm: 50 } });
  });

  it("reads a typed size in cm («10×9», «10 x 9,5», a single number = square / diameter) and shows it back", () => {
    expect(parsePooledSizeCm("10×9")).toEqual({ widthMm: 100, heightMm: 90 });
    expect(parsePooledSizeCm(" 10 x 9,5 ")).toEqual({ widthMm: 100, heightMm: 95 });
    expect(parsePooledSizeCm("7х11")).toEqual({ widthMm: 70, heightMm: 110 });
    expect(parsePooledSizeCm("6,5")).toEqual({ widthMm: 65, heightMm: 65 });
    expect(parsePooledSizeCm("10*9 см")).toEqual({ widthMm: 100, heightMm: 90 });
    expect(parsePooledSizeCm("0,5x9")).toBeNull();
    expect(parsePooledSizeCm("50x9")).toBeNull();
    expect(parsePooledSizeCm("abc")).toBeNull();
    expect(pooledSizeCmText({ widthMm: 100, heightMm: 95 }, false)).toBe("10×9,5");
    expect(pooledSizeCmText({ widthMm: 65, heightMm: 65 }, true)).toBe("6,5");
  });

  it("a typed size: the row size makes the file follow the row again; others are its own", () => {
    const row = { widthMm: 100, heightMm: 90 };
    expect(withPooledSize(3, undefined, 1, { widthMm: 70, heightMm: 110 }, row)).toEqual([null, { widthMm: 70, heightMm: 110 }, null]);
    expect(withPooledSize(2, [{ widthMm: 70, heightMm: 110 }, null], 0, { widthMm: 100, heightMm: 90 }, row)).toEqual([null, null]);
    expect(withPooledSize(2, [{ widthMm: 70, heightMm: 110 }], 5, null, row)).toEqual([{ widthMm: 70, heightMm: 110 }, null]);
  });

  it("edit: stored own sizes against the row size; designs compare by size and copies", () => {
    const row = { widthMm: 100, heightMm: 90 };
    expect(
      pooledSizesFromStored(
        [{ stickerWidthMm: 100, stickerHeightMm: 90 }, { stickerWidthMm: 70, stickerHeightMm: 110 }, {}],
        row,
      ),
    ).toEqual([null, { widthMm: 70, heightMm: 110 }, null]);
    const a = [{ size: null, copies: 2 }, { size: { widthMm: 70, heightMm: 110 }, copies: 8 }];
    expect(samePooledDesigns(a, [{ size: null, copies: 2 }, { size: { widthMm: 70.01, heightMm: 110 }, copies: 8 }])).toBe(true);
    expect(samePooledDesigns(a, [{ size: null, copies: 2 }, { size: null, copies: 8 }])).toBe(false);
    expect(samePooledDesigns(a, [{ size: null, copies: 3 }, { size: { widthMm: 70, heightMm: 110 }, copies: 8 }])).toBe(false);
    expect(samePooledDesigns(undefined, undefined)).toBe(true);
  });
});

describe("«Пакет файлов» «листов» from names (prod #12112)", () => {
  const paths = [
    "stickere_3x3_cm_taiere_contur_5_foi_A4.png",
    "stickere_4x4_cm_taiere_conttur_5_foi_A4.png",
    "stickere_4x4_cm_taiere_contur_5_foi_A4.png",
    "stickere_3x3_cm_taiere_conttur_5_foi_A4.png",
  ];
  it("every file 5 A4 sheets → «листов» on A4+; sizes 3 / 4 cm; no file is read as 5 pieces", () => {
    expect(pooledSheetsFromPaths(paths)).toEqual({ any: true, sheets: [5, 5, 5, 5], guessed: [false, false, false, false], format: "A4+" });
    expect(pooledCopiesFromPaths(paths)).toEqual({ copies: [1, 1, 1, 1], guessed: [true, true, true, true] });
    const named = pooledSizesFromPaths(paths);
    expect(named.rowSize).toEqual({ widthMm: 30, heightMm: 30 });
    expect(named.sizes).toEqual([null, { widthMm: 40, heightMm: 40 }, { widthMm: 40, heightMm: 40 }, null]);
  });
  it("A3 → A3+; formats that disagree or are not stated → no format; a file without sheets gets 1, flagged", () => {
    expect(pooledSheetsFromPaths(["a 2 coli A3.png", "b 3 foi.png"]).format).toBe("A3+");
    expect(pooledSheetsFromPaths(["a 2 foi A3.png", "b 3 foi A4.png"]).format).toBeNull();
    expect(pooledSheetsFromPaths(["a 2 foi A4.png", "b.png"])).toEqual({ any: true, sheets: [2, 1], guessed: [false, true], format: "A4+" });
    expect(pooledSheetsFromPaths(["a 5 buc.png"]).any).toBe(false);
  });
  it("pieces = sheets × each file's count per sheet; stored pieces → sheets (rounded up, at least 1)", () => {
    const per = [46, 24, 24, 46];
    expect(pooledCopiesFromSheets([5, 5, 5, 5], (i) => per[i]!)).toEqual([230, 120, 120, 230]);
    // A size that fits no sheet keeps its sheets as the count (the row reports it does not fit).
    expect(pooledCopiesFromSheets([2], () => 0)).toEqual([2]);
    expect(pooledSheetsFromStored([{ copies: 230 }, { copies: 120 }, { copies: 121 }, { copies: 1 }], (i) => per[i]!)).toEqual([5, 5, 6, 1]);
    expect(pooledSheetsFromStored([{ copies: 7 }], () => 0)).toEqual([1]);
  });
});

