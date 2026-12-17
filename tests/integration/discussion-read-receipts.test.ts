import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { markThreadRead } from "@/lib/comments/readReceiptsDb";
import {
  hasReadMessage,
  receiptFor,
  relevantPeople,
  type ReceiptEvent,
  type ReceiptMessage,
  type ThreadReads,
} from "@/lib/comments/readReceipts";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Msg = ReceiptMessage & { isOwn: boolean };
type Threads = { comments: Msg[]; events: ReceiptEvent[]; reads: ThreadReads };

describe.skipIf(!shouldRun)("integration: read receipts of order discussions", () => {
  let admin: string;
  let workshop: string;
  let superadmin: string;
  let ids: { admin: string; workshop: string; superadmin: string };
  let customer: { userId: string; customerId: string; cookie: string };
  const orderIds: string[] = [];

  async function seedOrder(clientId?: string): Promise<{ orderId: string; lines: string[] }> {
    const o = await seedOrderWithFiles(
      {
        phone: "+37360000098",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "NEW",
        ...(clientId ? { clientId, createdBy: customer.userId } : {}),
      },
      [{ fileName: "r.pdf", fileUrl: `uploads/r-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    for (const i of [1, 2]) {
      await prisma.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i,
          productType: "custom_item",
          customItemData: { name: `Item ${i}`, quantity: 1 },
          ...newLineProductionFields(o.status),
        },
      });
    }
    const lines = await prisma.orderLine.findMany({ where: { orderId: o.id }, orderBy: { sortOrder: "asc" } });
    return { orderId: o.id, lines: lines.map((l) => l.id) };
  }

  const post = async (cookie: string, orderId: string, body: Record<string, unknown>): Promise<Msg> => {
    const res = await fetch(`${baseUrl()}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(201);
    return res.json();
  };
  const view = async (cookie: string, orderId: string, thread?: string): Promise<Threads> => {
    const q = thread === undefined ? "" : `&view=${encodeURIComponent(thread)}`;
    const res = await fetch(`${baseUrl()}/api/orders/${orderId}/comments?threads=1${q}`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    return res.json();
  };
  const tick = () => new Promise((r) => setTimeout(r, 15));

  beforeAll(async () => {
    admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshop = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    superadmin = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const users = await prisma.user.findMany({
      where: { name: { in: [TEST_ADMIN.name, TEST_WORKSHOP.name, TEST_SUPERADMIN.name] } },
      select: { id: true, name: true },
    });
    const byName = new Map(users.map((u) => [u.name, u.id]));
    ids = {
      admin: byName.get(TEST_ADMIN.name)!,
      workshop: byName.get(TEST_WORKSHOP.name)!,
      superadmin: byName.get(TEST_SUPERADMIN.name)!,
    };
    const sc = await prisma.studioCustomer.create({ data: { kind: "company", companyName: `RR Dealer ${nanoid(4)}`, isDealer: true } });
    const u = await prisma.user.create({
      data: { name: `rr-${Date.now()}@anvi.test`, password: "x", role: "customer", studioCustomerId: sc.id, phoneNormalized: `rr-${Date.now()}` },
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

  it("a line view reads only that line; «Весь заказ» reads every thread", async () => {
    const o = await seedOrder();
    const [, line1, line2] = o.lines;
    const inLine1 = await post(admin, o.orderId, { text: "строка 1?", orderLineId: line1 });
    const inLine2 = await post(admin, o.orderId, { text: "строка 2?", orderLineId: line2 });
    const whole = await post(admin, o.orderId, { text: "общий вопрос" });
    await tick();

    // Иван opens only line 1.
    await view(workshop, o.orderId, line1);
    let th = await view(admin, o.orderId);
    expect(hasReadMessage(th.reads, ids.workshop, inLine1)).toBe(true);
    expect(hasReadMessage(th.reads, ids.workshop, inLine2)).toBe(false);
    expect(hasReadMessage(th.reads, ids.workshop, whole)).toBe(false);

    // Under Анна's message in line 2: Иван wrote nowhere yet, so add him by a message of his in line 2.
    const ivanInLine2 = await post(workshop, o.orderId, { text: "смотрю", orderLineId: line2 });
    const after = await post(admin, o.orderId, { text: "спасибо", orderLineId: line2 });
    await tick();
    th = await view(admin, o.orderId);
    const lastMsg = th.comments.find((c) => c.id === after.id)!;
    const people = relevantPeople({ msg: lastMsg, messages: th.comments, events: th.events, mode: "thread", excludeUserIds: [ids.admin] });
    expect(people.map((p) => p.userId)).toEqual([ids.workshop]);
    expect(receiptFor(lastMsg, people, th.reads)!.unread.map((p) => p.userId)).toEqual([ids.workshop]);
    // His own post marked line 2 read up to his message, not past Анна's answer.
    expect(hasReadMessage(th.reads, ids.workshop, ivanInLine2)).toBe(true);

    // Иван opens «Весь заказ»: everything is read.
    await view(workshop, o.orderId, "all");
    th = await view(admin, o.orderId);
    for (const m of [inLine1, inLine2, whole, after]) expect(hasReadMessage(th.reads, ids.workshop, m)).toBe(true);
    const r = receiptFor(lastMsg, people, th.reads)!;
    expect(r.read.map((p) => p.name)).toEqual(["Иван"]);
    expect(r.unread).toEqual([]);
    expect(r.lastReadAt).not.toBeNull();
  });

  it("a load without view= (old panel, hidden tab) leaves receipts alone but still reads the order (badges)", async () => {
    const o = await seedOrder();
    await post(admin, o.orderId, { text: "q" });
    await view(superadmin, o.orderId);
    expect(await prisma.commentThreadRead.count({ where: { orderId: o.orderId, userId: ids.superadmin } })).toBe(0);
    // The per-order watermark of the unread badges moves as before.
    expect(await prisma.commentRead.count({ where: { orderId: o.orderId, userId: ids.superadmin } })).toBe(1);
  });

  it("a line that is not in the order counts as «Весь заказ»", async () => {
    const o = await seedOrder();
    const other = await seedOrder();
    await view(superadmin, o.orderId, other.lines[1]);
    const rows = await prisma.commentThreadRead.findMany({ where: { orderId: o.orderId, userId: ids.superadmin } });
    expect(rows.map((r) => [r.threadKey, r.orderLineId])).toEqual([["", null]]);
  });

  it("a message with @mentions shows the mentioned people's status", async () => {
    const o = await seedOrder();
    const line = o.lines[1];
    const m = await post(admin, o.orderId, { text: "@Иван проверь макет", orderLineId: line, mentionedUserIds: [ids.workshop] });
    await tick();
    let th = await view(admin, o.orderId);
    const msg = th.comments.find((c) => c.id === m.id)!;
    const people = relevantPeople({ msg, messages: th.comments, events: th.events, mode: "mentions" });
    expect(people.map((p) => p.userId)).toEqual([ids.workshop]);
    expect(receiptFor(msg, people, th.reads)!.read).toEqual([]);

    // Viewing another line does not count.
    await view(workshop, o.orderId, o.lines[2]);
    th = await view(admin, o.orderId);
    expect(receiptFor(msg, people, th.reads)!.read).toEqual([]);

    await view(workshop, o.orderId, line);
    th = await view(admin, o.orderId);
    expect(receiptFor(msg, people, th.reads)!.read.map((p) => p.userId)).toEqual([ids.workshop]);
  });

  it("@цех expands to every workshop user", async () => {
    const o = await seedOrder();
    const m = await post(admin, o.orderId, { text: "@цех готово?" });
    const th = await view(admin, o.orderId);
    const msg = th.comments.find((c) => c.id === m.id)!;
    const workshopIds = (await prisma.user.findMany({ where: { role: "workshop" }, select: { id: true } })).map((u) => u.id);
    const people = relevantPeople({ msg, messages: th.comments, events: th.events, mode: "mentions" });
    expect(people.map((p) => p.userId).sort()).toEqual(workshopIds.sort());
  });

  it("reads never move back; the NULL line has one row per user (unique + CHECK)", async () => {
    const o = await seedOrder();
    const now = new Date();
    await markThreadRead(prisma, { orderId: o.orderId, userId: ids.superadmin, orderLineId: null, at: now });
    await markThreadRead(prisma, { orderId: o.orderId, userId: ids.superadmin, orderLineId: null, at: new Date(now.getTime() - 60_000) });
    const rows = await prisma.commentThreadRead.findMany({ where: { orderId: o.orderId, userId: ids.superadmin } });
    expect(rows).toHaveLength(1);
    expect(rows[0].readAt.getTime()).toBe(now.getTime());
    // A second «Весь заказ» row for the same user is refused.
    await expect(
      prisma.commentThreadRead.create({ data: { orderId: o.orderId, userId: ids.superadmin, threadKey: "" } }),
    ).rejects.toThrow();
    // threadKey must mirror the line.
    await expect(
      prisma.commentThreadRead.create({ data: { orderId: o.orderId, userId: ids.superadmin, orderLineId: o.lines[1], threadKey: "" } }),
    ).rejects.toThrow();
    // A deleted line takes its reads with it.
    await markThreadRead(prisma, { orderId: o.orderId, userId: ids.superadmin, orderLineId: o.lines[2], at: now });
    await prisma.orderLine.delete({ where: { id: o.lines[2] } });
    expect(await prisma.commentThreadRead.count({ where: { orderId: o.orderId, threadKey: o.lines[2] } })).toBe(0);
  });

  it("migration backfill: old comment_reads become reads of every thread with the same time", async () => {
    const o = await seedOrder();
    await post(admin, o.orderId, { text: "a", orderLineId: o.lines[1] });
    await post(admin, o.orderId, { text: "b" });
    const oldRead = new Date(Date.now() - 3_600_000);
    const sql = readFileSync(
      path.join(process.cwd(), "prisma/migrations/20261218120000_comment_thread_reads/migration.sql"),
      "utf8",
    );
    const backfill = sql
      .slice(sql.indexOf("-- Backfill"))
      .split(";")
      .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
      .filter((s) => s.startsWith("INSERT"));
    expect(backfill).toHaveLength(2);
    class Rollback extends Error {}
    let seen: { threadKey: string; readAt: Date }[] = [];
    await expect(
      prisma.$transaction(async (tx) => {
        // As before the release: only the per-order watermark exists for this order.
        await tx.commentThreadRead.deleteMany({ where: { orderId: o.orderId } });
        await tx.commentRead.upsert({
          where: { orderId_userId: { orderId: o.orderId, userId: ids.superadmin } },
          update: { readAt: oldRead },
          create: { orderId: o.orderId, userId: ids.superadmin, readAt: oldRead },
        });
        for (const stmt of backfill) await tx.$executeRawUnsafe(stmt);
        seen = await tx.commentThreadRead.findMany({
          where: { orderId: o.orderId, userId: ids.superadmin },
          select: { threadKey: true, readAt: true },
        });
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(seen.map((r) => r.threadKey).sort()).toEqual(["", o.lines[1]].sort());
    for (const r of seen) expect(r.readAt.getTime()).toBe(oldRead.getTime());
  });

  it("customers never reach the staff discussion or its receipts", async () => {
    const o = await seedOrder(customer.customerId);
    const res = await fetch(`${baseUrl()}/api/orders/${o.orderId}/comments?threads=1&view=all`, {
      headers: { Cookie: customer.cookie },
    });
    expect(res.status).toBe(401);
  });

  it("client chat: «Прочитано клиентом» / «Прочитано студией», no staff names, seen=0 keeps it unread", async () => {
    const o = await seedOrder(customer.customerId);
    const staffMsg = async () => {
      const r = await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ text: "Макет готов" }),
      });
      expect(r.status).toBe(201);
      return r.json() as Promise<{ createdAt: string }>;
    };
    const staffView = async () =>
      (await (await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages?receipt=1`, { headers: { Cookie: admin } })).json()) as {
        messages: unknown[];
        receipt: Record<string, string | null>;
      };
    const dealerView = async (q = "") => {
      const r = await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages?receipt=1${q}`, {
        headers: { Cookie: customer.cookie },
      });
      expect(r.status).toBe(200);
      return (await r.json()) as { messages: unknown[]; receipt: Record<string, string | null> };
    };

    const sent = await staffMsg();
    await tick();
    expect((await staffView()).receipt).toEqual({ clientReadAt: null });

    // The chat is below the fold: loading it does not read it.
    const hidden = await dealerView("&seen=0");
    expect(hidden.messages).toHaveLength(1);
    expect((await staffView()).receipt.clientReadAt).toBeNull();

    // On screen: read.
    await dealerView();
    const clientReadAt = (await staffView()).receipt.clientReadAt!;
    expect(Date.parse(clientReadAt)).toBeGreaterThanOrEqual(Date.parse(sent.createdAt));

    // The dealer answers; the studio has not looked since.
    const reply = await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify({ text: "Спасибо" }),
    });
    const replied = (await reply.json()) as { createdAt: string };
    await tick();
    let d = await dealerView();
    expect(Object.keys(d.receipt)).toEqual(["studioReadAt"]);
    expect(Date.parse(d.receipt.studioReadAt!)).toBeLessThan(Date.parse(replied.createdAt));
    // Never staff names in the receipt.
    expect(JSON.stringify(d.receipt)).not.toMatch(/Анна|Иван|admin/);

    await staffView();
    d = await dealerView();
    expect(Date.parse(d.receipt.studioReadAt!)).toBeGreaterThanOrEqual(Date.parse(replied.createdAt));

    // Without receipt=1 both routes still answer the bare list (old clients).
    const bare = await (await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages`, { headers: { Cookie: customer.cookie } })).json();
    expect(Array.isArray(bare)).toBe(true);
    const bareStaff = await (await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages`, { headers: { Cookie: admin } })).json();
    expect(Array.isArray(bareStaff)).toBe(true);
  });
});
