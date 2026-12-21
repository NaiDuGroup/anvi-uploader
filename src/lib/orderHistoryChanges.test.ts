import { describe, expect, it } from "vitest";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { en } from "@/lib/i18n/en";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { diffOrderEdit, type OrderEditChange } from "./orderEditDiff";
import { describeOrderChanges } from "./orderHistoryChanges";
import { describeHistoryEntry, type HistoryEntry } from "./orderHistoryFormat";

/** The blocks as the drawer prints them, one string per printed line. */
function printed(changes: readonly OrderEditChange[], t: TranslationDictionary): string[] {
  return describeOrderChanges(changes, t).flatMap((b) => [
    b.label,
    ...b.rows.flatMap((r) => [
      `  ${r.title}${r.note ? ` (${r.note})` : ""}${r.value ? `${b.kind === "changed" ? ": " : " — "}${r.value}` : ""}`,
      ...r.subs.map((s) => `    ${s.text}`),
    ]),
  ]).map((l) => l.replace(/\u00a0/g, " "));
}

const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({
  id: "e",
  action: "field_updated",
  field: "order_structure",
  oldValue: "",
  newValue: "updated",
  metadata: null,
  createdAt: "2026-12-21T11:02:00.000Z",
  userName: "Anatolie",
  userRole: "superadmin",
  ...over,
});

const card = { kind: "line_added" as const, name: "A4+ 300gr · 2 стороны", type: "postcard", qty: 4 };

/** #11956, 13:02 — exactly what was stored before positions, file names and notes text. */
const EDIT_11956: OrderEditChange[] = [
  { kind: "line_removed", name: "A4", type: "paper_print", qty: 1 },
  { kind: "line_product", name: "A4+ 150gr · 2 стороны", type: "flyer", fromName: "A4+ 105gr · 2 стороны" },
  card,
  card,
  card,
  card,
  { kind: "price", from: null, to: 3544 },
  { kind: "notes" },
];

describe("entries saved before 2026-12-21", () => {
  it("#11956 13:02 in ru / ro / en", () => {
    expect(printed(EDIT_11956, ru)).toEqual([
      "Добавлено",
      "  Открытки и карточки — 4 позиции по 4 шт",
      "    A4+ 300gr · 2 стороны",
      "Удалено",
      "  Печать на бумаге — 1 шт",
      "    A4",
      "Изменено",
      "  Флаеры: было A4+ 105gr → стало A4+ 150gr",
      "  Цена: была не указана → 3544 лей",
      "  Заметки изменены",
    ]);
    expect(printed(EDIT_11956, ro)).toEqual([
      "Adăugat",
      "  Felicitări și cartonașe — 4 poziții a câte 4 buc",
      "    A4+ 300gr · 2 fețe",
      "Șters",
      "  Tipărire pe hârtie — 1 buc",
      "    A4",
      "Modificat",
      "  Flyere: era A4+ 105gr → acum A4+ 150gr",
      "  Preț: nu era indicat → 3544 lei",
      "  Notițe modificate",
    ]);
    expect(printed(EDIT_11956, en)).toEqual([
      "Added",
      "  Postcards & cards — 4 items, 4 pcs each",
      "    A4+ 300gr · 2 sides",
      "Removed",
      "  Paper Print — 1 pcs",
      "    A4",
      "Changed",
      "  Flyers: was A4+ 105gr → now A4+ 150gr",
      "  Price: was not set → 3544 MDL",
      "  Notes edited",
    ]);
  });

  it("#11956 12:07: added line, price taken off, client changed", () => {
    const changes: OrderEditChange[] = [
      { kind: "line_added", name: "A4", type: "paper_print", qty: 1 },
      { kind: "price", from: 3160, to: null },
      { kind: "client", from: "Olena P.", to: "Asociație obștească" },
    ];
    expect(printed(changes, ru)).toEqual([
      "Добавлено",
      "  Печать на бумаге — 1 шт",
      "    A4",
      "Изменено",
      "  Цена: была 3160 лей → убрана",
      "  Клиент: был Olena P. → стал Asociație obștească",
    ]);
    expect(printed(changes, ro)).toContain("  Preț: era 3160 lei → scos");
  });

  it("the drawer gets the blocks, and no joined grey line", () => {
    const d = describeHistoryEntry(entry({ metadata: { changes: EDIT_11956 } }), ru);
    expect(d).toMatchObject({ kind: "edit", text: "изменил(а) заказ", details: [] });
    expect(d.changes!.map((b) => b.kind)).toEqual(["added", "removed", "changed"]);
    expect(describeHistoryEntry(entry({}), ru).changes).toBeUndefined();
  });

  it("changes of one line share a title; a name that is two lines keeps them apart", () => {
    const mug = { name: "Белая кружка", type: "mug" };
    const qty = { kind: "line_qty" as const, ...mug, from: 10, to: 12 };
    const files = { kind: "line_files" as const, ...mug, added: ["b.png"] };
    expect(printed([qty, files], ru)).toEqual([
      "Изменено",
      "  Кружка (Белая кружка)",
      "    было 10 → стало 12 шт",
      "    добавлен файл b.png",
    ]);
    // Two quantity changes under one name = two lines: whose file it is cannot be told.
    expect(printed([qty, { ...qty, from: 1, to: 2 }, files], ru)).toEqual([
      "Изменено",
      "  Кружка (Белая кружка): было 10 → стало 12 шт",
      "  Кружка (Белая кружка): было 1 → стало 2 шт",
      "  Кружка (Белая кружка): добавлен файл b.png",
    ]);
  });

  it("files and options without details", () => {
    const lf = { name: "Banner", type: "large_format_print" };
    expect(printed([{ kind: "line_files", ...lf }, { kind: "line_options", ...lf }], ro)).toEqual([
      "Modificat",
      "  Print mare format (Banner)",
      "    fișiere modificate",
      "    s-au schimbat parametrii de imprimare",
    ]);
  });

  it("a file both «removed» and «added» on one line was re-tagged, not replaced", () => {
    const files = { kind: "line_files" as const, name: "Блокнот A5", type: "notebook", added: ["fatta.jpg", "verso.jpg"], removed: ["fatta.jpg"] };
    expect(printed([files], ru)[1]).toMatch(/: добавлен файл verso\.jpg$/);
    // Only the re-tag pair: nothing left to tell.
    expect(describeOrderChanges([{ ...files, added: ["fatta.jpg"] }], ru)).toEqual([]);
    // A real replace (different names) still reads as removed + added.
    const replaced = printed([{ ...files, added: ["new.jpg"] }], ru);
    expect(replaced.slice(2)).toEqual(["    добавлен файл new.jpg", "    удалён файл fatta.jpg"]);
  });

  it("re-tagged / moved files and copies (#11717)", () => {
    const nb = { name: "Блокнот A5", type: "notebook" };
    const changes: OrderEditChange[] = [
      { kind: "line_sides", ...nb, to: 2 },
      {
        kind: "line_files",
        ...nb,
        sides: [{ name: "a.jpg", to: "back" }],
        moved: [{ name: "verso.jpg", side: "back", from: { name: "A4", type: "paper_print" } }],
        copies: [{ name: "c.jpg", from: 60, to: 70 }],
      },
    ];
    expect(printed(changes, ru).slice(2)).toEqual([
      "    теперь печать с двух сторон",
      "    файл a.jpg — теперь «Оборот»",
      "    файл verso.jpg перенесён из «Печать на бумаге, A4» как «Оборот»",
      "    файл c.jpg: было 60 → стало 70 шт",
    ]);
    expect(printed(changes, en).join("\n")).toContain("file a.jpg — now «Back»");
    expect(printed(changes, ro).join("\n")).toContain("fișierul verso.jpg mutat din «Tipărire pe hârtie, A4» ca «Verso»");
  });

  it("Russian board names never reach ro / en; Latin parts stay", () => {
    const changes: OrderEditChange[] = [
      { kind: "line_qty", name: "Классическая белая кружка", type: "mug", from: 10, to: 12 },
      { kind: "line_product", name: "Чёрная кружка", type: "mug", fromName: "Белая кружка" },
      { kind: "line_added", name: "DTF · Футболка", type: "dtf_apparel", qty: 3 },
      { kind: "line_added", name: "UV-DTF · наклейки", type: "uv_print", qty: 5 },
    ];
    for (const t of [ro, en]) expect(printed(changes, t).join("\n")).not.toMatch(/[\u0400-\u04FF]/);
    expect(printed(changes, ro)).toContain(`  ${ro.mug.productMug}: era 10 → acum 12 buc`);
    expect(printed(changes, ro)).toContain("  Cană: produsul a fost înlocuit");
    expect(printed(changes, ru)).toContain("  UV-DTF наклейки — 5 шт");
    expect(printed(changes, ru).join("\n")).toContain("DTF-печать — 3 шт\n    Футболка");
  });

  it("paper lines of mixed formats never show the raw word", () => {
    expect(printed([{ kind: "line_added", name: "mixed · color", type: "paper_print", qty: 2 }], ru).slice(1)).toEqual([
      "  Печать на бумаге — 2 шт",
      "    цветная",
    ]);
  });

  it("plurals of positions", () => {
    const n = (count: number, t: TranslationDictionary) => t.orderHistory.change.lineCount(count, null);
    expect([1, 2, 5, 11, 21, 22].map((c) => n(c, ru))).toEqual([
      "1 позиция", "2 позиции", "5 позиций", "11 позиций", "21 позиция", "22 позиции",
    ]);
    expect([1, 2, 19, 20, 101, 119, 120].map((c) => n(c, ro))).toEqual([
      "1 poziție", "2 poziții", "19 poziții", "20 de poziții", "101 poziții", "119 poziții", "120 de poziții",
    ]);
    expect([1, 2].map((c) => n(c, en))).toEqual(["1 item", "2 items"]);
  });

  it("client and phone without a value", () => {
    const changes: OrderEditChange[] = [
      { kind: "client", from: null, to: "SRL Alfa" },
      { kind: "phone", from: "1", to: null },
    ];
    expect(printed(changes, ru)).toEqual(["Изменено", "  Клиент: был не указан → SRL Alfa", "  Телефон: был 1 → убран"]);
    expect(printed(changes, ro)).toEqual(["Modificat", "  Client: nu era indicat → SRL Alfa", "  Telefon: era 1 → scos"]);
  });

  it("dealer edits read the same; old ones only have the price and a notes flag", () => {
    const d = describeHistoryEntry(entry({ action: "dealer_edited", field: "price", metadata: { changes: EDIT_11956 } }), ru);
    expect(d.changes).toHaveLength(3);
    const old = describeHistoryEntry(
      entry({ action: "dealer_edited", field: "price", oldValue: "100", newValue: "120", metadata: { notesChanged: true } }),
      ru,
    );
    expect(old.changes).toMatchObject([
      { kind: "changed", rows: [{ title: "Цена", value: "была 100 лей → стала 120 лей" }, { title: "Заметки изменены" }] },
    ]);
  });

  it("malformed rows do not break the drawer", () => {
    const bad = [
      { kind: "line_added" },
      { kind: "line_added", type: 5, name: {}, qty: "x", files: "a", pos: "?" },
      { kind: "line_qty", type: "mug" },
      { kind: "line_files", type: "mug", added: [null, 3], copies: [null], sides: "x", moved: [{}] },
      { kind: "line_options", type: "mug", params: [{ key: "costPrice", from: "1", to: "2" }, null] },
      { kind: "line_product", type: "gone_type" },
      { kind: "price", from: "x" },
      { kind: "notes", added: 5 },
    ];
    const d = describeHistoryEntry(entry({ metadata: { changes: bad } }), ru);
    const text = JSON.stringify(d.changes);
    expect(text).not.toMatch(/undefined|NaN|costPrice|gone_type|\[object/);
  });
});

describe("new entries: positions, files, options, notes", () => {
  const snapLine = (id: string, productType: string, name: string, qty: number, files: string[], over = {}) => ({
    id, productType, name, qty, filesKey: files.join("|"), optionsKey: "{}",
    files: files.map((f) => ({ key: f, name: f, copies: qty, identity: f })), ...over,
  });
  const base = { phone: "1", clientId: null, clientName: "Olena" };
  const before = {
    ...base,
    price: null,
    notes: "Срочно\nЗвонить после 15",
    lines: [
      snapLine("pack", "paper_print", "A4", 1, ["4 seturi de fiecare mapa.7z"]),
      snapLine("fl", "flyer", "A4+ 105gr · 2 стороны", 500, ["flyer.pdf"], { params: { size: "10.5×14.8" }, otherOptionsKey: "x" }),
    ],
  };
  const cards = [1, 2, 3, 4].map((n) => snapLine(`c${n}`, "postcard", "A4+ 300gr · 2 стороны", 4, [`Set 00${n} FRONT.jpg`, `Set 00${n} BACK.jpg`]));
  const after = {
    ...base,
    price: 3544,
    notes: "Срочно\nРезать по меткам",
    lines: [...cards, snapLine("fl", "flyer", "A4+ 150gr · 2 стороны", 500, ["flyer.pdf"], { params: { size: "14.8×21", finishing: "ламинация мат" }, otherOptionsKey: "x" })],
  };

  it("ru: which position got which file, what was in the notes", () => {
    expect(printed(diffOrderEdit(before, after), ru)).toEqual([
      "Добавлено",
      "  Открытки и карточки — 4 позиции по 4 шт",
      "    A4+ 300gr · 2 стороны",
      "    Позиция 1: Set 001 FRONT.jpg, Set 001 BACK.jpg",
      "    Позиция 2: Set 002 FRONT.jpg, Set 002 BACK.jpg",
      "    Позиция 3: Set 003 FRONT.jpg, Set 003 BACK.jpg",
      "    Позиция 4: Set 004 FRONT.jpg, Set 004 BACK.jpg",
      "Удалено",
      "  Печать на бумаге — 1 шт",
      "    A4",
      "    Файлы: 4 seturi de fiecare mapa.7z",
      "Изменено",
      "  Флаеры (позиция 5)",
      "    было A4+ 105gr → стало A4+ 150gr",
      "    размер: было 10,5×14,8 см → стало 14,8×21 см",
      "    отделка: добавлено «ламинация мат»",
      "  Цена: была не указана → 3544 лей",
      "  Заметки",
      "    добавлено: «Резать по меткам»",
      "    убрано: «Звонить после 15»",
    ]);
  });

  it("ro / en: same facts, board texts that exist only in Russian are not shown", () => {
    const changes = diffOrderEdit(before, after);
    const roText = printed(changes, ro);
    expect(roText).toContain("    Poziția 1: Set 001 FRONT.jpg, Set 001 BACK.jpg");
    expect(roText).toContain("  Flyere (poziția 5)");
    expect(roText).toContain("    dimensiune: era 10,5×14,8 cm → acum 14,8×21 cm");
    expect(roText).toContain("    finisare: modificat");
    // Notes are the staff's own words: shown as written.
    expect(roText).toContain("    adăugat: «Резать по меткам»");
    const enText = printed(changes, en);
    expect(enText).toContain("  Flyers (item 5)");
    expect(enText).toContain("    size: was 10.5×14.8 cm → now 14.8×21 cm");
    expect(enText).toContain("    finishing: changed");
  });

  it("long lists are cut with «и ещё N»", () => {
    const files = Array.from({ length: 25 }, (_, i) => `f${i}.pdf`);
    const [change] = diffOrderEdit({ ...before, lines: [] }, { ...before, lines: [snapLine("x", "paper_print", "A4", 25, files)] });
    expect(change).toMatchObject({ kind: "line_added", filesMore: 5 });
    expect((change as { files: string[] }).files).toHaveLength(20);
    // One line in the order: its position says nothing.
    expect(change).not.toHaveProperty("pos");
    expect(printed([change!], ru).at(-1)).toBe("    Файлы: f0.pdf, f1.pdf, f2.pdf, f3.pdf, f4.pdf, f5.pdf, и ещё 19");
  });

  it("«изменил(а) заметки» shows the text too, old entries included", () => {
    const d = describeHistoryEntry(entry({ field: "notes", oldValue: "a\nb", newValue: "a\nc" }), ru);
    expect(d).toMatchObject({ text: "изменил(а) заметки", details: ["Добавлено: «c»", "Убрано: «b»"] });
  });
});
