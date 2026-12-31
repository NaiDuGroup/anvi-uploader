import { describe, expect, it } from "vitest";
import { postcardPackIssue } from "./postcardPackFiles";
import {
  canSplitCardPack,
  cardPackAllFronts,
  cardPackBackFiles,
  cardPackBackToFront,
  cardPackData,
  cardPackFrontToBack,
  cardPackFromPicks,
  cardPackFromStored,
  cardPackLine,
  cardPackMostlyUnused,
  cardPackPieces,
  cardPackSides,
  cardPackUploads,
  removeCardPackBack,
  removeCardPackCard,
  removeCardPackFiles,
  removeUnusedCardPackFiles,
  restoreCardPackBacks,
  setCardPackBack,
  setCardPackCopies,
  splitCardPackByOrder,
  type CardPackDraft,
} from "./postcardPackDraft";

const pick = (path: string, archive: string | null = null) => ({
  file: new File(["x"], path.split("/").pop()!, { type: "image/jpeg" }),
  path,
  archive,
});
const nameOf = (d: CardPackDraft, key: string | null) => (key == null ? "-" : d.files.find((f) => f.key === key)!.name);
const show = (d: CardPackDraft) => d.cards.map((c) => `${c.group}|${nameOf(d, c.front)}>${nameOf(d, c.back)}x${c.copies}`);

/** Prod #11956. */
function model(): CardPackDraft {
  const picks = ["001", "002", "003", "004"].flatMap((n) =>
    ["0 BACK la toate.jpg", ...Array.from({ length: 8 }, (_, i) => `${i + 1}.jpg`)].map((f) =>
      pick(`5,5x8cm, 300g mat, 4 seturi ${n}/${f}`, "5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti.7z"),
    ),
  );
  return cardPackFromPicks(picks).draft;
}
const uploadedAll = (d: CardPackDraft) => new Map(cardPackUploads(d).map((u) => [u.key, `uploads/${u.key}.jpg`]));

/** The line's files as the server sees them. */
const refs = (files: ReturnType<typeof cardPackLine>["files"], urls: Record<string, string> = {}) =>
  files.map((f) => ({ fileUrl: "fileId" in f ? urls[f.fileId]! : f.fileUrl, copies: f.copies, paperType: f.paperType }));

describe("one front, many backs (#12560)", () => {
  const numbered = (n = 4) =>
    cardPackFromPicks([pick("fata .jpg"), ...Array.from({ length: n }, (_, i) => pick(i === 0 ? "Back.jpg" : `Back (${i + 1}).jpg`))]).draft;
  const key = (d: CardPackDraft, name: string) => d.files.find((f) => f.name === name)!.key;

  it("the line: the front once with all the copies, every back once; edit gives the same row", () => {
    const d = numbered(200);
    expect([d.cards.length, cardPackPieces(d), cardPackSides(d), cardPackUploads(d).length, cardPackMostlyUnused(d)]).toEqual([200, 200, "two", 201, 0]);
    expect(d.cards.every((c) => c.copiesGuessed && c.backGuessed)).toBe(true);
    const line = cardPackLine(d, uploadedAll(d));
    expect(line.files).toHaveLength(201);
    expect(line.files[0]).toMatchObject({ fileName: "fata .jpg", copies: 200, paperType: "business_card_front" });
    expect(line.files.slice(1).every((f) => f.copies === 1 && f.paperType === "business_card_back")).toBe(true);
    expect(postcardPackIssue(line.pack, { quantity: 200, cardSides: "two", files: refs(line.files) })).toBeNull();
    const stored = line.files.map((f, i) => ({ id: `id${i}`, fileName: "fileName" in f ? f.fileName : "", fileUrl: "fileUrl" in f ? f.fileUrl : "" }));
    expect(show(cardPackFromStored(line.pack, stored))).toEqual(show(d));
  });

  it("«все файлы — лица» leaves the common front once, and the way back brings every pair with its copies", () => {
    const d = setCardPackCopies(numbered(), { index: 2 }, 7);
    const fronts = cardPackAllFronts(d);
    expect(show(fronts).sort()).toEqual(["|Back (2).jpg>-x1", "|Back (3).jpg>-x7", "|Back (4).jpg>-x1", "|Back.jpg>-x1", "|fata .jpg>-x1"]);
    expect(show(restoreCardPackBacks(fronts))).toEqual(show(d));
  });

  it("a back that leaves takes its card along: no blank copy of the front", () => {
    const d = numbered();
    const left = ["|fata .jpg>Back.jpgx1", "|fata .jpg>Back (3).jpgx1", "|fata .jpg>Back (4).jpgx1"];
    const without = [removeCardPackBack(d, key(d, "Back (2).jpg")), removeCardPackFiles(d, new Set([key(d, "Back (2).jpg")])), removeCardPackCard(d, 1)];
    for (const next of without) {
      expect(show(next)).toEqual(left);
      expect(next.files.map((f) => f.name)).toEqual(["Back.jpg", "Back (3).jpg", "Back (4).jpg", "fata .jpg"]);
    }
    const one = cardPackBackToFront(d, key(d, "Back (2).jpg"));
    expect(show(one).sort()).toEqual([...left, "|Back (2).jpg>-x1"].sort());
    // All backs bad: the front is still a design.
    expect(show(removeCardPackFiles(d, new Set(cardPackBackFiles(d).map((f) => f.key))))).toEqual(["|fata .jpg>-x1"]);
  });
});

describe("files left out", () => {
  it("most of them unused: said with the number; a few are not", () => {
    const d = cardPackFromPicks([pick("1.jpg"), pick("2.jpg"), pick("back 5.jpg"), pick("back 6.jpg"), pick("back 7.jpg")]).draft;
    expect(cardPackMostlyUnused(d)).toBe(3);
    const clean = removeUnusedCardPackFiles(d);
    expect([cardPackMostlyUnused(clean), clean.files.length, clean.cards.length]).toEqual([0, 2, 2]);
    expect(cardPackMostlyUnused(cardPackAllFronts(d))).toBe(0);
    expect(cardPackMostlyUnused(setCardPackBack(numberedAll(), "all", null))).toBe(4);
    expect(cardPackMostlyUnused(model())).toBe(0);
    expect(removeUnusedCardPackFiles(model()).files).toHaveLength(36);
    expect(cardPackMostlyUnused(cardPackFromPicks([pick("1.jpg"), pick("2.jpg"), pick("back 5.jpg"), pick("back 6.jpg")]).draft)).toBe(0);
  });
  const numberedAll = () => cardPackFromPicks([pick("fata.jpg"), pick("back 1.jpg"), pick("back 2.jpg"), pick("back 3.jpg"), pick("back 4.jpg")]).draft;
});

describe("order line", () => {
  it("#11956: every file once, copies of the shared back = its cards, names carry the set", () => {
    const d = model();
    expect([d.cards.length, cardPackPieces(d), cardPackSides(d), cardPackUploads(d).length]).toEqual([32, 128, "two", 36]);
    const line = cardPackLine(d, uploadedAll(d));
    expect(line.files).toHaveLength(36);
    expect(line.files.filter((f) => f.paperType === "business_card_back").map((f) => f.copies)).toEqual([32, 32, 32, 32]);
    expect(line.files.map((f) => ("fileName" in f ? f.fileName : ""))).toContain("001 - 1.jpg");
    expect(postcardPackIssue(line.pack, { quantity: 128, cardSides: "two", files: refs(line.files) })).toBeNull();
  });

  it("edit: stored files go by id, the pack keeps their URLs; one replaced back is uploaded", () => {
    const first = cardPackLine(model(), uploadedAll(model()));
    const stored = first.files.map((f, i) => ({ id: `id${i}`, fileName: "fileName" in f ? f.fileName : "", fileUrl: "fileUrl" in f ? f.fileUrl : "" }));
    const d = cardPackFromStored({ ...first.pack, separateSets: false }, stored);
    expect(d.separateSets).toBe(false);
    expect(d.missingFiles).toBeUndefined();
    expect(show(d)).toEqual(show(model()));
    expect(cardPackUploads(d)).toEqual([]);
    const again = cardPackLine(d, new Map());
    expect(again.pack).toEqual({ ...first.pack, separateSets: false });
    expect(again.files.every((f) => "fileId" in f && !("fileUrl" in f))).toBe(true);
    const urls = Object.fromEntries(stored.map((f) => [f.id, f.fileUrl]));
    expect(postcardPackIssue(again.pack, { quantity: 128, cardSides: "two", files: refs(again.files, urls) })).toBeNull();
  });

  it("repeat: reused files keep their key, gone designs leave the row by name", () => {
    const pack = {
      separateSets: true,
      cards: [
        { front: "u/1", back: "u/b", copies: 4, group: "001" },
        { front: "u/2", back: "u/b", copies: 4, group: "001" },
      ],
    };
    const files = [
      { id: "a", fileName: "001 - 1.jpg", fileUrl: "u/1" },
      { id: "b", fileName: "001 - 2.jpg", fileUrl: "u/2" },
      { id: "c", fileName: "BACK.jpg", fileUrl: "u/b" },
    ];
    const d = cardPackFromStored(pack, files, { a: { fileName: "1.jpg", fileUrl: "library/1" }, b: null, c: { fileName: "BACK.jpg", fileUrl: "u/b" } });
    expect(show(d)).toEqual(["001|1.jpg>BACK.jpgx4"]);
    expect(d.missingFiles).toEqual(["2.jpg"]);
    const line = cardPackLine(d, new Map());
    expect(line.pack.cards).toEqual([{ front: "library/1", back: "u/b", copies: 4, group: "001" }]);
    expect(line.files.map((f) => "fileUrl" in f && f.fileUrl)).toEqual(["library/1", "u/b"]);
  });

  it("an unused back is not sent; a file not uploaded stops the line", () => {
    let d = cardPackFromPicks([pick("1.jpg"), pick("2.jpg"), pick("back.jpg")]).draft;
    d = setCardPackBack(d, "all", null);
    expect(cardPackUploads(d)).toHaveLength(2);
    expect(cardPackLine(d, uploadedAll(d)).files).toHaveLength(2);
    expect(() => cardPackLine(d, new Map())).toThrow("Missing file");
  });
});

describe("corrections", () => {
  const six = () => cardPackFromPicks([1, 2, 3, 4, 5, 6].map((n) => pick(`00${n}.jpg`, "A4, pe ambele parti - 10 buc.7z"))).draft;

  it("splits by order and back again", () => {
    const d = six();
    expect(canSplitCardPack(d)).toBe(true);
    const split = splitCardPackByOrder(d);
    expect(show(split)).toEqual(["|001.jpg>002.jpgx10", "|003.jpg>004.jpgx10", "|005.jpg>006.jpgx10"]);
    expect(split.cards.every((c) => c.backGuessed)).toBe(true);
    expect(canSplitCardPack(split)).toBe(false);
    expect(split.backsFrom).toBe("order");
    expect(show(cardPackAllFronts(split))).toEqual(show(d));
  });

  it("«Вернуть обороты» undoes «все файлы — лица», keeping copies typed and designs removed since", () => {
    const d = model();
    const fronts = cardPackAllFronts(d);
    expect(fronts.cards).toHaveLength(36);
    expect(show(restoreCardPackBacks(fronts))).toEqual(show(d));
    expect(restoreCardPackBacks(fronts).backsFrom).toBe("names");
    const at = fronts.cards.findIndex((c) => c.group === "002" && nameOf(fronts, c.front) === "1.jpg");
    const edited = removeCardPackCard(setCardPackCopies(fronts, { index: at }, 9), 0);
    const back = restoreCardPackBacks(edited);
    expect(show(back)).toContain("002|1.jpg>0 BACK la toate.jpgx9");
    // The back of set 001 was thrown out meanwhile.
    expect(show(back)[0]).toBe("001|1.jpg>-x4");
    expect(back.beforeAllFronts).toBeUndefined();
    expect(restoreCardPackBacks(d)).toBe(d);
    // Choosing backs anew ends the way back.
    const chosen = setCardPackBack(cardPackFrontToBack(fronts, 0), "all", null);
    expect(chosen.beforeAllFronts).toBeUndefined();
  });

  it("removes bad files: their designs, and a back only they had", () => {
    const d = model();
    const key = (g: string, n: string) => d.files.find((f) => f.group === g && f.name === n)!.key;
    const set1 = d.cards.filter((c) => c.group === "001").map((c) => c.front);
    const next = removeCardPackFiles(d, new Set([...set1, key("002", "0 BACK la toate.jpg"), key("003", "2.jpg")]));
    expect(next.cards).toHaveLength(23);
    expect(next.files.some((f) => f.group === "001")).toBe(false);
    expect(next.cards.filter((c) => c.group === "002").every((c) => c.back == null)).toBe(true);
    expect(removeCardPackFiles(d, new Set(d.cards.map((c) => c.front)))).toBe(d);
  });

  it("copies for one, a set or all; checked by hand = no longer a guess", () => {
    const d = cardPackFromPicks([pick("a/1.jpg"), pick("a/2.jpg"), pick("b/1.jpg")]).draft;
    expect(d.cards.every((c) => c.copiesGuessed)).toBe(true);
    const one = setCardPackCopies(d, { index: 0 }, 3);
    expect(one.cards.map((c) => [c.copies, c.copiesGuessed === true])).toEqual([[3, false], [1, true], [1, true]]);
    expect(setCardPackCopies(d, { group: "a" }, 5).cards.map((c) => c.copies)).toEqual([5, 5, 1]);
    expect(setCardPackCopies(d, "all", 2).cards.map((c) => c.copies)).toEqual([2, 2, 2]);
    expect(setCardPackCopies(d, "all", 0)).toBe(d);
  });

  it("«этот файл — оборот» and «это лицо»", () => {
    const d = cardPackFromPicks([pick("a/0.jpg"), pick("a/1.jpg"), pick("a/2.jpg"), pick("b/1.jpg")]).draft;
    const back = cardPackFrontToBack(d, 0);
    expect(show(back)).toEqual(["a|1.jpg>0.jpgx1", "a|2.jpg>0.jpgx1", "b|1.jpg>-x1"]);
    expect(cardPackBackFiles(back).map((f) => f.name)).toEqual(["0.jpg"]);
    // A front cannot be taken for a back.
    expect(setCardPackBack(back, "all", back.cards[0]!.front)).toBe(back);
    const zero = back.files.find((f) => f.name === "0.jpg")!.key;
    expect(show(setCardPackBack(back, { group: "b" }, zero))[2]).toBe("b|1.jpg>0.jpgx1");
    expect(show(cardPackBackToFront(back, zero))).toEqual(show(d));
    expect(show(removeCardPackBack(back, zero))).toEqual(["a|1.jpg>-x1", "a|2.jpg>-x1", "b|1.jpg>-x1"]);
  });

  it("removes a design with its file, never the last one", () => {
    let d = cardPackFromPicks([pick("1.jpg"), pick("2.jpg")]).draft;
    d = removeCardPackCard(d, 0);
    expect([show(d), d.files.length]).toEqual([["|2.jpg>-x1"], 1]);
    expect(removeCardPackCard(d, 0)).toBe(d);
  });

  it("the plan data is stable for one draft", () => {
    const d = model();
    expect(cardPackData(d)).toBe(cardPackData(d));
  });
});
