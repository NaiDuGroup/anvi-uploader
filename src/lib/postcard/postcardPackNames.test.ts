import { describe, expect, it } from "vitest";
import { packStoredFileNames, readPostcardPackNames, shortSetNames, type PostcardPackNames } from "./postcardPackNames";

const seq = (n: number, ext = "jpg", pad = 3) => Array.from({ length: n }, (_, i) => `${String(i + 1).padStart(pad, "0")}.${ext}`);
const read = (archive: string | null, paths: string[]) => readPostcardPackNames(paths.map((path) => ({ path, archive })));
/** «set|front>back x copies» per card. */
const show = (r: PostcardPackNames, paths: string[]) =>
  r.cards.map((c) => `${c.group ? `${c.group}|` : ""}${paths[c.front]!.split("/").pop()}>${c.back == null ? "-" : paths[c.back]!.split("/").pop()} x${c.copies}`);

describe("real archives", () => {
  it("#11956: four sets, a shared back in each, 4 copies of every card", () => {
    const paths = ["001", "002", "003", "004"].flatMap((n) =>
      ["0 BACK la toate.jpg", ...Array.from({ length: 8 }, (_, i) => `${i + 1}.jpg`)].map((f) => `5,5x8cm, 300g mat, 4 seturi ${n}/${f}`),
    );
    const r = read("5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti.7z", paths);
    expect(r.size).toEqual({ presetId: "custom", widthCm: 5.5, heightCm: 8 });
    expect(r.gsm).toBe(300);
    expect(r.cards).toHaveLength(32);
    expect([...new Set(r.cards.map((c) => c.group))]).toEqual(["001", "002", "003", "004"]);
    expect(r.cards.every((c) => c.copies === 4 && !c.copiesGuessed)).toBe(true);
    expect(r.cards.every((c) => paths[c.back!]!.includes("BACK") && paths[c.back!]!.split("/")[0] === paths[c.front]!.split("/")[0])).toBe(true);
    expect(r.backs).toHaveLength(4);
    expect(r).toMatchObject({ backMode: "named", twoSidedNamed: true, canSplitByOrder: false, sizesDiffer: false, totalPieces: null });
  });

  it("#11462: one back for all, «fiecare cate 4 buc»", () => {
    const paths = ["000000000000000 BACK LA TOATE.jpg", ...seq(14)];
    const r = read("A5 in final, 300g mat, cu begovka pe mijloc, fiecare cate 4 buc.7z", paths);
    expect(r.size?.presetId).toBe("pc_a5");
    expect(r.gsm).toBe(300);
    expect(r.cards).toHaveLength(14);
    expect(r.cards.every((c) => c.back === 0 && c.copies === 4 && !c.copiesGuessed && c.group === "")).toBe(true);
    expect(r.totalPieces).toBeNull();
  });

  it("#11357: two sides named, no back found — nothing guessed, splitting offered", () => {
    const r = read("A4, 250g mat, pe ambele parti - 10 buc.7z", seq(6));
    expect(r.size?.presetId).toBe("pc_a4");
    expect(r.gsm).toBe(250);
    expect(r).toMatchObject({ backMode: "none", twoSidedNamed: true, canSplitByOrder: true });
    expect(r.cards.map((c) => [c.back, c.copies, c.copiesGuessed])).toEqual(Array(6).fill([null, 10, true]));
  });

  it("#11443: A3, one side, no quantity", () => {
    const r = read("A3, 150g mat, fiecare doar pe o parte.7z", seq(21));
    expect(r.size?.presetId).toBe("pc_a3");
    expect(r.gsm).toBe(150);
    expect(r).toMatchObject({ backMode: "none", twoSidedNamed: false, canSplitByOrder: false });
    expect(r.cards.every((c) => c.copies === 1 && c.copiesGuessed)).toBe(true);
  });

  it("#11216 / #11293: «cate 1 foaie A4» is a sheet of each, not a size nor a quantity", () => {
    const a = read("6x8cm, 300g mat, fiecare cate 1 foaie A4.7z", seq(5));
    expect(a.size).toEqual({ presetId: "custom", widthCm: 6, heightCm: 8 });
    expect(a.sheetsOfEach).toBe(1);
    expect(a.cards.every((c) => c.copies === 1 && c.copiesGuessed)).toBe(true);
    const b = read("9.3 x 12.4 см, 300g mat, fiecare cate 1 foaie A4.7z", ["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    expect(b.size).toEqual({ presetId: "custom", widthCm: 9.3, heightCm: 12.4 });
    expect(b.sheetsOfEach).toBe(1);
    expect(b.cards.every((c) => c.copies === 1 && c.copiesGuessed)).toBe(true);
  });

  it("#11671: the size in every file name, one of each", () => {
    const r = read("10x15cm, 200g mat, decupare pe contur in interior, 1 buc fiecare.7z", [
      "Bere_filtrata_10x15cm.png",
      "Cvas_10x15cm.png",
      "Din_strabuni_APA_10x15cm.png",
      "Haiduceasca_IPA_10x15cm.png",
      "Light_Ale_10x15cm.png",
      "Mojito_10x15cm.png",
      "Traditionala_Lager_10x15cm.png",
    ]);
    expect(r.size?.presetId).toBe("pc_10x15");
    expect(r.gsm).toBe(200);
    expect(r.cards.every((c) => c.copies === 1 && !c.copiesGuessed && c.back == null)).toBe(true);
  });

  it("#11863 / #11550 / #11588: plain A4 and A3 stacks", () => {
    expect(read("A4, 300g mat, noi taiem.7z", seq(5))).toMatchObject({ gsm: 300, size: { presetId: "pc_a4" }, backMode: "none" });
    const seals = read(
      "peceati_A3_hirtie_200_gr_pe_o_parte.rar",
      ["10", "11", "12", "13", "01", "02", "03", "04", "05", "06", "07", "08", "09"].map((n) => `peceati_A3_hirtie_200_gr_pe_o_parte_${n}.jpg`),
    );
    expect(seals).toMatchObject({ gsm: 200, size: { presetId: "pc_a3" }, backMode: "none", twoSidedNamed: false });
    expect(seals.cards.map((c) => c.front)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 1, 2, 3]);
    expect(seals.cards.every((c) => c.copies === 1)).toBe(true);
    const cal = read("A3, 200g mat.rar", ["coperta.png", ...Array.from({ length: 13 }, (_, i) => `calendar  (${i + 1}).png`)]);
    expect(cal).toMatchObject({ gsm: 200, size: { presetId: "pc_a3" }, backMode: "none" });
    expect(cal.cards).toHaveLength(14);
  });

  it("#10273: «36 buc in final» is the whole pack, never per design", () => {
    const r = read("6x9cm, 350g mat, Back e la toate, 36 buc in final.7z", ["back.jpg", ...seq(9)]);
    expect(r.totalPieces).toBe(36);
    expect(r.gsm).toBe(350);
    expect(r.cards.map((c) => [c.back, c.copies, c.copiesGuessed])).toEqual(Array(9).fill([0, 4, true]));
    // 36 does not divide: 1 each, to be checked.
    expect(read("6x9cm, 36 buc in final.7z", seq(5)).cards[0]).toMatchObject({ copies: 1, copiesGuessed: true });
  });

  it("#11454: one wrapper folder is not a set; different sizes are not guessed", () => {
    const r = read("11454.rar", [
      "Новая папка/ciorapei_4x2,5cm (1).png",
      "Новая папка/printesa_bunicii_body (4 x 4 cm).png",
      "Новая папка/printesa_bunicii_ciorapi (4 x 2,5 cm) (1).png",
      "Новая папка/ciorapi (2) копия.png",
    ]);
    expect(r.groups.every((g) => g === "")).toBe(true);
    expect(r).toMatchObject({ size: null, sizesDiffer: true });
  });
});

describe("one front, many backs (#12560: numbered cards)", () => {
  const numbered = (n: number) => ["fata .jpg", ...Array.from({ length: n }, (_, i) => (i === 0 ? "Back.jpg" : `Back (${i + 1}).jpg`))];

  it("every back is a design with the common front, in the order of the numbers", () => {
    // As a file system lists them.
    const paths = numbered(200).sort();
    const r = read("certificate_pe_ambele_parti_15x7,5_cm_hirtie_300_gr .rar", paths);
    expect(r).toMatchObject({ gsm: 300, size: { widthCm: 15, heightCm: 7.5 }, twoSidedNamed: true, backMode: "named", canSplitByOrder: false });
    expect(r.cards).toHaveLength(200);
    expect(r.cards.every((c) => paths[c.front] === "fata .jpg" && c.copies === 1 && c.copiesGuessed)).toBe(true);
    expect(r.cards.map((c) => paths[c.back!])).toEqual(numbered(200).slice(1));
    expect(r.backs).toHaveLength(200);
  });

  it("set by set, also with sides as folders and a front without a side word", () => {
    const sets = ["a/1.jpg", "a/back 1.jpg", "a/back 2.jpg", "b/fata.jpg", "b/verso.jpg", "b/verso (2).jpg"];
    expect(show(read(null, sets), sets)).toEqual([
      "a|1.jpg>back 1.jpg x1",
      "a|1.jpg>back 2.jpg x1",
      "b|fata.jpg>verso.jpg x1",
      "b|fata.jpg>verso (2).jpg x1",
    ]);
    const sides = ["fata/x.jpg", "verso/1.jpg", "verso/2.jpg", "verso/10.jpg"];
    expect(show(read(null, sides), sides)).toEqual(["x.jpg>1.jpg x1", "x.jpg>2.jpg x1", "x.jpg>10.jpg x1"]);
  });

  it("copies: said on the back or of each; a total is shared out, never multiplied", () => {
    const copies = (archive: string | null, paths: string[]) => read(archive, paths).cards.map((c) => `${c.copies}${c.copiesGuessed ? "?" : ""}`);
    expect(copies("9x5cm, fiecare cate 2 buc.zip", numbered(3))).toEqual(["2?", "2?", "2?"]);
    expect(copies("9x5cm, 3 buc.zip", numbered(3))).toEqual(["1?", "1?", "1?"]);
    expect(copies("9x5cm, 30 buc in final.zip", numbered(3))).toEqual(["10?", "10?", "10?"]);
    expect(copies("9x5cm.zip", ["fata 200 buc.jpg", "back 1.jpg", "back 2 - 5 buc.jpg"])).toEqual(["1?", "5?"]);
  });

  it("«la toate» among the backs, one back or two fronts stay as they were", () => {
    const all = ["1.jpg", "back la toate.jpg", "back 2.jpg"];
    expect(show(read(null, all), all)).toEqual(["1.jpg>back la toate.jpg x1"]);
    expect(show(read(null, ["fata.jpg", "back.jpg"]), ["fata.jpg", "back.jpg"])).toEqual(["fata.jpg>back.jpg x1"]);
    const two = ["1.jpg", "2.jpg", "back 5.jpg", "back 6.jpg"];
    expect(read(null, two).cards.map((c) => c.back)).toEqual([null, null]);
  });
});

describe("order", () => {
  it("«x.jpg» stands before «x (2).jpg», numbers by value", () => {
    const paths = ["calendar (10).png", "calendar (2).png", "calendar.png", "calendar (1).png"];
    expect(read(null, paths).cards.map((c) => paths[c.front])).toEqual(["calendar.png", "calendar (1).png", "calendar (2).png", "calendar (10).png"]);
  });
});

describe("sizes", () => {
  it("reads Cyrillic х, mm and named formats; the folder size wins over the archive", () => {
    expect(read("100х150 мм.zip", ["a.jpg"]).size).toEqual({ presetId: "pc_10x15", widthCm: 10, heightCm: 15 });
    expect(read("8x5,5cm.zip", ["a.jpg"]).size).toEqual({ presetId: "custom", widthCm: 8, heightCm: 5.5 });
    expect(read("invitatii DL 300g.zip", ["a.jpg"]).size?.presetId).toBe("pc_dl");
    expect(read("А6 300г.zip", ["a.jpg"]).size?.presetId).toBe("pc_a6");
    expect(read("A4.zip", ["10x15cm/a.jpg", "10x15cm/b.jpg"]).size?.presetId).toBe("pc_10x15");
  });
  it("«a3.jpg», «a4.jpg» as plain numbering do not make a size", () => {
    expect(read("9x9cm.zip", ["a1.jpg", "a2.jpg", "a3.jpg", "a4.jpg", "b1.jpg", "b2.jpg"]).size).toMatchObject({ widthCm: 9 });
  });
});

describe("copies", () => {
  it("the file, then its folder, then the archive", () => {
    const paths = ["2 buc fiecare/a.jpg", "2 buc fiecare/b - 5 шт.jpg", "rest/c.jpg"];
    const r = read("9x9cm, cate 3 buc.zip", paths);
    expect(show(r, paths)).toEqual(["2 buc fiecare|a.jpg>- x2", "2 buc fiecare|b - 5 шт.jpg>- x5", "rest|c.jpg>- x3"]);
    expect(r.cards.every((c) => !c.copiesGuessed)).toBe(true);
  });
  it("sets in every wording", () => {
    for (const name of ["4 seturi", "4 set", "4 комплекта", "4 набора", "câte 4", "по 4 шт", "fiecare cate 4 buc", "каждого по 4"])
      expect([name, read(`9x9cm, 300g, ${name}.zip`, ["a.jpg"]).cards[0]!.copies]).toEqual([name, 4]);
  });
  it("«4 seturi» on an archive of four folders may be the folders: to be checked", () => {
    const paths = ["a/1.jpg", "b/1.jpg", "c/1.jpg", "d/1.jpg"];
    expect(read("4 seturi.zip", paths).cards[0]!.copiesGuessed).toBe(true);
    expect(read("3 seturi.zip", paths).cards[0]!.copiesGuessed).toBe(false);
  });
  it("«1 набор, 2 набор» side by side number the sets: the copies come from the archive", () => {
    const copies = (archive: string, paths: string[]) => read(archive, paths).cards.map((c) => `${c.copies}${c.copiesGuessed ? "?" : ""}`);
    for (const w of ["набор", "set", "комплект", "seturi"]) {
      const paths = [1, 2, 3].map((n) => `${n} ${w}/a.jpg`);
      expect([w, copies("9x9cm, 5 buc fiecare.zip", paths)]).toEqual([w, ["5", "5", "5"]]);
      expect([w, copies("9x9cm.zip", paths)]).toEqual([w, ["1?", "1?", "1?"]]);
    }
    expect(copies("5 buc fiecare.zip", ["1 set.jpg", "2 set.jpg"])).toEqual(["5", "5"]);
    expect(copies("5 buc fiecare.zip", ["x/1 set.jpg", "x/2 set.jpg", "x/7 set.jpg"])).toEqual(["5", "5", "5"]);
    // The number says how many when «of each» is written.
    expect(copies("9x9.zip", ["2 seturi de fiecare/a.jpg", "5 seturi de fiecare/a.jpg"])).toEqual(["2", "5"]);
    expect(copies("9x9.zip", ["rosu, 2 buc/a.jpg", "alb, 5 buc/a.jpg"])).toEqual(["5", "2"]);
  });
  it("«x1, x2, x3» counts up from one: kept, but to be checked", () => {
    expect(read("9x9.zip", ["x1.jpg", "x2.jpg", "x3.jpg"]).cards.map((c) => [c.copies, c.copiesGuessed])).toEqual([[1, true], [2, true], [3, true]]);
    expect(read("9x9.zip", ["rosu x2.jpg", "alb x5.jpg"]).cards.every((c) => !c.copiesGuessed)).toBe(true);
    expect(read("9x9.zip", ["2 buc.jpg", "5 buc.jpg"]).cards.every((c) => !c.copiesGuessed)).toBe(true);
  });
  it("«4 seturi» of a folder or file without «fiecare» stays to be checked", () => {
    expect(read("9x9cm.zip", ["4 seturi/a.jpg"]).cards[0]).toMatchObject({ copies: 4, copiesGuessed: true });
    expect(read("9x9cm.zip", ["4 seturi.jpg"]).cards[0]).toMatchObject({ copies: 4, copiesGuessed: true });
    expect(read("9x9cm.zip", ["4 seturi de fiecare/a.jpg"]).cards[0]).toMatchObject({ copies: 4, copiesGuessed: false });
    // The archive says the same plainly (#11956).
    expect(read("4 seturi de fiecare mapa.zip", ["4 seturi 001/a.jpg", "4 seturi 002/a.jpg"]).cards[0]).toMatchObject({ copies: 4, copiesGuessed: false });
  });
  it("a size or a weight is never a quantity", () => {
    expect(read("9.3 x 12.4 см, 300 g.zip", ["12 x 9.jpg"]).cards[0]).toMatchObject({ copies: 1, copiesGuessed: true });
  });
});

describe("backs", () => {
  const cards = (archive: string | null, paths: string[]) => show(read(archive, paths), paths);
  it("reads the back words of every language", () => {
    for (const b of ["back.jpg", "Verso.jpg", "spate.jpg", "оборот.jpg", "Rückseite.png", "0 back e la toate.jpg", "обратная сторона.jpg", "BACK_la_toate.jpg"])
      expect(cards(null, ["1.jpg", "2.jpg", b])).toEqual([`1.jpg>${b} x1`, `2.jpg>${b} x1`]);
  });
  it("«background», «Back to school» and «fata-verso» are not backs", () => {
    expect(read(null, ["background.jpg", "Back to school.jpg", "fata-verso.jpg"]).backs).toEqual([]);
    expect(read(null, ["back 1.jpg", "back 2.jpg"]).backs).toEqual([]);
  });
  it("a back at the root covers every folder without its own", () => {
    expect(cards(null, ["back.jpg", "a/1.jpg", "b/1.jpg", "b/verso.jpg"])).toEqual(["a|1.jpg>back.jpg x1", "b|1.jpg>verso.jpg x1"]);
  });
  it("pairs named front / back, also without «front»", () => {
    expect(cards(null, ["X front.jpg", "X back.jpg", "Y front.jpg", "Y back.jpg"])).toEqual(["X front.jpg>X back.jpg x1", "Y front.jpg>Y back.jpg x1"]);
    expect(cards(null, ["1.jpg", "1 verso.jpg", "2.jpg", "2 verso.jpg"])).toEqual(["1.jpg>1 verso.jpg x1", "2.jpg>2 verso.jpg x1"]);
  });
  it("two backs that match nothing are backs without cards", () => {
    const paths = ["a.jpg", "b.jpg", "back 1.jpg", "back 2.jpg"];
    const r = read(null, paths);
    expect(r.backs).toEqual([2, 3]);
    expect(show(r, paths)).toEqual(["a.jpg>- x1", "b.jpg>- x1"]);
  });
  it("folders «fata» and «verso» are sides, not sets", () => {
    const paths = ["fata/1.jpg", "fata/2.jpg", "verso/1.jpg", "verso/2.jpg"];
    const r = read(null, paths);
    expect(r.cards.map((c) => [paths[c.front], paths[c.back!], c.group])).toEqual([
      ["fata/1.jpg", "verso/1.jpg", ""],
      ["fata/2.jpg", "verso/2.jpg", ""],
    ]);
  });
  it("suffix pairs only when every file pairs up", () => {
    expect(cards(null, ["1a.jpg", "1b.jpg", "2a.jpg", "2b.jpg"])).toEqual(["1a.jpg>1b.jpg x1", "2a.jpg>2b.jpg x1"]);
    expect(cards(null, ["1_f.jpg", "1_v.jpg"])).toEqual(["1_f.jpg>1_v.jpg x1"]);
    expect(cards(null, ["01-1.jpg", "01-2.jpg", "02-1.jpg", "02-2.jpg"])).toEqual(["01-1.jpg>01-2.jpg x1", "02-1.jpg>02-2.jpg x1"]);
    expect(read(null, ["1a.jpg", "1b.jpg", "2a.jpg"]).backMode).toBe("none");
    expect(read(null, ["1a.jpg", "1b.jpg", "1c.jpg", "1d.jpg"]).backMode).toBe("none");
  });
  it("«flori-1», «flori-2» are two designs unless two sides are named", () => {
    expect(read(null, ["flori-1.jpg", "flori-2.jpg"]).backMode).toBe("none");
    expect(read("fata-verso.zip", ["flori-1.jpg", "flori-2.jpg"]).backMode).toBe("pairs");
    expect(read("9x9 pe o parte.zip", ["01-1.jpg", "01-2.jpg"]).backMode).toBe("none");
    expect(read(null, seq(12, "jpg", 1)).backMode).toBe("none");
  });
  it("a bare 1 / 2 needs two different numbers before it; a size is not one", () => {
    const mode = (archive: string | null, paths: string[]) => read(archive, paths).backMode;
    expect(mode(null, ["IMG_20241201 1.jpg", "IMG_20241201 2.jpg"])).toBe("none");
    expect(mode(null, ["01-1.jpg", "01-2.jpg"])).toBe("none");
    expect(mode(null, ["10x15-1.jpg", "10x15-2.jpg"])).toBe("none");
    expect(mode(null, ["rosu 10x15-1.jpg", "rosu 10x15-2.jpg", "alb 10x15cm-1.jpg", "alb 10x15cm-2.jpg"])).toBe("none");
    expect(mode(null, ["a/01-1.jpg", "a/01-2.jpg", "b/01-1.jpg", "b/01-2.jpg"])).toBe("none");
    expect(mode("fata-verso.zip", ["rosu 10x15-1.jpg", "rosu 10x15-2.jpg"])).toBe("pairs");
    expect(mode(null, ["01 10x15-1.jpg", "01 10x15-2.jpg", "02 10x15-1.jpg", "02 10x15-2.jpg"])).toBe("pairs");
  });
  it("plain numbers are never read as pairs", () => {
    for (const n of [2, 4, 12, 22]) expect([n, read("pe ambele parti.zip", seq(n, "jpg", 1)).backMode]).toEqual([n, "none"]);
  });
  it("no splitting offered for an odd set", () => {
    expect(read("двусторонние.zip", ["a/1.jpg", "a/2.jpg", "b/1.jpg", "b/2.jpg", "b/3.jpg"]).canSplitByOrder).toBe(false);
    expect(read("двусторонние.zip", ["a/1.jpg", "a/2.jpg", "b/1.jpg", "b/2.jpg"]).canSplitByOrder).toBe(true);
  });
});

describe("sets", () => {
  it("strips what the folders share by whole words", () => {
    expect([...shortSetNames(["set rosu 10", "set rosu 11"]).values()].filter(Boolean)).toEqual(["10", "11"]);
    expect([...shortSetNames(["a", "a b"]).values()].filter(Boolean)).toEqual(["a", "a b"]);
    expect([...shortSetNames(["pack"]).values()]).toEqual(["pack"]);
  });
  it("several archives are sets", () => {
    const r = readPostcardPackNames([
      { path: "1.jpg", archive: "Flori.zip" },
      { path: "1.jpg", archive: "Animale.zip" },
    ]);
    expect(r.cards.map((c) => c.group)).toEqual(["Animale", "Flori"]);
  });
  it("stored names carry the set only when base names repeat", () => {
    expect(packStoredFileNames([{ name: "1.jpg", group: "001" }, { name: "1.JPG", group: "a / b" }, { name: "x.jpg", group: "001" }])).toEqual([
      "001 - 1.jpg",
      "a - b - 1.JPG",
      "x.jpg",
    ]);
  });
});
