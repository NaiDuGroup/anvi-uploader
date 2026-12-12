import { describe, expect, it } from "vitest";
import { customItemNameFromFile, prefillCustomItem } from "./customItem";

describe("customItemNameFromFile («Это не бумага?» → «Другое изделие»)", () => {
  it("the file name without its extension", () => {
    expect(customItemNameFromFile("термос_черный.jpg")).toBe("термос черный");
    expect(customItemNameFromFile("Пазл A4.PDF")).toBe("Пазл A4");
    expect(customItemNameFromFile("https://drive.example.com/files/podushka.png")).toBe("podushka");
    expect(customItemNameFromFile(null)).toBe("");
  });
});

describe("prefillCustomItem (hint button, «Тип для выбранных»)", () => {
  it("fills an empty name from the file, keeps the comment", () => {
    expect(prefillCustomItem(null, "термос_черный.jpg")).toEqual({ name: "термос черный", comment: "" });
    expect(prefillCustomItem({ name: "  ", comment: "матовый" }, "термос.jpg")).toEqual({ name: "термос", comment: "матовый" });
  });

  it("never replaces a typed name", () => {
    expect(prefillCustomItem({ name: "Подушка 40×40", comment: "" }, "IMG_0012.jpg").name).toBe("Подушка 40×40");
  });

  it("a row without a file stays empty", () => {
    expect(prefillCustomItem(undefined, null)).toEqual({ name: "", comment: "" });
  });
});
