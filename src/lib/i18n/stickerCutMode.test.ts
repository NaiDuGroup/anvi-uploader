import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ro } from "./ro";
import { ru } from "./ru";

describe("«Как резать» · «Авто» line", () => {
  it("Russian: what was found, with the right plurals", () => {
    const f = ru.admin.stickerSheet.cutModeAutoParts;
    expect(f(12, "each")).toBe("Авто: на листе 12 отдельных наклеек → каждую отдельно");
    expect(f(6, "each")).toBe("Авто: на листе 6 отдельных наклеек → каждую отдельно");
    expect(f(21, "each")).toBe("Авто: на листе 21 отдельная наклейка → каждую отдельно");
    expect(f(24, "each")).toBe("Авто: на листе 24 отдельные наклейки → каждую отдельно");
    // As before for the other two.
    expect(f(4, "outline")).toBe("Авто: в рисунке 4 отдельные части → одним контуром");
    expect(f(1, "shape")).toBe("Авто: в рисунке одна часть → по форме");
    expect(ru.admin.stickerSheet.eachCount(12)).toBe("В макете 12 наклеек — нож обходит каждую");
    expect(ru.admin.stickerSheet.eachCount(22)).toBe("В макете 22 наклейки — нож обходит каждую");
  });

  it("Romanian («de» from 20) and English", () => {
    expect(ro.admin.stickerSheet.cutModeAutoParts(12, "each")).toBe("Auto: 12 stickere separate pe coală → fiecare separat");
    expect(ro.admin.stickerSheet.cutModeAutoParts(24, "each")).toBe("Auto: 24 de stickere separate pe coală → fiecare separat");
    expect(ro.admin.stickerSheet.cutModeAutoParts(4, "outline")).toBe("Auto: 4 părți separate → un singur contur");
    expect(en.admin.stickerSheet.cutModeAutoParts(12, "each")).toBe("Auto: 12 separate stickers on the sheet → each one separately");
    expect(en.admin.stickerSheet.cutModeAutoParts(4, "outline")).toBe("Auto: 4 separate parts → one outline");
  });
});
