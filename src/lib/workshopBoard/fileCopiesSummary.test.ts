import { describe, expect, it } from "vitest";
import { lineFileCopiesText } from "./fileCopiesSummary";

describe("lineFileCopiesText", () => {
  it("multi-file line with copies → «A ×70 · B ×40 · D ×10»", () => {
    expect(
      lineFileCopiesText([
        { fileName: "A.png", copies: 70 },
        { fileName: "B.png", copies: 40 },
        { fileName: "D.png", copies: 10 },
      ]),
    ).toBe("A.png ×70 · B.png ×40 · D.png ×10");
  });
  it("one file, or every file once («Пакет файлов») → null", () => {
    expect(lineFileCopiesText([{ fileName: "A.png", copies: 100 }])).toBeNull();
    expect(lineFileCopiesText([{ fileName: "A.png", copies: 1 }, { fileName: "B.png", copies: 1 }])).toBeNull();
  });
});
