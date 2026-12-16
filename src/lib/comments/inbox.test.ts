import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { groupMentionRows, orderClientName } from "./inbox";

const order = (id: string, n: number, sc: { companyName: string | null; personName: string | null } | null = null) => ({
  id,
  orderNumber: n,
  clientName: null as string | null,
  studioClient: sc ? { isDealer: true, ...sc } : null,
});
const row = (o: ReturnType<typeof order>, min: number, seen: boolean, text = `t${min}`) => ({
  seenAt: seen ? new Date(0) : null,
  comment: {
    text,
    createdAt: new Date(Date.UTC(2026, 11, 16, 12, min)),
    _count: { attachments: 0 },
    user: { name: "u", displayName: "Иван", role: "workshop" },
    order: o,
  },
});

describe("«Меня упомянули» grouping", () => {
  it("one row per order, newest snippet, count, unread if any unseen; order by time only", () => {
    const a = order("a", 17958, { companyName: "E2E Dealer", personName: null });
    const b = order("b", 14951);
    const items = groupMentionRows([
      row(a, 30, true, "третье"),
      row(b, 20, false),
      row(a, 10, false, "первое"),
      row(a, 5, true),
    ]);
    expect(items.map((i) => [i.orderNumber, i.mentionCount, i.unread, i.snippet])).toEqual([
      [17958, 3, true, "третье"],
      [14951, 1, true, "t20"],
    ]);
    expect(items[0].clientName).toBe("E2E Dealer");
    expect(items[0].key).toBe("mention:a");
  });
  it("seen / unseen never changes the order", () => {
    const a = order("a", 1);
    const b = order("b", 2);
    const before = groupMentionRows([row(a, 30, false), row(b, 20, false)]).map((i) => i.orderNumber);
    const after = groupMentionRows([row(a, 30, true), row(b, 20, false)]).map((i) => i.orderNumber);
    expect(after).toEqual(before);
  });
});

describe("orderClientName", () => {
  it("order name, else company, else person", () => {
    expect(orderClientName("Кафе", { companyName: "SRL", personName: "Ion" })).toBe("Кафе");
    expect(orderClientName("  ", { companyName: "SRL", personName: "Ion" })).toBe("SRL");
    expect(orderClientName(null, { companyName: null, personName: "Ion" })).toBe("Ion");
    expect(orderClientName(null, null)).toBeNull();
  });
});
