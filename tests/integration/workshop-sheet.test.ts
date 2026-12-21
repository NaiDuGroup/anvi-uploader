/**
 * «Лист: A4+ | A3+» of a postcard / flyer / business card line on a real
 * (local) database, route handlers in-process: who may switch it, the paper
 * and toner that follow it (also when paper is short, after an edit, a delete
 * and a restore), the printed file, and that no sold amount ever moves.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "admin_session" && jar.admin ? { name, value: jar.admin } : undefined),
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
process.env.R2_ACCOUNT_ID = "local-dev";

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import { POST as createSheetPaper } from "@/app/api/admin/sheet-papers/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { DELETE as deleteOrder } from "@/app/api/orders/[id]/route";
import { POST as restoreOrder } from "@/app/api/orders/[id]/restore/route";
import { PATCH as workshopSheet } from "@/app/api/workshop-board/workshop-sheet/route";
import { POST as sheetLayout } from "@/app/api/workshop-board/sheet-product-layout/route";
import { POST as gang } from "@/app/api/workshop-board/paper-gang-layout/route";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { allocateMaterialProcurementBacklog } from "@/lib/stock/unified/materialOrderStock";

const stamp = `${Date.now()}`.slice(-7);
const req = (body: unknown, method = "POST") =>
  new NextRequest("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
async function answer(res: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}
const CM = 72 / 2.54;

describe.skipIf(!isLocalDb)("integration: the workshop's print sheet", () => {
  const users: Record<string, { id: string; token: string }> = {};
  const orderIds: string[] = [];
  let paperId = "";
  let variantId = "";
  let orderId = "";
  /** postcard, flyer, business card (108 × 9 × 5), whole sheets. */
  let ids: string[] = [];
  const card = `uploads/${Date.now()}-00000003-card.png`;
  const whole = `uploads/${Date.now()}-00000004-whole.png`;
  const keys = { front: `uploads/${Date.now()}-00000001-front.png`, back: `uploads/${Date.now()}-00000002-back.png` };

  const as = (role: string | null) => {
    jar.admin = role ? users[role]!.token : null;
  };
  const files = [
    { fileName: "front.png", fileUrl: keys.front, copies: 1, color: "color", paperType: "business_card_front" },
    { fileName: "back.png", fileUrl: keys.back, copies: 1, color: "color", paperType: "business_card_back" },
  ];
  const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false };
  const big = { quantity: 200, cardSides: "two", cardPresetId: "custom", cardTrimWidthCm: 8, cardTrimHeightCm: 13, customerType: "dealer" };
  const lines = () => [
    { productType: "postcard", sheetPaperId: paperId, ...big, postcard: options, files },
    { productType: "flyer", sheetPaperId: paperId, ...big, files },
    { productType: "business_card", sheetPaperId: paperId, quantity: 108, cardSides: "one", cardPresetId: "trim_90x50", customerType: "retail", files: [{ ...files[0], fileUrl: card }] },
    { productType: "postcard", sheetPaperId: paperId, quantity: 3, cardSides: "one", cardPresetId: "custom", customerType: "retail", postcard: { ...options, wholeSheet: true, format: "A3+" }, files: [{ ...files[0], fileUrl: whole }] },
  ];
  const makeOrder = async (list: unknown[]) => {
    as("admin");
    const r = await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, price: 1000, lines: list })));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.id as string;
    orderIds.push(id);
    const made = await prisma.orderLine.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" } });
    return { id, lineIds: made.map((l) => l.id) };
  };
  const held = async (lineId: string, variant = variantId): Promise<number> => {
    const r = await prisma.stockMovement.aggregate({ where: { orderLineId: lineId, variantId: variant }, _sum: { delta: true } });
    return 0 - Number(r._sum.delta ?? 0);
  };
  /** Ricoh clicks the line holds, by the first cartridge with a yield; null when no yields are set (an empty CI database). */
  const clicks = async (lineId: string): Promise<number | null> => {
    const slot = await prisma.printerSlot.findFirst({ where: { printer: { code: "ricoh" }, role: "toner", variantId: { not: null }, sheetsPerUnit: { gt: 0 } }, orderBy: { sortOrder: "asc" } });
    return slot ? Math.round((await held(lineId, slot.variantId!)) * slot.sheetsPerUnit!) : null;
  };
  const set = async (lineId: string, sheet: string, order = orderId) => answer(await workshopSheet(req({ orderId: order, lineId, sheet }, "PATCH")));
  const row = (id: string) => prisma.orderLine.findUniqueOrThrow({ where: { id } });
  const orderRow = (id = orderId) => prisma.order.findUniqueOrThrow({ where: { id } });
  const stock = async () => Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity);
  const setStock = (n: number) => prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: n } });

  beforeAll(async () => {
    for (const role of ["admin", "workshop", "superadmin"]) {
      const u = await prisma.user.create({ data: { name: `it-sheet-${role}-${stamp}`, role, password: hashPassword("x") } });
      users[role] = { id: u.id, token: await createSession(u.id) };
    }
    as("superadmin");
    const paper = await answer(
      await createSheetPaper(req({ name: `IT-SHEET A4+ 105gr ${stamp}`, gsm: 105, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 10, dealerPricePerSheet: 7 })),
    );
    paperId = (paper.body.item as { id: string }).id;
    variantId = (await prisma.stockVariant.findFirstOrThrow({ where: { item: { legacyKind: "sheet_paper", legacyId: paperId } } })).id;
    await setStock(500);
    // 8.4 × 13.4, 9.4 × 5.4 and 32 × 45 cm at 300 dpi.
    for (const [k, width, height, r] of [[keys.front, 992, 1583, 200], [keys.back, 992, 1583, 40], [card, 1110, 638, 90], [whole, 3780, 5315, 60]] as const) {
      await saveLocalFile(k, await sharp({ create: { width, height, channels: 3, background: { r, g: 60, b: 120 } } }).png().toBuffer());
    }
    ({ id: orderId, lineIds: ids } = await makeOrder(lines()));
    await prisma.order.update({ where: { id: orderId }, data: { status: "SENT_TO_WORKSHOP", isWorkshop: true } });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.stockMovement.deleteMany({ where: { variantId } });
    await prisma.sheetPaper.deleteMany({ where: { id: paperId } });
    await prisma.stockItem.deleteMany({ where: { legacyKind: "sheet_paper", legacyId: paperId } });
    const userIds = Object.values(users).map((u) => u.id);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("the order writes off the recommended sheets: 40 A4+ for 20 A3+, also for the flyer stored on A4+", async () => {
    const [postcard, flyer, , sheets] = ids as [string, string, string, string];
    expect([await held(postcard), await held(flyer), await held(sheets)]).toEqual([40, 40, 6]);
    expect((await row(flyer)).businessCardLineData).toMatchObject({ cardsPerSheet: 4, sheetsUsed: 50, totalSellPriceMdl: 360, sheetPricing: { format: "A3+" } });
    expect((await row(postcard)).businessCardLineData).toMatchObject({ cardsPerSheet: 10, sheetsUsed: 20, totalSellPriceMdl: 360 });
    const c = await clicks(flyer);
    if (c !== null) expect([c, await clicks(postcard)]).toEqual([80, 80]);
  });

  it("only the workshop and the super admin; unknown lines and lines without a choice are refused", async () => {
    as(null);
    expect((await set(ids[0]!, "A4+")).status).toBe(401);
    as("admin");
    expect((await set(ids[0]!, "A4+")).status).toBe(403);
    as("workshop");
    expect((await set(ids[0]!, "A5")).status).toBe(400);
    expect(await set("nope", "A4+")).toMatchObject({ status: 404, body: { error: "line_not_in_order" } });
    expect(await set(ids[0]!, "A4+", "nope")).toMatchObject({ status: 404, body: { error: "order_not_found" } });
    expect(await set(ids[3]!, "A4+")).toMatchObject({ status: 409, body: { error: "line_no_sheet_choice" } });
    expect(await prisma.orderLog.count({ where: { orderId, action: "line_workshop_sheet" } })).toBe(0);
  });

  it("the switch moves paper and toner by the difference, never a price, and is one history entry", async () => {
    as("workshop");
    for (const id of ids.slice(0, 2)) {
      const before = await row(id);
      const price = (await orderRow()).price;
      const stockBefore = await stock();
      expect(await set(id, "A4+")).toMatchObject({ status: 200, body: { changed: true, sheet: "A4+" } });
      const after = await row(id);
      expect(after.workshopSheet).toBe("A4+");
      expect(after.businessCardLineData).toEqual(before.businessCardLineData);
      expect((await orderRow()).price).toEqual(price);
      expect([await held(id), await stock()]).toEqual([50, stockBefore - 10]);
      const c = await clicks(id);
      if (c !== null) expect(c).toBe(100);
      // The same again: nothing.
      const moves = await prisma.stockMovement.count({ where: { orderLineId: id } });
      expect(await set(id, "A4+")).toMatchObject({ status: 200, body: { changed: false } });
      expect(await prisma.stockMovement.count({ where: { orderLineId: id } })).toBe(moves);
      const log = await prisma.orderLog.findMany({ where: { orderId, action: "line_workshop_sheet", metadata: { path: ["orderLineId"], equals: id } } });
      expect(log.map((l) => [l.oldValue, l.newValue, l.userId])).toEqual([["A3+", "A4+", users.workshop!.id]]);
      // And back.
      as("superadmin");
      expect((await set(id, "A3+")).body.changed).toBe(true);
      expect([await held(id), await stock()]).toEqual([40, stockBefore]);
      as("workshop");
    }
  });

  it("the board says the sheet, the cheaper one and the other, without money", async () => {
    const { orderNumber } = await orderRow();
    const board = await fetchWorkshopBoardData({ id: users.workshop!.id, name: "w", role: "workshop" }, { search: String(orderNumber) });
    const all = board.sections.flatMap((s) => s.groups.flatMap((g) => g.lines));
    const sheet = (id: string) => {
      const f = all.find((l) => l.orderLineId === id)!.facts;
      return f.kind === "sheet_product" ? f.data.sheet : null;
    };
    for (const id of ids.slice(0, 2)) {
      expect(sheet(id)).toEqual({ format: "A3+", perSheet: 10, sheets: 20, cheaper: "A3+", other: { format: "A4+", perSheet: 4, sheets: 50 } });
    }
    expect(sheet(ids[3]!)).toEqual({ format: "A3+", perSheet: 1, sheets: 3, whole: true });
    expect(JSON.stringify(all.map((l) => l.facts))).not.toMatch(/Mdl|sheetPricing|paperCost/);
  });

  it("«Скачать макет» and «Общий макет» print the chosen sheet", async () => {
    as("workshop");
    for (const [sheet, w, h, name] of [["A3+", 45, 32, /200pcs-20sheets-A3plus\.pdf$/], ["A4+", 32, 22.5, /200pcs-50sheets\.pdf$/]] as const) {
      await set(ids[1]!, sheet);
      const r = await answer(await sheetLayout(req({ orderLineId: ids[1] })));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.fileName).toMatch(name);
      const doc = await PDFDocument.load((await readLocalFile(new URL(r.body.downloadUrl as string, "http://x").searchParams.get("key")!))!);
      expect(doc.getPageCount()).toBe(2);
      for (const p of doc.getPages()) {
        expect(p.getWidth()).toBeCloseTo(w * CM, 0);
        expect(p.getHeight()).toBeCloseTo(h * CM, 0);
      }
    }
    // Two postcards of one paper on different sheets never share a file.
    const other = await makeOrder([lines()[0]]);
    as("workshop");
    await set(other.lineIds[0]!, "A4+", other.id);
    const plan = await answer(await gang(req({ mode: "plan", orderLineIds: [ids[0], other.lineIds[0]] })));
    expect((plan.body.files as { key: string; sheets: number; orderLineIds: string[] }[]).map((f) => [f.key, f.sheets, f.orderLineIds])).toEqual([
      ["A4+|two", 50, [other.lineIds[0]]],
      ["A3+|two", 20, [ids[0]]],
    ]);
  });

  it("paper is short: the order waits for the missing sheets, a receipt fills them, the switch back clears it", async () => {
    const o = await makeOrder([lines()[1]]);
    const id = o.lineIds[0]!;
    as("workshop");
    const left = await stock();
    await setStock(5);
    expect((await set(id, "A4+", o.id)).status).toBe(200);
    expect([await held(id), await stock()]).toEqual([40, 5]);
    expect(await orderRow(o.id)).toMatchObject({ needsProcurement: true, procurementMeta: { kind: "sheet_paper", sheetPaperId: paperId, requestedSheets: 10, stockAtOrder: 5 } });

    expect((await set(id, "A3+", o.id)).status).toBe(200);
    expect(await orderRow(o.id)).toMatchObject({ needsProcurement: false, procurementMeta: null });
    expect([await held(id), await stock()]).toEqual([40, 5]);

    await set(id, "A4+", o.id);
    await setStock(30);
    await prisma.$transaction((tx) => allocateMaterialProcurementBacklog(tx, { variantId, createdById: users.admin!.id }));
    expect([await held(id), await stock(), (await orderRow(o.id)).needsProcurement]).toEqual([50, 20, false]);
    await setStock(left);
  });

  it("an order edit keeps the choice for the same run and drops it for another; the write-off follows", async () => {
    const o = await makeOrder([lines()[1]]);
    const id = o.lineIds[0]!;
    as("workshop");
    await set(id, "A4+", o.id);
    const stored = await prisma.file.findMany({ where: { orderLineId: id } });
    const save = async (over: Record<string, unknown>) => {
      as("admin");
      const { files: _f, ...line } = lines()[1]!;
      void _f;
      const r = await answer(
        await editAdminOrder(
          req({ phone: `+3736${stamp}1`, price: 1000, notes: "x", lines: [{ orderLineId: id, ...line, files: stored.map((f) => ({ fileId: f.id, copies: 1, paperType: f.paperType })), ...over }] }, "PATCH"),
          ctx(o.id),
        ),
      );
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    };
    await save({});
    expect([(await row(id)).workshopSheet, await held(id)]).toEqual(["A4+", 50]);
    await save({ quantity: 400 });
    // 400 → 40 A3+ (80 A4+) recommended again.
    expect([(await row(id)).workshopSheet, await held(id)]).toEqual([null, 80]);
  });

  it("a deleted order gives everything back, a restored one takes the chosen sheet again", async () => {
    const o = await makeOrder([lines()[0]]);
    const id = o.lineIds[0]!;
    as("workshop");
    await set(id, "A4+", o.id);
    as("superadmin");
    expect((await deleteOrder(req({}, "DELETE"), ctx(o.id))).status).toBe(200);
    expect(await held(id)).toBe(0);
    as("workshop");
    expect(await set(id, "A3+", o.id)).toMatchObject({ status: 404, body: { error: "order_not_found" } });
    as("superadmin");
    const back = await answer(await restoreOrder(req({}), ctx(o.id)));
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await held(id)).toBe(50);
  });

  it("a line from before the rule: A4+ and its 50 sheets until the switch; a finished line is locked", async () => {
    const o = await makeOrder([lines()[1]]);
    const id = o.lineIds[0]!;
    // As such an order stands on the ledger: no `sheetPricing`, 50 A4+ taken.
    as("workshop");
    await set(id, "A4+", o.id);
    const { sheetPricing: _s, ...data } = (await row(id)).businessCardLineData as Record<string, unknown>;
    void _s;
    await prisma.orderLine.update({ where: { id }, data: { businessCardLineData: data as never, workshopSheet: null } });
    expect(await set(id, "A4+", o.id)).toMatchObject({ status: 200, body: { changed: false } });
    expect(await held(id)).toBe(50);
    expect((await set(id, "A3+", o.id)).body.changed).toBe(true);
    expect([await held(id), (await row(id)).businessCardLineData]).toEqual([40, data]);

    await prisma.orderLine.update({ where: { id }, data: { productionStatus: "DONE" } });
    expect(await set(id, "A4+", o.id)).toMatchObject({ status: 409, body: { error: "line_finished" } });
    expect(await held(id)).toBe(40);
  });
});
