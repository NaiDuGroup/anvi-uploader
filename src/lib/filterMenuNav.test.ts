import { describe, expect, it } from "vitest";
import {
  createdByForUser,
  idLabelOrFallback,
  isMenuNavKey,
  lookedUpAuthorLabel,
  nextActiveIndex,
  staffWithoutSelf,
  tidyMenuRows,
} from "./filterMenuNav";

const ME = "03c5febd-e391-4fa7-a4d1-779e8e7359aa";

describe("nextActiveIndex", () => {
  it("moves down / up and wraps", () => {
    expect(nextActiveIndex(3, 0, "ArrowDown")).toBe(1);
    expect(nextActiveIndex(3, 2, "ArrowDown")).toBe(0);
    expect(nextActiveIndex(3, 1, "ArrowUp")).toBe(0);
    expect(nextActiveIndex(3, 0, "ArrowUp")).toBe(2);
  });

  it("starts from nothing highlighted", () => {
    expect(nextActiveIndex(3, -1, "ArrowDown")).toBe(0);
    expect(nextActiveIndex(3, -1, "ArrowUp")).toBe(2);
  });

  it("Home / End", () => {
    expect(nextActiveIndex(5, 2, "Home")).toBe(0);
    expect(nextActiveIndex(5, 2, "End")).toBe(4);
  });

  it("an out-of-range index (list shrank after typing) recovers", () => {
    expect(nextActiveIndex(2, 7, "ArrowDown")).toBe(0);
    expect(nextActiveIndex(2, 7, "ArrowUp")).toBe(1);
  });

  it("empty list → nothing highlighted", () => {
    expect(nextActiveIndex(0, 0, "ArrowDown")).toBe(-1);
  });

  it("isMenuNavKey", () => {
    expect(isMenuNavKey("ArrowDown")).toBe(true);
    expect(isMenuNavKey("Enter")).toBe(false);
  });
});

describe("staffWithoutSelf / createdByForUser", () => {
  const authors = [
    { id: ME, name: "Elvira" },
    { id: "556ba21e-bcb5-4e33-b37e-3717055ebc7e", name: "Vera" },
  ];

  it("drops the signed-in user from «Сотрудники»", () => {
    expect(staffWithoutSelf(authors, ME.toUpperCase()).map((a) => a.name)).toEqual(["Vera"]);
  });

  it("my own id is «Мои»; other values unchanged", () => {
    expect(createdByForUser(ME, ME)).toBe("mine");
    expect(createdByForUser(ME.toUpperCase(), ME)).toBe("mine");
    expect(createdByForUser("556ba21e-bcb5-4e33-b37e-3717055ebc7e", ME)).toBe("556ba21e-bcb5-4e33-b37e-3717055ebc7e");
    expect(createdByForUser("dealers", ME)).toBe("dealers");
    expect(createdByForUser("", ME)).toBe("");
  });
});

describe("idLabelOrFallback", () => {
  it("name wins; «not found» after a finished or failed lookup; null while loading", () => {
    expect(idLabelOrFallback("Vera", "loading", "nf")).toBe("Vera");
    expect(idLabelOrFallback(null, "loading", "nf")).toBeNull();
    expect(idLabelOrFallback(undefined, "done", "nf")).toBe("nf");
    expect(idLabelOrFallback("", "failed", "nf")).toBe("nf");
  });
});

describe("tidyMenuRows", () => {
  type R = { type: "option" | "header" | "separator" | "note"; key: string };
  const o = (key: string): R => ({ type: "option", key });
  const h = (key: string): R => ({ type: "header", key });
  const sep = (key: string): R => ({ type: "separator", key });
  const keys = (rows: R[]) => tidyMenuRows(rows).map((r) => r.key);

  it("full menu stays as is", () => {
    expect(keys([o("all"), o("mine"), h("staff"), o("a"), sep("s"), o("dealers")])).toEqual([
      "all", "mine", "staff", "a", "s", "dealers",
    ]);
  });

  it("search hid the top and the staff: no leading separator, no empty header («Viz»)", () => {
    expect(keys([h("staff"), sep("s"), o("guests")])).toEqual(["guests"]);
  });

  it("search hid the bottom: no trailing separator", () => {
    expect(keys([o("mine"), h("staff"), o("vera"), sep("s")])).toEqual(["mine", "staff", "vera"]);
  });

  it("header with only a loading note stays; two separators never touch", () => {
    expect(keys([o("all"), h("staff"), { type: "note", key: "…" }, sep("s1"), sep("s2"), o("x")])).toEqual([
      "all", "staff", "…", "s1", "x",
    ]);
  });
});

describe("lookedUpAuthorLabel", () => {
  const labels = { dealer: (n: string) => `Дилер: ${n}`, cabinet: (n: string) => `${n} (кабинет)` };
  it("staff by name, cabinet users marked", () => {
    expect(lookedUpAuthorLabel({ name: "Vera", kind: "staff", isDealer: false }, labels)).toBe("Vera");
    expect(lookedUpAuthorLabel({ name: "Kreatiff", kind: "customer", isDealer: true }, labels)).toBe("Дилер: Kreatiff");
    expect(lookedUpAuthorLabel({ name: "Ion", kind: "customer", isDealer: false }, labels)).toBe("Ion (кабинет)");
  });
});
