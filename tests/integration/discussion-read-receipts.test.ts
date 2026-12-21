import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { readFileSync } from "fs";
import path from "path";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { moveThreadWatermark } from "@/lib/comments/readReceiptsDb";
import {
  hasReadMessage,
  receiptFor,
  relevantPeople,
  type ReceiptEvent,
  type ReceiptMessage,
  type FirstSeen,
  type ThreadReads,
} from "@/lib/comments/readReceipts";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

type Msg = ReceiptMessage & { isOwn: boolean };
type Threads = { comments: Msg[]; events: ReceiptEvent[]; reads: ThreadReads; firstSeen: FirstSeen };

describe.skipIf(!shouldRun)("integration: read receipts of order discussions", () => {
  let admin: string;
  let workshop: string;
  let superadmin: string;
  let ids: { admin: string; workshop: string; superadmin: string };
  /** The workshop user's shown name (`displayName ?? name`): «Иван» locally, the login on CI. */
  let workshopName: string;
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
  const view = async (cookie: string, orderId: string, thread?: string, through?: string): Promise<Threads> => {
    const q =
      (thread === undefined ? "" : `&view=${encodeURIComponent(thread)}`) +
      (through ? `&through=${encodeURIComponent(through)}` : "");
    const res = await fetch(`${baseUrl()}/api/orders/${orderId}/comments?threads=1${q}`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    return res.json();
  };
  const tick = () => new Promise((r) => setTimeout(r, 15));
  const rowsOf = (orderId: string, userId: string) =>
    prisma.$queryRaw<Array<{ thread_key: string; seen_through: Date; read_at: Date; xmin: string }>>`
      SELECT thread_key, seen_through, read_at, xmin::text AS xmin FROM comment_thread_reads
      WHERE order_id = ${orderId} AND user_id = ${userId} ORDER BY thread_key`;

  beforeAll(async () => {
    admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshop = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    superadmin = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const users = await prisma.user.findMany({
      where: { name: { in: [TEST_ADMIN.name, TEST_WORKSHOP.name, TEST_SUPERADMIN.name] } },
      select: { id: true, name: true, displayName: true },
    });
    const byName = new Map(users.map((u) => [u.name, u.id]));
    const ws = users.find((u) => u.name === TEST_WORKSHOP.name)!;
    workshopName = (ws.displayName ?? ws.name).trim();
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

  it("a line view covers only that line, up to its newest message; «Весь заказ» covers every thread", async () => {
    const o = await seedOrder();
    const [, line1, line2] = o.lines;
    const inLine1 = await post(admin, o.orderId, { text: "строка 1?", orderLineId: line1 });
    const inLine2 = await post(admin, o.orderId, { text: "строка 2?", orderLineId: line2 });
    const whole = await post(admin, o.orderId, { text: "общий вопрос" });
    await tick();

    // Иван opens only line 1: his watermark there = the newest line-1 message, nothing else.
    await view(workshop, o.orderId, line1);
    const rows = await rowsOf(o.orderId, ids.workshop);
    expect(rows.map((r) => [r.thread_key, r.seen_through.toISOString()])).toEqual([[line1, inLine1.createdAt]]);
    let th = await view(admin, o.orderId);
    expect(hasReadMessage(th.reads, ids.workshop, inLine1)).toBe(true);
    expect(hasReadMessage(th.reads, ids.workshop, inLine2)).toBe(false);
    expect(hasReadMessage(th.reads, ids.workshop, whole)).toBe(false);

    // Under Анна's last message in line 2: Иван (he wrote there) has not seen it.
    await post(workshop, o.orderId, { text: "смотрю", orderLineId: line2 });
    const after = await post(admin, o.orderId, { text: "спасибо", orderLineId: line2 });
    await tick();
    th = await view(admin, o.orderId);
    const lastMsg = th.comments.find((c) => c.id === after.id)!;
    const people = relevantPeople({ msg: lastMsg, messages: th.comments, events: th.events, mode: "thread", excludeUserIds: [ids.admin] });
    expect(people.map((p) => p.userId)).toEqual([ids.workshop]);
    expect(receiptFor(lastMsg, people, th.reads)!.unread.map((p) => p.userId)).toEqual([ids.workshop]);

    // Иван opens «Весь заказ»: everything is seen.
    await view(workshop, o.orderId, "all");
    th = await view(admin, o.orderId);
    for (const m of [inLine1, inLine2, whole, after]) expect(hasReadMessage(th.reads, ids.workshop, m)).toBe(true);
    const r = receiptFor(lastMsg, people, th.reads)!;
    expect(r.read.map((p) => p.name)).toEqual([workshopName]);
    expect(r.unread).toEqual([]);
  });

  it("watermark, not «now»: a message committed after the load (older than the load time) is not seen", async () => {
    const o = await seedOrder();
    const line = o.lines[1];
    const m1 = await post(admin, o.orderId, { text: "первое", orderLineId: line });
    await tick();
    const beforeView = new Date();
    await tick();
    await view(workshop, o.orderId, line);
    // A message created before the view but committed after it (a held transaction).
    const late = await prisma.comment.create({
      data: { orderId: o.orderId, userId: ids.admin, text: "поздний", orderLineId: line, createdAt: beforeView },
    });
    expect(late.createdAt.getTime()).toBeGreaterThan(Date.parse(m1.createdAt));
    const th = await view(admin, o.orderId);
    expect(hasReadMessage(th.reads, ids.workshop, m1)).toBe(true);
    expect(hasReadMessage(th.reads, ids.workshop, { createdAt: late.createdAt.toISOString(), orderLineId: line })).toBe(false);
  });

  it("`through` caps the watermark at the newest message that was on screen", async () => {
    const o = await seedOrder();
    const a = await post(admin, o.orderId, { text: "a" });
    await tick();
    const b = await post(admin, o.orderId, { text: "b" });
    await view(superadmin, o.orderId, "all", a.createdAt);
    const th = await view(admin, o.orderId);
    expect(hasReadMessage(th.reads, ids.superadmin, a)).toBe(true);
    expect(hasReadMessage(th.reads, ids.superadmin, b)).toBe(false);
  });

  it("no write when the watermark would not move; it never moves back", async () => {
    const o = await seedOrder();
    await post(admin, o.orderId, { text: "q" });
    await view(superadmin, o.orderId, "all");
    const first = await rowsOf(o.orderId, ids.superadmin);
    expect(first).toHaveLength(1);
    await tick();
    await view(superadmin, o.orderId, "all");
    await view(superadmin, o.orderId, "all");
    const again = await rowsOf(o.orderId, ids.superadmin);
    // Same row version (no UPDATE at all) and the same time shown.
    expect(again[0].xmin).toBe(first[0].xmin);
    expect(again[0].read_at.getTime()).toBe(first[0].read_at.getTime());
    // Older watermark: refused by the conditional upsert.
    const moved = await moveThreadWatermark(prisma, {
      orderId: o.orderId,
      userId: ids.superadmin,
      threadKey: "",
      seenThrough: new Date(first[0].seen_through.getTime() - 60_000),
      at: new Date(),
    });
    expect(moved).toBe(0);
    expect((await rowsOf(o.orderId, ids.superadmin))[0].seen_through.getTime()).toBe(first[0].seen_through.getTime());
  });

  it("posting (also into «Весь заказ») marks nothing; a load without view= neither — but the badge is read", async () => {
    const o = await seedOrder();
    await post(workshop, o.orderId, { text: "в линию", orderLineId: o.lines[1] });
    await post(superadmin, o.orderId, { text: "общий" });
    expect(await rowsOf(o.orderId, ids.superadmin)).toEqual([]);
    await view(superadmin, o.orderId);
    expect(await rowsOf(o.orderId, ids.superadmin)).toEqual([]);
    expect(await prisma.commentRead.count({ where: { orderId: o.orderId, userId: ids.superadmin } })).toBe(1);
  });

  it("a line that is not in the order counts as «Весь заказ»", async () => {
    const o = await seedOrder();
    const other = await seedOrder();
    await post(admin, o.orderId, { text: "q", orderLineId: o.lines[1] });
    await view(superadmin, o.orderId, other.lines[1]);
    expect((await rowsOf(o.orderId, ids.superadmin)).map((r) => r.thread_key)).toEqual([""]);
  });

  it("a deleted line keeps its watermark (its old messages are not shown as «not seen»)", async () => {
    const o = await seedOrder();
    const line = o.lines[2];
    const m = await post(admin, o.orderId, { text: "в строке", orderLineId: line });
    await view(workshop, o.orderId, line);
    await prisma.orderLine.delete({ where: { id: line } });
    const th = (await (
      await fetch(`${baseUrl()}/api/orders/${o.orderId}/comments?threads=1`, { headers: { Cookie: admin } })
    ).json()) as Threads & { lines: { id: string }[] };
    const msg = th.comments.find((c) => c.id === m.id)!;
    expect(msg.orderLineId).toBeNull();
    expect(Object.keys(th.reads)).toContain(line);
    const live = new Set(th.lines.map((l) => l.id));
    const r = receiptFor(msg, [{ userId: ids.workshop, name: "Иван" }], th.reads, live);
    expect(r).toBeNull();
  });

  it("a message with @mentions shows the mentioned people's status", async () => {
    const o = await seedOrder();
    const line = o.lines[1];
    const m = await post(admin, o.orderId, { text: `@${workshopName} проверь макет`, orderLineId: line, mentionedUserIds: [ids.workshop] });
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

  it("migration backfill: an old comment_reads row becomes one «Весь заказ» watermark at its time", async () => {
    const o = await seedOrder();
    await post(admin, o.orderId, { text: "a", orderLineId: o.lines[1] });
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
    // comment_thread_reads + the two logs of moves (thread, client chat).
    expect(backfill).toHaveLength(3);
    class Rollback extends Error {}
    let seen: { threadKey: string; seenThrough: Date; readAt: Date }[] = [];
    let moves: { threadKey: string; seenThrough: Date; movedAt: Date }[] = [];
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.commentThreadRead.deleteMany({ where: { orderId: o.orderId } });
        await tx.readReceiptMove.deleteMany({ where: { orderId: o.orderId } });
        await tx.commentRead.upsert({
          where: { orderId_userId: { orderId: o.orderId, userId: ids.superadmin } },
          update: { readAt: oldRead },
          create: { orderId: o.orderId, userId: ids.superadmin, readAt: oldRead },
        });
        for (const stmt of backfill) await tx.$executeRawUnsafe(stmt);
        seen = await tx.commentThreadRead.findMany({
          where: { orderId: o.orderId, userId: ids.superadmin },
          select: { threadKey: true, seenThrough: true, readAt: true },
        });
        moves = await tx.readReceiptMove.findMany({
          where: { orderId: o.orderId, userId: ids.superadmin, channel: "thread" },
          select: { threadKey: true, seenThrough: true, movedAt: true },
        });
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(seen.map((r) => r.threadKey)).toEqual([""]);
    expect(seen[0].seenThrough.getTime()).toBe(oldRead.getTime());
    expect(seen[0].readAt.getTime()).toBe(oldRead.getTime());
    // …and one logged move at the same time, so old receipts have a first-seen time.
    expect(moves.map((m) => [m.threadKey, m.seenThrough.getTime(), m.movedAt.getTime()])).toEqual([
      ["", oldRead.getTime(), oldRead.getTime()],
    ]);
  });

  it("customers never reach the staff discussion or its receipts", async () => {
    const o = await seedOrder(customer.customerId);
    const res = await fetch(`${baseUrl()}/api/orders/${o.orderId}/comments?threads=1&view=all`, {
      headers: { Cookie: customer.cookie },
    });
    expect(res.status).toBe(401);
  });

  it("client chat: watermarks both ways, seen=0 / old clients / «Отметить всё» read nothing, no staff names", async () => {
    const o = await seedOrder(customer.customerId);
    const staffPost = async (text: string) => {
      const r = await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ text }),
      });
      expect(r.status).toBe(201);
      return r.json() as Promise<{ id: string; createdAt: string }>;
    };
    type Receipt = { messageId: string; seenAt: string | null } | null;
    const staffView = async (q = "&seen=0") =>
      (await (await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages?receipt=1${q}`, { headers: { Cookie: admin } })).json()) as {
        messages: { id: string }[];
        receipt: Receipt;
      };
    const dealerView = async (q: string) => {
      const r = await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages?receipt=1${q}`, {
        headers: { Cookie: customer.cookie },
      });
      expect(r.status).toBe(200);
      return (await r.json()) as { messages: { isStaff: boolean; authorName: string }[]; receipt: Receipt };
    };

    const sent = await staffPost("Макет готов");
    await tick();
    expect((await staffView()).receipt).toEqual({ messageId: sent.id, seenAt: null });

    // Below the fold (seen=0) and an old client without `seen` (badge only): no receipt.
    await dealerView("&seen=0");
    await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages`, { headers: { Cookie: customer.cookie } });
    expect((await staffView()).receipt!.seenAt).toBeNull();

    // On screen and looked at: seen.
    const d0 = await dealerView("&seen=1");
    expect(d0.messages.filter((m) => m.isStaff).every((m) => m.authorName === "")).toBe(true);
    const seenAt = (await staffView()).receipt!.seenAt!;
    expect(seenAt).not.toBeNull();

    // Watermark, not «now»: a studio message created before that view but committed after it.
    const late = await prisma.clientMessage.create({
      data: { orderId: o.orderId, userId: ids.admin, text: "поздний", createdAt: new Date(Date.parse(sent.createdAt) + 1) },
    });
    expect((await staffView()).receipt).toEqual({ messageId: late.id, seenAt: null });
    await dealerView("&seen=1");
    expect((await staffView()).receipt!.seenAt).not.toBeNull();

    // The dealer answers; «Отметить всё прочитанным» by staff is no receipt.
    const reply = await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: customer.cookie },
      body: JSON.stringify({ text: "Спасибо" }),
    });
    const replied = (await reply.json()) as { id: string };
    const bulk = await fetch(`${baseUrl()}/api/orders/mark-all-read`, {
      method: "POST",
      // An admin who wrote to this client: the message is for them, so the bulk mark does take it.
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ before: new Date().toISOString() }),
    });
    expect(bulk.status).toBe(200);
    const marked = await prisma.clientMessageRead.findUniqueOrThrow({
      where: { orderId_userId: { orderId: o.orderId, userId: ids.admin } },
    });
    const repliedAt = (await prisma.clientMessage.findUniqueOrThrow({ where: { id: replied.id } })).createdAt;
    expect(marked.readAt.getTime()).toBeGreaterThanOrEqual(repliedAt.getTime());
    await staffView("&seen=0");
    let d = await dealerView("&seen=0");
    expect(d.receipt).toEqual({ messageId: replied.id, seenAt: null });
    expect(JSON.stringify(d)).not.toMatch(/Анна|Иван|Виктор/);

    // A staff member actually looks: «Прочитано студией».
    await staffView("&seen=1");
    d = await dealerView("&seen=0");
    expect(d.receipt!.seenAt).not.toBeNull();

    // Without receipt=1 both routes still answer the bare list (old clients).
    const bare = await (await fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages?seen=0`, { headers: { Cookie: customer.cookie } })).json();
    expect(Array.isArray(bare)).toBe(true);
    const bareStaff = await (await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages?seen=0`, { headers: { Cookie: admin } })).json();
    expect(Array.isArray(bareStaff)).toBe(true);
  });

  it("first-seen time stays when the reader later sees newer messages (thread)", async () => {
    const o = await seedOrder();
    const line = o.lines[1];
    const t1 = await post(admin, o.orderId, { text: "Тест 1", orderLineId: line });
    await tick();
    await view(workshop, o.orderId, line);
    let th = await view(admin, o.orderId);
    const people = [{ userId: ids.workshop, name: "Иван" }];
    const msg1 = () => th.comments.find((c) => c.id === t1.id)!;
    const firstTime = receiptFor(msg1(), people, th.reads, undefined, th.firstSeen)!.read[0].readAt!;
    expect(th.firstSeen[t1.id]?.[ids.workshop]).toBe(firstTime);

    await new Promise((r) => setTimeout(r, 1100));
    const t4 = await post(admin, o.orderId, { text: "Тест 4", orderLineId: line, mentionedUserIds: [ids.workshop] });
    await view(workshop, o.orderId, line);
    th = await view(admin, o.orderId);
    // «Тест 4» (a mention) carries its own, later time; «Тест 1» keeps the first one in the log.
    const later = th.firstSeen[t4.id]?.[ids.workshop];
    expect(later).toBeDefined();
    expect(Date.parse(later!)).toBeGreaterThan(Date.parse(firstTime));
    // The watermark's own time moved on, the first-seen time of «Тест 1» did not.
    const rows = await prisma.$queryRaw<Array<{ first: Date }>>`
      SELECT MIN(moved_at) AS first FROM read_receipt_moves
      WHERE order_id = ${o.orderId} AND user_id = ${ids.workshop} AND seen_through >= ${new Date(t1.createdAt)}`;
    expect(rows[0].first.toISOString()).toBe(firstTime);
    expect(th.reads[line][ids.workshop].at).toBe(later);
    // One move per watermark step (no write per poll).
    await view(workshop, o.orderId, line);
    expect(await prisma.readReceiptMove.count({ where: { orderId: o.orderId, userId: ids.workshop } })).toBe(2);
  });

  it("first-seen time stays in the client chat too («Прочитано клиентом · …»)", async () => {
    const o = await seedOrder(customer.customerId);
    const staffPost = async (text: string) =>
      (await (
        await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: admin },
          body: JSON.stringify({ text }),
        })
      ).json()) as { id: string };
    const receipt = async () =>
      ((await (await fetch(`${baseUrl()}/api/orders/${o.orderId}/messages?receipt=1&seen=0`, { headers: { Cookie: admin } })).json()) as {
        receipt: { messageId: string; seenAt: string | null };
      }).receipt;
    const dealerSeen = () =>
      fetch(`${baseUrl()}/api/cabinet/orders/${o.orderId}/messages?seen=1`, { headers: { Cookie: customer.cookie } });

    const a = await staffPost("Тест 1");
    await tick();
    await dealerSeen();
    const first = (await receipt()).seenAt!;
    expect(first).not.toBeNull();

    // The dealer keeps reading (more polls, a newer studio message): the time for the older
    // message does not change.
    await new Promise((r) => setTimeout(r, 1100));
    await dealerSeen();
    const b = await staffPost("Тест 2");
    await tick();
    await dealerSeen();
    const rb = await receipt();
    expect(rb.messageId).toBe(b.id);
    expect(Date.parse(rb.seenAt!)).toBeGreaterThan(Date.parse(first));
    const rows = await prisma.$queryRaw<Array<{ first: Date }>>`
      SELECT MIN(moved_at) AS first FROM read_receipt_moves
      WHERE order_id = ${o.orderId} AND channel = 'client' AND user_id = ${customer.userId}
        AND seen_through >= (SELECT created_at FROM client_messages WHERE id = ${a.id})`;
    expect(rows[0].first.toISOString()).toBe(first);
    // Polls that move nothing log nothing: two moves (Тест 1, Тест 2).
    expect(await prisma.readReceiptMove.count({ where: { orderId: o.orderId, userId: customer.userId } })).toBe(2);
  });

  it("client chat: no receipt line when the order's client has no cabinet login", async () => {
    const sc = await prisma.studioCustomer.create({ data: { kind: "person", personName: `RR walk-in ${nanoid(4)}` } });
    try {
      const o = await seedOrderWithFiles(
        { phone: "+37360000097", publicToken: nanoid(21), expiresAt: new Date(Date.now() + 86_400_000), status: "NEW", clientId: sc.id },
        [{ fileName: "w.pdf", fileUrl: `uploads/w-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
      );
      orderIds.push(o.id);
      await fetch(`${baseUrl()}/api/orders/${o.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ text: "Готово" }),
      });
      const r = await (await fetch(`${baseUrl()}/api/orders/${o.id}/messages?receipt=1&seen=0`, { headers: { Cookie: admin } })).json();
      expect(r.receipt).toBeNull();
      await prisma.order.delete({ where: { id: o.id } });
    } finally {
      await prisma.studioCustomer.delete({ where: { id: sc.id } });
    }
  });
});
