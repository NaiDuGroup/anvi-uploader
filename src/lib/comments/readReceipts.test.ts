import { describe, expect, it } from "vitest";
import {
  WHOLE_ORDER_THREAD_KEY,
  chatReadAt,
  effectiveReadAt,
  formatReadTime,
  hasReadMessage,
  lastMessageId,
  namesSummary,
  receiptFor,
  receiptTargets,
  relevantPeople,
  threadKeyOf,
  type ReceiptEvent,
  type ReceiptMessage,
  type ThreadReads,
} from "./readReceipts";
import { inboxRu } from "@/lib/i18n/inbox/ru";
import { inboxRo } from "@/lib/i18n/inbox/ro";
import { inboxEn } from "@/lib/i18n/inbox/en";

const T0 = "2026-12-18T10:00:00.000Z";
const T1 = "2026-12-18T10:05:00.000Z";
const T2 = "2026-12-18T10:10:00.000Z";
const T3 = "2026-12-18T10:15:00.000Z";

function msg(p: Partial<ReceiptMessage> & { id: string }): ReceiptMessage {
  return {
    createdAt: T1,
    userId: "anna",
    userName: "Анна",
    userRole: "admin",
    orderLineId: null,
    mentions: [],
    ...p,
  };
}

describe("threadKeyOf (NULL line = one key)", () => {
  it("maps «Весь заказ» (null / undefined) to the same non-null key", () => {
    expect(threadKeyOf(null)).toBe(WHOLE_ORDER_THREAD_KEY);
    expect(threadKeyOf(undefined)).toBe(WHOLE_ORDER_THREAD_KEY);
    expect(WHOLE_ORDER_THREAD_KEY).toBe("");
  });
  it("keeps a line id as its own key", () => {
    expect(threadKeyOf("line-1")).toBe("line-1");
    expect(threadKeyOf("line-1")).not.toBe(threadKeyOf(null));
  });
});

describe("read evaluation per thread", () => {
  const reads: ThreadReads = {
    "line-1": { ivan: T2 },
    "line-3": { viktor: T0 },
    "": { viktor: T3 },
  };

  it("a line read covers only that line", () => {
    expect(hasReadMessage(reads, "ivan", { createdAt: T1, orderLineId: "line-1" })).toBe(true);
    expect(hasReadMessage(reads, "ivan", { createdAt: T1, orderLineId: "line-3" })).toBe(false);
    // «Весь заказ» messages are seen only in «Весь заказ».
    expect(hasReadMessage(reads, "ivan", { createdAt: T1, orderLineId: null })).toBe(false);
  });

  it("a read older than the message does not count", () => {
    expect(hasReadMessage(reads, "ivan", { createdAt: T3, orderLineId: "line-1" })).toBe(false);
  });

  it("the «Весь заказ» view reads every thread", () => {
    expect(hasReadMessage(reads, "viktor", { createdAt: T2, orderLineId: "line-3" })).toBe(true);
    expect(hasReadMessage(reads, "viktor", { createdAt: T2, orderLineId: "line-1" })).toBe(true);
    expect(hasReadMessage(reads, "viktor", { createdAt: T2, orderLineId: null })).toBe(true);
    expect(effectiveReadAt(reads, "viktor", "line-3")).toBe(T3);
  });

  it("the read exactly at the message time counts", () => {
    expect(hasReadMessage(reads, "ivan", { createdAt: T2, orderLineId: "line-1" })).toBe(true);
  });

  it("nobody else has read anything", () => {
    expect(effectiveReadAt(reads, "andrey", "line-1")).toBeNull();
    expect(hasReadMessage({}, "ivan", { createdAt: T0, orderLineId: null })).toBe(false);
  });
});

describe("relevantPeople", () => {
  const messages: ReceiptMessage[] = [
    msg({ id: "m1", userId: "ivan", userName: "Иван", userRole: "workshop", orderLineId: "line-1" }),
    msg({ id: "m2", userId: "viktor", userName: "Виктор", userRole: "admin", orderLineId: "line-3" }),
    msg({ id: "m3", userId: "anna", userName: "Анна", orderLineId: "line-1" }),
    msg({ id: "m4", userId: "olga", userName: "Ольга", orderLineId: null }),
  ];
  const events: ReceiptEvent[] = [
    { orderLineId: "line-1", byUserId: "andrey", byName: "Андрей" },
    { orderLineId: "line-3", byUserId: "petr", byName: "Пётр" },
  ];

  it("thread mode: writers of the same line + its resolvers, not the author", () => {
    const people = relevantPeople({ msg: messages[2], messages, events, mode: "thread" });
    expect(people.map((p) => p.userId)).toEqual(["ivan", "andrey"]);
  });

  it("thread mode includes the people @mentioned in the message first", () => {
    const m = msg({ id: "m5", userId: "anna", orderLineId: "line-1", mentions: [{ userId: "sergey", name: "Сергей" }] });
    const people = relevantPeople({ msg: m, messages, events, mode: "thread" });
    expect(people.map((p) => p.userId)).toEqual(["sergey", "ivan", "andrey"]);
  });

  it("a «Весь заказ» message: everyone who wrote in the order + every resolver", () => {
    const people = relevantPeople({ msg: messages[3], messages, events, mode: "thread" });
    expect(people.map((p) => p.userId).sort()).toEqual(["andrey", "anna", "ivan", "petr", "viktor"]);
  });

  it("mentions mode: only the mentioned people", () => {
    const m = msg({
      id: "m6",
      userId: "anna",
      orderLineId: "line-1",
      mentions: [
        { userId: "ivan", name: "Иван" },
        { userId: "petr", name: "Пётр" },
      ],
    });
    const people = relevantPeople({ msg: m, messages, events, mode: "mentions" });
    expect(people.map((p) => p.userId)).toEqual(["ivan", "petr"]);
  });

  it("never the author (even if mentioned), never the excluded reader, never a customer", () => {
    const m = msg({
      id: "m7",
      userId: "anna",
      orderLineId: "line-1",
      mentions: [
        { userId: "anna", name: "Анна" },
        { userId: "ivan", name: "Иван" },
      ],
    });
    const withCustomer = [...messages, msg({ id: "c1", userId: "cust", userName: "Клиент", userRole: "customer", orderLineId: "line-1" })];
    const people = relevantPeople({ msg: m, messages: withCustomer, events, mode: "thread", excludeUserIds: ["andrey"] });
    expect(people.map((p) => p.userId)).toEqual(["ivan"]);
  });

  it("each person once, with the first name seen", () => {
    const dup = [...messages, msg({ id: "m8", userId: "ivan", userName: "Иван", orderLineId: "line-1" })];
    const people = relevantPeople({ msg: dup[2], messages: dup, events: [], mode: "thread" });
    expect(people).toEqual([{ userId: "ivan", name: "Иван" }]);
  });
});

describe("receiptFor", () => {
  const people = [
    { userId: "ivan", name: "Иван" },
    { userId: "viktor", name: "Виктор" },
    { userId: "andrey", name: "Андрей" },
  ];

  it("splits read / unread; last read time = latest among readers", () => {
    const reads: ThreadReads = { "line-1": { ivan: T2, andrey: T0 }, "": { viktor: T3 } };
    const r = receiptFor({ createdAt: T1, orderLineId: "line-1" }, people, reads)!;
    expect(r.read.map((p) => p.userId)).toEqual(["ivan", "viktor"]);
    expect(r.read.map((p) => p.readAt)).toEqual([T2, T3]);
    expect(r.unread.map((p) => p.userId)).toEqual(["andrey"]);
    expect(r.lastReadAt).toBe(T3);
  });

  it("nobody read: no time", () => {
    const r = receiptFor({ createdAt: T1, orderLineId: null }, people, {})!;
    expect(r.read).toEqual([]);
    expect(r.unread).toHaveLength(3);
    expect(r.lastReadAt).toBeNull();
  });

  it("nobody to report on: null", () => {
    expect(receiptFor({ createdAt: T1 }, [], {})).toBeNull();
  });
});

describe("receiptTargets", () => {
  it("the last message (thread) + every other message with mentions", () => {
    const list = [
      msg({ id: "a", mentions: [{ userId: "ivan", name: "Иван" }] }),
      msg({ id: "b" }),
      msg({ id: "c", mentions: [{ userId: "ivan", name: "Иван" }] }),
    ];
    const t = receiptTargets(list);
    expect([...t.entries()]).toEqual([
      ["a", "mentions"],
      ["c", "thread"],
    ]);
  });
  it("no messages: nothing", () => {
    expect(receiptTargets([]).size).toBe(0);
  });
});

describe("texts", () => {
  it("namesSummary shows up to 3 names, then «и ещё N»", () => {
    expect(namesSummary(["Иван"], inboxRu.receiptMore)).toBe("Иван");
    expect(namesSummary(["Иван", "Виктор", "Анна"], inboxRu.receiptMore)).toBe("Иван, Виктор, Анна");
    expect(namesSummary(["Иван", "Виктор", "Анна", "Олег", "Пётр"], inboxRu.receiptMore)).toBe(
      "Иван, Виктор, Анна и ещё 2",
    );
    expect(namesSummary(["A", "B", "C", "D"], inboxEn.receiptMore)).toBe("A, B, C and 1 more");
    expect(namesSummary(["A", "B", "C", "D"], inboxRo.receiptMore)).toBe("A, B, C și încă 1");
  });

  it("singular / plural in every language", () => {
    expect(inboxRu.receiptReadBy("Иван", 1)).toBe("Прочитал(а): Иван");
    expect(inboxRu.receiptReadBy("Иван, Виктор", 2)).toBe("Прочитали: Иван, Виктор");
    expect(inboxRu.receiptNotSeen("Андрей", 1)).toBe("Ещё не видел(а): Андрей");
    expect(inboxRu.receiptNotSeen("Андрей, Олег", 2)).toBe("Ещё не видели: Андрей, Олег");
    expect(inboxRo.receiptNotSeen("Andrei", 1)).toBe("Încă nu a văzut: Andrei");
    expect(inboxRo.receiptNotSeen("Andrei, Oleg", 2)).toBe("Încă nu au văzut: Andrei, Oleg");
    expect(inboxEn.receiptReadBy("Ivan, Viktor", 2)).toBe("Read by Ivan, Viktor");
    expect(inboxRu.receiptReadByClient("14:05")).toBe("Прочитано клиентом · 14:05");
    expect(inboxRu.receiptReadByStudio("14:05")).toBe("Прочитано студией · 14:05");
  });

  it("formatReadTime: time today, «dd.mm hh:mm» on another day", () => {
    const now = new Date(2026, 11, 18, 16, 0);
    expect(formatReadTime(new Date(2026, 11, 18, 15, 42), now)).toBe("15:42");
    expect(formatReadTime(new Date(2026, 11, 15, 17, 25), now)).toBe("15.12 17:25");
    expect(formatReadTime("not a date", now)).toBe("");
  });
});

describe("client chat", () => {
  it("chatReadAt: the other side's read counts only if not older than the message", () => {
    expect(chatReadAt({ createdAt: T1 }, T2)).toBe(T2);
    expect(chatReadAt({ createdAt: T2 }, T1)).toBeNull();
    expect(chatReadAt({ createdAt: new Date(T1) }, T1)).toBe(T1);
    expect(chatReadAt({ createdAt: T1 }, null)).toBeNull();
  });
  it("lastMessageId finds the last message of one side", () => {
    const list = [
      { id: "1", isStaff: true },
      { id: "2", isStaff: false },
      { id: "3", isStaff: true },
      { id: "4", isStaff: false },
    ];
    expect(lastMessageId(list, (m) => m.isStaff)).toBe("3");
    expect(lastMessageId(list, (m) => !m.isStaff)).toBe("4");
    expect(lastMessageId([] as { id: string }[], () => true)).toBeNull();
  });
});
