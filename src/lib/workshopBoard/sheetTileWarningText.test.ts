import { describe, expect, it } from "vitest";
import { pillowsEn } from "@/lib/i18n/pillows/en";
import { pillowsRo } from "@/lib/i18n/pillows/ro";
import { pillowsRu } from "@/lib/i18n/pillows/ru";
import type { MugBatchTileFromSection } from "./mugBatchFromSection";
import { mugSheetWarnings } from "./runMugSectionBatch";
import type { SheetTileWarning } from "./runSheetSectionBatch";
import { letterboxFields, sheetTileWarningText } from "./sheetTileWarningText";

const STD = { widthCm: 21, heightCm: 9.6 };

const tile = (order: number, fileName: string): MugBatchTileFromSection => ({
  orderId: `o${order}`,
  orderNumber: order,
  orderLineId: `l${order}`,
  file: { id: `f-${fileName}`, fileName, fileUrl: "k", copies: 1, color: "color", paperType: null, pageCount: null },
  printSize: STD,
});

describe("mugSheetWarnings: what the operator is shown about one sheet", () => {
  it("names every turned and every letterboxed file by order and file", () => {
    const sheet = [tile(101, "standing.png"), tile(102, "wide.jpg")];
    const out = mugSheetWarnings(sheet, {
      turned: [{ index: 0, direction: "ccw", auto: true, sourceWidthPx: 1134, sourceHeightPx: 2480 }],
      warnings: [{ index: 1, sourceWidthPx: 2480, sourceHeightPx: 1508, aspectRatio: 2480 / 1508 }],
    });
    expect(out).toEqual([
      { orderNumber: 101, orderLineId: "l101", fileId: "f-standing.png", fileName: "standing.png", printSize: STD, kind: "turned", direction: "ccw" },
      { orderNumber: 102, orderLineId: "l102", fileId: "f-wide.jpg", fileName: "wide.jpg", printSize: STD, kind: "letterbox", aspectRatio: 2480 / 1508 },
    ]);
  });
});

describe("sheetTileWarningText", () => {
  const turned: SheetTileWarning = { orderNumber: 1, orderLineId: "l", fileId: "f", fileName: "a.png", kind: "turned", direction: "ccw", printSize: STD };

  it("a turned file: which way, and what happens if its top was on the other side", () => {
    expect(sheetTileWarningText(turned, pillowsRu.run, "ru")).toBe(
      "файл стоит поперёк области печати 21 × 9,6 см — повернём его на 90° против часовой стрелки. Если верх картинки был слева, она выйдет вверх ногами — проверьте лист",
    );
    expect(sheetTileWarningText({ ...turned, direction: "cw" }, pillowsRu.run, "ru")).toContain("по часовой стрелке. Если верх картинки был справа");
    expect(sheetTileWarningText(turned, pillowsEn.run, "en")).toContain("21 × 9.6 cm — it will be turned 90° counter-clockwise");
    expect(sheetTileWarningText(turned, pillowsRo.run, "ro")).toContain("21 × 9,6 cm");
  });

  it("a letterboxed file: how far off, and where the white fields go", () => {
    // 2480 × 1508 against 21 × 9.6: 33 % too tall → fields at the seam ends.
    expect(letterboxFields(2480 / 1508, STD)).toEqual({ pct: 33, fields: "ends" });
    // A panorama: too wide → fields above and below.
    expect(letterboxFields(3, STD)).toEqual({ pct: 37, fields: "edges" });
    const w: SheetTileWarning = { ...turned, kind: "letterbox", direction: undefined, aspectRatio: 2480 / 1508 };
    expect(sheetTileWarningText(w, pillowsRu.run, "ru")).toBe(
      "пропорции отличаются от области печати 21 × 9,6 см на 33 % — макет уменьшится целиком, по краям у шва останутся белые поля",
    );
  });
});
