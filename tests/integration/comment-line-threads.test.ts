import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { baseUrl, login, TEST_ADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Comment = { id: string; orderLineId: string | null };
type Threads = {
  comments: Comment[];
  lines: { id: string; position: number; total: number; typeKey: string | null; name: { ru: string } | null }[];
  events: { id: string; orderLineId: string; kind: string; auto: boolean; byName: string | null }[];
};

describe.skipIf(!shouldRun)("integration: staff discussion threads per order line", () => {
  let admin: string;
  let workshop: string;
  let customerCookie: string;
  let customerIds: { userId: string; customerId: string };
  const orderIds: string[] = [];

  /** Order with 3 lines (paper print + 2 custom items); returns ids in line order. */
  async function seedOrder(): Promise<{ orderId: string; lines: string[] }> {
    const o = await seedOrderWithFiles(
      { phone: "+37360000099", publicToken: nanoid(21), expiresAt: new Date(Date.now() + 86_400_000), status: "NEW" },
      [{ fileName: "t.pdf", fileUrl: `uploads/t-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    for (const [i, name] of [
      [1, "Кружка MC001"],
      [2, "Визитки"],
    ] as const) {
      await prisma.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i,
          productType: "custom_item",
          customItemData: { name, quantity: 1 },
          ...newLineProductionFields(o.status),
        },
      });
    }
    const lines = await prisma.orderLine.findMany({ where: { orderId: o.id }, orderBy: { sortOrder: "asc" } });
    return { orderId: o.id, lines: lines.map((l) => l.id) };
  }

  const post = (cookie: string, orderId: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl()}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const threads = async (cookie: string, orderId: string): Promise<Threads> =>
    (await fetch(`${baseUrl()}/api/orders/${orderId}/comments?threads=1`, { headers: { Cookie: cookie } })).json();
  const act = (cookie: string, orderId: string, lineId: string, action: string) =>
    fetch(`${baseUrl()}/api/orders/${orderId}/comment-threads/${lineId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ action }),
    });

  beforeAll(async () => {
    admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshop = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    const sc = await prisma.studioCustomer.create({ data: { kind: "person", personName: `LT ${nanoid(4)}` } });
    const u = await prisma.user.create({
      data: { name: `lt-${Date.now()}@anvi.test`, password: "x", role: "customer", studioCustomerId: sc.id, phoneNormalized: `lt-${Date.now()}` },
    });
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    customerCookie = `customer_session=${token}`;
    customerIds = { userId: u.id, customerId: sc.id };
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: customerIds.userId } });
    await prisma.studioCustomer.deleteMany({ where: { id: customerIds.customerId } });
    await prisma.$disconnect();
  });

  it("posts into a line thread; a line of another order is refused", async () => {
    const a = await seedOrder();
    const b = await seedOrder();
    const res = await post(admin, a.orderId, { text: "Кружка: какой цвет?", orderLineId: a.lines[1] });
    expect(res.status).toBe(201);
    expect((await res.json()).orderLineId).toBe(a.lines[1]);
    expect((await post(admin, a.orderId, { text: "x", orderLineId: b.lines[0] })).status).toBe(400);
    expect((await post(admin, a.orderId, { text: "x", orderLineId: "nope" })).status).toBe(400);
    // No line = «Весь заказ».
    expect((await (await post(admin, a.orderId, { text: "общий вопрос" })).json()).orderLineId).toBeNull();

    const th = await threads(workshop, a.orderId);
    expect(th.lines.map((l) => [l.position, l.total])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(th.lines[1].name?.ru).toBe("Кружка MC001");
    expect(th.comments.map((c) => c.orderLineId)).toEqual([a.lines[1], null]);
  });

  it("a reply stays in the original's thread", async () => {
    const a = await seedOrder();
    const original = await (await post(admin, a.orderId, { text: "Визитки: тираж?", orderLineId: a.lines[2] })).json();
    // The client asks for «Весь заказ», the server keeps the original's line.
    const reply = await (await post(workshop, a.orderId, { text: "500", replyToId: original.id, orderLineId: null })).json();
    expect(reply.orderLineId).toBe(a.lines[2]);
  });

  it("resolve / reopen, a new message reopens automatically; «Весь заказ» has no state", async () => {
    const a = await seedOrder();
    const line = a.lines[1];
    await post(admin, a.orderId, { text: "q", orderLineId: line });
    const r1 = await act(workshop, a.orderId, line, "resolve");
    expect(r1.status).toBe(200);
    expect((await r1.json()).changed).toBe(true);
    // Pressing again changes nothing.
    expect((await (await act(workshop, a.orderId, line, "resolve")).json()).changed).toBe(false);

    let th = await threads(admin, a.orderId);
    expect(th.events.map((e) => [e.kind, e.auto])).toEqual([["resolved", false]]);

    // A new message reopens it, logged as by its author.
    await post(admin, a.orderId, { text: "ещё вопрос", orderLineId: line });
    th = await threads(admin, a.orderId);
    expect(th.events.map((e) => [e.kind, e.auto])).toEqual([
      ["resolved", false],
      ["reopened", true],
    ]);

    // Manual reopen after a resolve.
    await act(admin, a.orderId, line, "resolve");
    expect((await (await act(admin, a.orderId, line, "reopen")).json()).changed).toBe(true);
    // Bad input.
    expect((await act(admin, a.orderId, line, "delete")).status).toBe(400);
    const b = await seedOrder();
    expect((await act(admin, a.orderId, b.lines[0], "resolve")).status).toBe(404);
  });

  it("customers can neither read the threads nor resolve them", async () => {
    const a = await seedOrder();
    expect((await fetch(`${baseUrl()}/api/orders/${a.orderId}/comments?threads=1`, { headers: { Cookie: customerCookie } })).status).toBe(401);
    expect((await act(customerCookie, a.orderId, a.lines[0], "resolve")).status).toBe(401);
    expect((await post(customerCookie, a.orderId, { text: "x", orderLineId: a.lines[0] })).status).toBe(401);
  });

  it("a deleted line's messages fall back to «Весь заказ», its state goes", async () => {
    const a = await seedOrder();
    const msg = await (await post(admin, a.orderId, { text: "про визитки", orderLineId: a.lines[2] })).json();
    await act(admin, a.orderId, a.lines[2], "resolve");
    await prisma.orderLine.delete({ where: { id: a.lines[2] } });
    const th = await threads(admin, a.orderId);
    expect(th.comments.find((c) => c.id === msg.id)?.orderLineId).toBeNull();
    expect(th.events).toEqual([]);
    expect(th.lines).toHaveLength(2);
  });

  it("orders list and inbox know the line threads", async () => {
    const a = await seedOrder();
    const wsUser = await prisma.user.findFirstOrThrow({ where: { name: TEST_WORKSHOP.name } });
    const wsName = wsUser.displayName ?? wsUser.name;
    await post(admin, a.orderId, { text: `@${wsName} глянь кружку`, mentionedUserIds: [wsUser.id], orderLineId: a.lines[1] });
    await act(admin, a.orderId, a.lines[2], "resolve"); // no messages: no chip
    await post(admin, a.orderId, { text: "визитки ок", orderLineId: a.lines[2] });
    await act(admin, a.orderId, a.lines[2], "resolve");

    const orderNumber = (await prisma.order.findUniqueOrThrow({ where: { id: a.orderId } })).orderNumber;
    const list = await (await fetch(`${baseUrl()}/api/orders?search=${orderNumber}`, { headers: { Cookie: admin } })).json();
    const o = (list.orders as Array<{ id: string; lineThreads?: Record<string, { count: number; resolved: boolean }> }>).find(
      (x) => x.id === a.orderId,
    );
    expect(o?.lineThreads).toEqual({
      [a.lines[1]]: { count: 1, resolved: false },
      [a.lines[2]]: { count: 1, resolved: true },
    });

    const inbox = await (await fetch(`${baseUrl()}/api/inbox?tab=mentions`, { headers: { Cookie: workshop } })).json();
    const row = (inbox.items as Array<{ orderId: string; orderLineId?: string; line?: { position: number } }>).find(
      (i) => i.orderId === a.orderId,
    );
    expect(row?.orderLineId).toBe(a.lines[1]);
    expect(row?.line?.position).toBe(2);
  });

  it("parallel presses and messages log one event each, never duplicates", async () => {
    const a = await seedOrder();
    const line = a.lines[1];
    await post(admin, a.orderId, { text: "q", orderLineId: line });
    const presses = await Promise.all(Array.from({ length: 8 }, () => act(admin, a.orderId, line, "resolve")));
    expect(presses.every((r) => r.status === 200)).toBe(true);
    expect(await prisma.commentThreadEvent.count({ where: { orderLineId: line } })).toBe(1);

    // Several messages at once into the resolved thread: one auto-reopen.
    const msgs = await Promise.all(
      Array.from({ length: 5 }, (_, i) => post(workshop, a.orderId, { text: `m${i}`, orderLineId: line })),
    );
    expect(msgs.every((r) => r.status === 201)).toBe(true);
    const ev = await prisma.commentThreadEvent.findMany({ where: { orderLineId: line }, orderBy: { createdAt: "asc" } });
    expect(ev.map((e) => [e.kind, e.auto])).toEqual([
      ["resolved", false],
      ["reopened", true],
    ]);
    // Mixed resolve / reopen storm: the log always alternates.
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => act(i % 2 ? workshop : admin, a.orderId, line, i % 2 ? "reopen" : "resolve")),
    );
    const all = await prisma.commentThreadEvent.findMany({ where: { orderLineId: line }, orderBy: { createdAt: "asc" } });
    for (let i = 1; i < all.length; i++) expect(all[i].kind).not.toBe(all[i - 1].kind);
    // Events carry ids (stable keys in the panel).
    const th = await threads(admin, a.orderId);
    expect(new Set(th.events.map((e) => e.id)).size).toBe(th.events.length);
  });

  it("sheet products are labelled by their type, never by the paper", async () => {
    const a = await seedOrder();
    const paper = await prisma.sheetPaper.findFirst({ select: { id: true, name: true } });
    const bc = await prisma.orderLine.create({
      data: {
        orderId: a.orderId,
        sortOrder: 5,
        productType: "business_card",
        ...(paper ? { sheetPaperId: paper.id } : {}),
        ...newLineProductionFields("NEW"),
      },
    });
    const th = await threads(admin, a.orderId);
    const line = th.lines.find((l) => l.id === bc.id);
    expect(line?.typeKey).toBe("business_card");
    expect(line?.name).toBeNull();
    // The poll answer carries no raw line JSON.
    expect(Object.keys(line ?? {}).sort()).toEqual(["id", "name", "position", "total", "typeKey"]);
  });

  it("a message to a line that was just removed gets a clean 400", async () => {
    const a = await seedOrder();
    await prisma.orderLine.delete({ where: { id: a.lines[2] } });
    expect((await post(admin, a.orderId, { text: "x", orderLineId: a.lines[2] })).status).toBe(400);
  });
});
