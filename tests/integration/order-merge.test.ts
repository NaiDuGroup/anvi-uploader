/**
 * «Объединить в один заказ»: lines, files, conversations and stock movements of
 * several orders of one client move into one; the others stay as empty rows
 * whose number and links lead there.
 *
 * Route handlers run in-process against a LOCAL database (refuses any other
 * DATABASE_URL). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/order-merge.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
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
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { DELETE as deleteOrder, PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { POST as previewMerge } from "@/app/api/admin/orders/merge/preview/route";
import { POST as merge } from "@/app/api/admin/orders/merge/route";
import { GET as track } from "@/app/api/track/[token]/route";
import { GET as approve } from "@/app/api/approve/[token]/route";
import { GET as history } from "@/app/api/orders/[id]/history/route";
import { GET as getComments, POST as postComment } from "@/app/api/orders/[id]/comments/route";
import { GET as trash } from "@/app/api/orders/trash/route";
import { POST as restoreOrder } from "@/app/api/orders/[id]/restore/route";
import { DELETE as purgeOrder } from "@/app/api/orders/[id]/permanent/route";
import { POST as cleanupTrash } from "@/app/api/cron/cleanup-trash/route";
import { POST as penReceipt } from "@/app/api/admin/pen-stock/receipt/route";
import { orderHash } from "@/lib/orderMerge/orderHash";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { createPenCatalogItem } from "@/lib/pen/penCatalogWrite";
import { PEN_ATTRIBUTE_DEFAULTS } from "@/lib/pen/penVariantAttributes";
import { cleanupTestMugs } from "./mugSeed";
import { cleanupTestNotebook, createTestNotebook, notebookStock } from "./notebookSeed";

const layout = {
  templateId: "text_photo" as const,
  text: "Ana",
  fontFamily: "Roboto",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [] as string[],
  photoSettings: [] as Array<{ fitMode: "cover" | "contain"; alignment: "left" | "center" | "right" }>,
};

function req(method: string, body?: unknown): NextRequest {
  return new NextRequest("http://localhost/x", {
    method,
    // An address of its own per request: the public form is rate limited.
    headers: { "Content-Type": "application/json", "x-real-ip": randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const ctx = <K extends string>(key: K, value: string) => ({ params: Promise.resolve({ [key]: value } as Record<K, string>) });

const stamp = `${Date.now()}`.slice(-7);
const T = 1796997067130;
const NOTE = "Pachet cadou, până pe 31 decembrie";

type Row = Awaited<ReturnType<typeof full>>;
const full = (id: string) =>
  prisma.order.findUniqueOrThrow({
    where: { id },
    include: { files: true, orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
  });

const hash = (o: { orderNumber: number }) => orderHash(o.orderNumber);

describe.skipIf(!isLocalDb)("integration: merge orders", () => {
  let blue: string;
  let red: string;
  let bluePen: string;
  let redPen: string;
  let staff: { id: string; token: string };
  let workshop: { id: string; token: string };
  let dealer: { id: string; token: string };
  let dealerClientId: string;
  let phoneN = 0;
  const phones: string[] = [];
  /** A new client per test, so tests do not see each other's orders. */
  const newPhone = (): string => {
    const p = `+3736${stamp.slice(-5)}${String(phoneN++).padStart(2, "0")}`;
    phones.push(p);
    return p;
  };

  async function pen(sku: string): Promise<string> {
    const p = await prisma.$transaction((tx) =>
      createPenCatalogItem(
        tx,
        {
          sku,
          nameRo: "IT Pen",
          nameRu: "IT Pen",
          nameEn: "IT Pen",
          stockQuantity: 50,
          sellPrice: 100,
          dealerPrice: null,
          purchaseCost: null,
          imageUrl: null,
          ...PEN_ATTRIBUTE_DEFAULTS,
          isActive: true,
          sortOrder: 0,
          internalNotes: null,
        },
        null,
      ),
    );
    return p.id;
  }
  const user = async (role: string, extra: { studioCustomerId?: string } = {}) => {
    const u = await prisma.user.create({
      data: { name: `it-merge-${role}-${stamp}@anvi.test`, role, password: hashPassword("x"), ...extra },
    });
    return { id: u.id, token: await createSession(u.id) };
  };

  beforeAll(async () => {
    blue = (await createTestNotebook(50, "IT-MRG-B")).id;
    red = (await createTestNotebook(50, "IT-MRG-R")).id;
    await prisma.stockVariant.updateMany({ where: { id: { in: [blue, red] } }, data: { sellPrice: 189 } });
    bluePen = await pen(`IT-MRG-PB-${stamp}`);
    redPen = await pen(`IT-MRG-PR-${stamp}`);
    staff = await user("admin");
    workshop = await user("workshop");
    const c = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: newPhone(), personName: `IT merge dealer ${stamp}`, isDealer: true },
    });
    dealerClientId = c.id;
    dealer = await user("customer", { studioCustomerId: c.id });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { phone: { in: phones }, mergedIntoId: null } });
    await prisma.order.deleteMany({ where: { phone: { in: phones } } });
    await cleanupTestNotebook(blue);
    await cleanupTestNotebook(red);
    await cleanupTestMugs([bluePen, redPen]);
    await prisma.user.deleteMany({ where: { id: { in: [staff.id, workshop.id, dealer.id] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerClientId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.customer = null;
    cookieJar.admin = staff.token;
  });

  const file = (name: string) => ({ fileName: name, fileUrl: `uploads/${T}-abCD_-12-${name}`, copies: 1, color: "color" as const });

  async function guestOrder(phone: string, body: Record<string, unknown>): Promise<Row> {
    const saved = cookieJar.admin;
    cookieJar.admin = null;
    const res = await createPublicOrder(req("POST", { phone, ...body }));
    cookieJar.admin = saved;
    const json = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(json)).toBe(201);
    return full(json.id);
  }
  const notebook = (phone: string, variant: string, notes: string | undefined = NOTE) =>
    guestOrder(phone, {
      productType: "notebook",
      notebookProductId: variant,
      notebookLayoutData: layout,
      notes,
      files: [file(`notebook-layout-${T}.png`)],
    });
  const penOrder = (phone: string, variant: string, notes: string | undefined = NOTE) =>
    guestOrder(phone, {
      productType: "pen",
      penProductId: variant,
      penLayoutData: layout,
      notes,
      files: [file(`pen-layout-${T}.png`)],
    });
  /** The case of the brief: 2 notebooks + 2 pens uploaded one by one. */
  async function four(phone = newPhone()): Promise<Row[]> {
    return [
      await notebook(phone, blue),
      await notebook(phone, red, NOTE.toLowerCase() + "."),
      await penOrder(phone, bluePen),
      await penOrder(phone, redPen),
    ];
  }

  interface Preview {
    orders: { id: string; orderNumber: number; price: number | null; fingerprint: string }[];
  }
  async function preview(ids: string[]): Promise<Preview["orders"]> {
    const res = await previewMerge(req("POST", { orderIds: ids }));
    expect(res.status).toBe(200);
    return ((await res.json()) as Preview).orders;
  }
  async function mergeRequest(ids: string[], keepId = ids[0]!) {
    return { keepId, orders: (await preview(ids)).map((o) => ({ id: o.id, fingerprint: o.fingerprint })) };
  }
  const mergeAll = async (ids: string[], keepId?: string) => merge(req("POST", await mergeRequest(ids, keepId)));
  async function refused(ids: string[]): Promise<{ codes: string[]; error: string }> {
    const before = await Promise.all(ids.map(full));
    const res = await mergeAll(ids);
    const body = (await res.json()) as { error: string; problems: { code: string }[] };
    expect(res.status, JSON.stringify(body)).toBe(409);
    expect(await Promise.all(ids.map(full))).toEqual(before);
    expect(body.error).toMatch(/[а-яё]/i);
    return { codes: body.problems.map((p) => p.code), error: body.error };
  }
  const stocks = async () => Promise.all([blue, red, bluePen, redPen].map(notebookStock));
  const held = async (orderId: string) => {
    const rows = await prisma.stockMovement.groupBy({ by: ["variantId"], where: { orderId }, _sum: { delta: true } });
    return Object.fromEntries(rows.map((r) => [r.variantId, Number(r._sum.delta)]));
  };

  it("4 one-line orders become one: lines, files, price, note, numbers, stock untouched", async () => {
    const orders = await four();
    const [a, b, c, d] = orders as [Row, Row, Row, Row];
    expect(orders.map((o) => Number(o.price))).toEqual([189, 189, 100, 100]);
    const stockBefore = await stocks();
    const movementsBefore = await prisma.stockMovement.findMany({
      where: { orderId: { in: orders.map((o) => o.id) } },
      orderBy: { id: "asc" },
    });
    expect(movementsBefore.length).toBeGreaterThanOrEqual(4);

    const res = await mergeAll(orders.map((o) => o.id));
    expect(await res.json()).toEqual({ id: a.id, orderNumber: a.orderNumber, alreadyMerged: false });
    expect(res.status).toBe(200);

    const kept = await full(a.id);
    expect(kept.orderLines.map((l) => [l.id, l.sortOrder, l.productType])).toEqual([
      [a.orderLines[0]!.id, 0, "notebook"],
      [b.orderLines[0]!.id, 1, "notebook"],
      [c.orderLines[0]!.id, 2, "pen"],
      [d.orderLines[0]!.id, 3, "pen"],
    ]);
    expect(Number(kept.price)).toBe(578);
    expect(kept.notes).toBe(NOTE);
    expect(kept.status).toBe("NEW");
    expect(kept.productType).toBe("mixed");
    // Snapshots, designs and line status as they were, every file still on its line.
    kept.orderLines.forEach((l, i) => {
      const was = orders[i]!.orderLines[0]!;
      expect(l).toMatchObject({
        stockVariantId: was.stockVariantId,
        productionStatus: was.productionStatus,
        notebookLayoutData: was.notebookLayoutData,
        notebookProductSnapshot: was.notebookProductSnapshot,
        penLayoutData: was.penLayoutData,
        penProductSnapshot: was.penProductSnapshot,
      });
      expect(l.files.map((f) => [f.id, f.fileUrl, f.orderId])).toEqual(was.files.map((f) => [f.id, f.fileUrl, a.id]));
      // Generated layouts are named after the order and position they print from.
      expect(l.files[0]!.fileName).toMatch(new RegExp(`^${a.orderNumber}-${i + 1}_`));
    });
    expect(kept.files).toHaveLength(4);

    // Absorbed orders: empty rows in the trash, pointing at the kept one.
    for (const o of [b, c, d]) {
      const row = await full(o.id);
      expect(row).toMatchObject({ mergedIntoId: a.id, mergedById: staff.id, cancelledAt: null, orderNumber: o.orderNumber });
      expect(row.deletedAt).not.toBeNull();
      expect(row.orderLines).toHaveLength(0);
      expect(row.files).toHaveLength(0);
    }

    // Not one unit moved: the same movements, now of the kept order, with the number they were taken under.
    expect(await stocks()).toEqual(stockBefore);
    const movementsAfter = await prisma.stockMovement.findMany({ where: { orderId: a.id }, orderBy: { id: "asc" } });
    expect(movementsAfter).toEqual(movementsBefore.map((m) => ({ ...m, orderId: a.id })));

    // Deleting the kept order returns everything exactly once.
    expect((await deleteOrder(req("DELETE"), ctx("id", a.id))).status).toBe(200);
    expect(await stocks()).toEqual(stockBefore.map((n) => n + 1));
    expect(Object.values(await held(a.id)).every((n) => n === 0)).toBe(true);
    // …restoring takes it once again, a second delete returns it once again.
    expect((await restoreOrder(req("POST"), ctx("id", a.id))).status).toBe(200);
    expect(await stocks()).toEqual(stockBefore);
    expect((await deleteOrder(req("DELETE"), ctx("id", a.id))).status).toBe(200);
    expect(await stocks()).toEqual(stockBefore.map((n) => n + 1));
  });

  it("the dialog names each product, not only its type", async () => {
    const orders = await four();
    const res = await previewMerge(req("POST", { orderIds: orders.map((o) => o.id) }));
    const body = (await res.json()) as { orders: { items: { type: string; qty: number; product: { ru: string } | null }[] }[] };
    expect(body.orders.map((o) => o.items[0]!.type)).toEqual(["notebook", "notebook", "pen", "pen"]);
    expect(body.orders[2]!.items[0]).toMatchObject({ qty: 1, product: { ru: "IT Pen", ro: "IT Pen", en: "IT Pen" } });
    expect(body.orders.every((o) => o.items[0]!.product?.ru)).toBe(true);
    // Names only: the snapshot also holds the dealer price.
    expect(JSON.stringify(body)).not.toContain("dealerPrice");
  });

  it("another number can stay; its line comes first", async () => {
    const orders = await four();
    const keep = orders[2]!;
    const res = await mergeAll(orders.map((o) => o.id), keep.id);
    expect(res.status).toBe(200);
    const kept = await full(keep.id);
    expect(kept.orderLines.map((l) => l.id)).toEqual([2, 0, 1, 3].map((i) => orders[i]!.orderLines[0]!.id));
    expect(Number(kept.price)).toBe(578);
  });

  it("a missing price leaves the whole order without one; different notes say their position", async () => {
    const phone = newPhone();
    const a = await notebook(phone, blue, "Имя Ana");
    const b = await penOrder(phone, redPen, "Имя Ion");
    await prisma.order.update({ where: { id: b.id }, data: { price: null } });
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    const kept = await full(a.id);
    expect(kept.price).toBeNull();
    expect(kept.notes).toBe(`${hash(a)}.1: Имя Ana\n${hash(a)}.2: Имя Ion`);
  });

  it("a double click and two merges at once do it once", async () => {
    const orders = await four();
    const ids = orders.map((o) => o.id);
    const body = await mergeRequest(ids);
    const answers = await Promise.all([merge(req("POST", body)), merge(req("POST", body)), merge(req("POST", body))]);
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200]);
    const flags = await Promise.all(answers.map(async (r) => ((await r.json()) as { alreadyMerged: boolean }).alreadyMerged));
    expect(flags.filter((x) => !x)).toHaveLength(1);
    const kept = await full(ids[0]!);
    expect(kept.orderLines).toHaveLength(4);
    expect(Number(kept.price)).toBe(578);
    expect(await prisma.orderLog.count({ where: { orderId: ids[0]!, action: "orders_merged" } })).toBe(1);

    // The same orders towards two different numbers at once: one wins, nothing is lost.
    const again = await four();
    const ids2 = again.map((o) => o.id);
    const [x, y] = [await mergeRequest(ids2, ids2[0]!), await mergeRequest(ids2, ids2[3]!)];
    const both = await Promise.all([merge(req("POST", x)), merge(req("POST", y))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const live = await prisma.order.findMany({ where: { id: { in: ids2 }, deletedAt: null }, include: { orderLines: true } });
    expect(live).toHaveLength(1);
    expect(live[0]!.orderLines).toHaveLength(4);
  });

  it("an order edited after the dialog opened is not merged blindly", async () => {
    const [a, b] = (await four()) as [Row, Row];
    const body = await mergeRequest([a.id, b.id]);
    expect((await patchOrder(req("PATCH", { price: 250 }), ctx("id", b.id))).status).toBe(200);
    const res = await merge(req("POST", body));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("changed");
    expect((await full(b.id)).mergedIntoId).toBeNull();
    // With the fresh data it goes through at the new price.
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    expect(Number((await full(a.id)).price)).toBe(439);
  });

  it("refuses, in Russian, and changes nothing", async () => {
    const phone = newPhone();
    const a = await notebook(phone, blue);
    const b = await penOrder(phone, bluePen);
    const pair = [a.id, b.id];
    const withB = async (data: Parameters<typeof prisma.order.update>[0]["data"], undo: typeof data) => {
      await prisma.order.update({ where: { id: b.id }, data });
      const r = await refused(pair);
      await prisma.order.update({ where: { id: b.id }, data: undo });
      return r;
    };
    expect((await withB({ phone: newPhone() }, { phone })).codes).toEqual(["different_phone"]);
    const paid = await withB({ isPaid: true }, { isPaid: false });
    expect(paid.codes).toEqual(["paid"]);
    expect(paid.error).toContain(hash(b));
    expect((await withB({ paymentStatus: "paid" }, { paymentStatus: b.paymentStatus })).codes).toEqual(["paid"]);
    expect((await withB({ deletedAt: new Date() }, { deletedAt: null })).codes).toEqual(["deleted"]);
    expect((await withB({ status: "ISSUE" }, { status: "NEW" })).codes).toEqual(["issue"]);
    expect((await withB({ source: "shop" }, { source: "studio" })).codes).toEqual(["shop_order"]);
    expect((await withB({ status: "SENT_TO_WORKSHOP" }, { status: "NEW" })).codes).toEqual(["stage"]);
    for (const status of ["WORKSHOP_PRINTING", "WORKSHOP_READY", "READY_IN_STUDIO", "DELIVERED"]) {
      expect((await withB({ status }, { status: "NEW" })).codes, status).toEqual(["printing"]);
    }
    const lineId = b.orderLines[0]!.id;
    await prisma.orderLine.update({ where: { id: lineId }, data: { productionStatus: "PRINTING" } });
    expect((await refused(pair)).codes).toEqual(["printing"]);
    await prisma.orderLine.update({ where: { id: lineId }, data: { productionStatus: "WAITING" } });
    // Dealer against retail prices.
    expect((await withB({ clientId: dealerClientId }, { clientId: null })).codes).toEqual(["price_type"]);
    // On an invoice, a draft too; a cancelled one does not count.
    const profile = await prisma.companyProfile.create({ data: { name: `IT merge ${stamp}`, fiscalCode: "1", address: "x", iban: "x", bankName: "x", bic: "x" } });
    const invoice = await prisma.invoice.create({
      data: {
        companyProfileId: profile.id,
        clientId: dealerClientId,
        issueDate: new Date(),
        validUntil: new Date(),
        vatRate: 20,
        lineItems: { create: { description: "x", quantity: 1, unitPrice: 1, lineTotal: 1, vatAmount: 0, orderId: b.id } },
      } as never,
    });
    expect((await refused(pair)).codes).toEqual(["invoiced"]);
    await prisma.invoice.update({ where: { id: invoice.id }, data: { status: "CANCELLED" } });
    expect((await mergeAll(pair)).status).toBe(200);
    await prisma.invoice.delete({ where: { id: invoice.id } });
    await prisma.companyProfile.delete({ where: { id: profile.id } });
    // One order only, an order that is gone, an order merged already.
    expect((await refused([a.id])).codes).toEqual(["too_few"]);
    expect((await refused([b.id, a.id])).codes).toContain("already_merged");
    const gone = await merge(req("POST", { keepId: a.id, orders: [{ id: a.id, fingerprint: "x" }, { id: randomUUID(), fingerprint: "x" }] }));
    expect(gone.status).toBe(409);
  });

  it("admins only: not the workshop, not a dealer, not a guest", async () => {
    const [a, b] = (await four()) as [Row, Row];
    const body = await mergeRequest([a.id, b.id]);
    for (const [admin, customer, status] of [
      [workshop.token, null, 403],
      [null, dealer.token, 401],
      [null, null, 401],
    ] as const) {
      cookieJar.admin = admin;
      cookieJar.customer = customer;
      expect((await previewMerge(req("POST", { orderIds: [a.id, b.id] }))).status).toBe(status);
      expect((await merge(req("POST", body))).status).toBe(status);
    }
    expect((await full(b.id)).mergedIntoId).toBeNull();
  });

  it("the old number and the old links lead to the kept order", async () => {
    const orders = await four();
    const [a, b] = orders as [Row, Row, Row, Row];
    const c = orders[2]!;
    // Two steps: a chain b → a → c stays one step long.
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    expect((await mergeAll([c.id, a.id], c.id)).status).toBe(200);
    expect((await full(b.id)).mergedIntoId).toBe(c.id);
    expect(Number((await full(c.id)).price)).toBe(478);

    for (const o of [a, b, c]) {
      const res = await track(req("GET"), ctx("token", o.publicToken));
      expect(res.status).toBe(200);
      expect(((await res.json()) as { orderNumber: number }).orderNumber).toBe(c.orderNumber);
    }
    const old = await approve(req("GET"), ctx("token", b.publicToken));
    expect(old.status).toBe(410);
    expect(await old.json()).toEqual({ error: "merged", trackToken: c.publicToken });

    const me = { id: staff.id, name: "x", role: "admin" };
    for (const search of [String(b.orderNumber), `#${a.orderNumber}`, String(c.orderNumber)]) {
      const list = await fetchOrdersData(me, { search, hideDelivered: true, dateFrom: "2020-01-01", dateTo: "2020-01-02" });
      expect(list.pinnedOrderId, search).toBe(c.id);
      expect(list.orders.filter((o) => o.id === c.id)).toHaveLength(1);
      expect(list.orders.some((o) => o.id === a.id || o.id === b.id)).toBe(false);
    }

    // The trash names the kept order; an absorbed one is neither restored nor purged.
    const rows = ((await (await trash(req("GET"))).json()) as { orders: { id: string; mergedIntoNumber: number | null; daysRemaining: number }[] }).orders;
    expect(rows.find((o) => o.id === b.id)).toMatchObject({ mergedIntoNumber: c.orderNumber, daysRemaining: -1 });
    expect((await restoreOrder(req("POST"), ctx("id", b.id))).status).toBe(409);
    expect((await purgeOrder(req("DELETE"), ctx("id", b.id))).status).toBe(409);
    await prisma.order.update({ where: { id: b.id }, data: { deletedAt: new Date("2020-01-01") } });
    expect((await cleanupTrash(req("POST"))).status).toBe(200);
    expect(await prisma.order.count({ where: { id: b.id } })).toBe(1);
  });

  it("history on both sides, comments and unread marks", async () => {
    const [a, b] = (await four()) as [Row, Row];
    cookieJar.admin = workshop.token;
    expect((await postComment(req("POST", { text: "про синий" }), ctx("id", a.id))).status).toBe(201);
    const onLine = await postComment(req("POST", { text: "про красный", orderLineId: b.orderLines[0]!.id }), ctx("id", b.id));
    expect(onLine.status).toBe(201);
    // The admin read the first conversation only.
    cookieJar.admin = staff.token;
    await getComments(req("GET"), ctx("id", a.id));

    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    const me = { id: staff.id, name: "x", role: "admin" };
    const row = (await fetchOrdersData(me, { search: String(a.orderNumber) })).orders.find((o) => o.id === a.id)!;
    expect(row.commentCount).toBe(2);
    const moved = await prisma.comment.findMany({ where: { orderId: a.id }, orderBy: { createdAt: "asc" } });
    expect(moved.map((x) => [x.text, x.orderLineId])).toEqual([
      ["про синий", null],
      ["про красный", b.orderLines[0]!.id],
    ]);
    // Never read, so it must not count as read.
    const mark = await prisma.commentRead.findUnique({ where: { orderId_userId: { orderId: a.id, userId: staff.id } } });
    expect(!mark || mark.readAt < moved[1]!.createdAt).toBe(true);

    interface Entry {
      action: string;
      fromOrder: number | null;
      metadata: { orders?: { orderNumber: number; lines: { lineCode: string }[]; stockMovementIds: string[] }[] } | null;
    }
    const entries = (await (await history(req("GET"), ctx("id", a.id))).json()) as Entry[];
    const entry = entries.find((e) => e.action === "orders_merged")!;
    expect(entry.metadata!.orders!.map((o) => [o.orderNumber, o.lines.map((l) => l.lineCode)])).toEqual([
      [a.orderNumber, [`${hash(a)}.1/2`]],
      [b.orderNumber, [`${hash(a)}.2/2`]],
    ]);
    expect(entry.metadata!.orders![1]!.stockMovementIds.length).toBeGreaterThan(0);
    expect(entries.filter((e) => e.action === "order_created").map((e) => e.fromOrder).sort()).toEqual([b.orderNumber, null].sort());
    expect(entries.some((e) => e.action === "merged_into")).toBe(false);
    const other = await prisma.orderLog.findFirstOrThrow({ where: { orderId: b.id, action: "merged_into" } });
    expect(other.metadata).toEqual({ orderId: a.id, orderNumber: a.orderNumber });
  });

  it("late writes to an absorbed order are refused; a stale edit form cannot drop merged-in lines", async () => {
    const [a, b] = (await four()) as [Row, Row];
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    expect((await patchOrder(req("PATCH", { price: 1 }), ctx("id", b.id))).status).toBe(404);
    expect((await postComment(req("POST", { text: "x" }), ctx("id", b.id))).status).toBe(404);

    const line = (r: Row) => ({
      orderLineId: r.orderLines[0]!.id,
      productType: "notebook",
      notebookProductId: r.orderLines[0]!.stockVariantId,
      notebookLayoutData: layout,
      files: [{ fileId: r.orderLines[0]!.files[0]!.id, copies: 1, color: "color" }],
    });
    const edit = (body: object) => editAdminOrder(req("PATCH", { phone: a.phone, price: 378, ...body }), ctx("id", a.id));
    const stale = await edit({ baseLineIds: [a.orderLines[0]!.id], lines: [line(a)] });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { code: string }).code).toBe("order_merged");
    expect((await full(a.id)).orderLines).toHaveLength(2);
    // Opened after the merge: the staff may remove a line, and its stock comes back.
    const before = await notebookStock(red);
    const fresh = await edit({ baseLineIds: [a.orderLines[0]!.id, b.orderLines[0]!.id], lines: [line(a)] });
    expect(fresh.status, JSON.stringify(await fresh.clone().json())).toBe(200);
    expect((await full(a.id)).orderLines).toHaveLength(1);
    expect(await notebookStock(red)).toBe(before + 1);
  });

  it("the same form sent again after a merge finds the kept order, no new one is made", async () => {
    const phone = newPhone();
    const submitId = randomUUID();
    const body = {
      submitId,
      productType: "pen",
      penProductId: bluePen,
      penLayoutData: layout,
      files: [file(`pen-layout-${T}.png`)],
    };
    const a = await notebook(phone, blue);
    const b = await guestOrder(phone, body);
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
    const again = await guestOrder(phone, body);
    expect(again.id).toBe(a.id);
    expect(await prisma.order.count({ where: { phone, deletedAt: null } })).toBe(1);
  });

  it("«Ещё 3 заказа с этого номера»: open unpaid orders of the phone, however typed", async () => {
    const orders = await four();
    const [a, b, c, d] = orders as [Row, Row, Row, Row];
    await prisma.order.update({ where: { id: b.id }, data: { phone: `0${b.phone.slice(-8)}` } });
    await prisma.order.update({ where: { id: d.id }, data: { isPaid: true } });
    const row = async (role: string) =>
      (await fetchOrdersData({ id: staff.id, name: "x", role }, { search: String(a.orderNumber) })).orders.find((o) => o.id === a.id)!;
    expect((await row("admin")).samePhoneOrders).toEqual([
      { id: b.id, orderNumber: b.orderNumber },
      { id: c.id, orderNumber: c.orderNumber },
    ]);
    expect((await row("workshop")).samePhoneOrders).toBeUndefined();
    // Typed differently, still one client: the merge goes through.
    expect((await mergeAll([a.id, b.id])).status).toBe(200);
  });

  it("a shortage waiting for stock moves with its order and is filled once", async () => {
    const phone = newPhone();
    await prisma.stockVariant.update({ where: { id: redPen }, data: { stockQuantity: 0 } });
    try {
      const a = await notebook(phone, blue);
      const b = await penOrder(phone, redPen);
      expect(b.needsProcurement).toBe(true);
      expect((await mergeAll([a.id, b.id])).status).toBe(200);
      expect(await full(a.id)).toMatchObject({ needsProcurement: true });
      expect(await full(b.id)).toMatchObject({ needsProcurement: false, procurementMeta: null });
      const receipt = await penReceipt(
        req("POST", { purchasedAt: new Date().toISOString(), lines: [{ productId: redPen, quantity: 5, totalCostMdl: 0 }] }),
      );
      expect(receipt.status).toBe(200);
      expect(await full(a.id)).toMatchObject({ needsProcurement: false });
      expect(await notebookStock(redPen)).toBe(4);
      expect((await held(a.id))[redPen]).toBe(-1);
    } finally {
      await prisma.stockVariant.update({ where: { id: redPen }, data: { stockQuantity: 50 } });
    }
  });
});
