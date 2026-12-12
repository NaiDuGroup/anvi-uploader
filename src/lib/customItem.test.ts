import { describe, expect, it } from "vitest";
import { customItemNameFromFile } from "./customItem";

describe("customItemNameFromFile («Это не бумага?» → «Другое изделие»)", () => {
  it("the file name without its extension", () => {
    expect(customItemNameFromFile("термос_черный.jpg")).toBe("термос черный");
    expect(customItemNameFromFile("Пазл A4.PDF")).toBe("Пазл A4");
    expect(customItemNameFromFile("https://drive.example.com/files/podushka.png")).toBe("podushka");
    expect(customItemNameFromFile(null)).toBe("");
  });
});
