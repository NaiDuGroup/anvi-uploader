/**
 * «Фотомагнит» in staff and dealer orders and in edits of a site order: the
 * print record (`OrderLine.shopLineData`) stays in step with the files, the
 * price of a dealer is the server's, and nothing takes a studio order for one
 * of the site. Route handlers in-process against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "customer_session" ? jar.customer : name === "admin_session" ? jar.admin : null;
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
import { saveLocalFile } from "@/lib/local-storage";
import { runShopCheckout } from "@/lib/shop/checkout";
import { buildShopOrderView } from "@/lib/shop/orderView";
import { orderZipPaths } from "@/lib/shop/photoLabZip";
import { photoMagnetsOfFiles, photoRecordQuote } from "@/lib/shop/photoLineRecord";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { lineHistorySummary, type RawOrderLine } from "@/lib/workshopBoard/groupLines";
import { POST as createStaff } from "@/app/api/admin/orders/route";
import { PATCH as patchStaff } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as staffReplace } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { GET as byClient } from "@/app/api/admin/orders/by-client/route";
import { GET as listCabinet, POST as createDealer } from "@/app/api/cabinet/orders/route";
import { GET as getCabinet, PUT as putDealer } from "@/app/api/cabinet/orders/[id]/route";
import { GET as editSource } from "@/app/api/cabinet/orders/[id]/edit/route";
import { POST as dealerReplace } from "@/app/api/cabinet/orders/[id]/lines/[lineId]/replace-file/route";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3736${STAMP}`;
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const lineCtx = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) });

type Finish = "glossy" | "matte";
const M = (size: string, finish: Finish = "matte") => ({ size, finish });
interface Rec {
  title: string;
  total: number;
  unitPrice: number;
  quantity: number;
  staffEdited?: boolean;
  kind: string;
  quote: { items: { size: string; finish: Finish; copies: number; magnet?: true }[] };
  printItems: { fileName: string; fileKey: string; total: number }[];
}

describe.skipIf(!isLocalDb)("integration: photo magnets in staff, dealer and site orders", () => {
  const saved: Record<string, string | undefined> = {};
  let staffId = "";
  const dealer = { customerId: "", userId: "" };
  const orderIds: string[] = [];

  /** A stored upload of the given size. */
  async function photo(name: string, w = 1800, h = 1200): Promise<{ fileName: string; fileUrl: string }> {
    const key = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-${name}`;
    await saveLocalFile(key, await sharp({ create: { width: w, height: h, channels: 3, background: "#3060c0" } }).jpeg().toBuffer());
    return { fileName: name, fileUrl: key };
  }
  const wizardFile = async (name: string, copies: number, magnet: ReturnType<typeof M> | null, paper: Record<string, unknown> = {}) => ({
    ...(await photo(name)),
    copies,
    // What a careless client could send: the server takes size and colour from the magnet.
    color: "bw",
    paperType: "A4",
    ...paper,
    ...(magnet ? { photoMagnet: magnet } : {}),
  });
  const load = (id: string) =>
    prisma.order.findUniqueOrThrow({ where: { id }, include: { files: true, orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });
  type Loaded = Awaited<ReturnType<typeof load>>;
  const rec = (l: Loaded["orderLines"][number]) => l.shopLineData as unknown as Rec;

  /** The record says exactly what the rows say: files, sizes, copies, sums. */
  function expectInStep(o: Loaded): void {
    for (const l of o.orderLines) {
      const quote = photoRecordQuote(l.shopLineData);
      if (!quote) continue;
      const r = rec(l);
      expect(quote.items).toHaveLength(l.files.length);
      expect(r.printItems.map((p) => p.fileKey).sort()).toEqual(l.files.map((f) => f.fileUrl).sort());
      r.printItems.forEach((p, i) => {
        const f = l.files.find((x) => x.fileUrl === p.fileKey)!;
        expect([p.fileName, r.quote.items[i]!.copies]).toEqual([f.fileName, f.copies]);
        if (r.quote.items[i]!.magnet) expect(photoMagnetsOfFiles(l.shopLineData, [f])[0]).toEqual({ size: r.quote.items[i]!.size, finish: r.quote.items[i]!.finish });
      });
      expect(r.quantity).toBe(l.files.reduce((s, f) => s + f.copies, 0));
    }
  }

  beforeAll(async () => {
    for (const [k, v] of Object.entries({ R2_ACCOUNT_ID: "local-dev", TURNSTILE_SECRET_KEY: "", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "" })) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      throw new Error(`unexpected fetch ${String(input)}`);
    });
    const staff = await prisma.user.create({ data: { name: `it-magnet-${STAMP}@anvi.test`, role: "admin", password: hashPassword("x-not-used") } });
    staffId = staff.id;
    jar.admin = await createSession(staff.id);
    const customer = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `${PHONE}1`, personName: `IT magnet ${STAMP}`, isDealer: true } });
    const user = await prisma.user.create({ data: { name: `it-magnet-d-${STAMP}@anvi.test`, role: "customer", password: hashPassword("x-not-used"), studioCustomerId: customer.id } });
    Object.assign(dealer, { customerId: customer.id, userId: user.id });
    jar.customer = await createSession(user.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ phone: PHONE }, { clientId: dealer.customerId }, { id: { in: orderIds } }] } });
    await prisma.user.deleteMany({ where: { id: { in: [staffId, dealer.userId] } } });
    await prisma.studioCustomer.deleteMany({ where: { OR: [{ id: dealer.customerId }, { phone: PHONE }] } });
    await prisma.shopCustomer.deleteMany({ where: { email: `it-magnet-${STAMP}@example.test` } });
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.$disconnect();
  });

  async function staffCreate(lines: unknown[], price = 100): Promise<Loaded> {
    const res = await createStaff(req("/api/admin/orders", "POST", { phone: PHONE, clientName: "IT Magnet", price, lines }));
    const body = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(body)).toBeLessThan(300);
    orderIds.push(body.id);
    return load(body.id);
  }
  async function staffPatch(id: string, lines: unknown[], price = 100): Promise<Loaded> {
    const res = await patchStaff(req(`/api/admin/orders/${id}`, "PATCH", { phone: PHONE, clientName: "IT Magnet", price, lines }), ctx(id));
    expect(res.status, await res.clone().text()).toBe(200);
    return load(id);
  }

  describe("staff", () => {
    let o: Loaded;
    it("creates two magnets of different sizes and a paper print: one photo = one line", async () => {
      o = await staffCreate([
        { productType: "paper_print", files: [await wizardFile("a.jpg", 2, M("10x15")), await wizardFile("b.jpg", 1, M("20x30", "glossy"))] },
        { productType: "paper_print", files: [await wizardFile("doc.jpg", 5, null, { color: "bw", paperType: "A4" })] },
      ]);
      expect(o.source).not.toBe("shop");
      expect(o.orderLines.map((l) => [l.productType, l.files[0]!.paperType, l.files[0]!.color, l.files[0]!.copies])).toEqual([
        ["paper_print", "other:10x15", "color", 2],
        ["paper_print", "other:20x30", "color", 1],
        ["paper_print", "A4", "bw", 5],
      ]);
      expect(rec(o.orderLines[0]!)).toMatchObject({ kind: "print", total: 70, unitPrice: 35, quote: { items: [{ size: "10x15", finish: "matte", copies: 2, magnet: true }] } });
      expect(rec(o.orderLines[1]!)).toMatchObject({ total: 110 });
      expect(o.orderLines[2]!.shopLineData).toBeNull();
      expectInStep(o);
    });
    it("the ZIP folders and the history name them", async () => {
      const zip = orderZipPaths(o.files.map((f) => ({ ...f, orderLineId: f.orderLineId! })), o.orderLines);
      expect([...zip].sort()).toEqual(["Magnet 10x15 mat/2buc_a.jpg", "Magnet 20x30 lucios/b.jpg", "doc.jpg"]);
      expect(o.orderLines.map((l) => lineHistorySummary(l as unknown as RawOrderLine)?.name)).toEqual([
        "Фотомагниты · 10×15 см · мат",
        "Фотомагниты · 20×30 см · глянец",
        "A4",
      ]);
    });
    it("edit: size, finish, copies, a new photo, a line removed", async () => {
      const [a, b, doc] = o.orderLines;
      o = await staffPatch(o.id, [
        { orderLineId: a!.id, productType: "paper_print", files: [{ fileId: a!.files[0]!.id, copies: 6, photoMagnet: M("13x18", "glossy") }] },
        { orderLineId: b!.id, productType: "paper_print", files: [{ fileId: b!.files[0]!.id, copies: 1 }] },
        { productType: "paper_print", files: [await wizardFile("c.jpg", 1, M("polaroid"))] },
      ]);
      expect(o.orderLines).toHaveLength(3);
      expect(o.orderLines.some((l) => l.id === doc!.id)).toBe(false);
      expect(o.orderLines.map((l) => [rec(l).total, l.files[0]!.paperType])).toEqual([[360, "other:13x18"], [110, "other:20x30"], [35, "other:7.5x10"]]);
      expectInStep(o);
      const log = await prisma.orderLog.findMany({ where: { orderId: o.id }, orderBy: { createdAt: "asc" } });
      expect(JSON.stringify(log.map((l) => l.metadata))).toContain("Фотомагниты · 13×18 см · глянец");
    });
    it("a payload that says nothing of the magnet (an old tab) keeps it, at the size of the row", async () => {
      const [a, b, c] = o.orderLines;
      o = await staffPatch(o.id, [
        { orderLineId: a!.id, productType: "paper_print", files: [{ fileId: a!.files[0]!.id, copies: 6, paperType: "other:15x21" }] },
        ...[b!, c!].map((l) => ({ orderLineId: l.id, productType: "paper_print", files: [{ fileId: l.files[0]!.id }] })),
      ]);
      expect(rec(o.orderLines[0]!).quote.items[0]).toEqual({ size: "15x21", finish: "glossy", copies: 6, magnet: true });
      expectInStep(o);
    });
    it("a replaced file, by upload in the edit and by the «Заменить» route, keeps size and finish", async () => {
      const [a, b, c] = o.orderLines;
      const fresh = await wizardFile("a-new.jpg", 6, M("15x21", "glossy"));
      o = await staffPatch(o.id, [
        { orderLineId: a!.id, productType: "paper_print", files: [fresh] },
        ...[b!, c!].map((l) => ({ orderLineId: l.id, productType: "paper_print", files: [{ fileId: l.files[0]!.id }] })),
      ]);
      expect(rec(o.orderLines[0]!).printItems[0]!.fileKey).toBe(fresh.fileUrl);
      const line = o.orderLines[1]!;
      await prisma.order.update({ where: { id: o.id }, data: { status: "SENT_TO_WORKSHOP", isWorkshop: true } });
      await prisma.orderLine.update({ where: { id: line.id }, data: { productionStatus: "NEEDS_LAYOUT", layoutIssueAt: new Date(), layoutIssueReason: "OTHER" } });
      const up = await photo("b-new.jpg", 3600, 2400);
      const res = await staffReplace(req(`/api/orders/${o.id}/lines/${line.id}/replace-file`, "POST", { files: [up] }), lineCtx(o.id, line.id));
      expect(res.status, await res.clone().text()).toBe(200);
      o = await load(o.id);
      expect(rec(o.orderLines[1]!)).toMatchObject({ total: 110, printItems: [{ fileKey: up.fileUrl, fileName: "b-new.jpg" }], quote: { items: [{ size: "20x30", finish: "glossy" }] } });
      expectInStep(o);
    });
    it("the lab prints the magnets: not on the board; one made in the workshop stands apart from paper", async () => {
      const board = async () => JSON.stringify(await fetchWorkshopBoardData({ id: staffId, role: "admin" } as never));
      const id = o.orderLines[0]!.id;
      const { workPlace, labStatus } = await prisma.orderLine.findUniqueOrThrow({ where: { id } });
      expect({ workPlace, labStatus }).toEqual({ workPlace: "lab", labStatus: "QUEUED" });
      expect(await board()).not.toContain(id);
      await prisma.orderLine.update({ where: { id }, data: { workPlace: "workshop", labStatus: null } });
      expect(await board()).toContain("Фотомагниты · 15×21 см · глянец");
      await prisma.orderLine.update({ where: { id }, data: { workPlace, labStatus } });
    });
    it("copies changed in the order card", async () => {
      const f = o.orderLines[0]!.files[0]!;
      const res = await patchOrder(req(`/api/orders/${o.id}`, "PATCH", { updateFiles: [{ id: f.id, copies: 7 }] }), ctx(o.id));
      expect(res.status, await res.clone().text()).toBe(200);
      o = await load(o.id);
      expect(rec(o.orderLines[0]!)).toMatchObject({ quantity: 7, total: 490 });
      expectInStep(o);
    });
    it("magnet → paper → magnet → another product and back", async () => {
      const line = o.orderLines[0]!;
      const f = line.files[0]!.id;
      const one = (patch: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
        staffPatch(o.id, [{ orderLineId: line.id, productType: "paper_print", ...extra, files: [{ fileId: f, copies: 3, ...patch }] }]);
      o = await one({ photoMagnet: null, paperType: "A4", color: "bw" });
      expect(o.orderLines[0]!.shopLineData).toBeNull();
      expect(o.orderLines[0]!.files[0]).toMatchObject({ paperType: "A4", color: "bw", copies: 3 });
      o = await one({ photoMagnet: M("9x13") });
      expect(rec(o.orderLines[0]!)).toMatchObject({ total: 105 });
      o = await one({ paperType: "x" }, { productType: "custom_item", quantity: 3, customItem: { name: "Термос", comment: "" } });
      expect(o.orderLines[0]).toMatchObject({ productType: "custom_item", shopLineData: null });
      o = await one({ photoMagnet: M("9x13", "glossy") });
      expect(rec(o.orderLines[0]!).quote.items).toEqual([{ size: "9x13", finish: "glossy", copies: 3, magnet: true }]);
      expectInStep(o);
    });
    it("a staff price per piece holds until it is cleared", async () => {
      const line = o.orderLines[0]!;
      const send = (manualUnitPriceMdl: number | null | undefined, copies: number) =>
        staffPatch(o.id, [{ orderLineId: line.id, productType: "paper_print", ...(manualUnitPriceMdl === undefined ? {} : { manualUnitPriceMdl }), files: [{ fileId: line.files[0]!.id, copies }] }]);
      o = await send(20, 3);
      expect(rec(o.orderLines[0]!)).toMatchObject({ unitPrice: 20, total: 60 });
      o = await send(undefined, 4);
      expect(rec(o.orderLines[0]!)).toMatchObject({ unitPrice: 20, total: 80 });
      o = await send(null, 4);
      expect(rec(o.orderLines[0]!)).toMatchObject({ unitPrice: 35, total: 140 });
    });
    it("refuses a size that is not made and a run the record cannot hold", async () => {
      for (const file of [await wizardFile("x.jpg", 1, M("30x45")), await wizardFile("x.jpg", 1001, M("10x15"))]) {
        const res = await createStaff(req("/api/admin/orders", "POST", { phone: PHONE, price: 1, lines: [{ productType: "paper_print", files: [file] }] }));
        expect(res.status).toBe(400);
      }
    });
  });

  describe("dealer", () => {
    let id = "";
    it("the retail list, whatever price the client sends", async () => {
      const lines = [{ productType: "paper_print", manualUnitPriceMdl: 1, files: [await wizardFile("d1.jpg", 2, M("10x15")), await wizardFile("d2.jpg", 1, M("30x42", "glossy"))] }];
      const quote = await createDealer(req("/api/cabinet/orders", "POST", { dryRun: true, price: 1, lines }));
      expect(await quote.json()).toMatchObject({ totalMdl: 270, lineTotalsMdl: [70, 200] });
      const res = await createDealer(req("/api/cabinet/orders", "POST", { price: 1, lines }));
      const body = (await res.json()) as { id?: string; order?: { id: string } };
      expect(res.status, JSON.stringify(body)).toBeLessThan(300);
      id = body.id ?? body.order!.id;
      const o = await load(id);
      expect(Number(o.price)).toBe(270);
      expect(o.orderLines.every((l) => l.manualUnitPriceMdl == null)).toBe(true);
      expectInStep(o);
    });
    it("a plain paper line still waits for the studio, also next to a magnet", async () => {
      const res = await createDealer(req("/api/cabinet/orders", "POST", { dryRun: true, lines: [{ productType: "paper_print", files: [await wizardFile("p.jpg", 2, null), await wizardFile("m.jpg", 1, M("10x15"))] }] }));
      expect(await res.json()).toMatchObject({ totalMdl: null, lineTotalsMdl: [null, 35] });
    });
    it("list, order page and edit form name the magnet and leak neither the record nor a cost", async () => {
      const page = await (await getCabinet(req(`/api/cabinet/orders/${id}`, "GET"), ctx(id))).json();
      const list = await (await listCabinet(req("/api/cabinet/orders", "GET"))).json();
      const edit = await (await editSource(req(`/api/cabinet/orders/${id}/edit`, "GET"), ctx(id))).json();
      expect(page.orderLines[0].photoItems).toEqual([{ size: "10x15", finish: "matte", copies: 2, magnet: true }]);
      expect(list.orders[0].orderLines[1].photoItems).toEqual([{ size: "30x42", finish: "glossy", copies: 1, magnet: true }]);
      expect(edit.orderLines[1].files[0].photoMagnet).toEqual(M("30x42", "glossy"));
      for (const v of [page, list, edit]) expect(JSON.stringify(v)).not.toMatch(/shopLineData|printItems|purchase|avgCost|margin|consumption":\{"/i);
    });
    it("the invoice picker says «Фотомагнит»", async () => {
      const list = (await (await byClient(req(`/api/admin/orders/by-client?clientId=${dealer.customerId}`, "GET"))).json()) as { orders: { id: string; productLabels: Record<string, string> }[] };
      expect(list.orders.find((x) => x.id === id)?.productLabels).toEqual({ ro: "Magnet foto", ru: "Фотомагнит", en: "Photo magnet" });
    });
    it("edits size, copies and photos; the price follows on the server", async () => {
      const o = await load(id);
      const [a, b] = o.orderLines;
      const res = await putDealer(
        req(`/api/cabinet/orders/${id}`, "PUT", {
          price: 1,
          lines: [
            { orderLineId: a!.id, productType: "paper_print", files: [{ fileId: a!.files[0]!.id, copies: 3, photoMagnet: M("21x30", "glossy") }] },
            { orderLineId: b!.id, productType: "paper_print", files: [{ ...(await wizardFile("d3.jpg", 2, M("9x13"))) }] },
          ],
        }),
        ctx(id),
      );
      expect(res.status, await res.clone().text()).toBe(200);
      const after = await load(id);
      expect(Number(after.price)).toBe(400);
      expect(after.orderLines.map((l) => rec(l).total)).toEqual([330, 70]);
      expectInStep(after);
    });
    it("replaces a file from the order page", async () => {
      const line = (await load(id)).orderLines[1]!;
      const up = await photo("d4.jpg");
      const res = await dealerReplace(
        req(`/api/cabinet/orders/${id}/lines/${line.id}/replace-file`, "POST", { kind: "replace", fileId: line.files[0]!.id, files: [up] }),
        lineCtx(id, line.id),
      );
      expect(res.status, await res.clone().text()).toBe(200);
      const o = await load(id);
      expect(rec(o.orderLines[1]!)).toMatchObject({ total: 70, printItems: [{ fileKey: up.fileUrl }], quote: { items: [{ size: "9x13", finish: "matte", copies: 2 }] } });
      expect(Number(o.price)).toBe(400);
      expectInStep(o);
    });
    it("a studio price stays with the copies, and goes when the magnet becomes another size", async () => {
      const line = (await load(id)).orderLines[1]!;
      await prisma.orderLine.update({ where: { id: line.id }, data: { manualUnitPriceMdl: 30 } });
      const put = async (magnet: ReturnType<typeof M>, copies: number) => {
        const l = (await load(id)).orderLines.find((x) => x.id === line.id)!;
        const res = await putDealer(req(`/api/cabinet/orders/${id}`, "PUT", { lines: [{ orderLineId: line.id, productType: "paper_print", files: [{ fileId: l.files[0]!.id, copies, photoMagnet: magnet }] }] }), ctx(id));
        expect(res.status, await res.clone().text()).toBe(200);
        const o = await load(id);
        expectInStep(o);
        return Number(o.price);
      };
      expect(await put(M("9x13"), 4)).toBe(120);
      expect(await put(M("13x18"), 4)).toBe(240);
    });
    it("a magnet turned into paper waits for the studio", async () => {
      const line = (await load(id)).orderLines[0]!;
      const res = await putDealer(req(`/api/cabinet/orders/${id}`, "PUT", { lines: [{ orderLineId: line.id, productType: "paper_print", files: [{ fileId: line.files[0]!.id, copies: 1, color: "color", paperType: "A4", photoMagnet: null }] }] }), ctx(id));
      expect(res.status).toBe(200);
      const o = await load(id);
      expect([o.price, o.orderLines[0]!.shopLineData]).toEqual([null, null]);
    });
  });

  describe("an order of the site", () => {
    let id = "";
    it("mixed photos and magnets, edited by the staff: the buyer's page follows", async () => {
      const files = [await photo("s1.jpg"), await photo("s2.jpg")];
      const res = await runShopCheckout(
        {
          locale: "ro",
          customer: { name: "IT Magnet", phone: PHONE, email: `it-magnet-${STAMP}@example.test` },
          delivery: { method: "pickup" },
          lines: [
            {
              quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "matte", copies: 2 }, { size: "10x15", finish: "matte", copies: 1, magnet: true }] },
              title: "Fotografii și magneți foto",
              files: files.map((f) => ({ fileKey: f.fileUrl, fileName: f.fileName })),
            },
          ],
          acceptTerms: true,
          submitId: randomUUID(),
        },
        process.env,
        { payOnDelivery: true },
      );
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      const row = await prisma.order.findFirstOrThrow({ where: { phone: PHONE, source: "shop" }, orderBy: { createdAt: "desc" } });
      id = row.id;
      const o = await load(id);
      expect(rec(o.orderLines[0]!).total).toBe(47);
      const line = o.orderLines[0]!;
      const by = (n: string) => line.files.find((f) => f.fileName === n)!;
      const patched = await patchStaff(
        req(`/api/admin/orders/${id}`, "PATCH", {
          phone: PHONE,
          price: 152,
          lines: [
            {
              orderLineId: line.id,
              productType: "paper_print",
              shopTotalMdl: 152,
              files: [
                { fileId: by("s1.jpg").id, copies: 2, photoMagnet: null },
                { fileId: by("s2.jpg").id, copies: 4, photoMagnet: M("10x15", "glossy") },
              ],
            },
          ],
        }),
        ctx(id),
      );
      expect(patched.status, await patched.clone().text()).toBe(200);
      const after = await load(id);
      expect(after.orderLines).toHaveLength(1);
      expect(rec(after.orderLines[0]!)).toMatchObject({ total: 152, quantity: 6, quote: { items: [{ size: "10x15", finish: "matte", copies: 2 }, { size: "10x15", finish: "glossy", copies: 4, magnet: true }] } });
      expectInStep(after);
      const view = buildShopOrderView(after as never);
      expect(JSON.stringify(view)).toContain("Magnet · 10×15 · Lucioasă × 4");
    });
  });
});
