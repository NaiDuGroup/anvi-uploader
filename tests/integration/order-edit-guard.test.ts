/**
 * An order edited by somebody else while its form is open (`orderEditGuard.ts`),
 * and the price of a dealer's order that his edit leaves alone (`samePositions.ts`).
 *
 * Route handlers in-process against a LOCAL database (refuses any other). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/order-edit-guard.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { dealerEditOrder } from "@/lib/orderCreate/dealerOrderModify";
import { ORDER_CHANGED_CODE, type OrderChangedBody } from "@/lib/orderEditCodes";
import { restoreGoneFiles, type LoadedOrderFile } from "@/app/admin/(protected)/orders/new/orderChangedSave";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { GET as getAdminOrder, PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchMugLayout } from "@/app/api/admin/orders/[id]/mug-layout/route";
import { POST as mergeOrders } from "@/app/api/admin/orders/merge/route";
import { POST as previewMerge } from "@/app/api/admin/orders/merge/preview/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { PUT as putCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { GET as getCabinetEdit } from "@/app/api/cabinet/orders/[id]/edit/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { PATCH as patchLineStatus } from "@/app/api/orders/[id]/lines/status/route";
import { POST as flagLine } from "@/app/api/orders/[id]/lines/[lineId]/layout-issue/route";
import { POST as staffReplaceFile } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { DELETE as waiveFee } from "@/app/api/orders/[id]/urgency-fee/route";
import { PATCH as patchCanvasEdge } from "@/app/api/workshop-board/canvas-edge/route";
import { cleanupTestLfMaterial, createTestLfMaterial, type TestLfMaterial } from "./lfMaterialSeed";
import { testUploadKey } from "./helpers";
import { cleanupTestMugs, createTestMug } from "./mugSeed";

// Prisma has read the project's own settings by now.
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "");

const STAMP = `${Date.now()}`.slice(-7);
const MUG = 100;
const FEE = 30;
const LAYOUT = {
  templateId: "text_photo",
  text: "",
  fontFamily: "Roboto",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [],
  photoSettings: [],
};
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const lineCtx = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) });
const newFile = (name: string, copies = 1, over: Record<string, unknown> = {}) => ({
  fileName: `${name}.png`,
  fileUrl: `uploads/it-guard-${STAMP}-${name}.png`,
  copies,
  color: "color",
  ...over,
});

interface Loaded {
  id: string;
  phone: string;
  clientName: string | null;
  clientId: string | null;
  notes: string | null;
  price: number | null;
  editVersion: string;
  orderLines: {
    id: string;
    productType: string;
    stockVariantId: string | null;
    customItemData: { name: string; quantity: number } | null;
    files: LoadedOrderFile[];
  }[];
}
interface Person {
  id: string;
  token: string;
  name: string;
}

describe.skipIf(!isLocalDb)("integration: the order changed while its form was open", () => {
  let mugId: string;
  let otherMugId: string;
  let canvas: TestLfMaterial;
  let anna: Person;
  let boris: Person;
  let dealer: { customerId: string; userId: string; token: string; phone: string };
  const userIds: string[] = [];
  let phoneSeq = 0;
  const newPhone = () => `+3737${STAMP}${phoneSeq++ % 10}`;

  beforeAll(async () => {
    mugId = (await createTestMug(500, { sellPrice: MUG, skuPrefix: "IT-GUARD" })).id;
    otherMugId = (await createTestMug(500, { sellPrice: MUG + 50, skuPrefix: "IT-GUARD2" })).id;
    canvas = await createTestLfMaterial(`Panza din bumbac IT guard ${STAMP} 1.07*20m`, { stockLm: 50 });
    const staff = async (name: string): Promise<Person> => {
      const u = await prisma.user.create({
        data: { name: `it-guard-${name}-${STAMP}@anvi.test`, displayName: name, role: "superadmin", password: hashPassword("x-not-used") },
      });
      userIds.push(u.id);
      return { id: u.id, token: await createSession(u.id), name };
    };
    anna = await staff("Anna");
    boris = await staff("Boris");
    const customer = await prisma.studioCustomer.create({
      data: { kind: "LEGAL", phone: `+3736${STAMP}9`, companyName: `IT Guard SRL ${STAMP}`, isDealer: true, urgencyFeeMdl: FEE },
    });
    const du = await prisma.user.create({
      data: { name: `it-guard-dealer-${STAMP}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customer.id },
    });
    userIds.push(du.id);
    dealer = { customerId: customer.id, userId: du.id, token: await createSession(du.id), phone: customer.phone! };
  });

  afterAll(async () => {
    await cleanupTestMugs([mugId, otherMugId]);
    await cleanupTestLfMaterial(canvas);
    await prisma.order.deleteMany({ where: { OR: [{ createdBy: { in: userIds } }, { clientId: dealer.customerId }] } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealer.customerId } });
    await prisma.$disconnect();
  });

  const as = (p: { token: string } | null) => {
    jar.admin = p?.token ?? null;
  };
  const row = (id: string) =>
    prisma.order.findUniqueOrThrow({
      where: { id },
      include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
    });
  const priceOf = async (id: string): Promise<number | null> => {
    const { price } = await row(id);
    return price == null ? null : Number(price);
  };

  /** Two mug lines (2 and 3 pieces), a canvas, «Другое изделие» and a paper print. */
  async function staffOrder(over: Record<string, unknown> = {}): Promise<string> {
    as(anna);
    const res = await createAdminOrder(
      req("POST", {
        phone: newPhone(),
        clientName: "IT guard",
        price: 900,
        lines: [
          { productType: "mug", mugProductId: mugId, mugLayoutData: LAYOUT, files: [newFile("a", 2)] },
          { productType: "mug", mugProductId: mugId, mugLayoutData: LAYOUT, files: [newFile("b", 3)] },
          {
            productType: "large_format_print",
            largeFormatMaterialId: canvas.id,
            printWidthCm: 40,
            printHeightCm: 30,
            quantity: 1,
            customerType: "retail",
            files: [newFile("canvas", 1, { paperType: "large_format" })],
          },
          { productType: "custom_item", customItem: { name: "Подушка" }, quantity: 2, manualUnitPriceMdl: 80, files: [] },
          { productType: "paper_print", files: [newFile("doc", 4, { paperType: "A4" })] },
        ],
        ...over,
      }),
    );
    const body = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(body)).toBe(201);
    return body.id;
  }

  async function open(id: string, who: Person = anna): Promise<Loaded> {
    as(who);
    const res = await getAdminOrder(req("GET"), ctx(id));
    expect(res.status).toBe(200);
    const order = (await res.json()) as Loaded;
    expect(order.editVersion).toMatch(/^v1\./);
    return order;
  }

  /** The lines as the wizard sends an untouched form. */
  const sameLines = (o: Loaded) =>
    o.orderLines.map((l) => ({
      orderLineId: l.id,
      productType: l.productType,
      ...(l.productType === "mug" ? { mugProductId: l.stockVariantId } : {}),
      ...(l.customItemData ? { customItem: { name: l.customItemData.name }, quantity: l.customItemData.quantity } : {}),
      files: l.files.map((f) => ({ fileId: f.id, copies: f.copies })),
    }));

  async function save(o: Loaded, who: Person, over: Record<string, unknown> = {}): Promise<{ status: number; body: OrderChangedBody & { error?: string } }> {
    as(who);
    const res = await patchAdminOrder(
      req("PATCH", {
        phone: o.phone,
        clientName: o.clientName ?? undefined,
        clientId: o.clientId,
        notes: o.notes,
        price: o.price,
        baseLineIds: o.orderLines.map((l) => l.id),
        baseVersion: o.editVersion,
        lines: sameLines(o),
        ...over,
      }),
      ctx(o.id),
    );
    return { status: res.status, body: (await res.json()) as OrderChangedBody };
  }
  const change = async (id: string, who: Person, data: Record<string, unknown>) => {
    as(who);
    const res = await patchOrder(req("PATCH", data), ctx(id));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
  };

  // ─── Staff ──────────────────────────────────────────────────────────────

  it("the second save is refused: who, when, nothing written; «save my version» passes, a third change asks again", async () => {
    const id = await staffOrder();
    const [a, b] = [await open(id, anna), await open(id, boris)];
    const t0 = Date.now();
    expect((await save(b, boris, { price: 950, notes: "Boris" })).status).toBe(200);

    const refused = await save(a, anna, { price: 700 });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "staff", name: "Boris" } });
    const at = Date.parse(refused.body.changedAt!);
    expect(at).toBeGreaterThanOrEqual(t0 - 2000);
    expect(at).toBeLessThanOrEqual(Date.now() + 2000);
    expect(await row(id)).toMatchObject({ notes: "Boris" });
    expect(await priceOf(id)).toBe(950);

    // The same form again: still refused (closing the dialog changes nothing).
    expect((await save(a, anna, { price: 700 })).status).toBe(409);

    // A third change after the refusal was shown.
    await change(id, boris, { price: 960 });
    const again = await save(a, anna, { price: 700, baseVersion: refused.body.version });
    expect(again.status).toBe(409);
    expect(await priceOf(id)).toBe(960);

    expect((await save(a, anna, { price: 700, baseVersion: again.body.version })).status).toBe(200);
    expect(await row(id)).toMatchObject({ notes: null });
    expect(await priceOf(id)).toBe(700);
  });

  it("the same person in two tabs", async () => {
    const id = await staffOrder();
    const [first, second] = [await open(id), await open(id)];
    expect((await save(first, anna, { notes: "tab 1" })).status).toBe(200);
    expect((await save(second, anna, { notes: "tab 2" })).body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "self" } });
    expect(await row(id)).toMatchObject({ notes: "tab 1" });
  });

  it("a form opened before the release (no version) is saved as before", async () => {
    const id = await staffOrder();
    const o = await open(id);
    await change(id, boris, { price: 950 });
    expect((await save(o, anna, { price: 700, baseVersion: undefined })).status).toBe(200);
    expect(await priceOf(id)).toBe(700);
  });

  it("two saves at the same moment: one is written, the other is asked", async () => {
    const id = await staffOrder();
    const [a, b] = [await open(id, anna), await open(id, boris)];
    const results = await Promise.all([save(a, anna, { price: 701 }), save(b, anna, { price: 702 })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await priceOf(id)).toBe(results[0]!.status === 200 ? 701 : 702);
  });

  it("a save that changes nothing does not stand in the way of the next one", async () => {
    const id = await staffOrder();
    const [a, b] = [await open(id, anna), await open(id, boris)];
    expect((await save(b, boris)).status).toBe(200);
    expect((await open(id)).editVersion.split(".")[1]).toBe(a.editVersion.split(".")[1]);
    expect((await save(a, anna, { price: 700 })).status).toBe(200);
  });

  it("work on the order is no edit: line and order status, payment, a flag, a comment, files looked at, the roll named", async () => {
    const id = await staffOrder();
    const o = await open(id);
    const [mugLine, , canvasLine] = o.orderLines;
    as(boris);
    expect((await patchLineStatus(req("PATCH", { lineIds: [mugLine!.id], status: "PRINTING" }), ctx(id))).status).toBe(200);
    expect((await flagLine(req("POST", { reason: "lowQuality" }), lineCtx(id, o.orderLines[1]!.id))).status).toBe(200);
    await prisma.comment.create({ data: { orderId: id, userId: boris.id, text: "done soon" } });
    await prisma.file.updateMany({ where: { orderId: id }, data: { pageCount: 3, sizeBytes: 100, metaStatus: "ok", metaReadAt: new Date() } });
    await prisma.orderLine.update({ where: { id: canvasLine!.id }, data: { stockVariantId: canvas.variantId, workshopSheet: "A3+" } });
    await prisma.order.update({ where: { id }, data: { isPaid: true, paidAt: new Date(), needsProcurement: true, trackingNumber: "X1" } });
    expect((await save(o, anna, { price: 700 })).status).toBe(200);
    expect(await priceOf(id)).toBe(700);
  });

  it("🔥 switched on the board is no edit, and the save leaves it as the workshop set it", async () => {
    const id = await staffOrder();
    const o = await open(id);
    await change(id, boris, { isPrio: true });
    expect((await save(o, anna, { notes: "urgent stays" })).status).toBe(200);
    expect(await row(id)).toMatchObject({ isPrio: true, notes: "urgent stays" });
    // «Выдан» by mistake and back takes it off by itself.
    const again = await open(id);
    await change(id, boris, { status: "DELIVERED" });
    await change(id, boris, { status: "SENT_TO_WORKSHOP" });
    expect((await save(again, anna, { notes: "after" })).status).toBe(200);
    expect(await row(id)).toMatchObject({ isPrio: false, notes: "after" });
  });

  it("the client's card changed: a status click copies it to the order, that is no edit of whoever clicked", async () => {
    const client = await prisma.studioCustomer.create({ data: { kind: "LEGAL", phone: newPhone(), companyName: `IT Guard old ${STAMP}` } });
    try {
      const id = await staffOrder({ phone: client.phone, clientId: client.id });
      const o = await open(id);
      const phone = newPhone();
      await prisma.studioCustomer.update({ where: { id: client.id }, data: { companyName: `IT Guard new ${STAMP}`, phone } });
      await change(id, boris, { status: "WORKSHOP_PRINTING" });
      expect(await row(id)).toMatchObject({ phone, clientName: `IT Guard new ${STAMP}` });
      expect((await save(o, anna, { notes: "mine" })).status).toBe(200);
      expect(await row(id)).toMatchObject({ phone, clientName: `IT Guard new ${STAMP}`, notes: "mine" });
      // Asked for a real edit, the form names its author, not the one who clicked a status later.
      const next = await open(id);
      await change(id, anna, { price: 950 });
      await prisma.studioCustomer.update({ where: { id: client.id }, data: { companyName: `IT Guard newer ${STAMP}` } });
      await change(id, boris, { status: "WORKSHOP_READY" });
      expect((await save(next, boris)).body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "staff", name: "Anna" } });
    } finally {
      await prisma.order.deleteMany({ where: { clientId: client.id } });
      await prisma.studioCustomer.delete({ where: { id: client.id } });
    }
  });

  describe("edits made elsewhere", () => {
    /** Opens the form, lets Boris do `edit`, and gives the refusal of the save that follows. */
    async function refusalAfter(edit: (o: Loaded) => Promise<void>, id?: string): Promise<OrderChangedBody> {
      const orderId = id ?? (await staffOrder());
      const o = await open(orderId);
      as(boris);
      await edit(o);
      const { status, body } = await save(o, anna, { price: 700 });
      expect(status, JSON.stringify(body)).toBe(409);
      expect(await priceOf(orderId)).not.toBe(700);
      return body;
    }
    const BY_BORIS = { code: ORDER_CHANGED_CODE, changedBy: { who: "staff", name: "Boris" } };

    it("price and notes in the orders list", async () => {
      for (const data of [{ price: 950 }, { notes: "call first" }]) {
        expect(await refusalAfter((o) => change(o.id, boris, data)), JSON.stringify(data)).toMatchObject(BY_BORIS);
      }
    });

    it("«Заменить файл»: asked, not «files changed»; my version brings the file back", async () => {
      const id = await staffOrder();
      const o = await open(id);
      const line = o.orderLines[0]!;
      as(boris);
      expect((await flagLine(req("POST", { reason: "lowQuality" }), lineCtx(id, line.id))).status).toBe(200);
      const replaced = await staffReplaceFile(
        req("POST", { fileId: line.files[0]!.id, files: [{ fileName: "better.png", fileUrl: testUploadKey("better.png") }] }),
        lineCtx(id, line.id),
      );
      expect(replaced.status, JSON.stringify(await replaced.clone().json())).toBe(200);

      const refused = await save(o, anna);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject(BY_BORIS);
      expect(refused.body.fileIds).not.toContain(line.files[0]!.id);

      const loaded = new Map(o.orderLines.flatMap((l) => l.files).map((f) => [f.id, f]));
      const lines = restoreGoneFiles(sameLines(o) as never, loaded, new Set(refused.body.fileIds));
      const over = await save(o, anna, { baseVersion: refused.body.version, lines });
      expect(over.status, JSON.stringify(over.body)).toBe(200);
      const files = (await row(id)).orderLines[0]!.files;
      expect(files.map((f) => [f.fileUrl, f.copies])).toEqual([[line.files[0]!.fileUrl, 2]]);
    });

    it("a line removed and one added: my version puts the order back as in my form", async () => {
      const id = await staffOrder();
      const o = await open(id);
      const b = await open(id, boris);
      const kept = sameLines(b).slice(1);
      const added = { productType: "mug", mugProductId: otherMugId, mugLayoutData: LAYOUT, files: [newFile("late", 1)] };
      expect((await save(b, boris, { lines: [...kept, added] })).status).toBe(200);

      const refused = await save(o, anna);
      expect(refused.body).toMatchObject(BY_BORIS);
      const loaded = new Map(o.orderLines.flatMap((l) => l.files).map((f) => [f.id, f]));
      const lines = restoreGoneFiles(sameLines(o) as never, loaded, new Set(refused.body.fileIds));
      const over = await save(o, anna, { baseVersion: refused.body.version, lines });
      expect(over.status, JSON.stringify(over.body)).toBe(200);
      const now = await row(id);
      expect(now.orderLines.map((l) => [l.productType, l.stockVariantId === mugId, l.files.map((f) => f.fileUrl)])).toEqual(
        o.orderLines.map((l) => [l.productType, l.stockVariantId === mugId, l.files.map((f) => f.fileUrl)]),
      );
    });

    it("the layout of a mug saved from the editor: the history has no entry, so nobody is named", async () => {
      const body = await refusalAfter(async (o) => {
        const res = await patchMugLayout(
          req("PATCH", { mugLayoutData: { ...LAYOUT, text: "Ana" }, fileUrl: `uploads/it-guard-${STAMP}-ed.png`, fileName: "ed.png", orderLineId: o.orderLines[0]!.id }),
          ctx(o.id),
        );
        expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
        await prisma.orderLog.deleteMany({ where: { orderId: o.id, action: { startsWith: "line_" } } });
      });
      expect(body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "unknown" }, changedAt: null });
    });

    it("«Край холста» chosen in the workshop: the form would put the old one back", async () => {
      const body = await refusalAfter(async (o) => {
        const res = await patchCanvasEdge(req("PATCH", { orderId: o.id, lineId: o.orderLines[2]!.id, edge: "white" }));
        expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
      });
      expect(body).toMatchObject(BY_BORIS);
    });

    it("another order merged in: its own refusal stays, also for «save my version»", async () => {
      const phone = newPhone();
      const id = await staffOrder({ phone });
      const other = await staffOrder({ phone });
      const o = await open(id);
      as(boris);
      const preview = (await (await previewMerge(req("POST", { orderIds: [id, other] }))).json()) as {
        orders: { id: string; fingerprint: string }[];
      };
      const merged = await mergeOrders(req("POST", { keepId: id, orders: preview.orders.map((x) => ({ id: x.id, fingerprint: x.fingerprint })) }));
      expect(merged.status, JSON.stringify(await merged.clone().json())).toBe(200);
      expect(await save(o, anna)).toMatchObject({ status: 409, body: { code: "order_merged" } });
      const now = await open(id);
      expect(await save(o, anna, { baseVersion: now.editVersion })).toMatchObject({ status: 409, body: { code: "order_merged" } });
      expect((await row(id)).orderLines).toHaveLength(10);
    });
  });

  // ─── Dealer ─────────────────────────────────────────────────────────────

  interface DealerQuote {
    totalMdl: number | null;
    goodsTotalMdl: number | null;
    priceKept: boolean;
    price: number | null;
    code?: string;
    changedBy?: { who: string; name?: string };
  }

  async function dealerOrder(lines?: unknown[]): Promise<string> {
    jar.customer = dealer.token;
    const res = await createCabinetOrder(
      req("POST", {
        notes: "first",
        lines: lines ?? [{ productType: "mug", mugProductId: mugId, mugLayoutData: LAYOUT, files: [newFile("d", 2)] }],
      }),
    );
    const body = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(body)).toBe(201);
    return body.id;
  }
  async function dealerOpen(id: string): Promise<Loaded> {
    jar.customer = dealer.token;
    const res = await getCabinetEdit(req("GET"), ctx(id));
    expect(res.status).toBe(200);
    return (await res.json()) as Loaded;
  }
  async function dealerPut(o: Loaded, over: Record<string, unknown> = {}): Promise<{ status: number; body: DealerQuote }> {
    jar.customer = dealer.token;
    const res = await putCabinetOrder(
      req("PUT", {
        notes: o.notes,
        baseLineIds: o.orderLines.map((l) => l.id),
        baseVersion: o.editVersion,
        lines: sameLines(o),
        ...over,
      }),
      ctx(o.id),
    );
    return { status: res.status, body: (await res.json()) as DealerQuote };
  }
  /** The dry run says exactly what the save then writes. */
  async function quoteAndSave(o: Loaded, over: Record<string, unknown> = {}): Promise<DealerQuote> {
    const dry = await dealerPut(o, { ...over, dryRun: true });
    expect(dry.status, JSON.stringify(dry.body)).toBe(200);
    const saved = await dealerPut(o, over);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.price).toBe(dry.body.totalMdl);
    expect(await priceOf(o.id)).toBe(dry.body.totalMdl);
    return dry.body;
  }

  it("a dealer's form: asked without a staff name or a way to save over; the price preview still works", async () => {
    const id = await dealerOrder();
    const o = await dealerOpen(id);
    await change(id, boris, { price: 77 });
    expect((await dealerPut(o, { dryRun: true })).status).toBe(200);
    const refused = await dealerPut(o, { notes: "mine" });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "studio" } });
    expect(Object.keys(refused.body).sort()).toEqual(["changedAt", "changedBy", "code", "error"]);
    expect(JSON.stringify(refused.body)).not.toMatch(/Boris/);
    expect(await row(id)).toMatchObject({ notes: "first", dealerEditedAt: null });
    expect(await priceOf(id)).toBe(77);
  });

  it("the dealer's own second tab; the staff see the company", async () => {
    const id = await dealerOrder();
    const [first, second, staff] = [await dealerOpen(id), await dealerOpen(id), await open(id)];
    expect((await dealerPut(first, { notes: "tab 1" })).status).toBe(200);
    expect((await dealerPut(second, { notes: "tab 2" })).body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "cabinet" } });
    expect((await save(staff, anna)).body).toMatchObject({ changedBy: { who: "dealer", name: `IT Guard SRL ${STAMP}` } });
  });

  it("🔥 put on by the workshop does not stop the dealer's save, and stays", async () => {
    const id = await dealerOrder();
    const o = await dealerOpen(id);
    await change(id, boris, { isPrio: true });
    expect((await dealerPut(o, { notes: "mine", urgent: false })).status).toBe(200);
    expect(await row(id)).toMatchObject({ isPrio: true, notes: "mine", urgencyByDealerAt: null });
  });

  it("the dealer's urgency switched, and its fee waived, are edits for the staff", async () => {
    const id = await dealerOrder();
    const o = await open(id);
    expect((await dealerPut(await dealerOpen(id), { urgent: true })).status).toBe(200);
    expect((await save(o, anna)).body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "dealer" } });
    const urgent = await open(id);
    as(boris);
    expect((await waiveFee(req("DELETE"), ctx(id))).status).toBe(200);
    expect((await save(urgent, anna)).body).toMatchObject({ code: ORDER_CHANGED_CODE, changedBy: { who: "staff", name: "Boris" } });
  });

  it("printing started: the dealer is told the order is locked, as before", async () => {
    const id = await dealerOrder();
    const o = await dealerOpen(id);
    await change(id, boris, { price: 77 });
    await change(id, boris, { status: "WORKSHOP_PRINTING" });
    expect(await dealerPut(o)).toMatchObject({ status: 409, body: { code: "order_locked" } });
  });

  // ─── The studio's price on a dealer's save ──────────────────────────────

  describe("the price the studio set", () => {
    const PRICE = 77;
    async function priced(price: number | null = PRICE, lines?: unknown[]): Promise<Loaded> {
      const id = await dealerOrder(lines);
      await change(id, boris, { price });
      return dealerOpen(id);
    }

    it("stays when only the notes change", async () => {
      const o = await priced();
      expect(await quoteAndSave(o, { notes: "call first" })).toMatchObject({ totalMdl: PRICE, goodsTotalMdl: PRICE, priceKept: true });
      expect(await row(o.id)).toMatchObject({ notes: "call first" });
    });

    it("stays when the artwork is replaced, on the same line or as a new one", async () => {
      const o = await priced();
      const line = sameLines(o)[0]!;
      expect((await quoteAndSave(o, { lines: [{ ...line, files: [newFile("new-art", 2)] }] })).totalMdl).toBe(PRICE);
      const reopened = await dealerOpen(o.id);
      const asNewRow = { productType: "mug", mugProductId: mugId, mugLayoutData: LAYOUT, files: [newFile("new-art-2", 2)] };
      expect((await quoteAndSave(reopened, { lines: [asNewRow] })).totalMdl).toBe(PRICE);
      expect((await row(o.id)).orderLines[0]!.files.map((f) => f.fileName)).toEqual(["new-art-2.png"]);
    });

    it("moves only by the urgency fee", async () => {
      const o = await priced();
      expect((await dealerPut(o, { urgent: true })).body.price).toBe(PRICE + FEE);
      const urgent = await dealerOpen(o.id);
      expect(await quoteAndSave(urgent, { notes: "still urgent" })).toMatchObject({ totalMdl: PRICE + FEE, goodsTotalMdl: PRICE });
      expect((await dealerPut(await dealerOpen(o.id), { urgent: false })).body.price).toBe(PRICE);
      expect(await priceOf(o.id)).toBe(PRICE);
    });

    it("is calculated anew when the positions change: copies, another mug, a line more", async () => {
      const line = (o: Loaded) => sameLines(o)[0]!;
      const more = await priced();
      expect(
        await quoteAndSave(more, { lines: [{ ...line(more), files: [{ fileId: more.orderLines[0]!.files[0]!.id, copies: 3 }] }] }),
      ).toMatchObject({ totalMdl: 3 * MUG, priceKept: false });
      const other = await priced();
      expect((await quoteAndSave(other, { lines: [{ ...line(other), mugProductId: otherMugId }] })).totalMdl).toBe(2 * (MUG + 50));
      const added = await priced();
      const extra = { productType: "mug", mugProductId: mugId, mugLayoutData: LAYOUT, files: [newFile("extra", 1)] };
      expect((await quoteAndSave(added, { lines: [line(added), extra] })).totalMdl).toBe(3 * MUG);
    });

    it("empty («Ждёт цены») is filled as before; a price of an order the lines cannot price stays", async () => {
      const waiting = await priced(null);
      expect(await quoteAndSave(waiting, { notes: "x" })).toMatchObject({ totalMdl: 2 * MUG, priceKept: false });
      const custom = await priced(PRICE, [{ productType: "custom_item", customItem: { name: "Подушка" }, quantity: 2, files: [] }]);
      const lines = [{ orderLineId: custom.orderLines[0]!.id, productType: "custom_item", customItem: { name: "Подушка" }, quantity: 2, files: [] }];
      expect((await quoteAndSave(custom, { lines, notes: "x" })).totalMdl).toBe(PRICE);
      // The artwork that comes later leaves the price; the size in the comment does not.
      const withArt = await dealerOpen(custom.id);
      expect((await quoteAndSave(withArt, { lines: [{ ...lines[0], files: [newFile("pillow", 1)] }] })).totalMdl).toBe(PRICE);
      const sized = await dealerOpen(custom.id);
      const files = [{ fileId: sized.orderLines[0]!.files[0]!.id, copies: 1 }];
      const comment = { name: "Подушка", comment: "150×200 см" };
      expect((await quoteAndSave(sized, { lines: [{ ...lines[0], customItem: comment, files }] })).totalMdl).toBeNull();
      await change(custom.id, boris, { price: PRICE });
      const again = await dealerOpen(custom.id);
      expect((await quoteAndSave(again, { lines: [{ ...lines[0], customItem: comment, files, quantity: 3 }] })).totalMdl).toBeNull();
    });

    it("large format: the notes keep it, the size does not", async () => {
      const lf = {
        productType: "large_format_print",
        largeFormatMaterialId: canvas.id,
        printWidthCm: 40,
        printHeightCm: 30,
        quantity: 2,
        files: [newFile("lf", 1, { paperType: "large_format" })],
      };
      const o = await priced(PRICE, [lf]);
      const { files: _files, ...settings } = lf;
      void _files;
      const line = { ...settings, orderLineId: o.orderLines[0]!.id, files: [{ fileId: o.orderLines[0]!.files[0]!.id, copies: 2 }] };
      expect(await quoteAndSave(o, { lines: [line], notes: "x" })).toMatchObject({ totalMdl: PRICE, priceKept: true });
      const again = await dealerOpen(o.id);
      expect(await quoteAndSave(again, { lines: [{ ...line, printWidthCm: 60 }] })).toMatchObject({ priceKept: false });
      expect(await priceOf(o.id)).not.toBe(PRICE);
    });

    it("is read under the lock: a price set between the check and the save is the one that stays", async () => {
      const o = await priced();
      const result = await dealerEditOrder({
        orderId: o.id,
        actor: { userId: dealer.userId, studioCustomerId: dealer.customerId },
        input: { notes: "race", lines: sameLines(o) } as never,
        hooks: { beforeLock: async () => void (await prisma.order.update({ where: { id: o.id }, data: { price: 88 } })) },
      });
      expect(result).toMatchObject({ totalMdl: 88, goodsTotalMdl: 88, priceKept: true });
      expect(await priceOf(o.id)).toBe(88);
      // The form that sends its version is asked instead, also this late.
      const known = await dealerOpen(o.id);
      await expect(
        dealerEditOrder({
          orderId: o.id,
          actor: { userId: dealer.userId, studioCustomerId: dealer.customerId },
          input: { notes: "late", baseVersion: known.editVersion, lines: sameLines(known) } as never,
          hooks: { beforeLock: async () => void (await prisma.order.update({ where: { id: o.id }, data: { price: 99 } })) },
        }),
      ).rejects.toMatchObject({ name: "OrderChangedError" });
      expect(await row(o.id)).toMatchObject({ notes: "race" });
    });
  });

  it("a price typed in a new order is stored as typed, whatever the lines cost", async () => {
    expect(await priceOf(await staffOrder({ price: 55 }))).toBe(55);
  });
});
