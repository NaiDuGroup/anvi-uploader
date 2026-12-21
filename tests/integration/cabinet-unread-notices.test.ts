import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { baseUrl, login, TEST_ADMIN } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Unread = {
  totalUnread: number;
  unreadOrders: { orderId: string; orderNumber: number; snippet: string; photoCount: number; createdAt: string; count: number }[];
};

describe.skipIf(!shouldRun)("integration: cabinet notices of new studio messages", () => {
  let admin: string;
  let adminName: string;
  let customer: { userId: string; customerId: string; cookie: string };
  const orderIds: string[] = [];

  async function seedOrder(): Promise<{ id: string; orderNumber: number }> {
    const o = await seedOrderWithFiles(
      {
        phone: "+37360000096",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "NEW",
        clientId: customer.customerId,
        createdBy: customer.userId,
      },
      [{ fileName: "n.pdf", fileUrl: `uploads/n-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    return { id: o.id, orderNumber: o.orderNumber };
  }
  const staffSays = async (orderId: string, text: string) => {
    const r = await fetch(`${baseUrl()}/api/orders/${orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ text }),
    });
    expect(r.status).toBe(201);
  };
  const unread = async (): Promise<Unread> => {
    const r = await fetch(`${baseUrl()}/api/cabinet/unread`, { headers: { Cookie: customer.cookie } });
    expect(r.status).toBe(200);
    return r.json();
  };

  beforeAll(async () => {
    admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const a = await prisma.user.findFirstOrThrow({ where: { name: TEST_ADMIN.name }, select: { name: true, displayName: true } });
    adminName = a.displayName ?? a.name;
    const sc = await prisma.studioCustomer.create({ data: { kind: "company", companyName: `UN Dealer ${nanoid(4)}`, isDealer: true } });
    const u = await prisma.user.create({
      data: { name: `un-${Date.now()}@anvi.test`, password: "x", role: "customer", studioCustomerId: sc.id, phoneNormalized: `un-${Date.now()}` },
    });
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    customer = { userId: u.id, customerId: sc.id, cookie: `customer_session=${token}` };
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: customer.userId } });
    await prisma.studioCustomer.deleteMany({ where: { id: customer.customerId } });
    await prisma.$disconnect();
  });

  it("per order: the newest unread studio message as a snippet, the count — never who wrote it", async () => {
    const a = await seedOrder();
    const b = await seedOrder();
    await staffSays(a.id, "Первое сообщение");
    await new Promise((r) => setTimeout(r, 20));
    await staffSays(a.id, `Макет готов, посмотрите, пожалуйста. ${"очень длинный текст ".repeat(10)}`);
    await staffSays(b.id, "Счёт выставлен");

    const u = await unread();
    expect(u.totalUnread).toBe(3);
    const rowA = u.unreadOrders.find((o) => o.orderId === a.id)!;
    expect(rowA.orderNumber).toBe(a.orderNumber);
    expect(rowA.count).toBe(2);
    expect(rowA.snippet.startsWith("Макет готов")).toBe(true);
    expect(rowA.snippet.length).toBeLessThanOrEqual(80);
    expect(rowA.snippet.endsWith("…")).toBe(true);
    // Newest order first.
    expect(u.unreadOrders[0].orderId).toBe(b.id);
    // Never a staff name anywhere in the answer.
    expect(JSON.stringify(u)).not.toContain(adminName);
  });

  it("internal staff comments are never counted or shown", async () => {
    const o = await seedOrder();
    const before = await unread();
    const r = await fetch(`${baseUrl()}/api/orders/${o.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ text: "внутренняя заметка: проверить файл" }),
    });
    expect(r.status).toBe(201);
    const after = await unread();
    expect(after.totalUnread).toBe(before.totalUnread);
    expect(after.unreadOrders.some((x) => x.orderId === o.id)).toBe(false);
    expect(JSON.stringify(after)).not.toContain("внутренняя заметка");
  });

  it("reading the chat clears the order from the notices; the orders list filters «unread»", async () => {
    const o = await seedOrder();
    await staffSays(o.id, "Готово к выдаче");
    let list = await (await fetch(`${baseUrl()}/api/cabinet/orders?status=unread&limit=100`, { headers: { Cookie: customer.cookie } })).json();
    expect(list.orders.map((x: { id: string }) => x.id)).toContain(o.id);
    expect(list.orders.every((x: { unreadMessageCount: number }) => x.unreadMessageCount > 0)).toBe(true);
    expect(list.summary.unreadOrderCount).toBeGreaterThanOrEqual(1);

    await fetch(`${baseUrl()}/api/cabinet/orders/${o.id}/messages?seen=1`, { headers: { Cookie: customer.cookie } });
    expect((await unread()).unreadOrders.some((x) => x.orderId === o.id)).toBe(false);
    list = await (await fetch(`${baseUrl()}/api/cabinet/orders?status=unread&limit=100`, { headers: { Cookie: customer.cookie } })).json();
    expect(list.orders.map((x: { id: string }) => x.id)).not.toContain(o.id);
  });

  it("one visibility rule: badge / notices / list agree (dealer-cancelled shown, unpaid shop orders hidden)", async () => {
    const cancelled = await seedOrder();
    const shopUnpaid = await seedOrder();
    await staffSays(cancelled.id, "Заказ отменён по вашей просьбе");
    await staffSays(shopUnpaid.id, "Ждём оплату");
    await prisma.order.update({ where: { id: cancelled.id }, data: { cancelledAt: new Date(), deletedAt: new Date() } });
    await prisma.order.update({ where: { id: shopUnpaid.id }, data: { source: "shop", paymentStatus: "pending" } });

    const u = await unread();
    const ids = u.unreadOrders.map((o) => o.orderId);
    expect(ids).toContain(cancelled.id);
    expect(ids).not.toContain(shopUnpaid.id);

    const list = await (await fetch(`${baseUrl()}/api/cabinet/orders?status=unread&limit=100`, { headers: { Cookie: customer.cookie } })).json();
    const listIds = list.orders.map((x: { id: string }) => x.id);
    expect(listIds).toContain(cancelled.id);
    expect(listIds).not.toContain(shopUnpaid.id);
    // The same orders, the same counts: badge total = sum of the list's unread chips.
    const listTotal = list.orders.reduce((s: number, x: { unreadMessageCount: number }) => s + x.unreadMessageCount, 0);
    expect(u.totalUnread).toBe(listTotal);
    expect(list.summary.unreadOrderCount).toBe(u.unreadOrders.length);
  });

  it("a photo-only studio message: empty snippet + photo count (the client shows «Фото»)", async () => {
    const o = await seedOrder();
    const m = await prisma.clientMessage.create({
      data: { orderId: o.id, userId: (await prisma.user.findFirstOrThrow({ where: { name: TEST_ADMIN.name } })).id, text: "" },
    });
    await prisma.messageAttachment.create({
      data: {
        orderId: o.id,
        channel: "client",
        clientMessageId: m.id,
        storageKey: `discussions/${o.id}/client/${nanoid(8)}.jpg`,
        fileName: "p.jpg",
        mime: "image/jpeg",
        sizeBytes: 10,
      },
    });
    const row = (await unread()).unreadOrders.find((x) => x.orderId === o.id)!;
    expect(row.snippet).toBe("");
    expect(row.photoCount).toBe(1);
  });
});
