import { describe, expect, it } from "vitest";
import { sortBoardFiles } from "./sortBoardFiles";

const file = (id: string, fileName: string, paperType: string | null = null) => ({ id, fileName, paperType, orderLineId: "l1" });
const names = (files: { fileName: string }[]) => files.map((f) => f.fileName);

describe("sortBoardFiles", () => {
  it("sorts by name with numbers as numbers", () => {
    const files = ["10.png", "2.png", "баннер 11.jpg", "баннер 3.jpg", "1.png"].map((n, i) => file(String(i), n));
    expect(names(sortBoardFiles(files, []))).toEqual(["1.png", "2.png", "10.png", "баннер 3.jpg", "баннер 11.jpg"]);
  });

  it("gives one order whatever the database returned, also for equal names", () => {
    const files = [file("b", "logo.png"), file("c", "fata.png"), file("a", "logo.png")];
    expect(sortBoardFiles(files, []).map((f) => f.id)).toEqual(["c", "a", "b"]);
    expect(sortBoardFiles([...files].reverse(), []).map((f) => f.id)).toEqual(["c", "a", "b"]);
    expect(files[0]!.id).toBe("b");
  });

  it("follows the zones of a DTF or UV line before the name", () => {
    const zones = { zones: [{ id: "front" }, { id: "back" }] };
    const dtf = [file("1", "1-спина.png", "dtf:back"), file("2", "9-перед.png", "dtf:front")];
    expect(names(sortBoardFiles(dtf, [{ id: "l1", dtfLineData: zones, uvLineData: null }]))).toEqual(["9-перед.png", "1-спина.png"]);
    const uv = [file("1", "a.png", "uv:back"), file("2", "b.png", "uv:front"), file("3", "0.png", "uv:gone")];
    expect(names(sortBoardFiles(uv, [{ id: "l1", dtfLineData: null, uvLineData: zones }]))).toEqual(["b.png", "a.png", "0.png"]);
  });

  it("puts a card's front before its back", () => {
    const files = [file("1", "a-back.png", "business_card_back"), file("2", "b-front.png", "business_card_front")];
    expect(names(sortBoardFiles(files, []))).toEqual(["b-front.png", "a-back.png"]);
  });
});
