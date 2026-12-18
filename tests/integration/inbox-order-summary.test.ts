import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { baseUrl, login, TEST_ADMIN, TEST_WORKSHOP, TEST_SUPERADMIN } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Overview = {
  order: { id: string; status: string; money?: { priceMdl: number | null; isPaid: boolean } };
  lines: { orderLineId: string; lineIndex: number; name?: { ru: string } | null; lineThread?: { count: number } | null }[];
  history: unknown[];
};

describe.skipIf(!shouldRun)("integration: «О заказе» in «Входящие»", () => {
  let admin: string;
  let superadmin: string;
  let workshop: string;
  let customerCookie: string;
  let ids: { userId: string; customerId: string };
  const orderIds: string[] = [];

  /** Not a workshop order (the board would hide it from the workshop), 3 lines, priced. */
  async function seedOrder(isWorkshop = false) {
    const o = await seedOrderWithFiles(
      {
        phone: "+37360000055",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "SENT_TO_WORKSHOP",
        isWorkshop,
        isPrio: true,
        price: 777,
        clientName: "Кафе Сводка",
      },
      [{ fileName: "s.pdf", fileUrl: `uploads/s-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    for (const [i, name] of ["Кружка MC001", "Бейджи"].entries()) {
      await prisma.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i + 1,
          productType: "custom_item",
          customItemData: { name, quantity: 12 },
          ...newLineProductionFields(o.status),
        },
      });
    }
    return o.id;
  }

  const summary = (cookie: string, orderId: string) =>
    fetch(`${baseUrl()}/api/inbox/order/${orderId}`, { headers: { Cookie: cookie } });

  beforeAll(async () => {
    admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    superadmin = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    workshop = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    const sc = await prisma.studioCustomer.create({ data: { kind: "person", personName: `IS ${nanoid(4)}` } });
    const u = await prisma.user.create({
      data: { name: `is-${Date.now()}@anvi.test`, password: "x", role: "customer", studioCustomerId: sc.id, phoneNormalized: `is-${Date.now()}` },
    });
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    customerCookie = `customer_session=${token}`;
    ids = { userId: u.id, customerId: sc.id };
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: ids.userId } });
    await prisma.studioCustomer.deleteMany({ where: { id: ids.customerId } });
    await prisma.$disconnect();
  });

  it("workshop gets the order (even a non-workshop one) but never prices or payment", async () => {
    const orderId = await seedOrder(false);
    const res = await summary(workshop, orderId);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Overview;
    expect(body.order.money).toBeUndefined();
    // The price must not leak in any form («777», 777, «777 MDL»), but a random
    // id or timestamp may contain the digits 777 by chance — so only a 777 that
    // is not part of a longer id / token / date run counts (CI flake 2026-12-18).
    const json = JSON.stringify(body);
    expect(json).not.toMatch(/(?<![\w.-])777(?![\w-])/);
    expect(json).not.toMatch(/"(price|priceMdl|money|isPaid|paid)"/i);
    expect(body.history).toEqual([]);
    expect(body.lines.map((l) => l.lineIndex)).toEqual([1, 2, 3]);
    expect(body.lines[1].name?.ru).toBe("Кружка MC001");
  });

  it("admin and super admin see the price and payment state", async () => {
    const orderId = await seedOrder(true);
    for (const cookie of [admin, superadmin]) {
      const body = (await (await summary(cookie, orderId)).json()) as Overview;
      expect(body.order.money).toEqual({ priceMdl: 777, isPaid: false });
    }
  });

  it("customers and strangers get nothing; unknown order is 404", async () => {
    const orderId = await seedOrder(true);
    expect((await summary(customerCookie, orderId)).status).toBe(401);
    expect((await fetch(`${baseUrl()}/api/inbox/order/${orderId}`)).status).toBe(401);
    expect((await summary(admin, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("inbox rows carry the order meta (lines, status, urgent)", async () => {
    const orderId = await seedOrder(true);
    const wsUser = await prisma.user.findFirstOrThrow({ where: { name: TEST_WORKSHOP.name } });
    const res = await fetch(`${baseUrl()}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ text: `@${wsUser.displayName ?? wsUser.name} глянь`, mentionedUserIds: [wsUser.id] }),
    });
    expect(res.status).toBe(201);
    const items = (await (await fetch(`${baseUrl()}/api/inbox?tab=mentions`, { headers: { Cookie: workshop } })).json())
      .items as Array<{ orderId: string; orderMeta?: { lineCount: number; status: string; urgent: boolean } }>;
    expect(items.find((i) => i.orderId === orderId)?.orderMeta).toEqual({
      lineCount: 3,
      status: "SENT_TO_WORKSHOP",
      urgent: true,
    });
    const unread = (await (await fetch(`${baseUrl()}/api/inbox?tab=unread`, { headers: { Cookie: workshop } })).json())
      .items as Array<{ orderId: string; orderMeta?: { lineCount: number } }>;
    expect(unread.find((i) => i.orderId === orderId)?.orderMeta?.lineCount).toBe(3);
  });
});
