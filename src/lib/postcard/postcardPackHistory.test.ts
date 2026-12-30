import { describe, expect, it } from "vitest";
import { en } from "@/lib/i18n/en";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { diffOrderEdit, parseOrderEditChanges, type OrderHistorySnapshot, type OrderLineHistorySnapshot } from "@/lib/orderEditDiff";
import { describeOrderChanges } from "@/lib/orderHistoryChanges";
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
/** What the drawer prints for the line, one string per text (the line itself is «Открытки и карточки»). */
const told = (after: OrderLineHistorySnapshot, before = line(cards), t = ru): string[] => {
  // As stored: through JSON and the reader's check of known kinds.
  const changes = parseOrderEditChanges(JSON.parse(JSON.stringify({ changes: diffOrderEdit(order(before), order(after)) })));
  const blocks = describeOrderChanges(changes, t);
  expect(blocks.every((b) => b.kind === "changed" && b.rows.length === 1)).toBe(true);
  return blocks.flatMap((b) => b.rows.flatMap((r) => [...(r.value ? [r.value] : []), ...r.subs.map((x) => x.text)]));
};
const patch = (over: (c: PostcardPackCard, i: number) => Partial<PostcardPackCard>) => cards.map((c, i) => ({ ...c, ...over(c, i) }));

describe("history of a pack", () => {
  it("nothing changed: nothing told", () => {
    expect(told(line(cards))).toEqual([]);
  });

  it("changes that keep the totals: backs, copies moved, sets renamed or regrouped, sheets, order", () => {
    const other = { "001": "u/002-back", "002": "u/001-back" } as Record<string, string>;
    expect(told(line(patch((c) => ({ back: other[c.group]! }))))).toEqual(["изменены обороты у 16 макетов"]);
    expect(told(line(patch((_, i) => (i === 0 ? { back: null } : {}))))).toEqual(["изменены обороты у 1 макета"]);
    expect(told(line(patch((_, i) => (i === 0 ? { copies: 6 } : i === 1 ? { copies: 2 } : {}))))).toEqual([
      "файл 001-1.jpg: было 4 → стало 6 шт",
      "файл 001-2.jpg: было 4 → стало 2 шт",
    ]);
    expect(told(line(patch((c) => (c.group === "001" ? { group: "Ana" } : {}))))).toEqual(["название набора: было «001» → стало «Ana»"]);
    expect(told(line(patch((_, i) => (i === 0 ? { group: "002" } : {}))))).toEqual(["1 макет перенесён в другой набор"]);
    expect(told(line(cards, false))).toEqual(["наборы теперь вместе на листах"]);
    expect(told(line(cards), line(cards, false))).toEqual(["каждый набор теперь на своих листах"]);
    expect(told(line([cards[1]!, cards[0]!, ...cards.slice(2)]))).toEqual(["изменён порядок макетов"]);
  });

  it("the copies of a set are one short line, not one per file", () => {
    expect(told(line(patch((c) => (c.group === "002" ? { copies: 5 } : {}))))).toEqual(["было 64 → стало 72 шт", "набор «002», каждый макет: было 4 → стало 5 шт"]);
    expect(told(line(patch(() => ({ copies: 10 }))))).toEqual(["было 64 → стало 160 шт", "каждый макет: было 4 → стало 10 шт"]);
    expect(told(line(patch((_, i) => ({ copies: 4 + (i % 5) }))))).toContain("изменено количество у 12 макетов");
  });

  it("designs added and removed: a few by name, many counted", () => {
    expect(told(line(cards.slice(0, 15)))).toContain("удалён макет 002-8.jpg");
    expect(told(line(cards), line(cards.slice(0, 8)))).toContain("добавлено 8 макетов");
    expect(told(line(cards), line(null))).toEqual(["теперь это пакет файлов, 16 макетов"]);
    expect(told(line(null))).toEqual(["теперь это не пакет файлов"]);
  });

  it("one front on two cards with different backs is not mixed up", () => {
    const two: PostcardPackCard[] = [{ front: "u/a", back: "u/x", copies: 1, group: "" }, { front: "u/a", back: "u/y", copies: 2, group: "" }];
    expect(told(line([two[1]!, two[0]!]), line(two))).toEqual(["изменён порядок макетов"]);
  });

  it("cards of a common front are named by their backs", () => {
    const three: PostcardPackCard[] = ["001-1", "001-2", "001-3"].map((b) => ({ front: "u/002-1", back: `u/${b}`, copies: 1, group: "" }));
    expect(told(line(three), line(three.slice(0, 2)))).toContain("добавлен макет 001-3.jpg");
  });

  it("other options of the line are told beside it", () => {
    const after = { ...line(patch(() => ({ back: null }))), params: { size: "6×9" } };
    expect(told(after, { ...line(cards), params: { size: "5.5×8" } })).toEqual(["изменены обороты у 16 макетов", "размер: было 5,5×8 см → стало 6×9 см"]);
  });

  it("a file that went from another line into a pack is still told where it left", () => {
    const zip = { key: "u/001-1", name: "001-1.jpg", copies: 1, identity: "u/001-1" };
    const paper: OrderLineHistorySnapshot = { id: "l2", productType: "paper_print", name: "A4", qty: 1, filesKey: "u/001-1", files: [zip], optionsKey: "o" };
    const before = { ...order(line(cards.slice(1))), lines: [line(cards.slice(1)), paper] };
    const changes = diffOrderEdit(before, order(line(cards)));
    expect(changes.find((c) => c.kind === "line_removed")).toMatchObject({ files: ["001-1.jpg"] });
    expect(changes.find((c) => c.kind === "line_pack")).toMatchObject({ pack: { added: { count: 1, names: ["001-1.jpg"] } } });
  });

  it("the other languages say it too; a damaged entry says nothing instead of failing", () => {
    const backs = line(patch(() => ({ back: null })));
    expect(told(backs, line(cards), ro)).toEqual(["verso schimbat la 16 machete"]);
    expect(told(backs, line(cards), en)).toEqual(["backs changed on 16 designs"]);
    for (const pack of [undefined, null, {}, { added: 3, setCopies: "x", renamed: [null] }]) {
      expect(describeOrderChanges([{ kind: "line_pack", name: null, type: "postcard", pack } as never], ru)).toEqual([]);
    }
  });
});
