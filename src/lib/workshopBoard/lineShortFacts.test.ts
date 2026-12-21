import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { lineShortFacts } from "./lineShortFacts";
import type { WorkshopOrderOverviewLine } from "./orderOverviewTypes";
import type { LineFacts, WorkshopBoardLine } from "./types";

const line = (productType: string, facts: LineFacts | null, o: Partial<WorkshopOrderOverviewLine> = {}): WorkshopOrderOverviewLine => ({
  orderLineId: "l1",
  lineIndex: 1,
  totalLines: 1,
  productType,
  lineStatus: "WAITING",
  board: facts ? ({ facts } as WorkshopBoardLine) : null,
  files: [],
  ...o,
});
const facts = (l: WorkshopOrderOverviewLine) => lineShortFacts(l, ru, "ru");

describe("one line of «О заказе»", () => {
  it("mug: name from the stock card, photo, pieces and technique", () => {
    const l = line(
      "mug",
      { kind: "mug", data: { sku: "MC001", displayName: "MC001", imageUrl: "catalog/m.webp", bodyColorHex: null, handleColorHex: null, quantity: 24 } },
      { name: { ru: "Кружка MC001 белая", ro: "Cană", en: "Mug" } },
    );
    expect(facts(l)).toEqual({ title: "Кружка MC001 белая", facts: ["24 шт.", "сублимация"], photoKey: "catalog/m.webp", clientPhoto: null, sku: "MC001" });
  });

  it("business cards: the type is the title, then size, paper and sides", () => {
    const data = {
      paperName: "350 г",
      sheetWidthCm: 32,
      sheetHeightCm: 45,
      cardWidthCm: 9.4,
      cardHeightCm: 5.4,
      cardTrimWidthCm: 9,
      cardTrimHeightCm: 5,
      quantity: 500,
      cardsPerSheet: 24,
      sheetsUsed: 21,
      sides: "two",
    };
    // The stock card behind the line is its paper: never the title.
    const s = facts(line("business_card", { kind: "sheet_product", data }, { name: { ru: "Картон 350", ro: "Carton", en: "Card" } }));
    expect(s.title).toBe(ru.admin.productTypeBusinessCard);
    expect(s.facts).toEqual(["500 шт.", "9×5 см", "350 г", "Двусторонние"]);
    expect(s.photoKey).toBeNull();
  });

  it("a line the board cannot describe: its name, type and quantity", () => {
    const s = facts(line("mug", null, { name: { ru: "Кружка", ro: "Cană", en: "Mug" }, quantity: 3 }));
    expect(s).toMatchObject({ title: "Кружка", facts: [ru.mug.productMug, "3 шт."] });
    expect(facts(line("mug", null)).facts).toEqual([]);
  });

  it("client's own item: its photo, no storage key", () => {
    const photo = { fileUrl: "uploads/x.jpg", fileName: "x.jpg" };
    const s = facts(
      line("uv_print", {
        kind: "uv",
        data: {
          source: "client",
          variantId: null,
          itemName: null,
          sku: null,
          colorHex: null,
          clientItemDescription: "Флешка",
          clientItemNotes: null,
          clientItemPhoto: photo,
          quantity: 5,
          zones: [],
        },
      }),
    );
    expect(s).toMatchObject({ title: "Флешка", facts: ["5 шт.", "UV"], photoKey: null, clientPhoto: photo });
  });
});
