/**
 * «Ждёт цены»: a dealer orders a «Другое изделие» (no price) from the cabinet;
 * the order goes in without a price, cannot print / be handed over / be paid;
 * the studio prices the line in the edit wizard (admin PATCH), the order price
 * is filled from the lines, the dealer gets a chat message, and the order may
 * then go to print.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value =
        name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.admin : null;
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
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { GET as getCabinetOrder, PUT as putCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { PATCH as patchLineStatus } from "@/app/api/orders/[id]/lines/status/route";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);

describe.skipIf(!isLocalDb)("integration: dealer order without a price («Ждёт цены»)", () => {
  let dealerCustomerId: string;
  let dealerUserId: string;
  let dealerToken: string;
  let staffId: string;
  let staffToken: string;

  beforeAll(async () => {
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}2`, personName: `IT price ${stamp}`, isDealer: true },
    });
    dealerCustomerId = customer.id;
    const dealer = await prisma.user.create({
      data: { name: `it-price-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customer.id },
    });
    dealerUserId = dealer.id;
    dealerToken = await createSession(dealer.id);
    const staff = await prisma.user.create({
      data: { name: `it-price-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { clientId: dealerCustomerId } });
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerCustomerId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.customer = null;
    cookieJar.admin = null;
  });

  it("creation, guard, studio price, chat notice, then print", async () => {
    cookieJar.customer = dealerToken;
    const created = await createCabinetOrder(
      req("/api/cabinet/orders", "POST", {
        lines: [{ productType: "custom_item", quantity: 5, customItem: { name: "Подушка 40×40", comment: "белая" }, files: [] }],
      }),
    );
    const body = (await created.json()) as { id: string; price: number | null };
    expect(created.status, JSON.stringify(body)).toBe(201);
    expect(body.price).toBeNull();
    const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: body.id } });
    expect(line.productType).toBe("custom_item");
    expect(line.customItemData).toEqual({ name: "Подушка 40×40", comment: "белая", quantity: 5 });

    // Cabinet: the line says the studio prices it.
    const detail = (await (await getCabinetOrder(req(`/api/cabinet/orders/${body.id}`, "GET"), ctx(body.id))).json()) as {
      price: number | null;
      orderLines: { customItem?: { name: string }; pricePending?: boolean }[];
    };
    expect(detail.price).toBeNull();
    expect(detail.orderLines[0]).toMatchObject({ customItem: { name: "Подушка 40×40" }, pricePending: true });
    cookieJar.customer = null;

    // Guard: no print, no hand-over, no «paid».
    cookieJar.admin = staffToken;
    for (const patch of [{ status: "WORKSHOP_PRINTING" }, { status: "DELIVERED" }, { isPaid: true }]) {
      const res = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", patch), ctx(body.id));
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "price_required", error: "Сначала назначьте цену заказа" });
    }
    const lineRes = await patchLineStatus(
      req(`/api/orders/${body.id}/lines/status`, "PATCH", { lineIds: [line.id], status: "PRINTING" }),
      ctx(body.id),
    );
    expect(lineRes.status).toBe(409);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).status).toBe("SENT_TO_WORKSHOP");

    // The studio prices the line (80 / pc) in the edit wizard, the order price stays empty in the payload.
    const edit = await patchAdminOrder(
      req(`/api/admin/orders/${body.id}`, "PATCH", {
        phone: `+3739${stamp}2`,
        price: null,
        lines: [
          {
            orderLineId: line.id,
            productType: "custom_item",
            quantity: 5,
            customItem: { name: "Подушка 40×40", comment: "белая" },
            manualUnitPriceMdl: 80,
            files: [],
          },
        ],
      }),
      ctx(body.id),
    );
    expect(edit.status, await edit.clone().text()).toBe(200);
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).price)).toBe(400);
    const msgs = await prisma.clientMessage.findMany({ where: { orderId: body.id } });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]!.text).toMatch(/Студия назначила цену заказа/);

    // The dealer edits the order (6 pieces, new comment): the studio's price per piece stays,
    // the order total follows it (6 × 80), and the edit wizard view shows that price.
    cookieJar.admin = null;
    cookieJar.customer = dealerToken;
    const put = await putCabinetOrder(
      req(`/api/cabinet/orders/${body.id}`, "PUT", {
        lines: [
          { orderLineId: line.id, productType: "custom_item", quantity: 6, customItem: { name: "Подушка 40×40", comment: "белая, 2 шт с фото" }, files: [] },
        ],
      }),
      ctx(body.id),
    );
    expect(put.status, await put.clone().text()).toBe(200);
    const afterEdit = await prisma.orderLine.findFirstOrThrow({ where: { orderId: body.id } });
    expect(afterEdit.manualUnitPriceMdl).toBe(80);
    expect(afterEdit.customItemData).toMatchObject({ quantity: 6 });
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).price)).toBe(480);
    const cabinetLine = ((await (await getCabinetOrder(req(`/api/cabinet/orders/${body.id}`, "GET"), ctx(body.id))).json()) as {
      orderLines: { linePriceMdl?: number | null; pricePending?: boolean }[];
    }).orderLines[0]!;
    expect(cabinetLine).toMatchObject({ linePriceMdl: 480 });
    expect(cabinetLine.pricePending).toBeUndefined();
    cookieJar.customer = null;
    cookieJar.admin = staffToken;

    // Priced: it may print now.
    const print = await patchOrder(req(`/api/orders/${body.id}`, "PATCH", { status: "WORKSHOP_PRINTING" }), ctx(body.id));
    expect(print.status).toBe(200);
  });

  it("a dealer's spec change drops the studio price: the order waits for a price again", async () => {
    cookieJar.customer = dealerToken;
    const created = await createCabinetOrder(
      req("/api/cabinet/orders", "POST", {
        lines: [{ productType: "custom_item", quantity: 5, customItem: { name: "Подушка 40×40" }, files: [] }],
      }),
    );
    const body = (await created.json()) as { id: string };
    expect(created.status).toBe(201);
    const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: body.id } });
    cookieJar.customer = null;

    cookieJar.admin = staffToken;
    const edit = await patchAdminOrder(
      req(`/api/admin/orders/${body.id}`, "PATCH", {
        phone: `+3739${stamp}2`,
        price: null,
        lines: [
          { orderLineId: line.id, productType: "custom_item", quantity: 5, customItem: { name: "Подушка 40×40" }, manualUnitPriceMdl: 80, files: [] },
        ],
      }),
      ctx(body.id),
    );
    expect(edit.status).toBe(200);
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).price)).toBe(400);
    cookieJar.admin = null;

    // Another item and quantity: the studio's 80 / pc does not apply any more.
    cookieJar.customer = dealerToken;
    const put = await putCabinetOrder(
      req(`/api/cabinet/orders/${body.id}`, "PUT", {
        lines: [{ orderLineId: line.id, productType: "custom_item", quantity: 10, customItem: { name: "Пуф большой" }, files: [] }],
      }),
      ctx(body.id),
    );
    expect(put.status, await put.clone().text()).toBe(200);
    const after = await prisma.orderLine.findFirstOrThrow({ where: { orderId: body.id } });
    expect(after.manualUnitPriceMdl).toBeNull();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).price).toBeNull();
    const detail = (await (await getCabinetOrder(req(`/api/cabinet/orders/${body.id}`, "GET"), ctx(body.id))).json()) as {
      orderLines: { pricePending?: boolean; linePriceMdl?: number | null }[];
    };
    expect(detail.orderLines[0]).toMatchObject({ pricePending: true, linePriceMdl: null });
    cookieJar.customer = null;
  });

  it("a dealer's paper print is never list-priced: the order waits for the studio", async () => {
    cookieJar.customer = dealerToken;
    const created = await createCabinetOrder(
      req("/api/cabinet/orders", "POST", {
        lines: [
          {
            productType: "paper_print",
            files: [{ fileName: "termos.jpg", fileUrl: "uploads/1700000000000-itTestK0-dpp-termos", copies: 2, color: "color", paperType: "A4" }],
          },
        ],
      }),
    );
    const body = (await created.json()) as { id: string; price: number | null };
    expect(created.status, JSON.stringify(body)).toBe(201);
    expect(body.price).toBeNull();
    const detail = (await (await getCabinetOrder(req(`/api/cabinet/orders/${body.id}`, "GET"), ctx(body.id))).json()) as {
      orderLines: { pricePending?: boolean }[];
    };
    expect(detail.orderLines[0]).toMatchObject({ pricePending: true });
    cookieJar.customer = null;
  });
});
