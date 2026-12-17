import { describe, expect, it } from "vitest";
import { orderMetaParts } from "./orderMeta";
import { inboxRu } from "@/lib/i18n/inbox/ru";
import { inboxRo } from "@/lib/i18n/inbox/ro";
import { inboxEn } from "@/lib/i18n/inbox/en";

const status = (s: string) => ({ SENT_TO_WORKSHOP: "Отправлен в цех", NEW: "Новый" })[s] ?? s;

describe("order meta line", () => {
  it("«3 позиции · Отправлен в цех · Срочно»", () => {
    const t = { positions: inboxRu.positions, status, urgent: inboxRu.urgent };
    expect(orderMetaParts({ lineCount: 3, status: "SENT_TO_WORKSHOP", urgent: true }, t).join(" · ")).toBe(
      "3 позиции · Отправлен в цех · Срочно",
    );
    expect(orderMetaParts({ lineCount: 1, status: "NEW", urgent: false }, t)).toEqual(["1 позиция", "Новый"]);
    // Legacy order without lines: no count.
    expect(orderMetaParts({ lineCount: 0, status: "NEW", urgent: false }, t)).toEqual(["Новый"]);
  });
  it("Russian plural forms", () => {
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111].map(inboxRu.positions)).toEqual([
      "1 позиция",
      "2 позиции",
      "4 позиции",
      "5 позиций",
      "11 позиций",
      "12 позиций",
      "14 позиций",
      "21 позиция",
      "22 позиции",
      "25 позиций",
      "101 позиция",
      "111 позиций",
    ]);
  });
  it("Romanian «de» from 20 and English singular / plural", () => {
    expect([1, 2, 19, 20, 21, 100, 101, 119, 120].map(inboxRo.positions)).toEqual([
      "1 poziție",
      "2 poziții",
      "19 poziții",
      "20 de poziții",
      "21 de poziții",
      "100 de poziții",
      "101 poziții",
      "119 poziții",
      "120 de poziții",
    ]);
    expect([1, 2, 7].map(inboxEn.positions)).toEqual(["1 line", "2 lines", "7 lines"]);
  });
});
