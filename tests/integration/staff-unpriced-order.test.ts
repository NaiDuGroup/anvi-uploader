/**
 * «Без цены» for staff orders of any client (`orderPriceGuard.ts`): the staff
 * wizard creates a retail order with a paper line priced by hand and a
 * «Другое изделие» without a price (#11917 on the prod copy: 550 = paper only,
 * the custom item counted as 0, delivered → auto «оплачен»). The wizard now
 * sends no price; the order is «Без цены» (list filter + row flag + board),
 * cannot print / be handed over / be marked paid; once the staff price the
 * line in the edit wizard the order gets its total and «Выдан» marks it paid.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "admin_session" ? cookieJar.admin : null;
      return value ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers(),
}));

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { fetchOrderOverview } from "@/lib/workshopBoard/fetchOrderOverview";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { GET as getAdminOrder, PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { PATCH as patchLineStatus } from "@/app/api/orders/[id]/lines/status/route";
import { POST as markClientPaid } from "@/app/api/admin/clients/[id]/mark-paid/route";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const phone = `+3737${stamp}1`;
const fileKey = (name: string) => `uploads/1700000000000-itTestK0-${name}`;

const paperLine = (orderLineId?: string) => ({
  ...(orderLineId ? { orderLineId } : {}),
  productType: "paper_print",
  manualUnitPriceMdl: 55,
  files: [{ fileName: "flyer.pdf", fileUrl: fileKey("su-flyer.pdf"), copies: 10, color: "color", paperType: "A4" }],
});
const customLine = (orderLineId?: string, manualUnitPriceMdl?: number) => ({
  ...(orderLineId ? { orderLineId } : {}),
  productType: "custom_item",
  quantity: 3,
  customItem: { name: "Магнит на холодильник" },
  ...(manualUnitPriceMdl != null ? { manualUnitPriceMdl } : {}),
  files: [],
});

describe.skipIf(!isLocalDb)("integration: staff order of a retail client without a price («Без цены»)", () => {
  let clientId: string;
  let staffId: string;
  let staffToken: string;
  const staffUser = () => ({ id: staffId, name: "IT", role: "admin" });
  const listNoPrice = () =>
    fetchOrdersData(staffUser(), { noPriceOnly: true, search: phone, includeWorkshop: false, limit: 50 });

  beforeAll(async () => {
    clientId = (
      await prisma.studioCustomer.create({
        data: { kind: "INDIVIDUAL", phone, personName: `IT staff price ${stamp}`, isDealer: false },
      })
    ).id;
    const staff = await prisma.user.create({
      data: { name: `it-staff-unpriced-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { phone } });
    await prisma.user.deleteMany({ where: { id: staffId } });
    await prisma.studioCustomer.deleteMany({ where: { id: clientId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.admin = staffToken;
  });

  it("created without a price: «Без цены», guarded, then priced → total and «Выдан» marks it paid", async () => {
    const created = await createAdminOrder(
      req("/api/admin/orders", "POST", { phone, clientId, price: null, lines: [paperLine(), customLine()] }),
    );
    const body = (await created.json()) as { id: string; price: number | null };
    expect(created.status, JSON.stringify(body)).toBe(201);
    expect(body.price).toBeNull();
    const lines = await prisma.orderLine.findMany({ where: { orderId: body.id }, orderBy: { sortOrder: "asc" } });
    expect(lines.map((l) => l.productType)).toEqual(["paper_print", "custom_item"]);

    // «Без цены» filter + row flag; the wizard GET says staff made it; the board drawer shows the chip.
    const listed = await listNoPrice();
    expect(listed.orders.map((o) => o.id)).toContain(body.id);
    const row = listed.orders.find((o) => o.id === body.id)!;
    expect(row).toMatchObject({ price: null, isDealerOrder: false, priceGuarded: true });
    expect(row).not.toHaveProperty("creator");
    const detail = (await (await getAdminOrder(req(`/api/admin/orders/${body.id}`, "GET"), ctx(body.id))).json()) as {
      createdByStaff?: boolean;
    };
    expect(detail.createdByStaff).toBe(true);
    const overview = await fetchOrderOverview(body.id, { id: staffId, role: "superadmin" });
    expect(overview?.order.noPrice).toBe(true);

    // Guard: no print, no hand-over (so no auto «оплачен»), no «оплачен», no line print.
    for (const patch of [{ status: "WORKSHOP_PRINTING" }, { status: "DELIVERED" }, { isPaid: true }]) {
      const res = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", patch), ctx(body.id));
      expect(res.status, JSON.stringify(patch)).toBe(409);
      expect(await res.json()).toMatchObject({ code: "price_required", error: "Сначала назначьте цену заказа" });
    }
    const lineRes = await patchLineStatus(
      req(`/api/orders/${body.id}/lines/status`, "PATCH", { lineIds: [lines[1]!.id], status: "PRINTING" }),
      ctx(body.id),
    );
    expect(lineRes.status).toBe(409);
    // «Всё оплачено» on the client card skips it.
    const markAll = await markClientPaid(req(`/api/admin/clients/${clientId}/mark-paid`, "POST", {}), ctx(clientId));
    expect(await markAll.json()).toMatchObject({ paidCount: 0, skippedNoPriceCount: 1 });
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } });
    expect(stored).toMatchObject({ status: "SENT_TO_WORKSHOP", isPaid: false });

    // The staff price the custom item (40 / pc) in the edit wizard: 550 + 120.
    const edit = await patchAdminOrder(
      req(`/api/admin/orders/${body.id}`, "PATCH", {
        phone,
        clientId,
        price: 670,
        lines: [paperLine(lines[0]!.id), customLine(lines[1]!.id, 40)],
      }),
      ctx(body.id),
    );
    expect(edit.status, await edit.clone().text()).toBe(200);
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).price)).toBe(670);
    expect((await listNoPrice()).orders.map((o) => o.id)).not.toContain(body.id);

    // Priced: it may be handed over now, and a retail hand-over marks it paid at the full total.
    const delivered = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", { status: "DELIVERED" }), ctx(body.id));
    expect(delivered.status, await delivered.clone().text()).toBe(200);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: body.id } });
    expect(after).toMatchObject({ status: "DELIVERED", isPaid: true });
    expect(Number(after.price)).toBe(670);
  });

  it("a walk-in order without a client is guarded too; a typed order price lifts it", async () => {
    const created = await createAdminOrder(
      req("/api/admin/orders", "POST", { phone, clientName: "Прохожий", price: null, lines: [customLine()] }),
    );
    const body = (await created.json()) as { id: string; price: number | null };
    expect(created.status, JSON.stringify(body)).toBe(201);
    expect(body.price).toBeNull();
    const refused = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", { isPaid: true }), ctx(body.id));
    expect(refused.status).toBe(409);
    // The order price set from the list (same save as «Выдан»): allowed, paid at that price.
    const ok = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", { price: 150, status: "DELIVERED" }), ctx(body.id));
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({ status: "DELIVERED", isPaid: true });
  });

  it("left as before: staff paper print only, a customer's own upload, a priced order", async () => {
    // Staff, paper print only, no price: still priced at the counter (not «Без цены»).
    const paperOnly = await createAdminOrder(
      req("/api/admin/orders", "POST", {
        phone,
        clientId,
        price: null,
        lines: [{ productType: "paper_print", files: [{ fileName: "a4.pdf", fileUrl: fileKey("su-a4.pdf"), copies: 2, color: "color", paperType: "A4" }] }],
      }),
    );
    const paper = (await paperOnly.json()) as { id: string };
    expect(paperOnly.status).toBe(201);
    // A customer's own upload of goods without a price (no staff creator).
    const upload = await prisma.order.create({
      data: {
        phone,
        clientId,
        productType: "large_format_print",
        status: "RETURNED_TO_STUDIO",
        publicToken: `it-su-${stamp}-upload`,
        expiresAt: new Date("2032-01-01"),
        orderLines: { create: [{ sortOrder: 0, productType: "large_format_print" }] },
      },
    });
    // A priced staff goods order.
    const priced = await createAdminOrder(
      req("/api/admin/orders", "POST", { phone, clientId, price: 120, lines: [customLine(undefined, 40)] }),
    );
    const pricedBody = (await priced.json()) as { id: string };
    expect(priced.status).toBe(201);

    const ids = (await listNoPrice()).orders.map((o) => o.id);
    for (const id of [paper.id, upload.id, pricedBody.id]) expect(ids).not.toContain(id);

    for (const id of [paper.id, upload.id, pricedBody.id]) {
      const res = await patchOrder(req(`/api/orders/${id}`, "PATCH", { status: "DELIVERED" }), ctx(id));
      expect(res.status, await res.clone().text()).toBe(200);
    }
  });
});
