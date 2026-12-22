import { describe, expect, it } from "vitest";
import { cardPackData, cardPackFromPicks, cardPackFromStored, canTurnCardPackBacks, presetCardPackForInlay, setCardPackAssembly, setCardPackExactSize, setCardPackHeadUpBacks } from "./postcardPackDraft";
import { packNamesSeveralSizes, readPostcardPackNames, splitPackBySize, type PackFileShape } from "./postcardPackNames";

/** Prod #12045, as the RAR lists it. */
const RAR = "Новая папка.rar";
const PATHS = ["Covers 1 — копия", "Covers 2 — копия"].flatMap((f) => [
  `Новая папка/${f}/240x120.jpg`,
  `Новая папка/${f}/151x118/151x118 - inaly.jpg`,
  `Новая папка/${f}/151x118/151x118.jpg`,
]);
const files = (paths: string[], archive: string | null = RAR) => paths.map((path) => ({ path, archive }));
/** A picture of `w × h` mm at 300 dpi. */
const mm = (w: number, h: number, dpi: number | null = 300): PackFileShape => ({
  width: Math.round((w / 25.4) * 300),
  height: Math.round((h / 25.4) * 300),
  sizeMm: dpi ? { widthMm: w, heightMm: h } : null,
});
const real = PATHS.map((p) => (p.endsWith("240x120.jpg") ? mm(240, 120) : mm(151, 118)));
const pick = (path: string) => ({ file: new File(["x"], path.split("/").pop()!, { type: "image/jpeg" }), path, archive: RAR });

describe("splitPackBySize", () => {
  it("#12045: a pack for 24 × 12 and one for 15.1 × 11.8", () => {
    const input = files(PATHS);
    expect(readPostcardPackNames(input).sizesDiffer).toBe(true);
    const parts = splitPackBySize(input, real)!;
    expect(parts.map((p) => [p.size.widthCm, p.size.heightCm])).toEqual([[24, 12], [15.1, 11.8]]);
    expect(parts.map((p) => p.files.map((i) => PATHS[i]!.split("/").slice(1).join("/")))).toEqual([
      PATHS.filter((p) => p.endsWith("240x120.jpg")).map((p) => p.split("/").slice(1).join("/")),
      PATHS.filter((p) => p.includes("/151x118/")).map((p) => p.split("/").slice(1).join("/")),
    ]);
    // Nothing known of the files: the plain names are enough.
    expect(splitPackBySize(input, PATHS.map(() => null))).toHaveLength(2);
    // With the bleed drawn: 155 × 122.
    expect(splitPackBySize(input, PATHS.map((p) => (p.endsWith("240x120.jpg") ? mm(244, 124) : mm(155, 122))))).toHaveLength(2);
  });

  it("the size of a file: its own name, else the nearest folder, else the archive", () => {
    const input = files(["240x120/1.jpg", "A5/2.jpg", "A5/90x50/3.jpg", "A5/4 85x55.jpg", "5.jpg"], "cards 60x80.zip");
    const parts = splitPackBySize(input, input.map(() => null))!;
    expect(Object.fromEntries(parts.map((p) => [`${p.size.widthCm}x${p.size.heightCm}`, p.files]))).toEqual({
      "6x8": [4], "24x12": [0], "14.8x21": [1], "8.5x5.5": [3], "9x5": [2],
    });
  });

  it("not split: one size, a file without a size, a name the picture does not bear out", () => {
    expect(splitPackBySize(files(["151x118/a.jpg", "151x118/b.jpg"]), [null, null])).toBeNull();
    expect(splitPackBySize(files([...PATHS, "Новая папка/logo.jpg"]), [...real, null])).toBeNull();
    expect(splitPackBySize(files(PATHS), real.map((s, i) => (i === 0 ? mm(100, 100) : s)))).toBeNull();
  });

  it("«a3.jpg, a4.jpg» stay plain numbering, unless the files really are A3 and A4", () => {
    const input = files(["a3.jpg", "a4.jpg"], "9x5cm.zip");
    expect(packNamesSeveralSizes(input)).toBe(true);
    expect(splitPackBySize(input, [mm(90, 50), mm(90, 50)])).toBeNull();
    expect(splitPackBySize(input, [mm(94, 54), mm(94, 54)])).toBeNull();
    expect(splitPackBySize(input, [null, null])).toBeNull();
    // The proportions of A3 and A4 are the same: only the real size tells.
    expect(splitPackBySize(input, [mm(210, 297), mm(210, 297)])).toBeNull();
    expect(splitPackBySize(input, [mm(297, 420), mm(210, 297)])).toHaveLength(2);
    expect(splitPackBySize(input, [mm(301, 424), mm(214, 301)])).toHaveLength(2);
    const three = ["a1.jpg", "a2.jpg", "a3.jpg", "a4.jpg", "a5.jpg", "a7.jpg"];
    expect(splitPackBySize(files(three, "9x5cm.zip"), three.map(() => mm(90, 50)))).toBeNull();
  });
});

describe("a part of a split archive", () => {
  const parts = splitPackBySize(files(PATHS), real)!;
  const packs = parts.map((p) => cardPackFromPicks(p.files.map((i) => pick(PATHS[i]!)), {}, { size: p.size, all: files(PATHS).map((f, i) => ({ ...f, file: pick(PATHS[i]!).file })) }));

  it("#12045: covers with their inlays, sets named by the covers folder, one-sided 24 × 12", () => {
    const [booklet, tray] = packs;
    expect(tray!.names).toMatchObject({ sizesDiffer: false, size: { widthCm: 15.1, heightCm: 11.8 }, backMode: "named" });
    expect(tray!.names.inlays).toHaveLength(2);
    const name = (d: (typeof packs)[number]["draft"], key: string | null) => (key ? d.files.find((f) => f.key === key)!.name : null);
    expect(tray!.draft.cards.map((c) => [name(tray!.draft, c.front), name(tray!.draft, c.back), c.copies, c.backGuessed])).toEqual([
      ["151x118.jpg", "151x118 - inaly.jpg", 1, true],
      ["151x118.jpg", "151x118 - inaly.jpg", 1, true],
    ]);
    expect(new Set(tray!.draft.cards.map((c) => c.group)).size).toBe(2);
    expect(booklet!.draft.cards.map((c) => c.back)).toEqual([null, null]);
    expect(booklet!.names.inlays).toEqual([]);
  });

  it("a total said of the whole archive is not checked against one part; one said of its own folder is", () => {
    const input = files(["Album/240x120/1.jpg", "Album/151x118 10 buc in total/2.jpg"], "36 buc in final.zip");
    const of = (i: number) => {
      const size = splitPackBySize(input, [null, null])!.find((p) => p.files.includes(i))!.size;
      return readPostcardPackNames([input[i]!], {}, { size, all: input }).totalPieces;
    };
    expect(readPostcardPackNames(input).totalPieces).toBe(36);
    expect(of(0)).toBeNull();
    expect(of(1)).toBe(10);
  });
});

describe("a CD inlay", () => {
  const backs = (paths: string[]) => {
    const r = readPostcardPackNames(files(paths, null));
    return r.cards.map((c) => `${paths[c.front]}>${c.back == null ? "-" : paths[c.back]}`);
  };

  it("is the back of the front with the same name and size, however it is spelled", () => {
    for (const word of ["inlay", "inaly", "Inlay", "in-lay", "inley", "INLAY CARD", "инлей"]) {
      expect(backs(["151x118.jpg", `151x118 - ${word}.jpg`])).toEqual([`151x118.jpg>151x118 - ${word}.jpg`]);
      expect(backs(["Album 1.jpg", "Album 2.jpg", `Album 2 ${word}.jpg`])).toEqual(["Album 1.jpg>-", `Album 2.jpg>Album 2 ${word}.jpg`]);
    }
  });

  it("without its front it stays a front, and is never a back for the others", () => {
    expect(backs(["inlay.jpg", "cover 1.jpg", "cover 2.jpg"]).every((x) => x.endsWith(">-"))).toBe(true);
    expect(backs(["Album 1.jpg", "Album 2 inlay.jpg"])).toEqual(["Album 1.jpg>-", "Album 2 inlay.jpg>-"]);
    expect(backs(["a/151x118.jpg", "b/151x118 inlay.jpg"])).toEqual(["a/151x118.jpg>-", "b/151x118 inlay.jpg>-"]);
    expect(backs(["Album 120x120.jpg", "Album inlay 151x118.jpg"]).every((x) => x.endsWith(">-"))).toBe(true);
    expect(backs(["display.jpg", "inlayed.jpg"]).every((x) => x.endsWith(">-"))).toBe(true);
  });

  it("switches on the exact size, and the head-up back of the two-sided pack only", () => {
    const two = presetCardPackForInlay(cardPackFromPicks([pick("151x118.jpg"), pick("151x118 - inaly.jpg")]).draft);
    expect(two).toMatchObject({ exactSize: true, headUpBacks: true, names: { inlay: true } });
    const one = presetCardPackForInlay(cardPackFromPicks([pick("240x120.jpg")]).draft);
    expect(one.exactSize).toBe(true);
    expect(one.headUpBacks).toBeUndefined();
  });
});

describe("the two options of a pack", () => {
  const draft = cardPackFromPicks([pick("151x118.jpg"), pick("151x118 - inaly.jpg")]).draft;

  it("off = not in the data at all; on = sent, and read back when the order is opened or repeated", () => {
    expect(Object.keys(cardPackData(draft)).sort()).toEqual(["cards", "separateSets"]);
    const on = setCardPackHeadUpBacks(setCardPackExactSize(draft, true), true);
    const data = cardPackData(on);
    expect(data).toMatchObject({ exactSize: true, headUpBacks: true });
    const [front, back] = [data.cards[0]!.front, data.cards[0]!.back!];
    const stored = [
      { id: "1", fileName: "151x118.jpg", fileUrl: front },
      { id: "2", fileName: "151x118 - inaly.jpg", fileUrl: back },
    ];
    const reuse = Object.fromEntries(stored.map((f) => [f.id, { fileName: f.fileName, fileUrl: f.fileUrl }]));
    for (const repeated of [null, reuse]) {
      const again = cardPackFromStored(data, stored, repeated);
      expect(cardPackData(again)).toMatchObject({ exactSize: true, headUpBacks: true });
    }
    expect(Object.keys(cardPackData(setCardPackExactSize(setCardPackHeadUpBacks(on, false), false))).sort()).toEqual(["cards", "separateSets"]);
  });

  it("the back direction is not sent for one side nor for a calendar, and comes back with loose cards", () => {
    const on = setCardPackHeadUpBacks(draft, true);
    const book = setCardPackAssembly(on, { binding: "spiral", edge: "top" });
    expect(canTurnCardPackBacks(book)).toBe(false);
    expect(cardPackData(book)).not.toHaveProperty("headUpBacks");
    expect(cardPackData(setCardPackAssembly(book, null)).headUpBacks).toBe(true);
    expect(cardPackData({ ...on, cards: on.cards.map((c) => ({ ...c, back: null })) })).not.toHaveProperty("headUpBacks");
  });
});
