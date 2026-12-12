import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { baseUrl, login, TEST_ADMIN } from "./helpers";

/**
 * GET /api/admin/clients: server-side sorting (name / orders / debt / lastOrder,
 * both directions), NULLS LAST, id tie-break, pagination without repeats,
 * sorting combined with filters, and the summary tiles. Every seeded client
 * carries a unique token in its name, so `search=<token>` isolates the set.
 */

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Key = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J";

interface Spec {
  /** Stored as is: «legal» checks the case-insensitive kind handling. */
  kind: "LEGAL" | "INDIVIDUAL" | "legal";
  /** Display name around the token (default `<token> <key>`). */
  email?: (token: string) => string;
  name?: (token: string) => string;
  isDealer?: boolean;
  /** Days ago + price + paid flag per order. */
  orders: { daysAgo: number; price: number | null; isPaid: boolean; shopUnpaid?: boolean; deleted?: boolean }[];
}

const SPECS: Record<Key, Spec> = {
  // 3 orders, one unpaid 100 → debt 100, newest yesterday.
  A: {
    kind: "INDIVIDUAL",
    orders: [
      { daysAgo: 1, price: 100, isPaid: false },
      { daysAgo: 3, price: 200, isPaid: true },
      { daysAgo: 4, price: 50, isPaid: true },
    ],
  },
  B: { kind: "INDIVIDUAL", orders: [{ daysAgo: 20, price: 70, isPaid: true }] },
  C: { kind: "LEGAL", orders: [{ daysAgo: 10, price: 500, isPaid: true }] },
  // Dealer, debt 300.
  D: { kind: "LEGAL", isDealer: true, orders: [{ daysAgo: 5, price: 300, isPaid: false }] },
  // No orders at all.
  E: { kind: "LEGAL", orders: [] },
  F: { kind: "INDIVIDUAL", email: (tk) => `mail-${tk.toLowerCase()}@qa3.test`, orders: [] },
  // An unpaid storefront order (not debt, not turnover) + a deleted unpaid order (ignored everywhere).
  G: {
    kind: "INDIVIDUAL",
    orders: [
      { daysAgo: 2, price: 999, isPaid: false, shopUnpaid: true },
      { daysAgo: 0, price: 5000, isPaid: false, deleted: true },
    ],
  },
  // Lower-case kind + a leading quote: sorts as «<token> h», counts as a legal entity.
  H: { kind: "legal", name: (tk) => `"${tk} H" S.R.L.`, orders: [] },
  // Guillemets + Romanian Ș: sorts as «<token> s».
  I: { kind: "INDIVIDUAL", name: (tk) => `«${tk} Ș»`, orders: [{ daysAgo: 7, price: 10, isPaid: true }] },
  // «Без суммы»: an unpaid order without a price — debt 0 but a debtor; sorts next to the zero-debt clients.
  J: { kind: "INDIVIDUAL", orders: [{ daysAgo: 3, price: null, isPaid: false }] },
};

const isLegal = (k: Key) => SPECS[k].kind.toUpperCase() === "LEGAL";

/** JS twin of the SQL name key: leading quotes / punctuation dropped, Romanian letters folded, lower case. */
function nameKey(name: string): string {
  return name
    .replace(/^[\s"'«»„“”‟‘’‚`.,;:()[\]–—-]+/u, "")
    .replace(/[ĂăÂâ]/g, (c) => (c === c.toUpperCase() ? "A" : "a"))
    .replace(/[Îî]/g, (c) => (c === "Î" ? "I" : "i"))
    .replace(/[ȘșŞş]/g, (c) => (c === c.toUpperCase() ? "S" : "s"))
    .replace(/[ȚțŢţ]/g, (c) => (c === c.toUpperCase() ? "T" : "t"))
    .toLowerCase();
}

/** What the list should compute per client (deleted orders left out). */
function expected(key: Key) {
  const live = SPECS[key].orders.filter((o) => !o.deleted);
  const debtOrders = live.filter((o) => !o.isPaid && !o.shopUnpaid);
  return {
    orders: live.length,
    debt: debtOrders.reduce((s, o) => s + (o.price ?? 0), 0),
    unpaid: debtOrders.length,
    turnover: live.filter((o) => !o.shopUnpaid).reduce((s, o) => s + (o.price ?? 0), 0),
    lastDaysAgo: live.length ? Math.min(...live.map((o) => o.daysAgo)) : null,
  };
}

interface ApiRow {
  id: string;
  companyName: string | null;
  personName: string | null;
  ordersCount: number;
  unpaidCount: number;
  unpaidTotalMdl: number;
  turnoverMdl: number;
  lastOrderAt: string | null;
}

interface ApiBody {
  clients: ApiRow[];
  total: number;
  summary: { total: number; dealers: number; debtors: number; debtTotalMdl: number };
}

describe.skipIf(!shouldRun)("integration: admin clients list sort", () => {
  const token = `SrtT${nanoid(8).replace(/[^A-Za-z0-9]/g, "x")}`;
  const ids = {} as Record<Key, string>;
  const names = {} as Record<Key, string>;
  const keyById = new Map<string, Key>();
  let cookie = "";

  async function get(query: string): Promise<ApiBody> {
    const res = await fetch(`${baseUrl()}/api/admin/clients?search=${token}&${query}`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ApiBody;
  }
  const keys = (body: ApiBody) => body.clients.map((c) => keyById.get(c.id));

  /** Reference ordering: value by direction, NULLs last, then id ascending. */
  function reference(
    pick: (k: Key) => number | string | null,
    dir: "asc" | "desc",
    only: Key[] = Object.keys(SPECS) as Key[],
  ): Key[] {
    return [...only].sort((a, b) => {
      const va = pick(a);
      const vb = pick(b);
      if (va === null && vb !== null) return 1;
      if (vb === null && va !== null) return -1;
      if (va !== null && vb !== null && va !== vb) {
        const cmp = va < vb ? -1 : 1;
        return dir === "asc" ? cmp : -cmp;
      }
      return ids[a] < ids[b] ? -1 : ids[a] > ids[b] ? 1 : 0;
    });
  }
  // Newer order = bigger timestamp = fewer days ago.
  const lastOrderValue = (k: Key) => {
    const d = expected(k).lastDaysAgo;
    return d === null ? null : -d;
  };

  beforeAll(async () => {
    cookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const now = Date.now();
    for (const key of Object.keys(SPECS) as Key[]) {
      const spec = SPECS[key];
      const name = spec.name ? spec.name(token) : `${token} ${key}`;
      names[key] = name;
      const client = await prisma.studioCustomer.create({
        data: {
          kind: spec.kind,
          isDealer: spec.isDealer ?? false,
          companyName: isLegal(key) ? name : null,
          personName: isLegal(key) ? `Contact ${key}` : name,
          email: spec.email ? spec.email(token) : null,
        },
      });
      ids[key] = client.id;
      keyById.set(client.id, key);
      for (const o of spec.orders) {
        await prisma.order.create({
          data: {
            phone: "+37360000000",
            publicToken: nanoid(21),
            expiresAt: new Date(now + 86_400_000),
            status: "NEW",
            clientId: client.id,
            price: o.price,
            isPaid: o.isPaid,
            createdAt: new Date(now - o.daysAgo * 86_400_000 - 60_000),
            ...(o.shopUnpaid ? { source: "shop", paymentStatus: "pending" } : {}),
            ...(o.deleted ? { deletedAt: new Date(now) } : {}),
          },
        });
      }
    }
  });

  afterAll(async () => {
    const all = Object.values(ids);
    if (all.length === 0) return;
    await prisma.order.deleteMany({ where: { clientId: { in: all } } });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: all } } });
  });

  it("returns per-row figures (deleted and unpaid storefront orders left out)", async () => {
    const body = await get("limit=100");
    expect(body.total).toBe(10);
    for (const row of body.clients) {
      const key = keyById.get(row.id)!;
      const e = expected(key);
      expect({ key, orders: row.ordersCount, debt: row.unpaidTotalMdl, unpaid: row.unpaidCount, turnover: row.turnoverMdl })
        .toEqual({ key, orders: e.orders, debt: e.debt, unpaid: e.unpaid, turnover: e.turnover });
      expect(row.lastOrderAt === null).toBe(e.lastDaysAgo === null);
    }
  });

  for (const dir of ["asc", "desc"] as const) {
    it(`sorts by orders count ${dir} (equal counts by id)`, async () => {
      expect(keys(await get(`limit=100&sort=orders&dir=${dir}`))).toEqual(
        reference((k) => expected(k).orders, dir),
      );
    });

    it(`sorts by debt ${dir}; equal amounts: clients with unpaid orders on the debt side`, async () => {
      // Second key follows the direction: +0.5 puts «has unpaid» between 0 and the smallest real amount.
      const got = keys(await get(`limit=100&sort=debt&dir=${dir}`));
      expect(got).toEqual(reference((k) => expected(k).debt + (expected(k).unpaid > 0 ? 0.5 : 0), dir));
      const zeroDebt = got.filter((k) => k && expected(k).debt === 0);
      // J («Без суммы») is the zero-debt client nearest to the real debts.
      expect(dir === "desc" ? zeroDebt[0] : zeroDebt[zeroDebt.length - 1]).toBe("J");
    });

    it(`sorts by last order ${dir}, clients without orders last`, async () => {
      const got = keys(await get(`limit=100&sort=lastOrder&dir=${dir}`));
      expect(got).toEqual(reference(lastOrderValue, dir));
      expect(got.slice(-3).sort()).toEqual(["E", "F", "H"]);
    });

    it(`sorts by name ${dir}: leading quotes ignored, Romanian letters folded, kind in any case`, async () => {
      const got = keys(await get(`limit=100&sort=name&dir=${dir}`));
      expect(got).toEqual(reference((k) => nameKey(names[k]), dir));
      // «"<token> H" S.R.L.» right after G (not first / last by the quote), «<token> Ș» as «s» after J.
      const tail = dir === "asc" ? got.slice(-4) : got.slice(0, 4).reverse();
      expect(tail).toEqual(["G", "H", "J", "I"]);
    });
  }

  it("pages through a sorted list without repeats or gaps", async () => {
    for (const sort of ["orders", "debt", "lastOrder", "name", "updated"]) {
      const full = keys(await get(`limit=100&sort=${sort}`));
      const paged: (Key | undefined)[] = [];
      for (let page = 1; page <= 5; page++) {
        const body = await get(`limit=2&page=${page}&sort=${sort}`);
        expect(body.total).toBe(10);
        paged.push(...keys(body));
      }
      expect(paged).toEqual(full);
      expect(new Set(paged).size).toBe(10);
    }
  });

  it("combines sorting with filters", async () => {
    expect(keys(await get("limit=100&debtors=1&sort=lastOrder"))).toEqual(["A", "J", "D"]);
    expect(keys(await get("limit=100&debtors=1&sort=debt"))).toEqual(["D", "A", "J"]);
    expect(keys(await get("limit=100&dealers=1&sort=orders"))).toEqual(["D"]);
    expect(keys(await get("limit=100&kind=LEGAL&sort=lastOrder&dir=desc"))).toEqual(
      reference(lastOrderValue, "desc", ["C", "D", "E", "H"]),
    );
    expect(keys(await get("limit=100&kind=INDIVIDUAL&sort=orders&dir=asc"))).toEqual(
      reference((k) => expected(k).orders, "asc", ["A", "B", "F", "G", "I", "J"]),
    );
    // kind in lower case is accepted too
    expect(keys(await get("limit=100&kind=legal&sort=name")).sort()).toEqual(["C", "D", "E", "H"]);
  });

  it("counts the summary over the search, not the dealer / debtor chips", async () => {
    const all = await get("limit=1&debtors=1");
    expect(all.summary).toEqual({ total: 10, dealers: 1, debtors: 3, debtTotalMdl: 400 });
    // kind=LEGAL also finds the row stored as «legal».
    const legal = await get("limit=1&kind=LEGAL");
    expect(legal.summary).toEqual({ total: 4, dealers: 1, debtors: 1, debtTotalMdl: 300 });
  });

  it("search: «%» and «_» are literal, e-mail is searched", async () => {
    const res = await fetch(`${baseUrl()}/api/admin/clients?limit=100&search=${encodeURIComponent(`${token}%`)}`, {
      headers: { Cookie: cookie },
    });
    expect(((await res.json()) as ApiBody).total).toBe(0);
    const pct = await fetch(`${baseUrl()}/api/admin/clients?limit=1&search=%25`, { headers: { Cookie: cookie } });
    const pctBody = (await pct.json()) as ApiBody;
    const all = await fetch(`${baseUrl()}/api/admin/clients?limit=1`, { headers: { Cookie: cookie } });
    // «%» alone no longer matches every client.
    expect(pctBody.total).toBeLessThan(((await all.json()) as ApiBody).total);
    const byMail = await fetch(
      `${baseUrl()}/api/admin/clients?limit=100&search=${encodeURIComponent(`mail-${token.toLowerCase()}@qa3`)}`,
      { headers: { Cookie: cookie } },
    );
    expect(keys((await byMail.json()) as ApiBody)).toEqual(["F"]);
  });
});
