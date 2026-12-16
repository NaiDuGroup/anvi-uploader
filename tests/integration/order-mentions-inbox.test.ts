import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { baseUrl, login, TEST_ADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Staff = { id: string; name: string; role: string };
type CommentDTO = {
  id: string;
  text: string;
  userId: string;
  mentions: { userId: string; name: string }[];
  mentionsMe: boolean;
  replyTo: { id: string | null; userName: string | null; snippet: string | null; deleted: boolean } | null;
};
type InboxItem = { key: string; orderId: string; unread: boolean; channel: string; tab: string };

describe.skipIf(!shouldRun)("integration: order comment mentions + Входящие", () => {
  let adminCookie: string;
  let workshopCookie: string;
  let admin: Staff;
  let workshop: Staff;
  let customer: { customerId: string; userId: string; cookie: string };
  const orderIds: string[] = [];

  async function seedOrder(clientId?: string, createdBy?: string): Promise<string> {
    const order = await seedOrderWithFiles(
      {
        phone: "+37360000077",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "NEW",
        ...(clientId ? { clientId } : {}),
        ...(createdBy ? { createdBy } : {}),
      },
      [{ fileName: "m.pdf", fileUrl: `uploads/m-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(order.id);
    return order.id;
  }

  async function post(cookie: string, orderId: string, body: Record<string, unknown>) {
    return fetch(`${baseUrl()}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  }

  async function counts(cookie: string): Promise<{ mentions: number; dealers: number }> {
    const res = await fetch(`${baseUrl()}/api/inbox/counts`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    return res.json();
  }

  async function inbox(cookie: string, tab: string): Promise<InboxItem[]> {
    const res = await fetch(`${baseUrl()}/api/inbox?tab=${tab}`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    return (await res.json()).items;
  }

  beforeAll(async () => {
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshopCookie = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    const res = await fetch(`${baseUrl()}/api/comments/mentionable`, { headers: { Cookie: adminCookie } });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { staff: Staff[]; meId: string };
    admin = data.staff.find((s) => s.id === data.meId)!;
    const wsUser = await prisma.user.findFirstOrThrow({ where: { name: TEST_WORKSHOP.name } });
    workshop = data.staff.find((s) => s.id === wsUser.id)!;
    expect(admin).toBeTruthy();
    expect(workshop).toBeTruthy();
    expect(data.staff.every((s) => ["admin", "superadmin", "workshop"].includes(s.role))).toBe(true);

    const sc = await prisma.studioCustomer.create({ data: { kind: "person", personName: `MI Dealer ${nanoid(4)}` } });
    const u = await prisma.user.create({
      data: {
        name: `mi-${Date.now()}@anvi.test`,
        password: "unused-direct-session",
        role: "customer",
        studioCustomerId: sc.id,
        phoneNormalized: `mi-${Date.now()}`,
      },
    });
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    customer = { customerId: sc.id, userId: u.id, cookie: `customer_session=${token}` };
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    if (customer) {
      await prisma.user.deleteMany({ where: { id: customer.userId } });
      await prisma.studioCustomer.deleteMany({ where: { id: customer.customerId } });
    }
    await prisma.$disconnect();
  });

  it("customers cannot read, post or list mentionable staff", async () => {
    const orderId = await seedOrder();
    for (const url of [`/api/orders/${orderId}/comments`, "/api/comments/mentionable", "/api/inbox", "/api/inbox/counts"]) {
      const res = await fetch(`${baseUrl()}${url}`, { headers: { Cookie: customer.cookie } });
      expect(res.status).toBe(401);
    }
    const res = await post(customer.cookie, orderId, { text: "hi" });
    expect(res.status).toBe(401);
  });

  it("a mention reaches the other user's counter, inbox and order chip; opening marks it seen", async () => {
    const orderId = await seedOrder();
    // The workshop user starts from a clean slate for this order.
    const before = await counts(workshopCookie);

    const res = await post(adminCookie, orderId, {
      text: `@${workshop.name} проверь макет, @${admin.name} тоже`,
      mentionedUserIds: [workshop.id, admin.id, customer.userId, "not-a-user"],
    });
    expect(res.status).toBe(201);
    const msg = (await res.json()) as CommentDTO;
    // Self and the customer are dropped by the server.
    expect(msg.mentions.map((m) => m.userId)).toEqual([workshop.id]);
    expect(msg.mentionsMe).toBe(false);

    const after = await counts(workshopCookie);
    expect(after.mentions).toBe(before.mentions + 1);
    const items = await inbox(workshopCookie, "mentions");
    const row = items.find((i) => i.orderId === orderId);
    expect(row?.unread).toBe(true);
    expect(row?.channel).toBe("comments");

    const orderNumber = (await prisma.order.findUniqueOrThrow({ where: { id: orderId } })).orderNumber;
    const list = await fetch(`${baseUrl()}/api/orders?search=${orderNumber}`, { headers: { Cookie: workshopCookie } });
    expect(list.ok).toBe(true);
    const body = await list.json();
    const o = (body.orders as Array<{ id: string; hasUnseenMention?: boolean }>).find((x) => x.id === orderId);
    expect(o?.hasUnseenMention).toBe(true);

    // Opening the thread = seen.
    const open = await fetch(`${baseUrl()}/api/orders/${orderId}/comments`, { headers: { Cookie: workshopCookie } });
    const thread = (await open.json()) as CommentDTO[];
    expect(thread.find((c) => c.id === msg.id)?.mentionsMe).toBe(true);
    expect((await counts(workshopCookie)).mentions).toBe(before.mentions);
    const seenRow = (await inbox(workshopCookie, "mentions")).find((i) => i.orderId === orderId);
    expect(seenRow?.unread).toBe(false);
  });

  it("reply quotes the original and auto-mentions its author; deleting the original keeps «deleted»", async () => {
    const orderId = await seedOrder();
    const original = (await (await post(adminCookie, orderId, { text: "Какой цвет нити?" })).json()) as CommentDTO;
    const before = await counts(adminCookie);
    const replyRes = await post(workshopCookie, orderId, { text: "Белый", replyToId: original.id });
    expect(replyRes.status).toBe(201);
    const reply = (await replyRes.json()) as CommentDTO;
    expect(reply.replyTo?.id).toBe(original.id);
    expect(reply.replyTo?.snippet).toBe("Какой цвет нити?");
    expect(reply.mentions.map((m) => m.userId)).toEqual([admin.id]);
    expect((await counts(adminCookie)).mentions).toBe(before.mentions + 1);

    // Reply to a message of another order is refused.
    const otherOrder = await seedOrder();
    expect((await post(workshopCookie, otherOrder, { text: "x", replyToId: original.id })).status).toBe(400);

    const del = await fetch(`${baseUrl()}/api/orders/${orderId}/comments/${original.id}`, {
      method: "DELETE",
      headers: { Cookie: adminCookie },
    });
    expect(del.status).toBe(200);
    const thread = (await (await fetch(`${baseUrl()}/api/orders/${orderId}/comments`, { headers: { Cookie: adminCookie } })).json()) as CommentDTO[];
    const r = thread.find((c) => c.id === reply.id);
    expect(r?.replyTo?.deleted).toBe(true);
    expect(r?.replyTo?.userName).toBe(admin.name);
  });

  it("editing re-computes mentions", async () => {
    const orderId = await seedOrder();
    const msg = (await (await post(adminCookie, orderId, { text: "без упоминаний" })).json()) as CommentDTO;
    expect(msg.mentions).toEqual([]);
    const patch = async (text: string, ids: string[]) =>
      (await (
        await fetch(`${baseUrl()}/api/orders/${orderId}/comments/${msg.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: adminCookie },
          body: JSON.stringify({ text, mentionedUserIds: ids }),
        })
      ).json()) as CommentDTO;
    expect((await patch(`@${workshop.name} глянь`, [workshop.id])).mentions.map((m) => m.userId)).toEqual([workshop.id]);
    expect((await patch("уже не надо", [workshop.id])).mentions).toEqual([]);
    expect(await prisma.commentMention.count({ where: { commentId: msg.id } })).toBe(0);
  });

  it("a client message waits in «Дилеры ждут ответа» until read / answered", async () => {
    const orderId = await seedOrder(customer.customerId, customer.userId);
    const cm = await fetch(`${baseUrl()}/api/cabinet/orders/${orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify({ text: "Когда будет готово?" }),
    });
    expect(cm.status).toBe(201);
    const row = (await inbox(adminCookie, "dealers")).find((i) => i.orderId === orderId);
    expect(row?.unread).toBe(true);
    expect(row?.channel).toBe("client");
    expect((await inbox(adminCookie, "unread")).some((i) => i.orderId === orderId)).toBe(true);
    const before = await counts(adminCookie);

    await fetch(`${baseUrl()}/api/orders/${orderId}/messages`, { headers: { Cookie: adminCookie } });
    expect((await counts(adminCookie)).dealers).toBe(before.dealers - 1);
    expect((await inbox(adminCookie, "dealers")).find((i) => i.orderId === orderId)?.unread).toBe(false);

    await fetch(`${baseUrl()}/api/orders/${orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ text: "Завтра" }),
    });
    expect((await inbox(adminCookie, "dealers")).some((i) => i.orderId === orderId)).toBe(false);
  });
});
