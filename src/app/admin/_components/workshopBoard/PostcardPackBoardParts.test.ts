import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServerLocaleProvider } from "@/stores/useLanguageStore";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { quotePostcardPack } from "@/lib/postcard/postcard";
import type { PostcardPackCard } from "@/lib/postcard/postcardPack";
import { groupLines, lineHistorySummary, type RawOrder, type RawOrderLine } from "@/lib/workshopBoard/groupLines";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { BoardLineFacts } from "./BoardLineFacts";
import { PaperGangLayoutButton, paperGangChoices, postcardLineCut } from "./PaperGangBoardParts";
import { PostcardPackDownloadButton, numberedPackSheets, packPlanKey, packSetSheets } from "./PostcardPackBoardParts";

const cards: PostcardPackCard[] = ["001", "002"].flatMap((g) =>
  Array.from({ length: 8 }, (_, i) => ({ front: `u/${g}-${i + 1}`, back: i === 7 ? null : `u/${g}-back`, copies: 4, group: g })),
);
const quoted = (separateSets: boolean) => {
  const q = quotePostcardPack({
    paperSnapshot: { id: "p", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
    avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: 5.5, trimHeightCm: 8, customerType: "retail", pack: { separateSets, cards },
    options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
  });
  if (!q.ok) throw new Error(q.code);
  return q.data;
};
const file = (id: string, url: string, name: string, copies: number, back: boolean) => ({
  id, fileName: name, fileUrl: url, copies, color: "color", paperType: back ? BUSINESS_CARD_BACK_PAPER_TYPE : BUSINESS_CARD_FRONT_PAPER_TYPE, pageCount: null, orderLineId: "l1",
});
const files = [
  ...cards.map((c, i) => file(`f${i}`, c.front, `${c.group} - ${(i % 8) + 1}.jpg`, 4, false)),
  ...["001", "002"].map((g) => file(`b${g}`, `u/${g}-back`, `${g} - 0 BACK la toate.jpg`, 28, true)),
];
const rawLine = (over: Partial<RawOrderLine> = {}, separateSets = true) =>
  ({ id: "l1", sortOrder: 0, productType: "postcard", businessCardLineData: quoted(separateSets), files, ...over }) as unknown as RawOrderLine;

function boardLine(line = rawLine()): WorkshopBoardLine {
  const order = {
    id: "o1", orderNumber: 11956, phone: "+373", clientName: null, status: "SENT_TO_WORKSHOP", isPrio: false, unreadCommentCount: 0, commentCount: 0,
    createdAt: "2026-12-21T10:00:00Z", notes: null, files, productType: "postcard", createdByName: null, sentToWorkshopByName: null, orderLines: [line],
  } as unknown as RawOrder;
  return groupLines([order]).flatMap((s) => s.groups.flatMap((g) => g.lines))[0]!;
}

describe("board card of a pack", () => {
  it("says what the pack is and lists the designs by set with their own backs", () => {
    const html = renderToStaticMarkup(
      createElement(ServerLocaleProvider, { locale: "ru" }, createElement(BoardLineFacts, { line: boardLine() })),
    ).replace(/<!-- -->/g, "");
    expect(html).toContain("Пакет: 16 макетов · 2 набора · 64 шт · 8 листов");
    expect(html).toContain("каждый скачанный файл печатать 1 раз (всего 8 листов)");
    expect(html).toContain("Каждый набор на своих листах");
    expect(html).toContain("Листы 1–4 из 8");
    expect(html).toContain("8 макетов · 32 шт · листы 5–8");
    expect(html).toContain("001 - 0 BACK la toate.jpg");
    expect(html).toContain("Показать все: 16 макетов");
    expect(html).toContain("переворот по длинному краю");
    expect(html).not.toContain("в имени");
    expect(html).not.toContain("файла нет");
  });

  it("a calendar: what it is, the numbered piles, what to do by the button", () => {
    const data = quoted(true);
    const line = boardLine(rawLine({ businessCardLineData: { ...data, postcard: { ...data.postcard!, pack: { ...data.postcard!.pack!, assembly: { binding: "spiral", edge: "top" } } } } } as never));
    const show = (el: Parameters<typeof createElement>[0], props: object) =>
      renderToStaticMarkup(createElement(ServerLocaleProvider, { locale: "ru" }, createElement(el as never, props as never))).replace(/<!-- -->/g, "");
    const card = show(BoardLineFacts as never, { line });
    expect(card).toContain("Календарь: 2 вида по 4 шт × 8 листов, пружина сверху");
    expect(card).toContain("Стопка 10");
    expect(card).not.toContain("Каждый набор на своих листах");
    const button = show(PostcardPackDownloadButton as never, { line, held: false, onPrinted: async () => {} });
    expect(button).toContain("Файл печатать 1 раз");
    expect(button).toContain("1 сверху, под ней 2");
    expect(packPlanKey(line.facts.data as never)).not.toBe(packPlanKey(boardLine().facts.data as never));
  });

  it("no Purcell choice and not offered to «Общий макет»; an ordinary postcard is", () => {
    const pack = boardLine();
    expect(postcardLineCut(pack)).toBeNull();
    expect(paperGangChoices([pack])).toEqual([]);
    const button = (lines: WorkshopBoardLine[]) =>
      renderToStaticMarkup(createElement(PaperGangLayoutButton, { group: { lines, label: "300" } as never }));
    expect(button([pack])).toBe("");
    const { pack: _pack, ...postcard } = quoted(true).postcard!;
    void _pack;
    const plain = boardLine(rawLine({ businessCardLineData: { ...quoted(true), postcard }, files: files.slice(0, 1) } as never));
    expect(postcardLineCut(plain)).toBe("guillotine");
    expect(paperGangChoices([plain])).toHaveLength(1);
    expect(button([pack, plain])).toContain("paper-gang-open");
  });

  it("printed sheet numbers per set; none when the sets share sheets", () => {
    const facts = (separateSets: boolean) => {
      const f = boardLine(rawLine({}, separateSets)).facts;
      return f.kind === "sheet_product" ? f.data.postcard!.pack! : null;
    };
    const own = numberedPackSheets(facts(true)!, 10);
    expect(own.map((s) => [s.from, s.to, s.group])).toEqual([[1, 4, "001"], [5, 8, "002"]]);
    expect(packSetSheets(own, "002")).toBe("5–8");
    const mixed = numberedPackSheets(facts(false)!, 10);
    expect(mixed.at(-1)!.to).toBe(7);
    expect(packSetSheets(mixed, "001")).toBeNull();
  });

  it("history: what is in the pack is told by the pack's own sentence, never as «other options»", () => {
    const key = (l: RawOrderLine) => lineHistorySummary(l)!.optionsKey;
    const swapped = files.map((f) => (f.id === "f0" ? { ...f, id: "f0-new" } : f));
    expect(key(rawLine({ files: swapped } as never))).toBe(key(rawLine()));
    expect(key(rawLine({}, false))).toBe(key(rawLine()));
    const smaller = { ...quoted(true), cardTrimWidthCm: 5 };
    expect(key(rawLine({ businessCardLineData: smaller } as never))).not.toBe(key(rawLine()));
  });

  it("a stopped download goes on only while the pack is the same; a replaced file does not matter", () => {
    const planKey = (l: RawOrderLine) => {
      const f = boardLine(l).facts;
      return f.kind === "sheet_product" ? packPlanKey(f.data) : "";
    };
    const swapped = files.map((f) => (f.id === "f0" ? { ...f, id: "f0-new" } : f));
    expect(planKey(rawLine({ files: swapped } as never))).toBe(planKey(rawLine()));
    expect(planKey(rawLine({}, false))).not.toBe(planKey(rawLine()));
  });

  it("short chips for «Точный размер» and the head-up back, only when they are on; both are in the download key", () => {
    const data = quoted(true);
    const withPack = (extra: object) => boardLine(rawLine({ businessCardLineData: { ...data, postcard: { ...data.postcard!, pack: { ...data.postcard!.pack!, ...extra } } } } as never));
    const show = (line: WorkshopBoardLine) =>
      renderToStaticMarkup(createElement(ServerLocaleProvider, { locale: "ru" }, createElement(BoardLineFacts, { line })));
    expect(show(boardLine())).not.toContain("postcard-pack-chips");
    const both = withPack({ exactSize: true, headUpBacks: true });
    expect(show(both)).toContain("Точный размер 1:1");
    expect(show(both)).toContain("Оборот как в книге");
    expect(show(withPack({ exactSize: true }))).not.toContain("Оборот как в книге");
    const key = (l: WorkshopBoardLine) => packPlanKey(l.facts.data as never);
    expect(new Set([boardLine(), both, withPack({ exactSize: true }), withPack({ headUpBacks: true })].map(key)).size).toBe(4);
  });
});
