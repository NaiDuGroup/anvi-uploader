/**
 * «Оплачено наличными» API: permission matrix (super admin writes, accountant
 * reads only) + body validation + the mark / unmark logic against a fake DB.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  staff: null as null | { id: string; name: string; displayName: string | null; role: string },
  bookkeeping: null as null | { id: string; name: string; displayName: string | null; role: string },
}));

const db = vi.hoisted(() => {
  type Row = Record<string, unknown> & { id: string };
  const state = {
    invoices: [] as Row[],
    allocations: [] as Array<{ purchaseInvoiceId: string; status: string; staleReason: string | null; amount: number }>,
    /** maib payment order lines: invoice id + order status. */
    orderInvoices: [] as Array<{ purchaseInvoiceId: string; status: string }>,
    audit: [] as Array<Record<string, unknown>>,
  };
  const match = (r: Row, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === "id" && v && typeof v === "object" && "in" in v) return (v as { in: string[] }).in.includes(r.id);
      if (v && typeof v === "object" && "not" in v) return r[k] != null;
      if (v === null) return r[k] == null;
      return r[k] === v;
    });
  const prisma = {
    purchaseInvoice: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.invoices
          .filter((r) => match(r, where))
          .map((r) => ({
            ...r,
            paymentAllocations: state.allocations
              .filter((a) => a.purchaseInvoiceId === r.id && a.status === "confirmed" && a.staleReason === null)
              .map((a) => ({ amount: a.amount })),
          })),
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = state.invoices.filter((r) => match(r, where));
        for (const r of rows) Object.assign(r, data);
        return { count: rows.length };
      }),
    },
    supplierPaymentOrderInvoice: {
      findMany: vi.fn(async ({ where }: { where: { purchaseInvoiceId: { in: string[] }; order: { status: { in: string[] } } } }) =>
        state.orderInvoices
          .filter((o) => where.purchaseInvoiceId.in.includes(o.purchaseInvoiceId) && where.order.status.in.includes(o.status))
          .map((o) => ({ purchaseInvoiceId: o.purchaseInvoiceId })),
      ),
    },
    supplierPaymentAllocation: {
      deleteMany: vi.fn(async ({ where }: { where: { purchaseInvoiceId: { in: string[] }; status: string } }) => {
        const before = state.allocations.length;
        state.allocations = state.allocations.filter(
          (a) => !(where.purchaseInvoiceId.in.includes(a.purchaseInvoiceId) && a.status === where.status),
        );
        return { count: before - state.allocations.length };
      }),
    },
    reconciliationAuditLog: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.audit.push(...data);
        return { count: data.length };
      }),
    },
    counterpartyCategory: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
  };
  return { state, prisma };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: db.prisma, default: db.prisma }));
vi.mock("@/lib/invoice/companyProfile", () => ({ getOrCreateCompanyProfile: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getSessionUser: async () => session.staff,
  getBookkeepingSessionUser: async () => session.bookkeeping,
}));

import { DELETE, GET, POST } from "./route";

const SUPER = { id: "u-super", name: "owner", displayName: "Владелец", role: "superadmin" };
const ADMIN = { id: "u-admin", name: "admin", displayName: null, role: "admin" };
const ACCOUNTANT = { id: "u-acc", name: "acc", displayName: "Бухгалтер", role: "accountant" };

function as(who: "none" | "superadmin" | "admin" | "accountant") {
  // Real contract: staff getter never returns an accountant; the bookkeeping getter returns super admin + accountant.
  session.staff = who === "superadmin" ? SUPER : who === "admin" ? ADMIN : null;
  session.bookkeeping = who === "superadmin" ? SUPER : who === "accountant" ? ACCOUNTANT : who === "admin" ? ADMIN : null;
}

const req = (method: string, body?: unknown, qs = "") =>
  new NextRequest(`http://localhost:3000/api/admin/settlements/cash-paid${qs}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });

const AGRAF = "1007600053697";
function invoice(id: string, total: number, date: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    seria: "AGR",
    number: id,
    supplierIdno: AGRAF,
    supplierName: "AGRAF PRIM SRL",
    totalAmount: total,
    issueDate: new Date(`${date}T10:00:00.000Z`),
    eFacturaStatus: 3, // ACCEPTED_BUYER (live)
    receiptSettledAt: null,
    cashPaidAt: null,
    cashSource: null,
    cashNote: null,
    cashMarkedById: null,
    cashMarkedByName: null,
    cashMarkedAt: null,
    ...extra,
  };
}

beforeEach(() => {
  db.state.invoices = [];
  db.state.allocations = [];
  db.state.orderInvoices = [];
  db.state.audit = [];
  vi.clearAllMocks();
});

describe("permission matrix", () => {
  const valid = { ids: ["A1"], source: "till" };
  const cases: Array<[Parameters<typeof as>[0], "GET" | "POST" | "DELETE", number[]]> = [
    ["none", "GET", [401]],
    ["none", "POST", [401]],
    ["none", "DELETE", [401]],
    ["admin", "GET", [403]],
    ["admin", "POST", [403]],
    ["admin", "DELETE", [403]],
    ["accountant", "GET", [200]],
    ["accountant", "POST", [401, 403]],
    ["accountant", "DELETE", [401, 403]],
    ["superadmin", "GET", [200]],
    ["superadmin", "POST", [200]],
    ["superadmin", "DELETE", [200]],
  ];
  for (const [who, method, expected] of cases) {
    it(`${who} ${method} → ${expected.join("/")}`, async () => {
      as(who);
      const handler = { GET, POST, DELETE }[method];
      const res = await handler(method === "GET" ? req("GET") : req(method, valid));
      expect(expected).toContain(res.status);
      if (expected.every((s) => s >= 400)) {
        expect(db.prisma.purchaseInvoice.updateMany).not.toHaveBeenCalled();
      }
    });
  }
});

describe("body validation", () => {
  it.each([
    [{}],
    [{ ids: [], source: "till" }],
    [{ ids: ["A1"], source: "bank" }],
    [{ ids: ["A1"], source: "till", paidAt: "31.01.2026" }],
    [{ ids: ["A1"], source: "till", paidAt: "2026-02-30" }],
    [{ ids: ["A1"], idno: AGRAF, until: "2026-06-30", source: "till" }],
    [{ idno: AGRAF, source: "till" }],
    [{ idno: "bad idno", until: "2026-06-30", source: "till" }],
  ])("POST %j → 400", async (body) => {
    as("superadmin");
    const res = await POST(req("POST", body));
    expect(res.status).toBe(400);
  });

  it("DELETE without ids → 400", async () => {
    as("superadmin");
    expect((await DELETE(req("DELETE", {}))).status).toBe(400);
  });
});

describe("mark / unmark", () => {
  it("marks by ids, defaults the date to the invoice date, logs every mark, drops suggestions", async () => {
    as("superadmin");
    db.state.invoices = [invoice("A1", 1000, "2025-09-10"), invoice("A2", 500, "2025-10-10")];
    db.state.allocations = [{ purchaseInvoiceId: "A1", status: "suggested", staleReason: null, amount: 1000 }];
    const res = await POST(req("POST", { ids: ["A1", "A2"], source: "owner", note: " Анна " }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ done: 2, skipped: 0, skippedReasons: {}, sum: 1500 });
    const a1 = db.state.invoices[0]!;
    expect((a1.cashPaidAt as Date).toISOString()).toBe("2025-09-10T10:00:00.000Z");
    expect(a1.cashSource).toBe("owner");
    expect(a1.cashNote).toBe("Анна");
    expect(a1.cashMarkedById).toBe("u-super");
    expect(a1.cashMarkedByName).toBe("Владелец");
    expect(db.state.allocations).toEqual([]);
    expect(db.state.audit.map((a) => [a.action, a.entityId, a.counterpartyIdno, a.userName])).toEqual([
      ["cash_paid_marked", "A1", AGRAF, "Владелец"],
      ["cash_paid_marked", "A2", AGRAF, "Владелец"],
    ]);
  });

  it("explicit paidAt is used for every invoice", async () => {
    as("superadmin");
    db.state.invoices = [invoice("A1", 1000, "2025-09-10")];
    await POST(req("POST", { ids: ["A1"], source: "till", paidAt: "2025-09-12" }));
    expect((db.state.invoices[0]!.cashPaidAt as Date).toISOString()).toBe("2025-09-12T12:00:00.000Z");
  });

  it("refuses invoices with confirmed links, B/f receipts, credit notes, dead or already marked ones", async () => {
    as("superadmin");
    db.state.invoices = [
      invoice("LINKED", 1000, "2025-09-10"),
      invoice("BF", 100, "2025-09-10", { receiptSettledAt: new Date("2025-09-10T10:00:00Z") }),
      invoice("STORNO", -100, "2025-09-10"),
      invoice("DEAD", 100, "2025-09-10", { eFacturaStatus: 99 }),
      invoice("DONE", 100, "2025-09-10", { cashPaidAt: new Date("2025-09-10T10:00:00Z"), cashSource: "till" }),
      invoice("OK", 100, "2025-09-10"),
    ];
    db.state.allocations = [
      { purchaseInvoiceId: "LINKED", status: "confirmed", staleReason: null, amount: 200 },
      // A stale confirmed link counts nowhere, so it does not block.
      { purchaseInvoiceId: "OK", status: "confirmed", staleReason: "payment_moved", amount: 100 },
    ];
    const res = await POST(req("POST", { ids: ["LINKED", "BF", "STORNO", "DEAD", "DONE", "OK", "MISSING"], source: "unknown" }));
    const body = await res.json();
    expect(body.done).toBe(1);
    expect(body.sum).toBe(100);
    expect(body.skippedReasons).toEqual({
      LINKED: "has_allocations",
      BF: "receipt",
      STORNO: "not_positive",
      DEAD: "not_live",
      DONE: "already_cash",
      MISSING: "not_found",
    });
    expect(db.state.invoices.find((i) => i.id === "LINKED")!.cashPaidAt).toBeNull();
    expect(db.state.audit).toHaveLength(1);
  });

  it("an invoice in an active maib payment order is refused (a cancelled order does not block)", async () => {
    as("superadmin");
    db.state.invoices = [invoice("ORDER", 4000, "2026-12-20"), invoice("CANCELLED", 500, "2026-12-20")];
    db.state.orderInvoices = [
      { purchaseInvoiceId: "ORDER", status: "waiting_signature" },
      { purchaseInvoiceId: "CANCELLED", status: "canceled" },
    ];
    const res = await POST(req("POST", { ids: ["ORDER", "CANCELLED"], source: "till" }));
    const body = await res.json();
    expect(body).toMatchObject({ done: 1, skipped: 1, skippedReasons: { ORDER: "in_payment_order" }, sum: 500 });
    expect(db.state.invoices.find((i) => i.id === "ORDER")!.cashPaidAt).toBeNull();
    // By range too: the invoice in the order is left out.
    db.state.invoices.find((i) => i.id === "CANCELLED")!.cashPaidAt = null;
    const range = await POST(req("POST", { idno: AGRAF, until: "2026-12-31", source: "till" }));
    expect(await range.json()).toMatchObject({ done: 1, sum: 500 });
  });

  it("idno + until marks every markable invoice issued up to that day", async () => {
    as("superadmin");
    db.state.invoices = [
      invoice("A1", 100, "2025-09-10"),
      invoice("A2", 200, "2026-06-30"),
      invoice("A3", 300, "2026-07-01"),
      invoice("LINKED", 400, "2025-12-01"),
    ];
    db.state.allocations = [{ purchaseInvoiceId: "LINKED", status: "confirmed", staleReason: null, amount: 400 }];
    const res = await POST(req("POST", { idno: AGRAF, until: "2026-06-30", source: "till" }));
    expect(await res.json()).toEqual({ done: 2, skipped: 0, skippedReasons: {}, sum: 300 });
    expect(db.state.invoices.filter((i) => i.cashPaidAt).map((i) => i.id)).toEqual(["A1", "A2"]);
  });

  it("unmark clears every cash field and logs it", async () => {
    as("superadmin");
    db.state.invoices = [
      invoice("A1", 100, "2025-09-10", {
        cashPaidAt: new Date("2025-09-10T10:00:00Z"),
        cashSource: "till",
        cashNote: "x",
        cashMarkedById: "u",
        cashMarkedByName: "U",
        cashMarkedAt: new Date(),
      }),
      invoice("A2", 100, "2025-09-10"),
    ];
    const res = await DELETE(req("DELETE", { ids: ["A1", "A2"] }));
    expect(await res.json()).toEqual({ done: 1, skipped: 1 });
    const a1 = db.state.invoices[0]!;
    for (const k of ["cashPaidAt", "cashSource", "cashNote", "cashMarkedById", "cashMarkedByName", "cashMarkedAt"]) {
      expect(a1[k], k).toBeNull();
    }
    expect(db.state.audit.map((a) => [a.action, a.entityId])).toEqual([["cash_paid_unmarked", "A1"]]);
    expect((db.state.audit[0]!.details as Record<string, unknown>).source).toBe("till");
  });
});
