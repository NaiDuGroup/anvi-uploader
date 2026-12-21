import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma } from "@prisma/client";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { forMeCte, loadAudienceOrder, reasonsFromFlags, unreadForMeByOrder, type ForMeFlags } from "@/lib/comments/audienceDb";
import { clientMessageReasons, clientWaitingSince, commentReasons, type AudienceUser } from "@/lib/comments/audience";
import { inboxForMe, inboxMentions, inboxPulse, inboxUnread, markEverythingRead } from "@/lib/comments/inbox";
import { listMentionableStaff } from "@/lib/comments/mentionsDb";
import { baseUrl, login, TEST_ADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

type FmRow = ForMeFlags & { channel: string; id: string; order_id: string; unread: boolean; notice_at: Date };

describe.skipIf(!shouldRun)("integration: who a message is for (SQL twin of audience.ts)", () => {
  const orderIds: string[] = [];
  const userIds: string[] = [];
  const NOW = new Date();
  const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

  async function user(role: string): Promise<AudienceUser> {
    const u = await prisma.user.create({
      data: { name: `aud-${role}-${nanoid(8)}@anvi.test`, displayName: `Aud ${role} ${nanoid(4)}`, role, password: "x" },
    });
    userIds.push(u.id);
    return { id: u.id, role };
  }

  async function order(data: Partial<Prisma.OrderUncheckedCreateInput> = {}): Promise<string> {
    const o = await seedOrderWithFiles(
      { phone: "+37360000099", publicToken: nanoid(21), expiresAt: new Date(Date.now() + 86_400_000), status: "NEW", ...data },
      [{ fileName: "a.pdf", fileUrl: `uploads/a-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    return o.id;
  }

  async function addLines(orderId: string, n: number): Promise<string[]> {
    const out: string[] = [];
    for (let i = 1; i <= n; i++) {
      const l = await prisma.orderLine.create({
        data: { orderId, sortOrder: i, productType: "custom_item", customItemData: { name: `Item ${i}`, quantity: 1 } },
      });
      out.push(l.id);
    }
    return out;
  }

  const forMe = (reader: AudienceUser, ids: string[] | undefined, unreadOnly: boolean, now = NOW) =>
    prisma.$queryRaw<FmRow[]>(Prisma.sql`${forMeCte(reader, now, { orderIds: ids, unreadOnly })} SELECT * FROM fm`);

  let admins: AudienceUser[];
  let shop: AudienceUser[];
  let accountant: AudienceUser;
  let customer: AudienceUser;

  beforeAll(async () => {
    admins = [await user("admin"), await user("admin"), await user("superadmin")];
    shop = [await user("workshop"), await user("workshop")];
    accountant = await user("accountant");
    customer = await user("customer");
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("agrees with the pure rule message by message (random orders, every reader)", async () => {
    const r = rng(20261221);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
    const people = [...admins, ...shop];
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      const status = pick(["NEW", "SENT_TO_WORKSHOP", "WORKSHOP_PRINTING", "RETURNED_TO_STUDIO", "ISSUE", "DELIVERED"] as const);
      const id = await order({
        status,
        isWorkshop: r() < 0.7,
        createdBy: pick([null, customer.id, pick(people).id]),
        sentToWorkshopBy: pick([null, customer.id, pick(people).id]),
      });
      ids.push(id);
      const lines = await addLines(id, 2);
      const written: { id: string; userId: string }[] = [];
      for (let k = 0; k < Math.floor(r() * 5); k++) {
        const author = pick(r() < 0.5 ? people : shop);
        const answered = r() < 0.3 && written.length > 0 ? pick(written) : null;
        const tagged = r() < 0.3 ? pick(people) : null;
        const mentions = [...new Set([answered?.userId, tagged?.id].filter((x): x is string => Boolean(x) && x !== author.id))];
        const c = await prisma.comment.create({
          data: {
            orderId: id,
            userId: author.id,
            text: `c${k}`,
            createdAt: minutesAgo(Math.floor(r() * 600)),
            orderLineId: pick([null, ...lines]),
            replyToId: answered?.id ?? null,
            replyToUserId: answered?.userId ?? null,
            mentions: { create: mentions.map((userId) => ({ userId, seenAt: r() < 0.5 ? NOW : null })) },
          },
        });
        written.push({ id: c.id, userId: author.id });
      }
      for (let k = 0; k < Math.floor(r() * 4); k++) {
        await prisma.clientMessage.create({
          data: { orderId: id, userId: (r() < 0.6 ? customer : pick(people)).id, text: `m${k}`, createdAt: minutesAgo(Math.floor(r() * 90)) },
        });
      }
      for (const u of people) {
        if (r() < 0.4) await prisma.commentRead.create({ data: { orderId: id, userId: u.id, readAt: minutesAgo(Math.floor(r() * 600)) } });
        // One line's thread read on its own, further or less far than the order.
        if (r() < 0.4) {
          await prisma.commentThreadRead.create({
            data: { orderId: id, userId: u.id, threadKey: pick(lines), seenThrough: minutesAgo(Math.floor(r() * 600)) },
          });
        }
        if (r() < 0.4) await prisma.clientMessageRead.create({ data: { orderId: id, userId: u.id, readAt: minutesAgo(Math.floor(r() * 90)) } });
      }
    }

    const staff = await listMentionableStaff();
    const orders = await prisma.order.findMany({
      where: { id: { in: ids } },
      include: {
        comments: { include: { user: true, mentions: true } },
        clientMessages: { include: { user: true } },
        commentReads: true,
        commentThreadReads: true,
        clientMessageReads: true,
      },
    });
    let checked = 0;
    let positive = 0;
    for (const reader of [...people, accountant]) {
      const want = new Map<string, { reasons: string[]; unread: boolean }>();
      for (const o of orders) {
        const facts = (await loadAudienceOrder(o.id))!;
        const delivered = o.status === "DELIVERED";
        const readAt = o.commentReads.find((x) => x.userId === reader.id)?.readAt;
        const chatReadAt = o.clientMessageReads.find((x) => x.userId === reader.id)?.readAt;
        for (const c of o.comments) {
          checked += 1;
          const reasons = commentReasons(
            reader,
            { authorId: c.userId, authorRole: c.user.role, mentionedIds: c.mentions.map((m) => m.userId), replyToUserId: c.replyToUserId },
            facts,
            staff,
          );
          const unseen = c.mentions.some((m) => m.userId === reader.id && !m.seenAt);
          const lineReadAt = o.commentThreadReads.find((x) => x.userId === reader.id && x.threadKey === c.orderLineId)?.seenThrough;
          const past = (!readAt || c.createdAt > readAt) && (!lineReadAt || c.createdAt > lineReadAt);
          if (reasons.length) want.set(c.id, { reasons, unread: delivered ? unseen : past || unseen });
        }
        const waitingSince = clientWaitingSince(
          o.clientMessages.map((m) => ({ createdAt: m.createdAt, fromClient: m.user.role === "customer" })),
          o.status,
        );
        for (const m of o.clientMessages) {
          if (m.user.role !== "customer") continue;
          checked += 1;
          const reasons = clientMessageReasons(reader, { createdAt: m.createdAt, waitingSince }, facts, staff, NOW);
          if (reasons.length) want.set(m.id, { reasons, unread: !delivered && (!chatReadAt || m.createdAt > chatReadAt) });
        }
      }
      positive += want.size;
      if (reader === accountant) {
        expect(want.size).toBe(0);
        expect((await unreadForMeByOrder(reader, ids, NOW)).size).toBe(0);
        continue;
      }
      const asMap = (rows: FmRow[]) =>
        Object.fromEntries(
          rows
            .filter((x) => ids.includes(x.order_id))
            .map((x) => [x.id, { reasons: reasonsFromFlags(x), unread: x.unread }] as const)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        );
      const wantAll = Object.fromEntries([...want].sort(([a], [b]) => (a < b ? -1 : 1)));
      const wantUnread = Object.fromEntries(Object.entries(wantAll).filter(([, v]) => v.unread));
      expect(asMap(await forMe(reader, ids, false)), `all, ${reader.role}`).toEqual(wantAll);
      expect(asMap(await forMe(reader, undefined, false)), `no scope, ${reader.role}`).toEqual(wantAll);
      expect(asMap((await forMe(reader, ids, true)).filter((x) => x.unread)), `unread, ${reader.role}`).toEqual(wantUnread);
      // The badges of the list = the unread ones per order and conversation.
      const badges = await unreadForMeByOrder(reader, ids, NOW);
      const sum = [...badges.values()].reduce((s, b) => s + b.comments + b.client, 0);
      expect(sum).toBe(Object.keys(wantUnread).length);
    }
    expect(checked).toBeGreaterThan(300);
    expect(positive).toBeGreaterThan(100);
  });

  it("«Для меня»: one row per order, unread first; the counter = unread rows; mark all read clears both", async () => {
    const me = await user("admin");
    const other = await user("workshop");
    const mine = await order({ createdBy: me.id, status: "SENT_TO_WORKSHOP", isWorkshop: true, clientName: "Кафе Лаванда" });
    const seen = await order({ createdBy: me.id });
    const foreign = await order({ createdBy: admins[0].id });
    await prisma.comment.create({ data: { orderId: mine, userId: other.id, text: "первый", createdAt: minutesAgo(50) } });
    await prisma.comment.create({ data: { orderId: mine, userId: other.id, text: "второй", createdAt: minutesAgo(40) } });
    await prisma.comment.create({ data: { orderId: seen, userId: other.id, text: "прочитан", createdAt: minutesAgo(5) } });
    await prisma.commentRead.create({ data: { orderId: seen, userId: me.id, readAt: minutesAgo(1) } });
    await prisma.comment.create({ data: { orderId: foreign, userId: other.id, text: "чужой", createdAt: minutesAgo(3) } });

    const rows = (await inboxForMe(me)).filter((i) => [mine, seen, foreign].includes(i.orderId));
    expect(rows.map((i) => [i.orderId, i.unread, i.snippet, i.unreadComments, i.reasons])).toEqual([
      [mine, true, "второй", 2, ["created"]],
      [seen, false, "прочитан", 0, ["created"]],
    ]);
    const pulse = await inboxPulse(me);
    const unreadRows = (await inboxForMe(me)).filter((i) => i.unread).length;
    expect(pulse.me).toBe(unreadRows);
    expect(pulse.notices.filter((n) => n.orderId === mine).map((n) => n.snippet)).toEqual(["второй", "первый"]);
    expect(pulse.notices.find((n) => n.orderId === mine)).toMatchObject({ clientName: "Кафе Лаванда", authorRole: "workshop", channel: "comments" });

    await markEverythingRead(me, new Date());
    expect((await inboxPulse(me)).me).toBe(0);
    expect((await inboxForMe(me)).some((i) => i.orderId === mine && !i.unread)).toBe(true);
  });

  it("a client's message: the owner at once, the other admins 30 minutes later, the workshop never", async () => {
    const id = await order({ createdBy: admins[0].id, status: "SENT_TO_WORKSHOP", isWorkshop: true });
    const sent = minutesAgo(10);
    await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "Когда?", createdAt: sent } });
    const later = new Date(sent.getTime() + 31 * 60_000);
    const at = async (u: AudienceUser, now: Date) =>
      (await forMe(u, [id], true, now)).map((x) => [reasonsFromFlags(x), x.notice_at.getTime() - sent.getTime()]);
    expect(await at(admins[0], NOW)).toEqual([[["created"], 0]]);
    expect(await at(admins[1], NOW)).toEqual([]);
    expect(await at(admins[1], later)).toEqual([[["clientWaiting"], 30 * 60_000]]);
    expect(await at(shop[0], later)).toEqual([]);
  });

  it("orders list: a new comment does not move the row; only people it is for get the red number", async () => {
    const adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const wsCookie = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    const adminUser = await prisma.user.findFirstOrThrow({ where: { name: TEST_ADMIN.name } });
    const older = await order({ createdBy: admins[0].id, clientName: `AUD-${nanoid(6)}` });
    const newer = await order({ createdBy: admins[0].id });
    const list = async () => {
      const res = await fetch(`${baseUrl()}/api/orders?limit=100&includeWorkshop=false`, { headers: { Cookie: adminCookie } });
      expect(res.status).toBe(200);
      return (await res.json()).orders as { id: string; commentCount: number; unreadCommentCount: number }[];
    };
    const place = (rows: { id: string }[]) => rows.map((o) => o.id).filter((x) => x === older || x === newer);
    expect(place(await list())).toEqual([newer, older]);
    const post = await fetch(`${baseUrl()}/api/orders/${older}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: wsCookie },
      body: JSON.stringify({ text: "вопрос" }),
    });
    expect(post.status).toBe(201);
    let rows = await list();
    expect(place(rows)).toEqual([newer, older]);
    // Somebody else's order: grey total, nothing unread for this admin.
    expect(rows.find((o) => o.id === older)).toMatchObject({ commentCount: 1, unreadCommentCount: 0 });
    await prisma.order.update({ where: { id: older }, data: { sentToWorkshopBy: adminUser.id } });
    rows = await list();
    expect(rows.find((o) => o.id === older)).toMatchObject({ commentCount: 1, unreadCommentCount: 1 });
  });

  // ── reading ──
  const unreadIds = async (u: AudienceUser, orderId: string, now = new Date()) =>
    (await forMe(u, [orderId], true, now)).filter((x) => x.unread).map((x) => x.id);
  async function sessionOf(u: AudienceUser): Promise<string> {
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    return `admin_session=${token}`;
  }
  const markAll = (cookie: string, body: unknown) =>
    fetch(`${baseUrl()}/api/orders/mark-all-read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });

  it("mark all read leaves a client's message that is not mine yet: it still comes to me after 30 minutes", async () => {
    const owner = await user("admin");
    const other = await user("admin");
    const id = await order({ createdBy: owner.id });
    const sent = new Date(Date.now() - 10 * 60_000);
    const m = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "Когда?", createdAt: sent } });
    const later = new Date(sent.getTime() + 31 * 60_000);
    expect((await markAll(await sessionOf(other), { before: new Date().toISOString() })).status).toBe(200);
    expect((await markAll(await sessionOf(owner), { before: new Date().toISOString() })).status).toBe(200);
    expect(await unreadIds(owner, id, later)).toEqual([]);
    expect(await unreadIds(other, id)).toEqual([]);
    expect(await unreadIds(other, id, later)).toEqual([m.id]);
  });

  it("mark all read stops at what was on the screen; a time in the future is cut; a call without it is refused", async () => {
    const me = await user("admin");
    const mate = await user("workshop");
    const cookie = await sessionOf(me);
    const id = await order({ createdBy: me.id });
    const at = (sec: number) => new Date(Date.now() - 60_000 + sec * 1000);
    const seen = at(0);
    const c1 = await prisma.comment.create({ data: { orderId: id, userId: mate.id, text: "видел", createdAt: at(-10) } });
    const c2 = await prisma.comment.create({ data: { orderId: id, userId: mate.id, text: "пришло позже", createdAt: at(10) } });
    const m2 = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "позже", createdAt: at(11) } });
    // A tag added to the old comment after the screen was drawn.
    const tag = await prisma.commentMention.create({ data: { commentId: c1.id, userId: me.id, createdAt: at(12) } });
    expect((await markAll(cookie, {})).status).toBe(400);
    expect((await markAll(cookie, { before: "вчера" })).status).toBe(400);
    expect((await markAll(cookie, { before: seen.toISOString() })).status).toBe(200);
    expect((await unreadIds(me, id)).sort()).toEqual([c1.id, c2.id, m2.id].sort());
    expect((await prisma.commentMention.findUniqueOrThrow({ where: { id: tag.id } })).seenAt).toBeNull();

    const asked = Date.now();
    expect((await markAll(cookie, { before: new Date(asked + 3_600_000).toISOString() })).status).toBe(200);
    expect(await unreadIds(me, id)).toEqual([]);
    const read = await prisma.commentRead.findUniqueOrThrow({ where: { orderId_userId: { orderId: id, userId: me.id } } });
    expect(read.readAt.getTime()).toBeLessThanOrEqual(Date.now());
    // An older screen of another tab never takes the mark back.
    expect((await markAll(cookie, { before: seen.toISOString() })).status).toBe(200);
    expect(await unreadIds(me, id)).toEqual([]);
  });

  // ── threads ──
  const load = async (cookie: string, orderId: string, q: string) => {
    const res = await fetch(`${baseUrl()}/api/orders/${orderId}/comments?threads=1&${q}`, { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    return (await res.json()) as { comments: { id: string }[]; readBefore: { order: string | null; lines: Record<string, string> } };
  };
  const say = (orderId: string, userId: string, text: string, orderLineId: string | null, tag?: string, createdAt?: Date) =>
    prisma.comment.create({
      data: { orderId, userId, text, orderLineId, ...(createdAt ? { createdAt } : {}), ...(tag ? { mentions: { create: { userId: tag } } } : {}) },
    });

  it("a line's thread reads its own messages and mentions only; «Весь заказ» reads everything", async () => {
    const me = await user("admin");
    const mate = await user("workshop");
    const cookie = await sessionOf(me);
    const id = await order({ createdBy: me.id });
    const [l1, l2] = await addLines(id, 2);
    const one = await say(id, mate.id, "строка 1", l1, me.id);
    const two = await say(id, mate.id, "строка 2", l2, me.id);
    const whole = await say(id, mate.id, "общий", null);
    const badge = async () => (await unreadForMeByOrder(me, [id])).get(id)?.comments ?? 0;
    const row = async (list: typeof inboxForMe) => (await list(me)).find((i) => i.orderId === id)!;
    const unseenTags = () => prisma.commentMention.count({ where: { userId: me.id, seenAt: null } });
    expect(await badge()).toBe(3);
    expect([...(await row(inboxForMe)).unreadThreads!].sort()).toEqual([l1, l2, null].sort());

    // Only line 1 was on the screen.
    await load(cookie, id, `seen=1&view=${l1}`);
    expect((await unreadIds(me, id)).sort()).toEqual([two.id, whole.id].sort());
    expect(await unseenTags()).toBe(1);
    expect(await badge()).toBe(2);
    // Clients who wait for long are for every admin: only this order counts here.
    const notices = async () => (await inboxPulse(me)).notices.filter((n) => n.orderId === id).map((n) => n.id);
    expect((await notices()).sort()).toEqual([two.id, whole.id].sort());
    expect(await row(inboxForMe)).toMatchObject({ unread: true, unreadComments: 2 });
    expect(await row(inboxMentions)).toMatchObject({ unread: true, orderLineId: l2 });
    expect([...(await row(inboxMentions)).unreadThreads!].sort()).toEqual([l2, null].sort());
    expect((await inboxUnread(me.id)).find((i) => i.orderId === id)?.unreadComments).toBe(2);

    // The next visit knows what was read in which thread («Новое»).
    const all = await load(cookie, id, "seen=1&view=all");
    expect(all.readBefore).toEqual({ order: null, lines: { [l1]: one.createdAt.toISOString() } });
    expect(await unreadIds(me, id)).toEqual([]);
    expect(await unseenTags()).toBe(0);
    expect(await badge()).toBe(0);
    expect(await notices()).toEqual([]);
    expect(await row(inboxForMe)).toMatchObject({ unread: false, unreadThreads: [] });

    // Something new in line 1 only: the row opens that thread.
    await say(id, mate.id, "снова 1", l1);
    expect(await row(inboxForMe)).toMatchObject({ unread: true, orderLineId: l1, unreadThreads: [l1] });
  });

  it("a deleted line: what was read there stays read, nothing unread is hidden", async () => {
    const [me, late, never, mate] = [await user("admin"), await user("admin"), await user("admin"), await user("workshop")];
    const id = await order({ createdBy: me.id, sentToWorkshopBy: late.id });
    const [keep, gone] = await addLines(id, 2);
    const at = (sec: number) => new Date(Date.now() - 60_000 + sec * 1000);
    const early = await say(id, mate.id, "читали", gone, undefined, at(1));
    const other = await say(id, mate.id, "другая строка", keep, undefined, at(3));
    const after = await say(id, mate.id, "читали позже", gone, undefined, at(5));
    // `never` takes part, but opened nothing.
    await say(id, never.id, "участвую", null, undefined, at(0));
    for (const u of [me, late]) await load(await sessionOf(u), id, `seen=1&view=${gone}`);
    await load(await sessionOf(late), id, `seen=1&view=${keep}`);
    const start = (await prisma.comment.findFirstOrThrow({ where: { orderId: id, userId: never.id } })).id;
    expect((await unreadIds(me, id)).sort()).toEqual([start, other.id].sort());
    await prisma.comment.delete({ where: { id: start } });
    expect(await unreadIds(late, id)).toEqual([]);

    // The order is saved without that line (the wizard and the cabinet use the same step).
    const adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const res = await fetch(`${baseUrl()}/api/admin/orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        phone: "+37360000099",
        lines: [{ orderLineId: keep, productType: "custom_item", customItem: { name: "Item 1" }, quantity: 1, files: [] }],
      }),
    });
    expect([res.status, res.status === 200 ? "" : await res.text()]).toEqual([200, ""]);
    expect(await prisma.comment.count({ where: { orderId: id, orderLineId: gone } })).toBe(0);
    expect(await unreadIds(late, id)).toEqual([]);
    // «Другая строка» was never opened: it stays unread, and so does what came after it.
    expect((await unreadIds(me, id)).sort()).toEqual([other.id, after.id].sort());
    expect(await unreadIds(me, id)).not.toContain(early.id);
    expect(await prisma.commentRead.count({ where: { orderId: id, userId: never.id } })).toBe(0);
  });

  it("writing in one thread reads nothing in the others", async () => {
    const me = await user("admin");
    const mate = await user("workshop");
    const id = await order({ createdBy: me.id });
    const [l1, l2] = await addLines(id, 2);
    const two = await say(id, mate.id, "строка 2", l2);
    const res = await fetch(`${baseUrl()}/api/orders/${id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: await sessionOf(me) },
      body: JSON.stringify({ text: "в первую", orderLineId: l1 }),
    });
    expect(res.status).toBe(201);
    expect(await unreadIds(me, id)).toEqual([two.id]);
  });

  it("a message saved after the load, stamped before it, stays unread: thread, whole order, client chat, mark all", async () => {
    const me = await user("admin");
    const mate = await user("workshop");
    const cookie = await sessionOf(me);
    const id = await order({ createdBy: me.id });
    const [l1] = await addLines(id, 1);
    const at = (sec: number) => new Date(Date.now() - 60_000 + sec * 1000);
    const first = at(0);
    // Its transaction began a second after the message everybody sees, and commits after the load.
    const late = at(1);
    await say(id, mate.id, "видно", l1, undefined, first);
    await load(cookie, id, `seen=1&view=${l1}`);
    const lateLine = await say(id, mate.id, "поздно в строке", l1, undefined, late);
    expect(await unreadIds(me, id)).toEqual([lateLine.id]);
    await load(cookie, id, "seen=1&view=all");
    expect(await unreadIds(me, id)).toEqual([]);
    const lateWhole = await say(id, mate.id, "поздно", null, undefined, at(2));
    expect(await unreadIds(me, id)).toEqual([lateWhole.id]);

    await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "видно", createdAt: at(3) } });
    expect((await fetch(`${baseUrl()}/api/orders/${id}/messages?receipt=1&seen=1`, { headers: { Cookie: cookie } })).status).toBe(200);
    const lateChat = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "поздно", createdAt: at(4) } });
    expect((await unreadIds(me, id)).sort()).toEqual([lateWhole.id, lateChat.id].sort());

    expect((await markAll(cookie, { before: new Date().toISOString() })).status).toBe(200);
    expect(await unreadIds(me, id)).toEqual([]);
    const c = await say(id, mate.id, "поздно после отметки", null, undefined, at(5));
    const m = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "и это", createdAt: at(6) } });
    expect((await unreadIds(me, id)).sort()).toEqual([c.id, m.id].sort());
  });

  it("answering the client reads up to what was on the screen", async () => {
    const me = await user("admin");
    const cookie = await sessionOf(me);
    const id = await order({ createdBy: me.id });
    const at = (sec: number) => new Date(Date.now() - 60_000 + sec * 1000);
    const seen = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "видно", createdAt: at(0) } });
    const missed = await prisma.clientMessage.create({ data: { orderId: id, userId: customer.id, text: "пришло, пока писал", createdAt: at(5) } });
    const res = await fetch(`${baseUrl()}/api/orders/${id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ text: "ответ", seenThrough: seen.createdAt.toISOString() }),
    });
    expect(res.status).toBe(201);
    expect(await unreadIds(me, id)).toEqual([missed.id]);
  });

  it("a tag added by editing an old comment is a notice of its own, at the time of the tag", async () => {
    const author = await user("workshop");
    const owner = await user("admin");
    const tagged = await user("admin");
    const id = await order({ createdBy: owner.id });
    const old = new Date(Date.now() - 3 * 3_600_000);
    const c = await prisma.comment.create({ data: { orderId: id, userId: author.id, text: "старый", createdAt: old } });
    const noticeOf = async (u: AudienceUser) => (await inboxPulse(u)).notices.find((n) => n.orderId === id);
    expect(await noticeOf(tagged)).toBeUndefined();
    const before = await noticeOf(owner);
    expect(before).toMatchObject({ id: c.id, at: old.toISOString() });

    const name = (await prisma.user.findUniqueOrThrow({ where: { id: tagged.id } })).displayName;
    const ownerName = (await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).displayName;
    const started = Date.now();
    const res = await fetch(`${baseUrl()}/api/orders/${id}/comments/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: await sessionOf(author) },
      body: JSON.stringify({ text: `старый @${name} @${ownerName}`, mentionedUserIds: [tagged.id, owner.id] }),
    });
    expect(res.status).toBe(200);
    const n = (await noticeOf(tagged))!;
    expect(n.reasons).toEqual(["mention"]);
    expect(Date.parse(n.at)).toBeGreaterThanOrEqual(started - 1000);
    // The owner had this comment announced already: the tag is another key, so it rings again.
    const again = (await noticeOf(owner))!;
    expect(again.id).toBe(c.id);
    expect(again.key).not.toBe(before!.key);
  });

  it("a panel nobody looks at reads nothing; a look does", async () => {
    const me = await user("admin");
    const mate = await user("workshop");
    const cookie = await sessionOf(me);
    const id = await order({ createdBy: me.id });
    const c = await prisma.comment.create({ data: { orderId: id, userId: mate.id, text: "вопрос", mentions: { create: { userId: me.id } } } });
    const load = (seen: string) => fetch(`${baseUrl()}/api/orders/${id}/comments?threads=1${seen}`, { headers: { Cookie: cookie } });
    expect((await load("&seen=0&view=all")).status).toBe(200);
    expect(await unreadIds(me, id)).toEqual([c.id]);
    expect(await prisma.commentRead.count({ where: { orderId: id, userId: me.id } })).toBe(0);
    expect(await prisma.commentThreadRead.count({ where: { orderId: id, userId: me.id } })).toBe(0);
    expect((await load("&seen=1")).status).toBe(200);
    expect(await unreadIds(me, id)).toEqual([]);
  });
});
