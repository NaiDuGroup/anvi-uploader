import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { diffOrderEdit, parseOrderEditChanges, type OrderHistorySnapshot, type OrderLineHistorySnapshot } from "@/lib/orderEditDiff";
import { summarizeOrderChanges } from "@/lib/orderHistoryFormat";
import type { PostcardPackCard } from "./postcardPack";
import { postcardPackSnapshot } from "./postcardPackHistory";

const cards: PostcardPackCard[] = ["001", "002"].flatMap((g) =>
  Array.from({ length: 8 }, (_, i) => ({ front: `u/${g}-${i + 1}`, back: `u/${g}-back`, copies: 4, group: g })),
);
const line = (list: PostcardPackCard[] | null, separateSets = true): OrderLineHistorySnapshot => {
  const files = (list ?? []).flatMap((c) => [c.front, ...(c.back ? [c.back] : [])]).map((u) => ({ fileUrl: u, fileName: `${u.slice(2)}.jpg` }));
  return {
    id: "l1", productType: "postcard", name: "300 г · 2 стороны", qty: (list ?? cards).reduce((s, c) => s + c.copies, 0), filesKey: files.map((f) => f.fileUrl).join("|"),
    files: files.map((f) => ({ key: f.fileUrl, name: f.fileName, copies: 1, identity: f.fileUrl })), optionsKey: "same",
    ...(list ? { pack: postcardPackSnapshot({ separateSets, cards: list }, files) } : {}),
  };
};
const order = (l: OrderLineHistorySnapshot): OrderHistorySnapshot => ({ lines: [l], price: 1, phone: "1", clientId: null, clientName: null, notes: null });
const told = (after: OrderLineHistorySnapshot, before = line(cards), t = ru): string => {
  // As stored: through JSON and the reader's check of known kinds.
  const changes = parseOrderEditChanges(JSON.parse(JSON.stringify({ changes: diffOrderEdit(order(before), order(after)) })));
  return summarizeOrderChanges(changes, t);
};
const patch = (over: (c: PostcardPackCard, i: number) => Partial<PostcardPackCard>) => cards.map((c, i) => ({ ...c, ...over(c, i) }));

describe("history of a pack", () => {
  it("nothing changed: nothing told", () => {
    expect(told(line(cards))).toBe("");
  });

  it("changes that keep the totals: backs, copies moved, sets renamed or regrouped, sheets, order", () => {
    const other = { "001": "u/002-back", "002": "u/001-back" } as Record<string, string>;
    expect(told(line(patch((c) => ({ back: other[c.group]! }))))).toBe("Пакет карточек: изменены обороты (16 макетов)");
    expect(told(line(patch((_, i) => (i === 0 ? { copies: 6 } : i === 1 ? { copies: 2 } : {}))))).toBe("Пакет карточек: 001-1.jpg 4 → 6 шт, 001-2.jpg 4 → 2 шт");
    expect(told(line(patch((c) => (c.group === "001" ? { group: "Ana" } : {}))))).toBe("Пакет карточек: набор «001» теперь «Ana»");
    expect(told(line(patch((_, i) => (i === 0 ? { group: "002" } : {}))))).toBe("Пакет карточек: перенесено в другой набор: 1 макет");
    expect(told(line(cards, false))).toBe("Пакет карточек: наборы вместе на листах");
    expect(told(line(cards), line(cards, false))).toBe("Пакет карточек: каждый набор на своих листах");
    expect(told(line([cards[1]!, cards[0]!, ...cards.slice(2)]))).toBe("Пакет карточек: изменён порядок макетов");
  });

  it("the copies of a set are one short sentence, not one per file", () => {
    expect(told(line(patch((c) => (c.group === "002" ? { copies: 5 } : {}))))).toBe("300 г · 2 стороны: 64 → 72 шт · Пакет карточек: набор «002» — по 5 шт каждого макета вместо 4");
    expect(told(line(patch(() => ({ copies: 10 }))))).toBe("300 г · 2 стороны: 64 → 160 шт · Пакет карточек: по 10 шт каждого макета вместо 4");
    expect(told(line(patch((_, i) => ({ copies: 4 + (i % 5) }))))).toContain("изменено количество (12 макетов)");
  });

  it("designs added and removed: a few by name, many counted", () => {
    expect(told(line(cards.slice(0, 15)))).toContain("убрано: 002-8.jpg");
    expect(told(line(cards), line(cards.slice(0, 8)))).toContain("добавлено: 8 макетов");
    expect(told(line(cards), line(null))).toBe("Пакет карточек: позиция стала пакетом (16 макетов)");
    expect(told(line(null))).toBe("Пакет карточек: позиция больше не пакет");
  });

  it("one front on two cards with different backs is not mixed up", () => {
    const two: PostcardPackCard[] = [{ front: "u/a", back: "u/x", copies: 1, group: "" }, { front: "u/a", back: "u/y", copies: 2, group: "" }];
    expect(told(line([two[1]!, two[0]!]), line(two))).toBe("Пакет карточек: изменён порядок макетов");
  });

  it("the other languages say it too", () => {
    const backs = line(patch(() => ({ back: null })));
    expect(told(backs, line(cards), ro)).toBe("Pachet de carduri: versouri schimbate (16 machete)");
    expect(told(backs, line(cards), en)).toBe("Card batch: backs changed (16 designs)");
  });
});
