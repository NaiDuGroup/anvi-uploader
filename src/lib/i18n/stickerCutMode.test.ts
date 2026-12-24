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

describe("«По контуру» without a transparent background", () => {
  it("Russian: one file, a pack where none has it, a part of a pack", () => {
    const f = ru.admin.stickerSheet.contourNoAlpha;
    expect(f(1, 1, ["label.jpg"], "12")).toBe(
      "Нет прозрачного фона — нож пойдёт не по рисунку, а прямоугольником со скруглёнными углами (радиус ≈ 12 мм). Прямоугольный макет — выберите «Прямоугольник». Фигурный — нужен PNG с прозрачным фоном.",
    );
    expect(f(3, 3, ["a.jpg", "b.jpg", "c.jpg"], "12–14")).toMatch(/^Ни в одном файле нет прозрачного фона — нож пойдёт .*\(радиус ≈ 12–14 мм\)/);
    const part = f(3, 5, ["a.jpg", "b.jpg", "c.jpg"], "12");
    expect(part).toMatch(/^3 файла из 5 без прозрачного фона: «a\.jpg», «b\.jpg», «c\.jpg»\. Их нож вырежет не по рисунку/);
    expect(part).toContain("в отдельную позицию с формой «Прямоугольник»");
    expect(f(1, 5, ["a.jpg"], "12")).toMatch(/^1 файл из 5 без прозрачного фона: «a\.jpg»\. Его нож/);
    expect(f(5, 9, ["a", "b", "c", "d", "e"], "12")).toMatch(/^5 файлов из 9 без прозрачного фона: «a», «b», «c» и ещё 2\./);
  });

  it("Romanian («de» from 20) and English", () => {
    expect(ro.admin.stickerSheet.contourNoAlpha(2, 24, ["a", "b"], "12")).toMatch(/^2 din 24 de fișiere fără fundal transparent: «a», «b»\. Acestea/);
    expect(ro.admin.stickerSheet.contourNoAlpha(1, 1, ["a"], "12")).toMatch(/^Fără fundal transparent — /);
    expect(en.admin.stickerSheet.contourNoAlpha(1, 3, ["a"], "12")).toMatch(/^1 of 3 files has no transparent background: «a»\. It will be cut/);
  });
});
