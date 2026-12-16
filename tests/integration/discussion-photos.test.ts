import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomBytes } from "crypto";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import fs from "fs/promises";
import path from "path";
import { baseUrl, login, TEST_ADMIN, TEST_WORKSHOP } from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";

/**
 * Photos in order conversations. Needs the app with R2_ACCOUNT_ID=local-dev
 * (objects go to .local-uploads in the app's cwd = this worktree).
 */
const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

// 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type Photo = { id: string; url: string; fileName: string; mime: string; size: number };
type Customer = { customerId: string; userId: string; cookie: string };

describe.skipIf(!shouldRun)("integration: photos in order conversations", () => {
  let staff: string;
  let workshop: string;
  let owner: Customer;
  let stranger: Customer;
  const orderIds: string[] = [];
  const customers: Customer[] = [];

  async function makeCustomer(tag: string): Promise<Customer> {
    const sc = await prisma.studioCustomer.create({ data: { kind: "person", personName: `DP ${tag} ${nanoid(4)}` } });
    const u = await prisma.user.create({
      data: {
        name: `dp-${tag}-${Date.now()}-${nanoid(4)}@anvi.test`,
        password: "unused-direct-session",
        role: "customer",
        studioCustomerId: sc.id,
        phoneNormalized: `dp-${tag}-${Date.now()}-${nanoid(4)}`,
      },
    });
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId: u.id, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    const c = { customerId: sc.id, userId: u.id, cookie: `customer_session=${token}` };
    customers.push(c);
    return c;
  }

  async function seedOrder(clientId?: string): Promise<string> {
    const o = await seedOrderWithFiles(
      {
        phone: "+37360000088",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "NEW",
        ...(clientId ? { clientId } : {}),
      },
      [{ fileName: "p.pdf", fileUrl: `uploads/p-${nanoid(8)}`, copies: 1, color: "bw", paperType: "A4" }],
    );
    orderIds.push(o.id);
    return o.id;
  }

  function urlReq(cookie: string | null, body: Record<string, unknown>) {
    return fetch(`${baseUrl()}/api/discussions/photos/upload-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
  }

  /** Upload URL + PUT; returns the attachment payload for a message. */
  async function upload(cookie: string, orderId: string, channel: "comments" | "client", bytes = PNG, fileName = "shot.png") {
    const res = await urlReq(cookie, { orderId, channel, contentType: "image/png", fileSize: bytes.length, fileName });
    expect(res.status).toBe(200);
    const { uploadUrl, key, contentType } = await res.json();
    expect(key.startsWith(`discussions/${orderId}/${channel}/`)).toBe(true);
    const put = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": contentType }, body: new Uint8Array(bytes) });
    expect(put.status).toBe(200);
    return { key, fileName, mime: "image/png", size: bytes.length, width: 1, height: 1 };
  }

  const postComment = (cookie: string, orderId: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl()}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const postStaffClientMsg = (cookie: string, orderId: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl()}/api/orders/${orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const postCabinetMsg = (cookie: string, orderId: string, body: Record<string, unknown>) =>
    fetch(`${baseUrl()}/api/cabinet/orders/${orderId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const getPhoto = (cookie: string | null, url: string) =>
    fetch(`${baseUrl()}${url}`, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });

  beforeAll(async () => {
    staff = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshop = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    owner = await makeCustomer("owner");
    stranger = await makeCustomer("stranger");
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: { in: customers.map((c) => c.userId) } } });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: customers.map((c) => c.customerId) } } });
    await prisma.$disconnect();
  });

  it("staff sends a photo in the staff thread; staff can open it, clients cannot", async () => {
    const orderId = await seedOrder(owner.customerId);
    const a = await upload(staff, orderId, "comments");
    const res = await postComment(staff, orderId, { text: "Смотри брак", attachments: [a] });
    expect(res.status).toBe(201);
    const msg = await res.json();
    expect(msg.attachments).toHaveLength(1);
    const photo: Photo = msg.attachments[0];
    expect(photo.url).toBe(`/api/discussions/photos/${photo.id}`);

    const asStaff = await getPhoto(workshop, photo.url);
    expect(asStaff.status).toBe(200);
    expect(asStaff.headers.get("content-type")).toBe("image/png");
    expect(asStaff.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await asStaff.arrayBuffer()).equals(PNG)).toBe(true);
    const dl = await getPhoto(staff, `${photo.url}?download=1`);
    expect(dl.headers.get("content-disposition")).toMatch(/^attachment/);

    // Even the order's own client never sees staff-thread photos.
    expect((await getPhoto(owner.cookie, photo.url)).status).toBe(404);
    expect((await getPhoto(stranger.cookie, photo.url)).status).toBe(404);
    expect((await getPhoto(null, photo.url)).status).toBe(401);
  });

  it("a client uploads only into the client chat of their own order", async () => {
    const orderId = await seedOrder(owner.customerId);
    const otherOrder = await seedOrder(stranger.customerId);
    const body = { contentType: "image/png", fileSize: PNG.length };
    expect((await urlReq(null, { orderId, channel: "client", ...body })).status).toBe(401);
    expect((await urlReq(owner.cookie, { orderId, channel: "comments", ...body })).status).toBe(404);
    expect((await urlReq(owner.cookie, { orderId: otherOrder, channel: "client", ...body })).status).toBe(404);
    expect((await urlReq(owner.cookie, { orderId: "../../uploads", channel: "client", ...body })).status).toBe(400);

    const a = await upload(owner.cookie, orderId, "client");
    // The stranger cannot post the owner's photo into their own order, nor into the owner's.
    expect((await postCabinetMsg(stranger.cookie, otherOrder, { text: "", attachments: [a] })).status).toBe(400);
    expect((await postCabinetMsg(stranger.cookie, orderId, { text: "", attachments: [a] })).status).toBe(404);

    // Photo-only message from the client.
    const res = await postCabinetMsg(owner.cookie, orderId, { text: "", attachments: [a] });
    expect(res.status).toBe(201);
    const msg = await res.json();
    expect(msg.text).toBe("");
    const photo: Photo = msg.attachments[0];
    expect((await getPhoto(owner.cookie, photo.url)).status).toBe(200);
    expect((await getPhoto(staff, photo.url)).status).toBe(200);
    expect((await getPhoto(stranger.cookie, photo.url)).status).toBe(404);

    // «Дилеры ждут ответа» says how many photos the photo-only message has.
    const waiting = (await (await fetch(`${baseUrl()}/api/inbox?tab=dealers`, { headers: { Cookie: staff } })).json()).items as Array<{
      orderId: string;
      snippet: string;
      photoCount: number;
    }>;
    expect(waiting.find((i) => i.orderId === orderId)).toMatchObject({ snippet: "", photoCount: 1 });

    // The staff answer with a photo reaches the client too.
    const b = await upload(staff, orderId, "client");
    const reply = await postStaffClientMsg(staff, orderId, { text: "Вот образец", attachments: [b] });
    expect(reply.status).toBe(201);
    const list = await (await fetch(`${baseUrl()}/api/cabinet/orders/${orderId}/messages`, { headers: { Cookie: owner.cookie } })).json();
    const mine = list.find((m: { text: string }) => m.text === "Вот образец");
    expect(mine.attachments).toHaveLength(1);
    expect((await getPhoto(owner.cookie, mine.attachments[0].url)).status).toBe(200);

  });

  it("refuses wrong keys, types, sizes, counts and empty messages", async () => {
    const orderId = await seedOrder();
    const otherOrder = await seedOrder();
    // Type / size at the upload URL.
    expect((await urlReq(staff, { orderId, channel: "comments", contentType: "application/pdf", fileSize: 100 })).status).toBe(415);
    expect((await urlReq(staff, { orderId, channel: "comments", contentType: "image/svg+xml", fileSize: 100 })).status).toBe(415);
    expect((await urlReq(staff, { orderId, channel: "comments", contentType: "image/png", fileSize: 20 * 1024 * 1024 })).status).toBe(413);
    expect((await urlReq(staff, { orderId, channel: "nope", contentType: "image/png", fileSize: 100 })).status).toBe(400);

    // Empty message.
    expect((await postComment(staff, orderId, { text: "  " })).status).toBe(400);

    // A key of another order / never uploaded / staff-thread key into the client chat.
    const foreign = await upload(staff, otherOrder, "comments");
    expect((await postComment(staff, orderId, { text: "x", attachments: [foreign] })).status).toBe(400);
    const ghost = { ...foreign, key: foreign.key.replace(otherOrder, orderId).replace(/-[A-Za-z0-9_-]{12}\./, "-ZZZZZZZZZZZZ.") };
    expect((await postComment(staff, orderId, { text: "x", attachments: [ghost] })).status).toBe(400);
    const staffKey = await upload(staff, orderId, "comments");
    expect((await postStaffClientMsg(staff, orderId, { text: "x", attachments: [staffKey] })).status).toBe(400);
    // Declared type that does not match the key.
    expect((await postComment(staff, orderId, { text: "x", attachments: [{ ...staffKey, mime: "image/jpeg" }] })).status).toBe(400);
    // Traversal in the key.
    expect(
      (await postComment(staff, orderId, { text: "x", attachments: [{ ...staffKey, key: `discussions/${orderId}/comments/../../uploads/a.png` }] }))
        .status,
    ).toBe(400);

    // 11 photos.
    const eleven = Array.from({ length: 11 }, () => staffKey);
    expect((await postComment(staff, orderId, { text: "x", attachments: eleven })).status).toBe(400);

    // Another staff member's pending upload cannot be sent by me.
    expect((await postComment(workshop, orderId, { text: "x", attachments: [staffKey] })).status).toBe(400);

    // A key attaches once: the second send is 409.
    expect((await postComment(staff, orderId, { text: "ok", attachments: [staffKey] })).status).toBe(201);
    const again = await postComment(staff, orderId, { text: "again", attachments: [staffKey] });
    expect(again.status).toBe(409);
    expect((await again.json()).error).toBe("photo_already_sent");
  });

  it("deleting a message removes its photos (rows and stored objects)", async () => {
    const orderId = await seedOrder();
    const a = await upload(staff, orderId, "comments");
    const msg = await (await postComment(staff, orderId, { text: "", attachments: [a] })).json();
    expect(await readLocalFile(a.key)).not.toBeNull();
    const del = await fetch(`${baseUrl()}/api/orders/${orderId}/comments/${msg.id}`, { method: "DELETE", headers: { Cookie: staff } });
    expect(del.status).toBe(200);
    expect(await prisma.messageAttachment.count({ where: { commentId: msg.id } })).toBe(0);
    expect(await readLocalFile(a.key)).toBeNull();
    expect((await getPhoto(staff, msg.attachments[0].url)).status).toBe(404);
  });

  it("a photo-only reply shows as «Фото» in the mentioned user's inbox", async () => {
    const orderId = await seedOrder();
    const original = await (await postComment(staff, orderId, { text: "Пришли фото тиража" })).json();
    const a = await upload(workshop, orderId, "comments");
    const b = await upload(workshop, orderId, "comments");
    const reply = await postComment(workshop, orderId, { text: "", attachments: [a, b], replyToId: original.id });
    expect(reply.status).toBe(201);
    const items = (await (await fetch(`${baseUrl()}/api/inbox?tab=mentions`, { headers: { Cookie: staff } })).json()).items as Array<{
      orderId: string;
      snippet: string;
      photoCount: number;
    }>;
    const row = items.find((i) => i.orderId === orderId);
    expect(row?.snippet).toBe("");
    expect(row?.photoCount).toBe(2);
    // The quote of a photo-only message carries its photo count.
    const r2 = await (await postComment(staff, orderId, { text: "Спасибо", replyToId: (await reply.json()).id })).json();
    expect(r2.replyTo.photoCount).toBe(2);
  });

  it("the same photo sent twice at the same moment: one message, one 409 (no 500)", async () => {
    const orderId = await seedOrder();
    const a = await upload(staff, orderId, "comments");
    const results = await Promise.all(
      [1, 2, 3].map((n) => postComment(staff, orderId, { text: `race ${n}`, attachments: [a] })),
    );
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(2);
    expect(await prisma.messageAttachment.count({ where: { storageKey: a.key } })).toBe(1);
    // The messages of the losing sends were rolled back.
    expect(await prisma.comment.count({ where: { orderId } })).toBe(1);
  });

  it("file names are stored without control characters and capped", async () => {
    const orderId = await seedOrder();
    const a = await upload(staff, orderId, "comments", PNG, `evil\r\nname\u0000${"x".repeat(300)}.png`);
    const msg = await (await postComment(staff, orderId, { text: "", attachments: [a] })).json();
    const name: string = msg.attachments[0].fileName;
    expect(name).not.toMatch(/[\u0000-\u001f]/);
    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith(".png")).toBe(true);
  });

  it("× on an unsent draft deletes it — only the uploader's own, never a sent photo", async () => {
    const orderId = await seedOrder(owner.customerId);
    const discard = (cookie: string, body: Record<string, unknown>) =>
      fetch(`${baseUrl()}/api/discussions/photos/discard`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(body),
      });
    const mine = await upload(staff, orderId, "comments");
    // Someone else (another staff member, a client) cannot remove it.
    expect((await discard(workshop, { orderId, channel: "comments", key: mine.key })).status).toBe(404);
    expect((await discard(owner.cookie, { orderId, channel: "comments", key: mine.key })).status).toBe(404);
    // Wrong order / channel.
    const other = await seedOrder();
    expect((await discard(staff, { orderId: other, channel: "comments", key: mine.key })).status).toBe(404);
    expect((await discard(staff, { orderId, channel: "client", key: mine.key })).status).toBe(404);
    // The uploader can.
    expect((await discard(staff, { orderId, channel: "comments", key: mine.key })).status).toBe(200);
    expect(await readLocalFile(mine.key)).toBeNull();
    expect(await prisma.messageAttachment.count({ where: { storageKey: mine.key } })).toBe(0);

    // A client discards their own draft in their own order's chat.
    const cDraft = await upload(owner.cookie, orderId, "client");
    expect((await discard(stranger.cookie, { orderId, channel: "client", key: cDraft.key })).status).toBe(404);
    expect((await discard(owner.cookie, { orderId, channel: "client", key: cDraft.key })).status).toBe(200);

    // A sent photo is never removed this way.
    const sent = await upload(staff, orderId, "comments");
    expect((await postComment(staff, orderId, { text: "", attachments: [sent] })).status).toBe(201);
    expect((await discard(staff, { orderId, channel: "comments", key: sent.key })).status).toBe(404);
    expect(await readLocalFile(sent.key)).not.toBeNull();
  });

  it("daily cron removes unsent uploads older than a day and stray objects, keeps the rest", async () => {
    const orderId = await seedOrder();
    const oldPending = await upload(staff, orderId, "comments");
    const freshPending = await upload(staff, orderId, "comments");
    const sent = await upload(staff, orderId, "comments");
    expect((await postComment(staff, orderId, { text: "", attachments: [sent] })).status).toBe(201);
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await prisma.messageAttachment.updateMany({ where: { storageKey: { in: [oldPending.key, sent.key] } }, data: { createdAt: dayAgo } });
    // A stray object (no row), old, and a fresh one.
    const strayOld = `discussions/${orderId}/comments/1700000000000-STRAYOLDxxxx.png`;
    const strayFresh = `discussions/${orderId}/comments/1700000000001-STRAYNEWxxxx.png`;
    await saveLocalFile(strayOld, PNG);
    await saveLocalFile(strayFresh, PNG);
    const full = path.join(process.cwd(), ".local-uploads", strayOld);
    await fs.utimes(full, dayAgo, dayAgo);
    for (const k of [sent.key]) await fs.utimes(path.join(process.cwd(), ".local-uploads", k), dayAgo, dayAgo);

    const res = await fetch(`${baseUrl()}/api/cron/discussion-photos`, {
      headers: process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {},
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pendingRemoved).toBeGreaterThanOrEqual(1);
    expect(body.strayObjectsRemoved).toBeGreaterThanOrEqual(1);

    expect(await readLocalFile(oldPending.key)).toBeNull();
    expect(await prisma.messageAttachment.count({ where: { storageKey: oldPending.key } })).toBe(0);
    expect(await readLocalFile(strayOld)).toBeNull();
    // Kept: a fresh unsent upload, a fresh stray object, and an old but sent photo.
    expect(await readLocalFile(freshPending.key)).not.toBeNull();
    expect(await readLocalFile(strayFresh)).not.toBeNull();
    expect(await readLocalFile(sent.key)).not.toBeNull();
    await fs.rm(path.join(process.cwd(), ".local-uploads", strayFresh), { force: true });
  });

  it("«Дилеры ждут ответа»: live orders only; the workshop has no such tab or count", async () => {
    const live = await seedOrder(owner.customerId);
    const delivered = await seedOrder(owner.customerId);
    for (const id of [live, delivered]) {
      expect((await postCabinetMsg(owner.cookie, id, { text: "Есть вопрос" })).status).toBe(201);
    }
    await prisma.order.update({ where: { id: delivered }, data: { status: "DELIVERED" } });
    const items = (await (await fetch(`${baseUrl()}/api/inbox?tab=dealers`, { headers: { Cookie: staff } })).json()).items as Array<{
      orderId: string;
    }>;
    expect(items.some((i) => i.orderId === live)).toBe(true);
    expect(items.some((i) => i.orderId === delivered)).toBe(false);

    const ws = await (await fetch(`${baseUrl()}/api/inbox/counts`, { headers: { Cookie: workshop } })).json();
    expect(ws.dealers).toBe(0);
    const wsItems = (await (await fetch(`${baseUrl()}/api/inbox?tab=dealers`, { headers: { Cookie: workshop } })).json()).items;
    expect(wsItems).toEqual([]);
  });
});
