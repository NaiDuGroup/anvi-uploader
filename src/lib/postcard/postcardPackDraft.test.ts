import { describe, expect, it } from "vitest";
import { postcardPackIssue } from "./postcardPackFiles";
import {
  canSplitCardPack,
  cardArtworkFits,
  cardPackAllFronts,
  cardPackBackFiles,
  cardPackBackToFront,
  cardPackData,
  cardPackFrontToBack,
  cardPackFromPicks,
  cardPackFromStored,
  cardPackLine,
  cardPackPieces,
  cardPackSides,
  cardPackUploads,
  removeCardPackBack,
  removeCardPackCard,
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
    expect(show(cardPackAllFronts(split))).toEqual(show(d));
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

describe("cardArtworkFits", () => {
  it("takes the finished size and the size with bleed, either way round", () => {
    const trim = { widthCm: 5.5, heightCm: 8 };
    expect(cardArtworkFits({ width: 650, height: 945 }, trim, 0.2)).toBe(true);
    expect(cardArtworkFits({ width: 8.4, height: 5.9 }, trim, 0.2)).toBe(true);
    expect(cardArtworkFits({ width: 1000, height: 1000 }, trim, 0.2)).toBe(false);
  });
});
