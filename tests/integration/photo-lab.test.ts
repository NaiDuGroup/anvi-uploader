/**
 * The photo lab: photos leave the workshop's board, go to the lab in reviewed
 * shipments and come back; the order is ready only when every line is done.
 * Route handlers and the shipment run in-process against a LOCAL database; the
 * e-mail provider is a fake. Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/photo-lab.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unzipSync } from "fflate";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ admin: null as string | null, customer: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "admin_session" ? jar.admin : name === "customer_session" ? jar.customer : null;
      return value ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers(),
}));
/** Work after the response is run by the test, when it wants it. */
const later = vi.hoisted(() => ({ tasks: [] as (() => Promise<unknown>)[] }));
vi.mock("@/lib/runAfter", () => ({ runAfter: (task: () => Promise<unknown>) => void later.tasks.push(task) }));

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
import { otherMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { saveLocalFile } from "@/lib/local-storage";
import type { SendResult } from "@/lib/email/send";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { fetchOrderOverview } from "@/lib/workshopBoard/fetchOrderOverview";
import { EMPTY_ORDER_EXTRA_FILTERS, type OrderLabFilter } from "@/lib/orderExtraFilterParams";
import { fetchLabPage } from "@/lib/photoLab/labPageData";
import { remindAboutLabQueue } from "@/lib/photoLab/reminder";
import {
  createShipment,
  expireStaleShipments,
  lineFingerprint,
  LAB_LINE_SELECT,
  receiveLabLines,
  receiveShipment,
  requeueLabLine,
  resendShipmentEmail,
  retryShipment,
  runShipment,
  type ShipmentDeps,
} from "@/lib/photoLab/shipments";
import { PATCH as patchOrder, DELETE as trashOrder } from "@/app/api/orders/[id]/route";
import { POST as replaceFile } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { PATCH as patchLineStatus } from "@/app/api/orders/[id]/lines/status/route";
import { POST as createStaff } from "@/app/api/admin/orders/route";
import { PATCH as editStaff } from "@/app/api/admin/orders/[id]/route";
import { POST as startWork } from "@/app/api/admin/orders/[id]/start-work/route";
import { POST as setPlace } from "@/app/api/admin/orders/[id]/lines/[lineId]/place/route";
import { GET as labPage } from "@/app/api/admin/photo-lab/route";
import { GET as labBadge } from "@/app/api/admin/photo-lab/badge/route";
import { POST as postShipment } from "@/app/api/admin/photo-lab/shipments/route";
import { POST as shipmentAction } from "@/app/api/admin/photo-lab/shipments/[id]/route";
import { POST as labLines } from "@/app/api/admin/photo-lab/lines/route";
import { GET as getSettings, PUT as putSettings } from "@/app/api/admin/photo-lab/settings/route";
import { GET as download } from "@/app/api/photo-lab/[token]/route";
import { GET as track } from "@/app/api/track/[token]/route";
import { POST as previewMerge } from "@/app/api/admin/orders/merge/preview/route";
import { POST as merge } from "@/app/api/admin/orders/merge/route";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3737${STAMP}`;
const MAIL = `it-lab-${STAMP}@example.test`;
const req = (url: string, method = "GET", body?: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

type Kind = "mug" | "photo" | "magnet" | "document";

describe.skipIf(!isLocalDb)("integration: photo lab", () => {
  const users: Record<"admin" | "workshop" | "superadmin" | "accountant" | "customer", { id: string; cookie: string }> = {} as never;
  const orderIds: string[] = [];
  const saved: Record<string, string | undefined> = {};
  let settingsBefore: { email: string | null; emailCopies: string[]; subject: string | null; message: string | null; remindedDay: string | null } | null = null;
  let jpeg: Buffer;

  const sent: { to: string; bcc?: readonly string[]; text: string; idempotencyKey?: string }[] = [];
  const mailer = (result: Partial<SendResult> = {}): ShipmentDeps["send"] =>
    (async (m: { to: string; bcc?: readonly string[]; text: string; idempotencyKey?: string }) => {
      sent.push(m);
      return { provider: "resend", status: "sent", ...result };
    }) as never;
  const as = (role: keyof typeof users | null): void => void (jar.admin = role ? users[role].cookie : null);
  const load = (id: string) =>
    prisma.order.findUniqueOrThrow({ where: { id }, include: { files: true, orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });

  async function photoFile(name = "poza.jpg"): Promise<{ fileUrl: string; fileName: string }> {
    const fileUrl = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-${name}`;
    await saveLocalFile(fileUrl, jpeg);
    return { fileUrl, fileName: name };
  }

  /** An order as the site's checkout or the wizard leaves it: every line has its default place. */
  async function order(kinds: Kind[], over: Record<string, unknown> = {}, copies = 2) {
    const o = await prisma.order.create({
      data: {
        phone: PHONE,
        clientName: `Ion Secret ${STAMP}`,
        productType: kinds[0] === "mug" ? "mug" : "paper_print",
        price: 100,
        source: "shop",
        customerEmail: MAIL,
        deliveryMethod: "pickup",
        publicToken: randomUUID(),
        status: "NEW",
        expiresAt: new Date(Date.now() + 86_400_000),
        ...over,
      } as never,
    });
    orderIds.push(o.id);
    for (const [i, kind] of kinds.entries()) {
      const isPhoto = kind === "photo" || kind === "magnet";
      const f = await photoFile(`Ion Secret ${i}.jpg`);
      await prisma.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i,
          productType: kind === "mug" ? "mug" : "paper_print",
          workPlace: isPhoto ? "lab" : "workshop",
          ...(kind === "mug" ? { mugProductSnapshot: otherMugProductSnapshot() as never } : {}),
          ...(isPhoto
            ? {
                shopLineData: {
                  kind: "print",
                  title: "Foto",
                  quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "glossy", copies, ...(kind === "magnet" ? { magnet: true } : {}) }] },
                  printItems: [{ fileKey: f.fileUrl, fileName: f.fileName, total: 10 }],
                },
              }
            : {}),
          files: { create: [{ orderId: o.id, ...f, copies, color: "color", paperType: isPhoto ? "other:10x15" : kind === "document" ? "A4" : null }] },
        },
      });
    }
    return load(o.id);
  }

  const start = async (id: string) => startWork(req(`/api/admin/orders/${id}/start-work`, "POST"), ctx({ id }));
  const patch = async (id: string, body: unknown) => patchOrder(req(`/api/orders/${id}`, "PATCH", body), ctx({ id }));
  const lineStatus = async (lineId: string, status: string) => {
    const { orderId } = await prisma.orderLine.findUniqueOrThrow({ where: { id: lineId } });
    return patchLineStatus(req("/x", "PATCH", { lineIds: [lineId], status }), ctx({ id: orderId }));
  };
  const picked = async (ids: string[]) =>
    (await prisma.orderLine.findMany({ where: { id: { in: ids } }, select: LAB_LINE_SELECT })).map((l) => ({ id: l.id, fingerprint: lineFingerprint(l) }));
  async function ship(ids: string[], deps: ShipmentDeps = { send: mailer() }) {
    const { id } = await createShipment({ requestKey: randomUUID(), lines: await picked(ids), userId: users.admin.id });
    await runShipment(id, deps);
    return prisma.photoLabShipment.findUniqueOrThrow({ where: { id }, include: { items: true } });
  }
  const readyMails = (orderId: string) => prisma.emailLog.count({ where: { orderId, template: { contains: "ready" } } });
  const runLater = async (): Promise<void> => {
    for (const task of later.tasks.splice(0)) await task();
  };
  const boardOrders = async (): Promise<{ orderId: string; orderLineId: string; labPhotos?: number; totalLines: number }[]> => {
    const board = await fetchWorkshopBoardData({ id: users.admin.id, role: "admin" } as never);
    const out: { orderId: string; orderLineId: string; labPhotos?: number; totalLines: number }[] = [];
    JSON.stringify(board, (_k, v: unknown) => {
      if (v && typeof v === "object" && "orderId" in v && "totalLines" in v) out.push(v as never);
      return v;
    });
    return out;
  };

  beforeAll(async () => {
    for (const [k, v] of Object.entries({ R2_ACCOUNT_ID: "local-dev", RESEND_API_KEY: "", EMAIL_FROM: "", TELEGRAM_BOT_TOKEN: "" })) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      throw new Error(`unexpected fetch ${String(input)}`);
    });
    jpeg = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#3060c0" } }).jpeg().toBuffer();
    for (const role of ["admin", "workshop", "superadmin", "accountant"] as const) {
      const u = await prisma.user.create({ data: { name: `it-lab-${role}-${STAMP}@anvi.test`, role, password: hashPassword("x-not-used") } });
      users[role] = { id: u.id, cookie: await createSession(u.id) };
    }
    const s = await prisma.photoLabSettings.findUnique({ where: { id: "default" } });
    settingsBefore = s && { email: s.email, emailCopies: s.emailCopies, subject: s.subject, message: s.message, remindedDay: s.remindedDay };
    const lab = { email: "lab@example.test", emailCopies: [] as string[], subject: "ANVI", message: "Bună ziua" };
    await prisma.photoLabSettings.upsert({ where: { id: "default" }, create: { id: "default", ...lab }, update: { ...lab, remindedDay: null } });
  });
  beforeEach(() => {
    sent.length = 0;
    later.tasks.length = 0;
    as("admin");
  });
  afterAll(async () => {
    const items = await prisma.photoLabShipmentItem.findMany({ where: { shipment: { createdById: users.admin?.id } }, select: { shipmentId: true } });
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { phone: PHONE }] } });
    await prisma.photoLabShipment.deleteMany({ where: { OR: [{ id: { in: items.map((i) => i.shipmentId) } }, { createdById: users.admin?.id }] } });
    if (settingsBefore) await prisma.photoLabSettings.update({ where: { id: "default" }, data: settingsBefore });
    else await prisma.photoLabSettings.deleteMany({ where: { id: "default" } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users).map((u) => u.id) } } });
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.$disconnect();
  });

  it("the staff wizard gives a magnet to the lab and a document to the workshop", async () => {
    const res = await createStaff(
      req("/api/admin/orders", "POST", {
        phone: PHONE,
        clientName: "IT Lab",
        price: 100,
        lines: [
          { productType: "paper_print", files: [{ ...(await photoFile()), copies: 2, color: "bw", paperType: "A4", photoMagnet: { size: "10x15", finish: "matte" } }] },
          { productType: "paper_print", files: [{ ...(await photoFile("doc.jpg")), copies: 1, color: "bw", paperType: "A4" }] },
        ],
      }),
    );
    const { id } = (await res.json()) as { id: string };
    orderIds.push(id);
    let o = await load(id);
    expect(o.orderLines.map((l) => [l.workPlace, l.labStatus])).toEqual([["lab", "QUEUED"], ["workshop", null]]);
    // The wizard's orders are in work at once, so the photos are queued already.
    expect(o.status).toBe("SENT_TO_WORKSHOP");
    // An edit that turns the magnet into a document moves the line back.
    const [a, b] = o.orderLines;
    const edit = await editStaff(
      req(`/api/admin/orders/${id}`, "PATCH", {
        phone: PHONE,
        clientName: "IT Lab",
        price: 100,
        lines: [
          { orderLineId: a!.id, productType: "paper_print", files: [{ fileId: a!.files[0]!.id, copies: 2, photoMagnet: null, paperType: "A4", color: "bw" }] },
          { orderLineId: b!.id, productType: "paper_print", files: [{ fileId: b!.files[0]!.id, copies: 1 }] },
        ],
      }),
      ctx({ id }),
    );
    expect(edit.status, await edit.clone().text()).toBe(200);
    o = await load(id);
    expect(o.orderLines.map((l) => l.workPlace)).toEqual(["workshop", "workshop"]);
  });

  it("photos only: never on the board or in a workshop status; ready + e-mail when received", async () => {
    const o = await order(["photo"]);
    expect((await start(o.id)).status).toBe(200);
    let now = await load(o.id);
    expect([now.status, now.isWorkshop, now.orderLines[0]!.labStatus]).toEqual(["IN_PROGRESS", false, "QUEUED"]);
    expect((await boardOrders()).some((x) => x.orderId === o.id)).toBe(false);

    // The old way in the status menu ends in the same place.
    const viaMenu = await order(["magnet"]);
    expect((await patch(viaMenu.id, { status: "SENT_TO_WORKSHOP" })).status).toBe(200);
    now = await load(viaMenu.id);
    expect([now.status, now.isWorkshop, now.orderLines[0]!.labStatus]).toEqual(["IN_PROGRESS", false, "QUEUED"]);

    for (const status of ["READY_IN_STUDIO", "DELIVERED", "RETURNED_TO_STUDIO"]) {
      const res = await patch(o.id, { status });
      expect(res.status, status).toBe(409);
      expect(await res.json()).toMatchObject({ error: "lines_at_lab", lines: [expect.stringContaining(".1/1")] });
    }
    await runLater();
    expect(await readyMails(o.id)).toBe(0);

    const s = await ship([o.orderLines[0]!.id]);
    expect(s.status).toBe("SENT");
    now = await load(o.id);
    expect([now.status, now.orderLines[0]!.labStatus, now.orderLines[0]!.productionStatus]).toEqual(["IN_PROGRESS", "SENT", "PRINTING"]);

    const res = await labLines(req("/x", "POST", { action: "receive", lineIds: [o.orderLines[0]!.id] }));
    expect(await res.json()).toMatchObject({ changed: 1, readyOrders: [{ id: o.id }] });
    await runLater();
    expect((await load(o.id)).status).toBe("READY_IN_STUDIO");
    expect(await readyMails(o.id)).toBe(1);
    // A second click: nothing more.
    await labLines(req("/x", "POST", { action: "receive", lineIds: [o.orderLines[0]!.id] }));
    await runLater();
    expect(await readyMails(o.id)).toBe(1);
  });

  it("mug + photos, workshop first: waits for the lab, then ready", async () => {
    const o = await order(["mug", "photo", "photo"], {}, 10);
    await start(o.id);
    let now = await load(o.id);
    expect([now.status, now.orderLines.map((l) => l.labStatus)]).toEqual(["SENT_TO_WORKSHOP", [null, "QUEUED", "QUEUED"]]);
    const cards = (await boardOrders()).filter((x) => x.orderId === o.id);
    // The mug only (the board's answer names a line more than once).
    expect(new Set(cards.map((c) => c.orderLineId))).toEqual(new Set([o.orderLines[0]!.id]));
    expect(cards[0]).toMatchObject({ labPhotos: 20, totalLines: 3 });
    const overview = JSON.stringify(await fetchOrderOverview(o.id, { id: users.workshop.id, role: "workshop" } as never));
    expect(overview.match(/"place":"lab"/g)).toHaveLength(2);

    const mug = o.orderLines[0]!.id;
    expect((await lineStatus(mug, "DONE")).status).toBe(200);
    now = await load(o.id);
    expect(now.status).toBe("WORKSHOP_PRINTING");
    // Neither the workshop's «all ready» nor a hand-written status gets past the photos.
    const all = await patch(o.id, { status: "WORKSHOP_READY" });
    expect(all.status).toBe(200);
    expect((await load(o.id)).status).toBe("WORKSHOP_PRINTING");
    expect((await patch(o.id, { status: "READY_IN_STUDIO" })).status).toBe(409);
    expect((await lineStatus(o.orderLines[1]!.id, "DONE")).status).toBe(409);

    const s = await ship(o.orderLines.slice(1).map((l) => l.id));
    await receiveLabLines([o.orderLines[1]!.id], users.admin.id);
    expect((await load(o.id)).status).toBe("WORKSHOP_PRINTING");
    await receiveShipment(s.id, users.admin.id);
    expect((await load(o.id)).status).toBe("WORKSHOP_READY");
    await runLater();
    expect(await readyMails(o.id)).toBe(0);
    expect((await patch(o.id, { status: "READY_IN_STUDIO" })).status).toBe(200);
    await runLater();
    expect(await readyMails(o.id)).toBe(1);
  });

  it("mug + photos, lab first: ready only with the mug", async () => {
    const o = await order(["mug", "photo"]);
    await start(o.id);
    const s = await ship([o.orderLines[1]!.id]);
    expect((await load(o.id)).status).toBe("SENT_TO_WORKSHOP");
    await receiveShipment(s.id, users.admin.id);
    expect((await load(o.id)).status).toBe("SENT_TO_WORKSHOP");
    expect((await boardOrders()).find((x) => x.orderId === o.id)?.labPhotos).toBeUndefined();
    await lineStatus(o.orderLines[0]!.id, "DONE");
    expect((await load(o.id)).status).toBe("WORKSHOP_READY");
  });

  it("mug + photos back from ISSUE: the printed mug stays, the photos stay at the lab", async () => {
    const o = await order(["mug", "mug", "photo"]);
    await start(o.id);
    const s = await ship([o.orderLines[2]!.id]);
    const [mug, second] = o.orderLines.map((l) => l.id) as [string, string];
    const state = async () => {
      const now = await load(o.id);
      return [now.status, now.orderLines.map((l) => l.productionStatus), now.orderLines[2]!.labStatus];
    };
    const viaIssue = async (status: string) => {
      expect((await patch(o.id, { status: "ISSUE", issueReason: "вопрос к клиенту" })).status).toBe(200);
      expect((await patch(o.id, { status })).status).toBe(200);
    };
    await lineStatus(mug, "DONE");
    await viaIssue("SENT_TO_WORKSHOP");
    expect(await state()).toEqual(["WORKSHOP_PRINTING", ["DONE", "WAITING", "PRINTING"], "SENT"]);
    await viaIssue("WORKSHOP_PRINTING");
    expect(await state()).toEqual(["WORKSHOP_PRINTING", ["DONE", "PRINTING", "PRINTING"], "SENT"]);
    await lineStatus(second, "DONE");
    // Only the photos are out: «Готово в цеху» goes on waiting for them.
    await viaIssue("WORKSHOP_READY");
    expect(await state()).toEqual(["WORKSHOP_PRINTING", ["DONE", "DONE", "PRINTING"], "SENT"]);
    // All mugs printed + sent back = a reprint of the mugs, never of the photos.
    await viaIssue("SENT_TO_WORKSHOP");
    expect(await state()).toEqual(["SENT_TO_WORKSHOP", ["WAITING", "WAITING", "PRINTING"], "SENT"]);
    for (const id of [mug, second]) await lineStatus(id, "DONE");
    await receiveShipment(s.id, users.admin.id);
    expect(await state()).toEqual(["WORKSHOP_READY", ["DONE", "DONE", "DONE"], "RECEIVED"]);
  });

  it("two presses at once and a repeated press make one shipment", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const lines = await picked([o.orderLines[0]!.id]);
    const requestKey = randomUUID();
    const press = (key: string) => createShipment({ requestKey: key, lines, userId: users.admin.id });
    const same = await Promise.all([press(requestKey), press(requestKey), press(requestKey)]);
    expect(new Set(same.map((r) => r.id)).size).toBe(1);
    expect(same.filter((r) => r.created)).toHaveLength(1);
    // Another tab with its own key: the line is taken.
    await expect(press(randomUUID())).rejects.toMatchObject({ code: "changed" });
    await Promise.all([runShipment(same[0]!.id, { send: mailer() }), runShipment(same[0]!.id, { send: mailer() })]);
    expect(new Set(sent.map((m) => m.idempotencyKey)).size).toBe(1);
    expect(await prisma.orderLog.count({ where: { orderId: o.id, action: "line_lab_status", newValue: "SENT" } })).toBe(1);
    expect((await press(requestKey)).created).toBe(false);
  });

  it("two tabs with different keys at the same time: one wins", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const lines = await picked([o.orderLines[0]!.id]);
    const r = await Promise.allSettled([1, 2, 3].map(() => createShipment({ requestKey: randomUUID(), lines, userId: users.admin.id })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("failed e-mail: photos stay queued, «Повторить» sends the same archive once", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const id = o.orderLines[0]!.id;
    const s = await ship([id], { send: mailer({ status: "failed", error: "boom" }) });
    expect([s.status, s.failCode, s.emailStatus]).toEqual(["FAILED", "email_failed", "failed"]);
    expect((await load(o.id)).orderLines[0]).toMatchObject({ labStatus: "QUEUED", labShipmentId: null, productionStatus: "WAITING" });
    expect((await fetchLabPage()).queue.some((q) => q.id === id)).toBe(true);
    await retryShipment(s.id, users.admin.id);
    await expect(retryShipment(s.id, users.admin.id)).rejects.toMatchObject({ code: "wrong_state" });
    await runShipment(s.id, { send: mailer() });
    const after = await prisma.photoLabShipment.findUniqueOrThrow({ where: { id: s.id } });
    expect([after.status, after.archiveKey]).toEqual(["SENT", s.archiveKey]);
    expect(sent[0]!.idempotencyKey).toBe(sent[1]!.idempotencyKey);
  });

  it("copies: checked on save, sent blind, kept with the shipment; a wanted repeat goes to them too", async () => {
    as("superadmin");
    const save = async (emailCopies: string) =>
      (await putSettings(req("/x", "PUT", { email: "lab@example.test", emailCopies, subject: "ANVI", message: "Bună ziua" }))) as Response;
    try {
      const ok = await save("one@example.test, LAB@example.test, One@example.test");
      expect([ok.status, ((await ok.json()) as { emailCopies: string[] }).emailCopies]).toEqual([200, ["one@example.test"]]);
      const bad = await save("two@example.test, two@");
      expect([bad.status, await bad.json()]).toEqual([400, { ok: false, error: "bad_copy", value: "two@" }]);
      expect((await save([..."abcdef"].map((c) => `${c}@example.test`).join(", "))).status).toBe(400);
      expect((await prisma.photoLabSettings.findUniqueOrThrow({ where: { id: "default" } })).emailCopies).toEqual(["one@example.test"]);

      const o = await order(["photo"]);
      await start(o.id);
      const s = await ship([o.orderLines[0]!.id], { send: mailer({ status: "failed", error: "boom" }) });
      // Another copy list before «Повторить»: another e-mail for the provider, so another key.
      expect((await save("one@example.test, two@example.test")).status).toBe(200);
      await retryShipment(s.id, users.admin.id);
      await runShipment(s.id, { send: mailer() });
      expect(sent.map((m) => [m.to, m.bcc])).toEqual([
        ["lab@example.test", ["one@example.test"]],
        ["lab@example.test", ["one@example.test", "two@example.test"]],
      ]);
      expect(sent[1]!.idempotencyKey).not.toBe(sent[0]!.idempotencyKey);
      expect(sent[1]!.text).not.toContain("two@example.test");
      const card = async () => (await fetchLabPage()).shipments.find((x) => x.id === s.id)?.emailCopies;
      expect(await card()).toEqual(["one@example.test", "two@example.test"]);

      expect((await save("two@example.test")).status).toBe(200);
      for (const at of [120_000, 240_000]) await resendShipmentEmail(s.id, { send: mailer(), now: () => new Date(Date.now() + at) });
      expect(sent.slice(2).map((m) => m.bcc)).toEqual([["two@example.test"], ["two@example.test"]]);
      expect(new Set(sent.map((m) => m.idempotencyKey)).size).toBe(4);
      expect(await card()).toEqual(["two@example.test"]);
    } finally {
      await prisma.photoLabSettings.update({ where: { id: "default" }, data: { emailCopies: [] } });
    }
  });

  it("a build whose function died is given up and its photos wait again", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const { id } = await createShipment({ requestKey: randomUUID(), lines: await picked([o.orderLines[0]!.id]), userId: users.admin.id });
    await expireStaleShipments(new Date(Date.now() + 60_000));
    expect((await prisma.photoLabShipment.findUniqueOrThrow({ where: { id } })).status).toBe("BUILDING");
    await expireStaleShipments(new Date(Date.now() + 7 * 60_000));
    expect(await prisma.photoLabShipment.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "FAILED", failCode: "interrupted" });
    expect((await load(o.id)).orderLines[0]).toMatchObject({ labStatus: "QUEUED", labShipmentId: null });
    // The late function finds its shipment closed and changes nothing.
    await runShipment(id, { send: mailer() });
    expect(sent).toHaveLength(0);
  });

  it("a bad file holds back its own line, named; a replaced file goes next time", async () => {
    const good = await order(["photo"]);
    const bad = await order(["photo"]);
    await start(good.id);
    await start(bad.id);
    await saveLocalFile(bad.files[0]!.fileUrl, Buffer.from("not a photo"));
    const s = await ship([good.orderLines[0]!.id, bad.orderLines[0]!.id]);
    expect(s.status).toBe("SENT");
    expect(s.items.map((i) => [i.orderNumber, i.status]).sort()).toEqual([[good.orderNumber, "SENT"], [bad.orderNumber, "BLOCKED"]].sort());
    const row = (await fetchLabPage()).queue.find((q) => q.id === bad.orderLines[0]!.id);
    expect(row?.blocks).toEqual([{ code: "not_convertible", fileNames: [bad.files[0]!.fileName] }]);
    await expect(createShipment({ requestKey: randomUUID(), lines: await picked([bad.orderLines[0]!.id]), userId: users.admin.id })).resolves.toBeTruthy();
  });

  it("staff replace a photo until it leaves for the lab: size, paper, place and queue stay", async () => {
    const o = await order(["photo", "document"]);
    const [photo, doc] = o.orderLines as [(typeof o.orderLines)[0], (typeof o.orderLines)[0]];
    const replace = async (line: { id: string; files: { id: string }[] }, file: { fileUrl: string; fileName: string }) => {
      const res = await replaceFile(req("/x", "POST", { fileId: line.files[0]!.id, files: [file] }), ctx({ id: o.id, lineId: line.id }));
      const body = (await res.json()) as { error?: string; detail?: string };
      return { status: res.status, error: body.error, detail: body.detail, line: (await load(o.id)).orderLines.find((l) => l.id === line.id)! };
    };
    // Before the work starts.
    const first = await replace(photo, await photoFile("noua.jpg"));
    expect([first.status, first.line.files[0]!.fileName, first.line.labStatus]).toEqual([200, "noua.jpg", null]);
    await start(o.id);
    // A file the lab could not open: the replacement goes with the next shipment.
    await prisma.orderLine.update({ where: { id: photo.id }, data: { labError: [{ code: "not_convertible", fileNames: ["noua.jpg"] }] } });
    const second = await replace(first.line, await photoFile("buna.jpg"));
    expect(second.line).toMatchObject({ workPlace: "lab", labStatus: "QUEUED", labError: null, productionStatus: "WAITING" });
    expect(second.line.files[0]).toMatchObject({ fileName: "buna.jpg", copies: 2, color: "color", paperType: "other:10x15" });
    const data = second.line.shopLineData as { quote: { items: object[] }; printItems: { fileKey: string }[] };
    expect([data.quote.items, data.printItems[0]!.fileKey]).toEqual([[{ size: "10x15", finish: "glossy", copies: 2 }], second.line.files[0]!.fileUrl]);
    expect(await prisma.orderFileArchive.count({ where: { orderLineId: photo.id, reason: "staff_replace" } })).toBe(2);
    expect(await prisma.orderLog.count({ where: { orderId: o.id, action: "line_file_replaced" } })).toBe(2);
    // Only a picture, and only for the lab: the workshop's line goes through its own mark.
    expect(await replace(second.line, await photoFile("a.pdf"))).toMatchObject({ status: 400, detail: "photo_required" });
    expect(await replace(second.line, { fileName: "https://e.test/a.jpg", fileUrl: "https://e.test/a.jpg" })).toMatchObject({ status: 400, detail: "photo_required" });
    expect(await replace(doc, await photoFile())).toMatchObject({ status: 409, error: "line_not_flagged" });
    // In a shipment being built, and once it is at the lab.
    const { id } = await createShipment({ requestKey: randomUUID(), lines: await picked([photo.id]), userId: users.admin.id });
    expect(await replace(second.line, await photoFile())).toMatchObject({ status: 409, error: "lab_line_sent" });
    await runShipment(id, { send: mailer() });
    const sentLine = await replace(second.line, await photoFile());
    expect([sentLine.status, sentLine.error, sentLine.line.labStatus, sentLine.line.files[0]!.fileName]).toEqual([409, "lab_line_sent", "SENT", "buna.jpg"]);
  });

  it("the archive: copies as files, no names or phones; the link opens without login and expires", async () => {
    const o = await order(["photo"], {}, 3);
    await start(o.id);
    const s = await ship([o.orderLines[0]!.id]);
    const mail = JSON.stringify(sent);
    for (const secret of ["Secret", PHONE, MAIL]) expect(mail).not.toContain(secret);
    expect(sent[0]!.text).toContain(`/api/photo-lab/${s.linkToken}`);
    as(null);
    const res = await download(req("/x"), ctx({ token: s.linkToken }));
    expect(res.status).toBe(200);
    const names = Object.keys(unzipSync(new Uint8Array(await res.arrayBuffer())));
    const dir = `${s.folderName}/10x15 gleanet/${o.orderNumber}/${o.orderNumber}-001`;
    expect(names.sort()).toEqual([`${dir}_1.jpg`, `${dir}_2.jpg`, `${dir}_3.jpg`]);
    expect((await download(req("/x"), ctx({ token: "A".repeat(43) }))).status).toBe(404);
    await prisma.photoLabShipment.update({ where: { id: s.id }, data: { linkExpiresAt: new Date(Date.now() - 1000) } });
    expect((await download(req("/x"), ctx({ token: s.linkToken }))).status).toBe(404);
    // Sending the e-mail again makes the link work again, once per minute.
    await prisma.photoLabShipment.update({ where: { id: s.id }, data: { emailAt: new Date(Date.now() - 120_000) } });
    await Promise.all([resendShipmentEmail(s.id, { send: mailer() }), resendShipmentEmail(s.id, { send: mailer() })]);
    expect(sent).toHaveLength(2);
    expect((await download(req("/x"), ctx({ token: s.linkToken }))).status).toBe(200);
  });

  it("changed, deleted and trashed after sending → a warning; sent again → next shipment", async () => {
    const changed = await order(["photo"]);
    const trashed = await order(["photo"]);
    const deleted = await order(["photo", "photo"]);
    for (const o of [changed, trashed, deleted]) await start(o.id);
    const s = await ship([changed, trashed, deleted].map((o) => o.orderLines[0]!.id));
    await prisma.file.update({ where: { id: changed.files[0]!.id }, data: { copies: 9 } });
    expect((await trashOrder(req("/x", "DELETE"), ctx({ id: trashed.id }))).status).toBe(200);
    await prisma.orderLine.delete({ where: { id: deleted.orderLines[0]!.id } });
    const card = (await fetchLabPage()).shipments.find((x) => x.id === s.id)!;
    const warnings = Object.fromEntries(card.lines.map((l) => [l.orderNumber, l.warnings]));
    expect(warnings).toEqual({ [changed.orderNumber]: ["changed"], [trashed.orderNumber]: ["order_trashed"], [deleted.orderNumber]: ["deleted"] });
    await requeueLabLine(changed.orderLines[0]!.id, users.admin.id);
    expect((await load(changed.id)).orderLines[0]).toMatchObject({ labStatus: "QUEUED", labShipmentId: null, productionStatus: "WAITING" });
    const again = await ship([changed.orderLines[0]!.id]);
    expect(again.id).not.toBe(s.id);
  });

  it("a line that changed since the admin looked is not sent", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const lines = await picked([o.orderLines[0]!.id]);
    await prisma.file.update({ where: { id: o.files[0]!.id }, data: { copies: 5 } });
    await expect(createShipment({ requestKey: randomUUID(), lines, userId: users.admin.id })).rejects.toMatchObject({ code: "changed" });
  });

  it("a received photo sent again takes the ready status back", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const s = await ship([o.orderLines[0]!.id]);
    await receiveShipment(s.id, users.admin.id);
    expect((await load(o.id)).status).toBe("READY_IN_STUDIO");
    await requeueLabLine(o.orderLines[0]!.id, users.admin.id);
    expect((await load(o.id)).status).toBe("IN_PROGRESS");
  });

  it("places by hand: workshop ↔ lab ↔ studio, not once it is at the lab", async () => {
    const o = await order(["mug", "photo"]);
    const [mug, photo] = o.orderLines;
    const place = (lineId: string, body: unknown) => setPlace(req("/x", "POST", body), ctx({ id: o.id, lineId }));
    expect((await place(photo!.id, { place: "workshop" })).status).toBe(200);
    expect((await load(o.id)).orderLines[1]).toMatchObject({ workPlace: "workshop", workPlaceManual: true });
    expect((await place(photo!.id, { place: "lab" })).status).toBe(200);
    expect((await place(mug!.id, { place: "studio" })).status).toBe(200);
    await start(o.id);
    expect((await load(o.id)).status).toBe("IN_PROGRESS");
    const s = await ship([photo!.id]);
    expect((await place(photo!.id, { place: "workshop" })).status).toBe(409);
    await receiveShipment(s.id, users.admin.id);
    expect((await load(o.id)).status).toBe("IN_PROGRESS");
    expect((await place(mug!.id, { studioDone: true })).status).toBe(200);
    expect((await load(o.id)).status).toBe("READY_IN_STUDIO");
    await runLater();
    expect(await readyMails(o.id)).toBe(1);
  });

  it("the list filter finds each state", async () => {
    const orders = {
      not_handed: await order(["photo"]),
      queued: await order(["photo"]),
      at_lab: await order(["mug", "photo"]),
      waiting: await order(["mug", "photo"]),
      none: await order(["mug"]),
    };
    for (const o of [orders.queued, orders.at_lab, orders.waiting]) await start(o.id);
    await ship([orders.at_lab.orderLines[1]!.id, orders.waiting.orderLines[1]!.id]);
    await lineStatus(orders.waiting.orderLines[0]!.id, "DONE");
    const found = async (lab: OrderLabFilter) => {
      const r = await fetchOrdersData({ id: users.admin.id, name: "it", role: "admin" }, { page: 1, limit: 100, extra: { ...EMPTY_ORDER_EXTRA_FILTERS, lab } });
      return Object.entries(orders).filter(([, o]) => r.orders.some((x) => x.id === o.id)).map(([k]) => k);
    };
    expect(await found("not_handed")).toEqual(["not_handed"]);
    expect(await found("queued")).toEqual(["queued"]);
    expect(await found("at_lab")).toEqual(["at_lab", "waiting"]);
    expect(await found("waiting")).toEqual(["waiting"]);
  });

  it("merged order: photos of both wait together; an order with photos at the lab is not merged away", async () => {
    const target = await order(["mug"], { source: "studio", customerEmail: null });
    const source = await order(["photo"], { source: "studio", customerEmail: null });
    await start(source.id);
    const preview = (await (await previewMerge(req("/x", "POST", { orderIds: [target.id, source.id] }))).json()) as { orders: { id: string; fingerprint: string }[] };
    const res = await merge(
      req("/x", "POST", { keepId: target.id, orders: preview.orders.map((o) => ({ id: o.id, fingerprint: o.fingerprint })) }),
    );
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    const now = await load(target.id);
    expect(now.orderLines.map((l) => l.workPlace)).toEqual(["workshop", "lab"]);
    expect(now.orderLines[1]!.labShipmentId).toBeNull();
    await start(target.id);
    const s = await ship([now.orderLines[1]!.id]);
    expect(s.items[0]!.orderNumber).toBe(target.orderNumber);
    expect((await patch(target.id, { status: "READY_IN_STUDIO" })).status).toBe(409);

    // Photos of a source at the lab: the archive there has its number, so the order stays.
    const away = await order(["photo"], { source: "studio", customerEmail: null });
    await start(away.id);
    await ship([away.orderLines[0]!.id]);
    const p2 = (await (await previewMerge(req("/x", "POST", { orderIds: [target.id, away.id] }))).json()) as typeof preview;
    const refused = await merge(req("/x", "POST", { keepId: target.id, orders: p2.orders.map((o) => ({ id: o.id, fingerprint: o.fingerprint })) }));
    expect(refused.status).toBe(409);
    expect((await load(away.id)).orderLines).toHaveLength(1);
  });

  it("who may do what", async () => {
    const o = await order(["photo"]);
    const line = o.orderLines[0]!.id;
    const calls = {
      page: () => labPage(),
      badge: () => labBadge(),
      send: () => postShipment(req("/x", "POST", { requestKey: randomUUID(), lines: [{ id: line, fingerprint: "x" }] })),
      shipment: () => shipmentAction(req("/x", "POST", { action: "receive" }), ctx({ id: "none" })),
      lines: () => labLines(req("/x", "POST", { action: "receive", lineIds: [line] })),
      settings: () => getSettings(),
      saveSettings: () => putSettings(req("/x", "PUT", { email: "x@example.test", emailCopies: "", subject: "", message: "" })),
      start: () => startWork(req("/x", "POST"), ctx({ id: "none" })),
    };
    const codes = async (role: keyof typeof users | null): Promise<Record<string, number>> => {
      as(role);
      const out: Record<string, number> = {};
      for (const [k, call] of Object.entries(calls)) out[k] = (await call())!.status;
      return out;
    };
    const all = (n: number) => Object.fromEntries(Object.keys(calls).map((k) => [k, n]));
    expect(await codes(null)).toEqual(all(401));
    // A customer's or a dealer's session is not a staff session.
    const dealer = await prisma.user.create({ data: { name: `it-lab-customer-${STAMP}@anvi.test`, role: "customer", password: hashPassword("x-not-used") } });
    users.customer = { id: dealer.id, cookie: await createSession(dealer.id) };
    jar.customer = users.customer.cookie;
    expect(Object.values(await codes(null))).toEqual(Object.values(all(401)));
    for (const s of Object.values(await codes("customer"))) expect([401, 403]).toContain(s);
    jar.customer = null;
    for (const s of Object.values(await codes("accountant"))) expect([401, 403]).toContain(s);
    expect(await codes("workshop")).toEqual({ ...all(403), start: 404 });
    expect(await codes("admin")).toEqual({ page: 200, badge: 200, send: 409, shipment: 404, lines: 200, settings: 403, saveSettings: 403, start: 404 });
    const sa = await codes("superadmin");
    expect([sa.settings, sa.saveSettings]).toEqual([200, 200]);
  });

  it("the customer's tracking page never tells of the lab", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    await ship([o.orderLines[0]!.id]);
    as(null);
    const body = await (await track(req("/x"), ctx({ token: o.publicToken }))).text();
    expect(body).toContain(String(o.orderNumber));
    expect(body).not.toMatch(/"lab|laborator|лаборатор|workPlace|shipment/i);
  });

  it("one reminder a day at 17:00, winter and summer, none without photos", async () => {
    const o = await order(["photo"]);
    await start(o.id);
    const texts: string[] = [];
    const send = (async (text: string) => {
      texts.push(text);
      return { status: "sent" };
    }) as never;
    await prisma.photoLabSettings.update({ where: { id: "default" }, data: { remindedDay: null } });
    expect(await remindAboutLabQueue(new Date("2026-12-30T14:00:00Z"), send)).toBe("not_now");
    expect(await remindAboutLabQueue(new Date("2026-12-30T15:00:00Z"), send)).toBe("sent");
    expect(await remindAboutLabQueue(new Date("2026-12-30T15:20:00Z"), send)).toBe("already");
    expect(await remindAboutLabQueue(new Date("2027-07-01T14:00:00Z"), send)).toBe("sent");
    expect(await remindAboutLabQueue(new Date("2027-07-01T15:00:00Z"), send)).toBe("not_now");
    expect(texts).toHaveLength(2);
    expect(texts[0]).not.toContain("Secret");
  });
});
