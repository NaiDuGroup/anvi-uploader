import { describe, expect, it } from "vitest";
import { ORDER_COUNT_CAP, orderCountCap, orderListPagePlan } from "./orderListPagePlan";
import type { OrderStatus } from "./validations";

interface Row {
  id: string;
  isPrio: boolean;
  status: OrderStatus;
  createdAt: number;
  unread: boolean;
}

const bucket = (s: OrderStatus) => (s === "NEW" || s === "IN_PROGRESS" ? 0 : s === "DELIVERED" ? 2 : 1);

/** The list key in `fetchOrdersData` (unread only counts for live orders). */
function compare(a: Row, b: Row): number {
  const unread = (r: Row) => r.status !== "DELIVERED" && r.unread;
  return (
    Number(b.isPrio) - Number(a.isPrio) ||
    Number(unread(b)) - Number(unread(a)) ||
    bucket(a.status) - bucket(b.status) ||
    b.createdAt - a.createdAt ||
    (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
}

/** Old query: sort every filtered order, then LIMIT / OFFSET. */
function oldPage(rows: Row[], page: number, limit: number): string[] {
  const offset = (page - 1) * limit;
  return [...rows].sort(compare).slice(offset, offset + limit).map((r) => r.id);
}

/** New query: live ∪ top-K DELIVERED per 🔥 group, then the same sort. */
function newPage(rows: Row[], page: number, limit: number): string[] {
  const plan = orderListPagePlan({ page, limit, statuses: [], hideDelivered: false });
  const newest = (a: Row, b: Row) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const live = rows.filter((r) => r.status !== "DELIVERED");
  const top = (prio: boolean) =>
    rows.filter((r) => r.status === "DELIVERED" && r.isPrio === prio).sort(newest).slice(0, plan.topK);
  return [...live, ...top(true), ...top(false)]
    .sort(compare)
    .slice(plan.offset, plan.offset + limit)
    .map((r) => r.id);
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const STATUSES: OrderStatus[] = ["NEW", "IN_PROGRESS", "READY_IN_STUDIO", "SENT_TO_WORKSHOP", "ISSUE"];

describe("orderListPagePlan", () => {
  it("reads live and DELIVERED orders by the status filter", () => {
    const p = (statuses: OrderStatus[], hideDelivered = false) =>
      orderListPagePlan({ page: 1, limit: 15, statuses, hideDelivered });
    expect(p([])).toMatchObject({ live: true, delivered: true });
    expect(p([], true)).toMatchObject({ live: true, delivered: false });
    expect(p(["NEW", "IN_PROGRESS"])).toMatchObject({ live: true, delivered: false });
    expect(p(["DELIVERED"])).toMatchObject({ live: false, delivered: true });
    expect(p(["DELIVERED"], true)).toMatchObject({ live: false, delivered: false });
    expect(p(["NEW", "DELIVERED"])).toMatchObject({ live: true, delivered: true });
  });

  it("needs offset + limit DELIVERED orders per group", () => {
    expect(orderListPagePlan({ page: 1, limit: 15, statuses: [], hideDelivered: false })).toMatchObject({ topK: 15, offset: 0 });
    expect(orderListPagePlan({ page: 50, limit: 15, statuses: [], hideDelivered: false })).toMatchObject({ topK: 750, offset: 735 });
    expect(orderListPagePlan({ page: 0, limit: 100, statuses: [], hideDelivered: false })).toMatchObject({ topK: 100, offset: 0 });
  });

  it("counts DELIVERED orders to 1000, or the next thousand past the page", () => {
    expect(ORDER_COUNT_CAP).toBe(1000);
    expect(orderCountCap({ topK: 15 })).toBe(1000);
    expect(orderCountCap({ topK: 1000 })).toBe(1000);
    expect(orderCountCap({ topK: 1005 })).toBe(2000);
    expect(orderCountCap({ topK: 7500 })).toBe(8000);
  });

  it("gives the same pages as sorting every order (🔥 on delivered orders, ties on created_at)", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed);
      const rows: Row[] = [];
      const n = 30 + Math.floor(r() * 300);
      for (let i = 0; i < n; i++) {
        const delivered = r() < 0.85;
        rows.push({
          id: `o${String(Math.floor(r() * 1e6)).padStart(6, "0")}-${i}`,
          isPrio: r() < 0.08,
          status: delivered ? "DELIVERED" : STATUSES[Math.floor(r() * STATUSES.length)]!,
          // Few distinct timestamps so created_at ties happen and `id` decides.
          createdAt: Math.floor(r() * 60),
          unread: r() < 0.2,
        });
      }
      for (const limit of [15, 100]) {
        const lastPage = Math.max(1, Math.ceil(n / limit));
        for (const page of [1, 2, 5, lastPage, lastPage + 1]) {
          expect(newPage(rows, page, limit), `seed ${seed} page ${page} limit ${limit}`).toEqual(oldPage(rows, page, limit));
        }
      }
    }
  });
});
