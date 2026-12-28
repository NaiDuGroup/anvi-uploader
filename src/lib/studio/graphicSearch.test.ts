import { describe, expect, it } from "vitest";
import { findGraphics } from "./graphicSearch";

const first = (q: string): string | undefined => findGraphics(q)[0]?.name.ru;
const ids = (q: string): string[] => findGraphics(q).map((g) => g.id);

describe("findGraphics", () => {
  it("finds what customers ask for, in three languages, with and without accents", () => {
    for (const q of ["сердце", "сердца", "серце", "inimă", "inima", "ёлка", "елка", "brad", "торт", "tort", "8 марта", "8 martie", "день рождения", "ДР", "La mulți ani", "happy birthday", "папа", "mama", "tată", "i love you", "te iubesc", "1 сентября", "бизнес", "afaceri", "вышиванка", "венок", "coroană", "рамка", "ramă", "dog", "câine", "мэрцишор", "martisor", "paști", "новый год", "anul nou", "14 февраля"]) {
      expect(ids(q).length, q).toBeGreaterThan(0);
    }
  });

  it("puts the very word first, then its beginnings", () => {
    expect(first("вино")).toMatch(/вин/i);
    expect(first("вино")).not.toBe("Виноград");
    expect(first("виноград")).toBe("Виноград");
    expect(first("роза")).toBe("Красная роза");
    expect(first("кошка")).toBe("Кошка");
  });

  it("lists nothing twice, and nothing for nothing", () => {
    for (const q of ["мама", "др", "любовь"]) expect(new Set(ids(q)).size, q).toBe(ids(q).length);
    for (const q of ["", "   ", "!!!", "щщщщ", "xyzxyz"]) expect(ids(q), q).toEqual([]);
  });
});
