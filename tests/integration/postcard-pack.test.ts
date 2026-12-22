/**
 * «Открытки и карточки» · «Пакет файлов» end to end on a real (local)
 * database, route handlers in-process, the shape of prod #11956 (4 sets × 8
 * cards × 4, one back per set): created whole, printed (every page, each back
 * behind its own front — checked on the pixels of the PDF), edited by file
 * ids, a file replaced, what the board refuses for a pack, and a dealer who
 * can neither create one nor lose one the studio made.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from "pdf-lib";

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
import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import { POST as createSheetPaper } from "@/app/api/admin/sheet-papers/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as flagLine } from "@/app/api/orders/[id]/lines/[lineId]/layout-issue/route";
import { POST as staffReplace } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { POST as dealerCreate } from "@/app/api/cabinet/orders/route";
import { PUT as dealerEdit } from "@/app/api/cabinet/orders/[id]/route";
import { POST as sheetLayout } from "@/app/api/workshop-board/sheet-product-layout/route";
import { POST as gang } from "@/app/api/workshop-board/paper-gang-layout/route";
import { PATCH as postcardCut } from "@/app/api/workshop-board/postcard-cut/route";
import { PATCH as workshopSheet } from "@/app/api/workshop-board/workshop-sheet/route";
import { effectiveSheetLine } from "@/lib/sheetProduct/workshopSheet";
import { PATCH as layoutMode } from "@/app/api/workshop-board/sheet-layout-mode/route";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { lineGroupsFromOrder } from "@/app/admin/_lib/orderLines";
import { ru } from "@/lib/i18n/ru";
import { parseOrderEditChanges } from "@/lib/orderEditDiff";
import { describeOrderChanges } from "@/lib/orderHistoryChanges";
import { postcardPackIssue } from "@/lib/postcard/postcardPackFiles";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { cmToPx } from "@/lib/printDimensions";

const stamp = `${Date.now()}`.slice(-7);
const req = (body: unknown, method = "POST") =>
  new NextRequest("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const lineCtx = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) });
async function answer(res: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

const SETS = ["001", "002", "003", "004"];
type Rgb = [number, number, number];
const frontRgb = (set: number, card: number): Rgb => [40 + set * 50, 20 + card * 25, 60];
const backRgb = (set: number, card: number): Rgb => [40 + set * 50, 20 + card * 25, 200];
let seq = 0;
const key = (name: string) => `uploads/${Date.now()}-${String(++seq).padStart(8, "0")}-${name}`;
const art = (rgb: Rgb) =>
  sharp({ create: { width: 697, height: 992, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();

async function pdfOf(url: string): Promise<PDFDocument> {
  const k = new URL(url, "http://x").searchParams.get("key")!;
  return PDFDocument.load((await readLocalFile(k))!);
}

/** The sheet raster a page draws, as pixels of the upright sheet (PNG pass-through: predictor 15). */
async function pageRaster(doc: PDFDocument, index: number): Promise<{ at: (xCm: number, yCm: number) => Rgb; ref: string }> {
  const xobjects = doc.getPage(index).node.Resources()!.lookup(PDFName.of("XObject"))! as unknown as { entries(): [PDFName, PDFRef][] };
  const ref = xobjects.entries()[0]![1];
  const img = doc.context.lookup(ref) as PDFRawStream;
  const width = (img.dict.get(PDFName.of("Width")) as PDFNumber).asNumber();
  const height = (img.dict.get(PDFName.of("Height")) as PDFNumber).asNumber();
  const raw = inflateSync(Buffer.from(img.contents));
  const stride = width * 3;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]!;
      const a = x >= 3 ? out[y * stride + x - 3]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= 3 && y > 0 ? out[(y - 1) * stride + x - 3]! : 0;
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[y * stride + x] = (v + [0, a, b, (a + b) >> 1, paeth][filter]!) & 0xff;
    }
  }
  return {
    ref: ref.toString(),
    at: (xCm, yCm) => {
      const i = cmToPx(yCm, 300) * stride + cmToPx(xCm, 300) * 3;
      return [out[i]!, out[i + 1]!, out[i + 2]!];
    },
  };
}

describe.skipIf(!isLocalDb)("integration: postcard «Пакет файлов»", () => {
  const users: Record<string, { id: string; token: string }> = {};
  let dealer: { customerId: string; userId: string; token: string };
  let paperId = "";
  const orderIds: string[] = [];
  let orderId = "";
  let orderNumber = 0;
  let lineId = "";

  /** Cards with a back of their own (sheet order is then visible on the back page). */
  const fronts: string[][] = [];
  const backs: string[][] = [];

  const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false };
  const pack = (separateSets = true): PostcardPackData => ({
    separateSets,
    // The last card of every set has no back.
    cards: SETS.flatMap((g, s) => fronts[s]!.map((front, c) => ({ front, back: c === 7 ? null : backs[s]![c]!, copies: 4, group: g }))),
  });
  const packFiles = () =>
    SETS.flatMap((g, s) => [
      ...fronts[s]!.map((u, c) => ({ fileName: `${g} - ${c + 1}.png`, fileUrl: u, copies: 4, color: "color", paperType: "business_card_front" })),
      ...backs[s]!.map((u, c) => ({ fileName: `${g} - ${c + 1} back.png`, fileUrl: u, copies: 4, color: "color", paperType: "business_card_back" })),
    ]);
  const packLine = (over: Record<string, unknown> = {}) => ({
    productType: "postcard",
    sheetPaperId: paperId,
    quantity: 128,
    cardSides: "two",
    cardPresetId: "custom",
    cardTrimWidthCm: 5.5,
    cardTrimHeightCm: 8,
    customerType: "retail",
    postcard: { ...options, pack: pack() },
    files: packFiles(),
    ...over,
  });
  const as = (role: "admin" | "workshop" | "superadmin") => {
    jar.admin = users[role]!.token;
    jar.customer = null;
  };
  const stored = async (id = lineId) => {
    const l = await prisma.orderLine.findUniqueOrThrow({ where: { id }, include: { files: true } });
    return { line: l, files: l.files, data: parseBusinessCardLineData(l.businessCardLineData)! };
  };
  const consistent = (s: Awaited<ReturnType<typeof stored>>) =>
    postcardPackIssue(s.data.postcard!.pack!, { quantity: s.data.quantity, cardSides: s.data.sides, files: s.files });

  beforeAll(async () => {
    for (const role of ["admin", "workshop", "superadmin"]) {
      const u = await prisma.user.create({ data: { name: `it-pack-${role}-${stamp}`, role, password: hashPassword("x") } });
      users[role] = { id: u.id, token: await createSession(u.id) };
    }
    const c = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `+3736${stamp}2`, personName: `IT pack ${stamp}`, isDealer: true } });
    const cu = await prisma.user.create({ data: { name: `it-pack-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: c.id } });
    dealer = { customerId: c.id, userId: cu.id, token: await createSession(cu.id) };
    as("superadmin");
    const paper = await answer(
      await createSheetPaper(
        req({ name: `IT-PACK A4+ 300gr ${stamp}`, gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 }),
      ),
    );
    paperId = (paper.body.item as { id: string }).id;
    await prisma.stockVariant.updateMany({ where: { item: { legacyKind: "sheet_paper", legacyId: paperId } }, data: { stockQuantity: 500 } });
    for (let s = 0; s < SETS.length; s++) {
      fronts.push([]);
      backs.push([]);
      for (let i = 0; i < 8; i++) {
        const f = key(`${s}-${i}.png`);
        await saveLocalFile(f, await art(frontRgb(s, i)));
        fronts[s]!.push(f);
        if (i === 7) continue;
        const b = key(`${s}-${i}b.png`);
        await saveLocalFile(b, await art(backRgb(s, i)));
        backs[s]!.push(b);
      }
    }
  });

  afterAll(async () => {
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

  it("creates one line with every file: 128 pcs, 16 sheets, 255 lei, the paper written off", async () => {
    as("admin");
    const r = await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, price: 255, lines: [packLine()] })));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    orderId = r.body.id as string;
    orderNumber = r.body.orderNumber as number;
    orderIds.push(orderId);
    const lines = await prisma.orderLine.findMany({ where: { orderId } });
    expect(lines).toHaveLength(1);
    lineId = lines[0]!.id;
    const s = await stored();
    expect(s.files).toHaveLength(60);
    expect(s.data).toMatchObject({ quantity: 128, sides: "two", cardsPerSheet: 10, sheetsUsed: 16, totalSellPriceMdl: 255 });
    expect(s.data.postcard!.pack).toEqual(pack());
    expect(consistent(s)).toBeNull();
    const moved = await prisma.stockMovement.aggregate({
      where: { variant: { item: { legacyKind: "sheet_paper", legacyId: paperId } } },
      _sum: { delta: true },
    });
    expect(Math.abs(Number(moved._sum.delta ?? 0))).toBe(16);
  });

  it("refuses a pack that does not match its files", async () => {
    as("admin");
    const bad = async (over: Record<string, unknown>) => JSON.stringify((await answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [packLine(over)] })))).body);
    expect(await bad({ quantity: 100 })).toContain("postcard_pack_quantity");
    expect(await bad({ files: packFiles().slice(1) })).toContain("postcard_pack_files");
  });

  it("prints all 16 sheets, each back behind its own front after the long-edge flip", async () => {
    as("workshop");
    const r = await answer(await sheetLayout(req({ orderLineId: lineId })));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.fileName).toBe(`postcards-${orderNumber}-1-300gsm-128pcs-all-16sheets-print-once.pdf`);
    expect(r.body.part).toEqual({ fromPrintedSheet: 1, toPrintedSheet: 16, nextSheet: null, planHash: expect.any(String) });
    expect(await answer(await sheetLayout(req({ orderLineId: lineId, fromSheet: 1, planHash: "of another pack" })))).toMatchObject({
      status: 409,
      body: { error: "postcard_pack_changed", message: "Пакет изменился — скачайте макет заново" },
    });
    const doc = await pdfOf(r.body.downloadUrl as string);
    expect(doc.getPageCount()).toBe(32);
    const images = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image");
    expect(images).toHaveLength(8);
    for (const p of doc.getPages()) expect(p.getWidth()).toBeGreaterThan(p.getHeight());

    // 5.5 × 8 on A4+: turned slots 8.4 × 5.9, 2 × 5, centred.
    const slot = (i: number) => ({ x: (22.5 - 16.8) / 2 + (i % 2) * 8.4 + 3, y: (32 - 29.5) / 2 + Math.floor(i / 2) * 5.9 + 2 });
    for (let set = 0; set < 4; set++) {
      const front = await pageRaster(doc, set * 8);
      const back = await pageRaster(doc, set * 8 + 1);
      // The four copies of the sheet are the same two images.
      expect((await pageRaster(doc, set * 8 + 6)).ref).toBe(front.ref);
      for (let i = 0; i < 10; i++) {
        const { x, y } = slot(i);
        expect(front.at(x, y)).toEqual(i < 8 ? frontRgb(set, i) : [255, 255, 255]);
        // Turned over on the long edge the paper mirrors left and right: the point behind is at 22.5 − x.
        expect(back.at(22.5 - x, y)).toEqual(i < 7 ? backRgb(set, i) : [255, 255, 255]);
      }
    }
  });

  it("board: the pack with its file ids, guillotine only; Purcell, butt cut and «Общий макет» refused", async () => {
    as("workshop");
    const board = await fetchWorkshopBoardData({ id: users.workshop!.id, name: "w", role: "workshop" }, { search: String(orderNumber) });
    const line = board.sections.flatMap((s) => s.groups.flatMap((g) => g.lines)).find((l) => l.orderLineId === lineId)!;
    const facts = line.facts.kind === "sheet_product" ? line.facts.data : null;
    expect(facts!.layoutMode).toBeUndefined();
    expect(facts!.postcard).toMatchObject({ cut: "guillotine", pack: { separateSets: true } });
    expect(facts!.postcard!.pack!.cards).toHaveLength(32);
    const name = new Map(line.files.map((f) => [f.id, f.fileName]));
    expect(facts!.postcard!.pack!.cards.slice(6, 9).map((c) => [name.get(c.frontId!), c.backId && name.get(c.backId), c.hasBack])).toEqual([
      ["001 - 7.png", "001 - 7 back.png", true],
      ["001 - 8.png", null, false],
      ["002 - 1.png", "002 - 1 back.png", true],
    ]);
    expect(JSON.stringify(facts)).not.toContain("uploads/");

    expect(await answer(await postcardCut(req({ orderId, lineId, cut: "purcell" }, "PATCH")))).toMatchObject({ status: 409, body: { error: "postcard_pack_guillotine_only" } });
    expect((await answer(await layoutMode(req({ orderId, lineId, layout: "butt" }, "PATCH")))).status).toBe(409);
    expect((await answer(await sheetLayout(req({ orderLineId: lineId, kind: "cut" })))).status).toBe(409);
    const plan = await answer(await gang(req({ mode: "plan", orderLineIds: [lineId] })));
    expect(plan.body).toMatchObject({ files: [], problems: [{ code: "postcard_pack" }] });
  });

  it("an edit by file ids keeps the line whole and its sold price; pooling the sets reprices it", async () => {
    as("admin");
    const before = await stored();
    await prisma.sheetPaper.update({ where: { id: paperId }, data: { retailPricePerSheet: 20 } });
    const save = (over: Record<string, unknown>) =>
      editAdminOrder(
        req(
          {
            phone: `+3736${stamp}1`,
            price: 255,
            lines: [packLine({ orderLineId: lineId, files: before.files.map((f) => ({ fileId: f.id, copies: f.copies, paperType: f.paperType })), ...over })],
          },
          "PATCH",
        ),
        ctx(orderId),
      );
    const versions = () => prisma.$queryRaw<{ id: string; v: string }[]>`SELECT id, xmin::text AS v FROM files WHERE order_line_id = ${lineId} ORDER BY id`;
    const untouched = await versions();
    const same = await answer(await save({}));
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const kept = await stored();
    expect(kept.data.totalSellPriceMdl).toBe(255);
    expect(kept.files.map((f) => f.id).sort()).toEqual(before.files.map((f) => f.id).sort());
    expect(consistent(kept)).toBeNull();
    // Rows that stay as they are are not written: a pack may hold hundreds.
    expect(await versions()).toEqual(untouched);

    // A file left out of the request: refused, nothing saved.
    const lost = await answer(await save({ files: before.files.slice(1).map((f) => ({ fileId: f.id, copies: f.copies, paperType: f.paperType })) }));
    expect(lost).toMatchObject({ status: 400, body: { error: "postcard_pack_files" } });
    expect((await stored()).files).toHaveLength(60);

    const pooled = await answer(await save({ postcard: { ...options, pack: pack(false) } }));
    expect(pooled.status, JSON.stringify(pooled.body)).toBe(200);
    const p = await stored();
    // 6 A3+ (25 a sheet) = 12 A4+ × 20 × 1.25 + 18 cuts, cheaper than 13 A4+.
    expect(p.data).toMatchObject({ sheetsUsed: 6, cardsPerSheet: 25, totalSellPriceMdl: 320 });
    expect((await answer(await save({}))).status).toBe(200);
    expect((await stored()).data.sheetsUsed).toBe(16);
  });

  it("an edit that swaps backs and adds designs: files written, the history says it in one sentence, lists in pack order", async () => {
    as("admin");
    const before = await stored();
    const id = (url: string) => before.files.find((f) => f.fileUrl === url)!;
    const added = [key("n1.png"), key("n2.png")];
    for (const u of added) await saveLocalFile(u, await art([9, 9, 9]));
    // Cards 1 and 2 of set 001 exchange their backs; two new one-sided designs go to set 004.
    const cards = pack().cards.map((c, i) => (i === 0 ? { ...c, back: backs[0]![1]! } : i === 1 ? { ...c, back: backs[0]![0]! } : c));
    const next = { separateSets: true, cards: [...cards, ...added.map((front) => ({ front, back: null, copies: 1, group: "004" }))] };
    const files = [
      ...before.files.map((f) => ({ fileId: f.id, copies: f.copies, paperType: f.paperType })),
      ...added.map((fileUrl, i) => ({ fileName: `004 - ${i + 9}.png`, fileUrl, copies: 1, color: "color", paperType: "business_card_front" })),
    ];
    const save = (over: Record<string, unknown>) =>
      editAdminOrder(req({ phone: `+3736${stamp}1`, price: 255, lines: [packLine({ orderLineId: lineId, ...over })] }, "PATCH"), ctx(orderId));
    const r = await answer(await save({ quantity: 130, postcard: { ...options, pack: next }, files }));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const after = await stored();
    expect(after.files).toHaveLength(62);
    expect(consistent(after)).toBeNull();
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId, field: "order_structure" }, orderBy: { createdAt: "desc" } });
    const rows = describeOrderChanges(parseOrderEditChanges(log.metadata), ru).flatMap((b) => b.rows);
    expect(rows.map((x) => [x.title, x.value, x.subs.map((y) => y.text)])).toEqual([
      ["Открытки и карточки", null, ["было 128 → стало 130 шт", "добавлены макеты 004 - 9.png, 004 - 10.png", "изменены обороты у 2 макетов"]],
    ]);
    const names = lineGroupsFromOrder({ productType: "postcard", files: after.files, orderLines: [{ ...after.line, files: [] }] as never })[0]!.files.map((f) => f.fileName);
    expect(names.slice(0, 9)).toEqual([...Array.from({ length: 8 }, (_, i) => `001 - ${i + 1}.png`), "001 - 1 back.png"]);
    expect(names.slice(-9)[0]).toBe("004 - 9.png");

    // Back to the pack as it was.
    expect(id(fronts[0]![0]!)).toBeTruthy();
    expect((await answer(await save({ files: files.slice(0, 60) }))).status).toBe(200);
    expect((await stored()).data.postcard!.pack).toEqual(pack());
  });

  it("«Нужен макет»: a replaced file takes the old one's place in the pack; loose file changes are refused", async () => {
    const before = await stored();
    const old = before.files.find((f) => f.fileUrl === fronts[1]![2])!;
    as("admin");
    const loose = await answer(await patchOrder(req({ removeFileIds: [old.id] }, "PATCH"), ctx(orderId)));
    expect(loose).toMatchObject({ status: 409, body: { error: "postcard_pack_files_locked" } });

    as("workshop");
    expect((await answer(await flagLine(req({ reason: "lowQuality", note: "72 dpi" }), lineCtx(orderId, lineId)))).status).toBe(200);
    as("admin");
    const fixed = key("fixed.png");
    await saveLocalFile(fixed, await art([5, 5, 5]));
    const r = await answer(await staffReplace(req({ fileId: old.id, files: [{ fileName: "fixed.png", fileUrl: fixed }] }), lineCtx(orderId, lineId)));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const after = await stored();
    expect(after.data.postcard!.pack!.cards.map((c) => c.front)).toEqual(before.data.postcard!.pack!.cards.map((c) => (c.front === old.fileUrl ? fixed : c.front)));
    expect(consistent(after)).toBeNull();
    expect(after.data.totalSellPriceMdl).toBe(before.data.totalSellPriceMdl);
    as("workshop");
    expect((await answer(await sheetLayout(req({ orderLineId: lineId })))).status).toBe(200);
  });

  it("a dealer cannot create a pack; editing an order with one never loses or splits it", async () => {
    jar.admin = null;
    jar.customer = dealer.token;
    const { customerType: _tier, ...own } = packLine();
    void _tier;
    const refused = await answer(await dealerCreate(req({ lines: [own] })));
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("postcard_pack_staff_only");

    as("admin");
    const made = await answer(await createAdminOrder(req({ phone: `+3736${stamp}2`, clientId: dealer.customerId, lines: [packLine({ customerType: "dealer" })] })));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = made.body.id as string;
    orderIds.push(id);
    const l = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id } });
    const before = await stored(l.id);
    jar.admin = null;
    jar.customer = dealer.token;
    const r = await answer(
      await dealerEdit(
        req(
          {
            notes: "срочно, пожалуйста",
            lines: [
              {
                orderLineId: l.id,
                productType: "postcard",
                sheetPaperId: paperId,
                quantity: 128,
                cardSides: "two",
                cardPresetId: "custom",
                cardTrimWidthCm: 5.5,
                cardTrimHeightCm: 8,
                postcard: options,
                files: before.files.slice(0, 2).map((f) => ({ fileId: f.id })),
              },
            ],
          },
          "PUT",
        ),
        ctx(id),
      ),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await prisma.orderLine.count({ where: { orderId: id } })).toBe(1);
    const after = await stored(l.id);
    expect(after.files.map((f) => f.id).sort()).toEqual(before.files.map((f) => f.id).sort());
    expect(after.data.postcard!.pack).toEqual(before.data.postcard!.pack);
    expect(after.data.totalSellPriceMdl).toBe(before.data.totalSellPriceMdl);
    expect(consistent(after)).toBeNull();
  });

  it("a calendar: 4 leaves × 6 on a spiral, collated so that the cut stack is the books; unequal copies and a PDF of several pages refused", async () => {
    as("admin");
    const leaves = fronts[0]!.slice(0, 4);
    const calendar = (copies: (i: number) => number, urls = leaves) => ({
      cardSides: "one",
      quantity: urls.reduce((n, _, i) => n + copies(i), 0),
      postcard: { ...options, pack: { separateSets: true, cards: urls.map((front, i) => ({ front, back: null, copies: copies(i), group: "" })), assembly: { binding: "spiral", edge: "top" } } },
      files: urls.map((fileUrl, i) => ({ fileName: `page - ${i + 1}${fileUrl.endsWith(".pdf") ? ".pdf" : ".png"}`, fileUrl, copies: copies(i), color: "color", paperType: "business_card_front" })),
    });
    const make = async (over: Record<string, unknown>) => answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [packLine(over)] })));
    expect(JSON.stringify((await make(calendar((i) => (i === 1 ? 5 : 6)))).body)).toContain("postcard_pack_assembly_copies");

    const book = await PDFDocument.create();
    for (let i = 0; i < 3; i++) book.addPage([(5.9 * 72) / 2.54, (8.4 * 72) / 2.54]);
    const long = key("book.pdf");
    await saveLocalFile(long, Buffer.from(await book.save()));
    expect(await make(calendar(() => 6, [leaves[0]!, long]))).toMatchObject({ status: 422, body: { artwork: { reason: "pages", pages: 3 } } });

    const r = await make(calendar(() => 6));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    orderIds.push(r.body.id as string);
    const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: r.body.id as string } });
    const { data } = await stored(line.id);
    expect(data).toMatchObject({ quantity: 24, postcard: { pack: { assembly: { binding: "spiral", edge: "top" } } }, sheetPricing: { bindingMdl: 150 } });

    // On either sheet the workshop picks: planned anew, the price as sold.
    as("workshop");
    for (const [sheet, perSheet, sheets] of [["A4+", 10, 3], ["A3+", 25, 1]] as const) {
      expect((await answer(await workshopSheet(req({ orderId: r.body.id, lineId: line.id, sheet }, "PATCH")))).status).toBe(200);
      const { line: now, data: sold } = await stored(line.id);
      expect(sold.totalSellPriceMdl).toBe(data.totalSellPriceMdl);
      const printed = effectiveSheetLine("postcard", sold, now.workshopSheet);
      expect(printed).toMatchObject({ cardsPerSheet: perSheet, sheetsUsed: sheets, postcard: { format: sheet } });
      const doc = await pdfOf((await answer(await sheetLayout(req({ orderLineId: line.id })))).body.downloadUrl as string);
      expect(doc.getPageCount()).toBe(sheets);
      const pages = await Promise.all(doc.getPages().map((_, i) => pageRaster(doc, i)));
      // Every slot of the grid, in reading order, is a pile with the first sheet on top.
      const g = printed.layout;
      const piles = Array.from({ length: perSheet }, (_, i) =>
        pages.map((p) => p.at(g.marginXCm + ((i % g.columns) + 0.4) * g.slotWidthCm, g.marginYCm + (Math.floor(i / g.columns) + 0.4) * g.slotHeightCm)),
      );
      const stack = piles.flat().filter((c) => c.join() !== "255,255,255");
      expect(stack).toEqual(Array.from({ length: 24 }, (_, i) => frontRgb(0, i % 4)));
    }
  });

  it("«Точный размер» and «Головой вверх, как книга»: kept by an edit, told in the history, refused where they mean nothing; the price stays", async () => {
    as("admin");
    // A trim-size pair, 5.5 × 8 at 300 dpi: a black band at the head.
    const art2 = async (rgb: Rgb) =>
      sharp({ create: { width: 650, height: 945, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } })
        .composite([{ input: { create: { width: 650, height: 200, channels: 3, background: { r: 0, g: 0, b: 0 } } }, left: 0, top: 0 }])
        .png()
        .toBuffer();
    const [front, back] = [key("cover.png"), key("cover - inlay.png")];
    await saveLocalFile(front, await art2([200, 60, 60]));
    await saveLocalFile(back, await art2([60, 60, 200]));
    const card = { front, back: back as string | null, copies: 10, group: "" };
    const files = [front, back].map((fileUrl, i) => ({ fileName: i ? "cover - inlay.png" : "cover.png", fileUrl, copies: 10, color: "color", paperType: i ? "business_card_back" : "business_card_front" }));
    const line = (extra: Record<string, unknown>, over: Record<string, unknown> = {}) => packLine({ quantity: 10, files, postcard: { ...options, pack: { separateSets: true, cards: [card], ...extra } }, ...over });
    const make = async (l: Record<string, unknown>) => answer(await createAdminOrder(req({ phone: `+3736${stamp}1`, lines: [l] })));
    expect(JSON.stringify((await make(line({ exactSize: "yes" }))).body)).toContain("exactSize");
    expect(JSON.stringify((await make(line({ headUpBacks: true, cards: [{ ...card, back: null }] }, { cardSides: "one", files: files.slice(0, 1) }))).body)).toContain("postcard_pack_head_up");

    const off = await make(line({}));
    expect(off.status, JSON.stringify(off.body)).toBe(201);
    orderIds.push(off.body.id as string);
    const db = await prisma.orderLine.findFirstOrThrow({ where: { orderId: off.body.id as string } });
    const first = await stored(db.id);
    expect(first.data.postcard!.pack).toEqual({ separateSets: true, cards: [card] });
    const save = async (extra: Record<string, unknown>) => {
      as("admin");
      const l = line(extra, { orderLineId: db.id, files: first.files.map((f) => ({ fileId: f.id, copies: f.copies, paperType: f.paperType })) });
      const r = await answer(await editAdminOrder(req({ phone: `+3736${stamp}1`, lines: [l] }, "PATCH"), ctx(off.body.id as string)));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return stored(db.id);
    };
    const print = async () => {
      as("workshop");
      const r = await answer(await sheetLayout(req({ orderLineId: db.id })));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const doc = await pdfOf(r.body.downloadUrl as string);
      return { hash: (r.body.part as { planHash: string }).planHash, front: await pageRaster(doc, 0), back: await pageRaster(doc, 1) };
    };
    const both = { exactSize: true, headUpBacks: true };
    const plainPrint = await print();
    const on = await save(both);
    expect(on.data.postcard!.pack).toEqual({ separateSets: true, cards: [card], ...both });
    expect([on.data.totalSellPriceMdl, on.data.sheetsUsed]).toEqual([first.data.totalSellPriceMdl, first.data.sheetsUsed]);
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId: off.body.id as string, field: "order_structure" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(describeOrderChanges(parseOrderEditChanges(log.metadata), ru))).toMatch(/точно в размер.*головой вверх, как в книге/);
    // Saved again as it is: still there.
    expect((await save(both)).data.postcard!.pack).toMatchObject(both);
    const printed = await print();
    expect(printed.hash).not.toBe(plainPrint.hash);
    // 5.5 × 8 on A4+ stands turned (8.4 × 5.9): the head to the left on the front, behind it on the back.
    const [x0, y0] = [(22.5 - 16.8) / 2, (32 - 29.5) / 2 + 2.9];
    // Exactly at the trim: 2 cm of the head band, from the 2 mm bleed on.
    const band = (at: (x: number, y: number) => Rgb) => [0.1, 1.8, 2.05].map((d) => at(x0 + d, y0).join() === "0,0,0");
    expect(band(printed.front.at)).toEqual([true, true, false]);
    expect(band((x, y) => printed.back.at(22.5 - x, y))).toEqual([true, true, false]);

    const board = await fetchWorkshopBoardData({ id: users.workshop!.id, name: "w", role: "workshop" }, { search: String(off.body.orderNumber) });
    const shown = board.sections.flatMap((s) => s.groups.flatMap((g) => g.lines)).find((l) => l.orderLineId === db.id)!;
    expect(shown.facts.kind === "sheet_product" && shown.facts.data.postcard!.pack).toMatchObject(both);
    // Switched off: the very fingerprint of the pack before.
    expect((await save({})).data.postcard!.pack).toEqual(first.data.postcard!.pack);
    expect((await print()).hash).toBe(plainPrint.hash);
  });
});
