import { describe, expect, it } from "vitest";
import {
  eventForAction,
  isThreadResolved,
  lineProductName,
  reopenOnNewMessage,
  resolvedLineIds,
  shortLineName,
  snapshotName,
  threadLineLabel,
  threadSummaries,
} from "./threads";
import { inboxRu } from "@/lib/i18n/inbox/ru";

const ev = (orderLineId: string, kind: "resolved" | "reopened", min: number) => ({
  orderLineId,
  kind,
  createdAt: new Date(Date.UTC(2026, 11, 16, 12, min)).toISOString(),
});

describe("thread state", () => {
  it("the latest event wins, whatever the order of the list", () => {
    expect(isThreadResolved([])).toBe(false);
    expect(isThreadResolved([ev("a", "resolved", 1)])).toBe(true);
    expect(isThreadResolved([ev("a", "reopened", 5), ev("a", "resolved", 1)])).toBe(false);
    expect(isThreadResolved([ev("a", "resolved", 9), ev("a", "reopened", 5)])).toBe(true);
  });
  it("per line", () => {
    const set = resolvedLineIds([ev("a", "resolved", 1), ev("b", "resolved", 1), ev("b", "reopened", 2)]);
    expect([...set]).toEqual(["a"]);
  });
  it("a new message reopens only a resolved thread", () => {
    expect(reopenOnNewMessage(true)).toEqual({ kind: "reopened", auto: true });
    expect(reopenOnNewMessage(false)).toBeNull();
  });
  it("buttons are no-ops in the state the thread already has", () => {
    expect(eventForAction("resolve", false)).toBe("resolved");
    expect(eventForAction("resolve", true)).toBeNull();
    expect(eventForAction("reopen", true)).toBe("reopened");
    expect(eventForAction("reopen", false)).toBeNull();
  });
});

describe("chips", () => {
  const lines = [
    { id: "l3", position: 3 },
    { id: "l1", position: 1 },
    { id: "l2", position: 2 },
  ];
  it("only lines with messages, in line order, with counts and state", () => {
    expect(threadSummaries(lines, ["l3", null, "l1", "l3", "gone"], new Set(["l3"]))).toEqual([
      { orderLineId: "l1", count: 1, resolved: false },
      { orderLineId: "l3", count: 2, resolved: true },
    ]);
  });
});

describe("labels", () => {
  it("«Строка 2 · Кружка MC001», type when no name, long names cut", () => {
    const name = { ru: "Кружка MC001", ro: "Cană MC001", en: "Mug MC001" };
    expect(threadLineLabel({ position: 2, name }, "ru", "Кружка", inboxRu.lineWord)).toBe("Строка 2 · Кружка MC001");
    expect(threadLineLabel({ position: 2, name }, "ro", "Cană", (n) => `Poziția ${n}`)).toBe("Poziția 2 · Cană MC001");
    expect(threadLineLabel({ position: 1, name: null }, "ru", "Печать на бумаге", inboxRu.lineWord)).toBe(
      "Строка 1 · Печать на бумаге",
    );
    expect(shortLineName("Футболка хлопковая унисекс оверсайз чёрная")).toHaveLength(22);
    expect(shortLineName("Футболка хлопковая унисекс оверсайз чёрная").endsWith("…")).toBe(true);
  });
  it("product name: stock card in 3 languages, else snapshot / custom item / material", () => {
    expect(lineProductName({ stockItem: { nameRu: "Кружка", nameRo: "Cană", nameEn: "" } })).toEqual({
      ru: "Кружка",
      ro: "Cană",
      en: "Кружка",
    });
    expect(lineProductName({ mugProductSnapshot: { name: "MC001 белая" } })?.ru).toBe("MC001 белая");
    expect(lineProductName({ customItemData: { name: "Подушка", quantity: 2 } })?.en).toBe("Подушка");
    // A paper / roll material is never the product name (sheet products show their type).
    expect(lineProductName({ materialName: "Menaj Lux 300 g" } as never)).toBeNull();
    expect(lineProductName({})).toBeNull();
    expect(snapshotName("x")).toBeNull();
    expect(snapshotName({ title: " T " })).toBe("T");
  });
});
