import { describe, expect, it } from "vitest";
import {
  defaultKeepId,
  mergedNotes,
  mergedPrice,
  mergedStatus,
  mergePhoneKey,
  mergeProblems,
  mergeSequence,
  type MergeOrderFacts,
} from "./orderMergeRules";
import { combinedReadMark } from "./orderMergeReads";

const order = (n: number, over: Partial<MergeOrderFacts> = {}): MergeOrderFacts => ({
  id: `o${n}`,
  orderNumber: n,
  phone: "+373 69 123 456",
  clientId: null,
  isDealerClient: false,
  status: "NEW",
  source: "studio",
  isPaid: false,
  paymentStatus: "unpaid",
  deleted: false,
  merged: false,
  invoiced: false,
  price: 100,
  notes: null,
  waitingVariantIds: [],
  lines: [{ id: `l${n}`, productionStatus: "WAITING", catalogVariantId: null }],
  ...over,
});
const codes = (...o: MergeOrderFacts[]) => mergeProblems(o).map((p) => p.code);

describe("mergeProblems", () => {
  it("one client, not started, unpaid: nothing in the way, however the phone was typed", () => {
    expect(codes(order(1), order(2, { phone: "069123456" }), order(3, { phone: "37369123456", status: "IN_PROGRESS" }))).toEqual([]);
    expect(mergePhoneKey("+373 69 123 456")).toBe("69123456");
  });

  it.each<[string, Partial<MergeOrderFacts>]>([
    ["paid", { isPaid: true }],
    ["paid", { paymentStatus: "paid" }],
    ["invoiced", { invoiced: true }],
    ["deleted", { deleted: true }],
    ["already_merged", { deleted: true, merged: true }],
    ["shop_order", { source: "shop" }],
    ["issue", { status: "ISSUE" }],
    ["printing", { status: "WORKSHOP_PRINTING" }],
    ["printing", { status: "DELIVERED" }],
    ["printing", { lines: [{ id: "x", productionStatus: "DONE", catalogVariantId: null }] }],
    ["no_lines", { lines: [] }],
  ])("%s names the order", (code, over) => {
    expect(mergeProblems([order(1), order(2, over)])).toEqual([{ code, orderNumbers: [2] }]);
  });

  it("refuses other phones, other clients and mixed price types", () => {
    expect(codes(order(1), order(2, { phone: "069999999" }))).toEqual(["different_phone"]);
    expect(codes(order(1, { phone: "—" }), order(2, { phone: "—" }))).toEqual(["different_phone"]);
    expect(codes(order(1, { clientId: "a" }), order(2, { clientId: "b" }))).toEqual(["different_client"]);
    expect(codes(order(1, { clientId: "a" }), order(2))).toEqual([]);
    expect(codes(order(1, { clientId: "a", isDealerClient: true }), order(2))).toEqual(["price_type"]);
  });

  it("refuses a mix of studio and workshop orders, takes all-in-workshop ones", () => {
    const sent = { status: "SENT_TO_WORKSHOP" };
    expect(mergeProblems([order(1), order(2, sent)])).toEqual([{ code: "stage", orderNumbers: [2] }]);
    expect(codes(order(1, sent), order(2, sent))).toEqual([]);
  });

  it("refuses when another order holds the very item one order waits for", () => {
    const pen = { lines: [{ id: "p", productionStatus: "WAITING", catalogVariantId: "pen-1" }] };
    expect(codes(order(1, pen), order(2, { waitingVariantIds: ["pen-1"] }))).toEqual(["stock_wait"]);
    expect(codes(order(1, pen), order(2, { waitingVariantIds: ["pen-2"] }))).toEqual([]);
  });

  it("needs 2 to 20 orders", () => {
    expect(codes(order(1))).toEqual(["too_few"]);
    expect(codes(...Array.from({ length: 21 }, (_, i) => order(i + 1)))).toEqual(["too_many"]);
  });
});

describe("result of a merge", () => {
  it("kept order first, others by number; the oldest is kept by default", () => {
    const list = [order(4), order(2), order(3)];
    expect(mergeSequence(list, "o3").map((o) => o.orderNumber)).toEqual([3, 2, 4]);
    expect(defaultKeepId(list)).toBe("o2");
  });

  it("price is the exact sum, or none when one is missing", () => {
    expect(mergedPrice([189, 189, 100, 100])).toBe(578);
    expect(mergedPrice([0.1, 0.2])).toBe(0.3);
    expect(mergedPrice([189, null])).toBeNull();
  });

  it("status keeps work that began", () => {
    expect(mergedStatus(["NEW", "NEW"])).toBe("NEW");
    expect(mergedStatus(["NEW", "IN_PROGRESS"])).toBe("IN_PROGRESS");
    expect(mergedStatus(["SENT_TO_WORKSHOP", "SENT_TO_WORKSHOP"])).toBe("SENT_TO_WORKSHOP");
  });
});

describe("mergedNotes", () => {
  const n = (orderNumber: number, notes: string | null, lineCount = 1) => ({ orderNumber, notes, lineCount });

  it("a text all orders have is written once, small differences aside", () => {
    expect(mergedNotes([n(12322, "Ambalaj cadou, până pe 31 decembrie"), n(12323, "ambalaj cadou,  până pe 31 decembrie.")])).toBe(
      "Ambalaj cadou, până pe 31 decembrie",
    );
    expect(mergedNotes([n(1, null), n(2, "  ")])).toBeNull();
  });

  it("different texts name their positions", () => {
    expect(mergedNotes([n(12322, "cadou"), n(12323, "cadou"), n(12324, "numele Ana", 2), n(12325, null)])).toBe(
      "#12322.1, #12322.2: cadou\n#12322.3, #12322.4: numele Ana",
    );
  });

  it("a second merge renumbers the references of the first one", () => {
    expect(mergedNotes([n(10, "#0010.1: a\n#0010.2: b", 2), n(20, "#0020.1: c\n#0020.2: d", 2)])).toBe(
      "#0010.1: a\n#0010.2: b\n#0010.3: c\n#0010.4: d",
    );
  });
});

describe("combinedReadMark", () => {
  const d = (m: number) => new Date(Date.UTC(2026, 11, 27, 10, m));
  const msg = (orderId: string, m: number, settled = false) => ({ orderId, createdAt: d(m), settled });

  it("all read → the latest mark", () => {
    expect(combinedReadMark([msg("a", 1), msg("b", 5)], new Map([["a", d(2)], ["b", d(6)]]))).toEqual(d(6));
  });

  it("stops before the first unread message, even below the kept order's own mark", () => {
    // Order b (message at :03) was never opened; order a was read to :10.
    expect(combinedReadMark([msg("a", 1), msg("b", 3), msg("a", 9)], new Map([["a", d(10)]]))).toEqual(d(1));
    expect(combinedReadMark([msg("b", 1), msg("a", 9)], new Map([["a", d(10)]]))).toBeNull();
  });

  it("own messages do not count as unread; an order without messages does not either", () => {
    expect(combinedReadMark([msg("a", 1), msg("b", 3, true)], new Map([["a", d(4)]]))).toEqual(d(4));
  });
});
