/**
 * «Исключения из формулы» end to end on a real (local) database, route
 * handlers in-process: the super admin saves the exceptions with the other
 * production settings (the rest of `productionCosts` stays), the staff order
 * of 50 invitations costs 500 / 1250, a dealer keeps the formula, the shop's
 * invitations cost what the wizard charges, a new price (12) reaches both
 * sites, and an unchanged stored line keeps the price it was sold at.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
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
import { saveLocalFile } from "@/lib/local-storage";
import { invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { POST as createSheetPaper } from "@/app/api/admin/sheet-papers/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/admin/accounting/settings/route";
import { POST as dealerCreate } from "@/app/api/cabinet/orders/route";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { resolveShopPrintSheetLine } from "@/lib/shop/printShopLine";
import { quotePublicLines } from "@/lib/publicQuote/publicQuote";

const stamp = `${Date.now()}`.slice(-7);
const req = (body: unknown, method = "POST") =>
  new NextRequest("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
async function answer(res: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

describe.skipIf(!isLocalDb)("integration: «Исключения из формулы»", () => {
  const users: Record<string, { id: string; token: string }> = {};
  let dealer: { customerId: string; userId: string; token: string };
  let paperId = "";
  const orderIds: string[] = [];
  let storedCosts: unknown = undefined;
  let front = "";
  let back = "";

  const as = (role: "admin" | "superadmin") => {
    jar.admin = users[role]!.token;
    jar.customer = null;
  };
  const invitation = (over: Record<string, unknown> = {}) => ({
    productType: "postcard",
    sheetPaperId: paperId,
    quantity: 50,
    cardSides: "one",
    cardPresetId: "pc_a5",
    customerType: "retail",
    postcard: { purpose: "invitation", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
    files: [{ fileName: "front.png", fileUrl: front, copies: 50, color: "color", paperType: "business_card_front" }],
    ...over,
  });
  const twoSided = (over: Record<string, unknown> = {}) =>
    invitation({
      cardSides: "two",
      files: [
        { fileName: "front.png", fileUrl: front, copies: 50, color: "color", paperType: "business_card_front" },
        { fileName: "back.png", fileUrl: back, copies: 50, color: "color", paperType: "business_card_back" },
      ],
      ...over,
    });
  const lineOf = async (orderId: string) => {
    const l = await prisma.orderLine.findFirstOrThrow({ where: { orderId } });
    return { line: l, data: parseBusinessCardLineData(l.businessCardLineData)! };
  };
  const saveExceptions = async (rows: unknown) => {
    as("superadmin");
    const cur = await answer(await getSettings());
    const r = await answer(await patchSettings(req({ ...(cur.body.productionCosts as object), priceExceptions: rows }, "PATCH")));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    storedCosts = (await prisma.accountingSettings.findUnique({ where: { id: "default" } }))?.productionCosts;
    for (const role of ["admin", "superadmin"]) {
      const u = await prisma.user.create({ data: { name: `it-pe-${role}-${stamp}`, role, password: hashPassword("x") } });
      users[role] = { id: u.id, token: await createSession(u.id) };
    }
    const c = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `+3736${stamp}4`, personName: `IT pe ${stamp}`, isDealer: true } });
    const cu = await prisma.user.create({ data: { name: `it-pe-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: c.id } });
    dealer = { customerId: c.id, userId: cu.id, token: await createSession(cu.id) };
    as("superadmin");
    const paper = await answer(
      await createSheetPaper(
        req({ name: `IT-PE A4+ 300gr ${stamp}`, gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8, sortOrder: -1000 }),
      ),
    );
    paperId = (paper.body.item as { id: string }).id;
    await prisma.stockVariant.updateMany({ where: { item: { legacyKind: "sheet_paper", legacyId: paperId } }, data: { stockQuantity: 500 } });
    // The shop prints on the first active paper of a weight: this one, for the test.
    await prisma.sheetPaper.update({ where: { id: paperId }, data: { sortOrder: -1000 } });
    front = `uploads/${Date.now()}-pe-front.png`;
    back = `uploads/${Date.now()}-pe-back.png`;
    await saveLocalFile(front, Buffer.from("x"));
    await saveLocalFile(back, Buffer.from("x"));
  });

  afterAll(async () => {
    if (storedCosts === undefined) await prisma.accountingSettings.deleteMany({ where: { id: "default" } });
    else await prisma.accountingSettings.update({ where: { id: "default" }, data: { productionCosts: storedCosts as object } });
    invalidateAccountingSettings();
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { clientId: dealer?.customerId }] } });
    const items = await prisma.stockItem.findMany({ where: { legacyKind: "sheet_paper", legacyId: paperId }, select: { id: true } });
    await prisma.stockMovement.deleteMany({ where: { variant: { itemId: { in: items.map((i) => i.id) } } } });
    await prisma.sheetPaper.deleteMany({ where: { id: paperId } });
    await prisma.stockItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
    const ids = [...Object.values(users).map((u) => u.id), dealer.userId];
    await prisma.session.deleteMany({ where: { userId: { in: ids } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealer.customerId } });
    await prisma.$disconnect();
  });

  it("settings: the defaults 10 / 25 are shown; a save keeps the rest of the production settings", async () => {
    as("superadmin");
    await prisma.accountingSettings.upsert({
      where: { id: "default" },
      create: { id: "default", productionCosts: { postcard: { cutStackSheets: 40 }, stickerSheet: { marginMm: 9 } } },
      update: { productionCosts: { postcard: { cutStackSheets: 40 }, stickerSheet: { marginMm: 9 } } },
    });
    invalidateAccountingSettings();
    const cur = await answer(await getSettings());
    expect(cur.body.priceExceptions).toEqual([
      { item: "invitation", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
      { item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
    ]);
    // A save without exceptions (an older tab) and one with them: `postcard` and `stickerSheet` stay.
    expect((await answer(await patchSettings(req(cur.body.productionCosts, "PATCH")))).status).toBe(200);
    await saveExceptions(cur.body.priceExceptions);
    const raw = (await prisma.accountingSettings.findUniqueOrThrow({ where: { id: "default" } })).productionCosts as Record<string, Record<string, unknown>>;
    expect(raw.stickerSheet).toEqual({ marginMm: 9 });
    expect(raw.postcard!.cutStackSheets).toBe(40);
    expect(raw.postcard!.priceExceptions).toEqual(cur.body.priceExceptions);
    // Refused: a negative price, a repeated item.
    const bad = (rows: unknown) => patchSettings(req({ ...(cur.body.productionCosts as object), priceExceptions: rows }, "PATCH"));
    expect((await bad([{ item: "menu", retailOneMdl: -1, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null }])).status).toBe(400);
    const menu = { item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null };
    expect((await bad([menu, menu])).status).toBe(400);
  });

  it("staff: 50 invitations A5 = 500 one side, 1250 both sides, recorded as an exception; a menu too", async () => {
    as("admin");
    const one = await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [invitation()] })));
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    orderIds.push(one.body.id as string);
    const s1 = await lineOf(one.body.id as string);
    expect(s1.data.totalSellPriceMdl).toBe(500);
    expect(s1.data.sheetPricing?.exception).toEqual({ item: "invitation", perPieceMdl: 10 });
    expect(s1.data.sheetsUsed).toBe(25);

    const two = await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [twoSided()] })));
    expect(two.status, JSON.stringify(two.body)).toBe(201);
    orderIds.push(two.body.id as string);
    expect((await lineOf(two.body.id as string)).data.totalSellPriceMdl).toBe(1250);

    const menu = await answer(
      await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [invitation({ postcard: { ...invitation().postcard, purpose: "menu" } })] })),
    );
    expect(menu.status, JSON.stringify(menu.body)).toBe(201);
    orderIds.push(menu.body.id as string);
    expect((await lineOf(menu.body.id as string)).data.totalSellPriceMdl).toBe(500);

    // An ordinary postcard of that size stays on the formula: 25 A4+ × 12 + 2 cuts = 305.
    const pc = await answer(
      await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [invitation({ postcard: { ...invitation().postcard, purpose: "postcard" } })] })),
    );
    orderIds.push(pc.body.id as string);
    expect((await lineOf(pc.body.id as string)).data.totalSellPriceMdl).toBe(305);
  });

  it("a dealer without a dealer price keeps the formula", async () => {
    jar.admin = null;
    jar.customer = dealer.token;
    const { customerType: _tier, ...own } = invitation();
    void _tier;
    const r = await answer(await dealerCreate(req({ lines: [own] })));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = (r.body.id ?? (r.body.order as { id?: string } | undefined)?.id) as string;
    const s = await lineOf(id);
    expect(s.data.customerType).toBe("dealer");
    expect(s.data.sheetPricing?.exception).toBeUndefined();
    // 25 A4+ × 8 + 2 cuts × 0.7 → 205 (rounded up to 5).
    expect(s.data.totalSellPriceMdl).toBe(205);
  });

  it("the shop: invitations A5 × 50 = the wizard's 500, quoted and stored", async () => {
    const line = { kind: "sheetShop" as const, product: "invitations" as const, format: "148x210", paper: 300, sides: "one" as const, quantity: 50 };
    const stored = await resolveShopPrintSheetLine(line);
    expect(stored.totalSellPriceMdl).toBe(500);
    expect(stored.businessCardLineData.sheetPricing?.exception).toEqual({ item: "invitation", perPieceMdl: 10 });
    expect((await quotePublicLines([line])).lines[0]).toMatchObject({ ok: true, total: 500 });
  });

  it("10 → 12 in the settings: the staff and the shop price change together; an unchanged stored line keeps 500", async () => {
    const before = await answer(
      await (async () => {
        as("admin");
        return createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [invitation()] }));
      })(),
    );
    orderIds.push(before.body.id as string);
    const sold = await lineOf(before.body.id as string);
    expect(sold.data.totalSellPriceMdl).toBe(500);

    await saveExceptions([
      { item: "invitation", retailOneMdl: 12, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
      { item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
    ]);
    as("admin");
    const now = await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [invitation()] })));
    orderIds.push(now.body.id as string);
    expect((await lineOf(now.body.id as string)).data.totalSellPriceMdl).toBe(600);
    const shop = { kind: "sheetShop" as const, product: "invitations" as const, format: "148x210", paper: 300, sides: "one" as const, quantity: 50 };
    expect((await resolveShopPrintSheetLine(shop)).totalSellPriceMdl).toBe(600);

    // The order sold at 10 is re-saved unchanged (a note): still 500.
    const edit = await answer(
      await editAdminOrder(
        req({ phone: `+3736${stamp}1`, notes: "re-save", lines: [invitation({ orderLineId: sold.line.id, files: [{ fileId: (await prisma.file.findFirstOrThrow({ where: { orderLineId: sold.line.id } })).id, copies: 50, paperType: "business_card_front" }] })] }, "PATCH"),
        ctx(before.body.id as string),
      ),
    );
    expect(edit.status, JSON.stringify(edit.body)).toBe(200);
    expect((await lineOf(before.body.id as string)).data.totalSellPriceMdl).toBe(500);
  });
});
