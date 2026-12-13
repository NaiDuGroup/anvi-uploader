import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { isThermosUvLine } from "@/lib/uv/thermosLine";
import { thermosLidText, type FileMetaJson } from "./fileMetaFormat";

const meta = (m: Partial<FileMetaJson>): FileMetaJson => ({ sizeBytes: 1, pixelWidth: null, pixelHeight: null, dpi: null, widthMm: null, heightMm: null, pageCount: null, metaStatus: "ok", ...m });

describe("which end of a thermos print goes at the lid", () => {
  const t = ru.fileMeta;
  it("a lying file — its left edge, an upright one — its top; by pixels or by the PDF page", () => {
    expect(thermosLidText(meta({ pixelWidth: 2008, pixelHeight: 295 }), t)).toBe("Крышка слева");
    expect(thermosLidText(meta({ pixelWidth: 295, pixelHeight: 2008 }), t)).toBe("Верх файла — к крышке");
    expect(thermosLidText(meta({ widthMm: 170, heightMm: 25 }), t)).toBe("Крышка слева");
    expect(thermosLidText(meta({ widthMm: 25, heightMm: 170 }), t)).toBe("Верх файла — к крышке");
    // A staff print of another size (10 × 3.5).
    expect(thermosLidText(meta({ widthMm: 100, heightMm: 35 }), t)).toBe("Крышка слева");
  });
  it("not measured or square: both rules; a deleted file: nothing", () => {
    for (const m of [null, undefined, meta({ metaStatus: "unsupported" }), meta({ pixelWidth: 900, pixelHeight: 900 })]) {
      const s = thermosLidText(m, t)!;
      expect(s).toContain("крышка слева");
      expect(s).toContain("верх к крышке");
    }
    expect(thermosLidText(meta({ metaStatus: "missing", pixelWidth: 2008, pixelHeight: 295 }), t)).toBeNull();
  });
  it("three different texts in every language", () => {
    for (const x of [ru, ro, en]) expect(new Set([x.fileMeta.lidLeft, x.fileMeta.lidTop, x.fileMeta.lidBoth]).size).toBe(3);
  });
  it("a thermos line is told by its stock category, whatever the file is called", () => {
    expect(isThermosUvLine({ item: { categoryCode: "thermoses" } })).toBe(true);
    for (const x of [null, undefined, {}, { item: null }, { item: { categoryCode: "bottles" } }, "thermoses"]) expect(isThermosUvLine(x)).toBe(false);
  });
});
