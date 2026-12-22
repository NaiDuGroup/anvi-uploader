/**
 * Staff ordering FOR A DEALER = the dealer's own cabinet (owner 2026-12-22),
 * end to end on a real database with the route handlers in-process:
 *
 * - wide-format lines on one roll: the step-1 quote of all lines
 *   (`/api/large-format-quote/order`) = the confirm dry run = the saved
 *   order = the staff wizard's order for the dealer; a line in the shared
 *   layout never costs more than alone (`lfPooledAllocation.ts`);
 * - «Резка по контуру» from the cabinet: accepted on create and edit, priced
 *   at dealer rates like staff-for-dealer, no costs in the cabinet answers;
 * - «Срочно» on a staff order for a dealer: the dealer's urgency (same fee,
 *   price = goods + fee), refused for a client without the offer.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/dealer-wizard-parity.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      if (name === "customer_session" && cookieJar.customer) return { name, value: cookieJar.customer };
      if (name === "admin_session" && cookieJar.admin) return { name, value: cookieJar.admin };
      return undefined;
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

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { GET as getCabinetOrder, PUT as putCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { GET as getCabinetEdit } from "@/app/api/cabinet/orders/[id]/edit/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { POST as quoteOne } from "@/app/api/large-format-quote/route";
import { POST as quoteOrder } from "@/app/api/large-format-quote/order/route";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { cleanupTestLfMaterial, createTestLfMaterial, type TestLfMaterial } from "./lfMaterialSeed";

type Party = { customerId: string; userId: string; token: string; phone: string };

const stamp = `${Date.now()}`.slice(-7);
let seq = 0;
async function makeCustomer(isDealer: boolean, extra: object = {}): Promise<Party> {
  seq += 1;
  const phone = `+3736${stamp}${seq}`;
  const customer = await prisma.studioCustomer.create({
    data: { kind: "INDIVIDUAL", phone, personName: `IT parity ${stamp}-${seq}`, isDealer, ...extra },
  });
  const user = await prisma.user.create({
    data: {
      name: `it-parity-${stamp}-${seq}@anvi.test`,
      role: "customer",
      password: hashPassword("x-not-used"),
      studioCustomerId: customer.id,
    },
  });
  return { customerId: customer.id, userId: user.id, token: await createSession(user.id), phone };
}

function asCustomer(p: Party | null) {
  cookieJar.customer = p?.token ?? null;
  cookieJar.admin = null;
}
function asStaff(s: { token: string } | null) {
  cookieJar.admin = s?.token ?? null;
  cookieJar.customer = null;
}
function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}
const num = (d: Prisma.Decimal | null) => (d == null ? null : Number(d.toString()));

/** Cost / profit keys that must never reach a dealer. */
const COST_KEYS = ["materialCost", "estimatedProfit", "inkCostMdl", "materialPurchaseCostMdl", "costPerLinearMeter", "avgCostPerLm"];

describe.skipIf(!isLocalDb)("integration: staff-for-dealer = dealer cabinet", () => {
  let dealer: Party;
  let retail: Party;
  let admin: { id: string; token: string };
  let paper: TestLfMaterial;
  let vinyl: TestLfMaterial;
  const cut = { enabled: true, shape: "rounded", radiusMm: 3, outline: false } as const;

  beforeAll(async () => {
    dealer = await makeCustomer(true, { urgencyFeeMdl: 40 });
    retail = await makeCustomer(false);
    const u = await prisma.user.create({
      data: { name: `it-parity-admin-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    admin = { id: u.id, token: await createSession(u.id) };
    paper = await createTestLfMaterial(`IT PARITY PHOTO ${stamp} 1.07*75m`, {
      stockLm: 50,
      rollWidthMeters: "1.070",
      printableWidthMeters: "1.020",
      finalRetailPricePerLinearMeter: 250,
      finalDealerPricePerLinearMeter: 180,
      manualFinalRetailPricePerLinearMeter: 250,
      manualFinalDealerPricePerLinearMeter: 180,
    });
    // A roll of the ORACAL MATT family (contour cut is for ORACAL MATT / GLOSS only).
    vinyl = await createTestLfMaterial("ORACAL MATT 0.98*50m", {
      stockLm: 50,
      rollWidthMeters: "0.980",
      printableWidthMeters: "0.940",
      finalRetailPricePerLinearMeter: 200,
      finalDealerPricePerLinearMeter: 150,
      manualFinalRetailPricePerLinearMeter: 200,
      manualFinalDealerPricePerLinearMeter: 150,
    });
  });

  afterAll(async () => {
    const clientIds = [dealer?.customerId, retail?.customerId].filter(Boolean) as string[];
    await prisma.order.deleteMany({ where: { clientId: { in: clientIds } } });
    await cleanupTestLfMaterial(paper);
    await cleanupTestLfMaterial(vinyl);
    await prisma.user.deleteMany({
      where: { id: { in: [dealer?.userId, retail?.userId, admin?.id].filter(Boolean) as string[] } },
    });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: clientIds } } });
    await prisma.$disconnect();
  });

  beforeEach(() => asCustomer(null));

  const file = (name: string) => ({ fileName: name, fileUrl: `uploads/it-parity/${name}`, copies: 1, color: "color", paperType: "large_format" });
  /** A cabinet (dealer) line; staff lines add `customerType: "dealer"`. */
  const paperLine = (w: number, h: number, name: string) => ({
    productType: "large_format_print",
    largeFormatMaterialId: paper.id,
    printWidthCm: w,
    printHeightCm: h,
    quantity: 1,
    contourCut: null,
    files: [file(name)],
  });
  const cutLine = () => ({
    productType: "large_format_print",
    largeFormatMaterialId: vinyl.id,
    printWidthCm: 5,
    printHeightCm: 5,
    quantity: 40,
    contourCut: cut,
    files: [{ ...file("stickers.png"), copies: 40 }],
  });
  const quoteReq = (l: ReturnType<typeof paperLine> | ReturnType<typeof cutLine>) => ({
    largeFormatMaterialId: l.largeFormatMaterialId,
    printWidthCm: l.printWidthCm,
    printHeightCm: l.printHeightCm,
    quantity: l.quantity,
    ...(l.contourCut ? { contourCut: l.contourCut } : {}),
  });
  const storedTotals = async (orderId: string) =>
    (
      await prisma.orderLine.findMany({ where: { orderId }, orderBy: { sortOrder: "asc" } })
    ).map((l) => parseLargeFormatLineData(l.largeFormatLineData)?.totalSellPrice);

  async function staffCreate(body: Record<string, unknown>) {
    asStaff(admin);
    const res = await createAdminOrder(req("/api/admin/orders", "POST", body));
    const out = await json(res);
    asStaff(null);
    return { res, out };
  }

  describe("two lines on one roll (picked 30×42 + typed 60×90)", () => {
    const lines = () => [paperLine(30, 42, "photo-30x42.png"), paperLine(60, 90, "photo-60x90.png")];
    let stepOne: number[];
    let alone: number[];

    it("step-1 quote of all lines: each line ≤ its price alone, standalone reported", async () => {
      asCustomer(dealer);
      const res = await quoteOrder(req("/api/large-format-quote/order", "POST", { lines: lines().map(quoteReq) }));
      const out = await json(res);
      expect(res.status, JSON.stringify(out)).toBe(200);
      expect(out.customerType).toBe("dealer");
      const priced = out.lines as { totalSellPriceMdl: number; standaloneSellPriceMdl?: number }[];
      stepOne = priced.map((l) => l.totalSellPriceMdl);
      alone = [];
      for (const l of lines()) {
        const one = await json(await quoteOne(req("/api/large-format-quote", "POST", quoteReq(l))));
        alone.push(one.totalSellPriceMdl as number);
      }
      expect(priced.map((l) => l.standaloneSellPriceMdl)).toEqual(alone);
      stepOne.forEach((v, i) => expect(v).toBeLessThanOrEqual(alone[i]!));
      expect(stepOne[0]! + stepOne[1]!).toBeLessThanOrEqual(alone[0]! + alone[1]!);
      // Totals only: no costs in the answer.
      for (const k of COST_KEYS) expect(JSON.stringify(out)).not.toContain(k);
    });

    it("confirm dry run and the saved cabinet order = the step-1 figures", async () => {
      asCustomer(dealer);
      const dry = await json(await createCabinetOrder(req("/api/cabinet/orders", "POST", { dryRun: true, lines: lines() })));
      expect(dry.lineTotalsMdl).toEqual(stepOne);
      const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: lines() }));
      const out = await json(res);
      expect(res.status, JSON.stringify(out)).toBe(201);
      expect(await storedTotals(out.id as string)).toEqual(stepOne);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: out.id as string } });
      expect(num(order.price)).toBe(stepOne[0]! + stepOne[1]!);
    });

    it("staff ordering for the dealer gets the same line prices", async () => {
      const { res, out } = await staffCreate({
        phone: dealer.phone,
        clientId: dealer.customerId,
        price: stepOne[0]! + stepOne[1]!,
        lines: lines().map((l) => ({ ...l, customerType: "dealer" })),
      });
      expect(res.status, JSON.stringify(out)).toBe(201);
      expect(await storedTotals(out.id as string)).toEqual(stepOne);
    });

    it("a line the server refuses comes back null; the others are still quoted", async () => {
      asCustomer(dealer);
      const tooWide = { ...quoteReq(paperLine(200, 200, "x.png")) };
      const out = await json(
        await quoteOrder(req("/api/large-format-quote/order", "POST", { lines: [...lines().map(quoteReq), tooWide] })),
      );
      const priced = out.lines as ({ totalSellPriceMdl: number } | null)[];
      expect(priced[2]).toBeNull();
      expect(priced.slice(0, 2).map((l) => l?.totalSellPriceMdl)).toEqual(stepOne);
    });
  });

  describe("«Резка по контуру» from the cabinet", () => {
    let cutTotal: number;

    it("quote, dry run, saved cabinet order and staff-for-dealer agree (dealer rates)", async () => {
      asCustomer(dealer);
      const one = await json(await quoteOne(req("/api/large-format-quote", "POST", quoteReq(cutLine()))));
      cutTotal = one.totalSellPriceMdl as number;
      expect(cutTotal).toBeGreaterThan(0);
      expect((one.contourCut as { feeMdl: number }).feeMdl).toBeGreaterThan(0);
      const all = await json(await quoteOrder(req("/api/large-format-quote/order", "POST", { lines: [quoteReq(cutLine())] })));
      expect((all.lines as { totalSellPriceMdl: number }[])[0]!.totalSellPriceMdl).toBe(cutTotal);

      const dry = await json(await createCabinetOrder(req("/api/cabinet/orders", "POST", { dryRun: true, lines: [cutLine()] })));
      expect(dry.lineTotalsMdl).toEqual([cutTotal]);
      const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [cutLine()] }));
      const created = await json(res);
      expect(res.status, JSON.stringify(created)).toBe(201);
      const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: created.id as string } });
      const data = parseLargeFormatLineData(line.largeFormatLineData)!;
      expect(data.contourCut?.enabled).toBe(true);
      expect(data.contourCut?.shape).toBe("rounded");
      expect(data.customerType).toBe("dealer");
      expect(data.totalSellPrice).toBe(cutTotal);

      const staff = await staffCreate({
        phone: dealer.phone,
        clientId: dealer.customerId,
        price: cutTotal,
        lines: [{ ...cutLine(), customerType: "dealer" }],
      });
      expect(staff.res.status, JSON.stringify(staff.out)).toBe(201);
      expect(await storedTotals(staff.out.id as string)).toEqual([cutTotal]);

      // The dealer's views of the order carry the cut, never costs.
      asCustomer(dealer);
      const view = JSON.stringify(await json(await getCabinetOrder(req(`/api/cabinet/orders/${created.id}`, "GET"), ctx(created.id as string))));
      expect(view).toContain("резка по контуру");
      const edit = JSON.stringify(await json(await getCabinetEdit(req(`/api/cabinet/orders/${created.id}/edit`, "GET"), ctx(created.id as string))));
      expect(edit).toContain("rounded");
      for (const k of COST_KEYS) {
        expect(view).not.toContain(k);
        expect(edit).not.toContain(k);
      }
    });

    it("dealer edit keeps / turns off the cut and re-prices at dealer rates", async () => {
      asCustomer(dealer);
      const created = await json(await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [cutLine()] })));
      const id = created.id as string;
      const stored = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
      const editLine = (contourCut: unknown) => ({
        orderLineId: stored.id,
        productType: "large_format_print",
        largeFormatMaterialId: vinyl.id,
        printWidthCm: 5,
        printHeightCm: 5,
        quantity: 40,
        contourCut,
        files: [{ fileId: stored.files[0]!.id }],
      });
      const keep = await putCabinetOrder(req(`/api/cabinet/orders/${id}`, "PUT", { lines: [editLine(cut)] }), ctx(id));
      expect(keep.status, JSON.stringify(await keep.clone().json())).toBe(200);
      expect(await storedTotals(id)).toEqual([cutTotal]);
      const off = await putCabinetOrder(req(`/api/cabinet/orders/${id}`, "PUT", { lines: [editLine(null)] }), ctx(id));
      expect(off.status).toBe(200);
      const after = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id } });
      expect(parseLargeFormatLineData(after.largeFormatLineData)?.contourCut).toBeUndefined();
    });
  });

  describe("«Срочно» on a staff order for a dealer", () => {
    it("the dealer's urgency: same fee as the cabinet, price = goods + fee, logged", async () => {
      asCustomer(dealer);
      const quote = await json(
        await createCabinetOrder(req("/api/cabinet/orders", "POST", { dryRun: true, urgent: true, lines: [paperLine(30, 42, "u.png")] })),
      );
      const fee = (quote.urgency as { feeMdl: number }).feeMdl;
      expect(fee).toBe(40);
      const goods = quote.goodsTotalMdl as number;

      const { res, out } = await staffCreate({
        phone: dealer.phone,
        clientId: dealer.customerId,
        price: goods,
        urgent: true,
        lines: [{ ...paperLine(30, 42, "u.png"), customerType: "dealer" }],
      });
      expect(res.status, JSON.stringify(out)).toBe(201);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: out.id as string } });
      expect(order.isPrio).toBe(true);
      expect(num(order.urgencyFee)).toBe(fee);
      expect(num(order.price)).toBe(goods + fee);
      expect(order.urgencyByDealerAt).toBeInstanceOf(Date);
      expect(order.urgencySetById).toBe(admin.id);
      const logs = await prisma.orderLog.findMany({ where: { orderId: order.id, action: "urgency_dealer_on" } });
      expect(logs).toHaveLength(1);
      expect(logs[0]!.metadata).toMatchObject({ feeMdl: fee, goodsTotalMdl: goods, byStaff: true });

      // The dealer sees it as their own urgency (and could switch it off while editable).
      asCustomer(dealer);
      const view = await json(await getCabinetOrder(req(`/api/cabinet/orders/${order.id}`, "GET"), ctx(order.id)));
      expect(JSON.stringify(view)).toContain('"dealer"');
    });

    it("not ticked → a plain order; a client without the offer → 400, nothing created", async () => {
      const plain = await staffCreate({
        phone: dealer.phone,
        clientId: dealer.customerId,
        price: 10,
        lines: [{ ...paperLine(30, 42, "p.png"), customerType: "dealer" }],
      });
      expect(plain.res.status).toBe(201);
      const o = await prisma.order.findUniqueOrThrow({ where: { id: plain.out.id as string } });
      expect(o.isPrio).toBe(false);
      expect(o.urgencyFee).toBeNull();
      expect(num(o.price)).toBe(10);

      const before = await prisma.order.count({ where: { clientId: retail.customerId } });
      const refused = await staffCreate({
        phone: retail.phone,
        clientId: retail.customerId,
        price: 10,
        urgent: true,
        lines: [{ ...paperLine(30, 42, "r.png"), customerType: "retail" }],
      });
      expect(refused.res.status).toBe(400);
      expect(refused.out.code).toBe("urgency_unavailable");
      expect(await prisma.order.count({ where: { clientId: retail.customerId } })).toBe(before);
    });
  });
});
