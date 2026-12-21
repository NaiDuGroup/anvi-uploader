/**
 * Postcard «Общий макет» + Purcell PRINT / CUT end to end on a real (local)
 * database, route handlers in-process: two orders on one paper (one- and
 * two-sided, A4+ and A3+, guillotine and Purcell) → plan (files split by
 * format + sides), the PDFs (page sizes, page count, rasters embedded once),
 * the per-line Purcell PRINT (cut plane pages) and CUT (red paths only).
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 * PAPER_GANG_SAMPLES_DIR=… keeps the generated PDFs there.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { nanoid } from "nanoid";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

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
import { POST as gang } from "@/app/api/workshop-board/paper-gang-layout/route";
import { POST as sheetLayout } from "@/app/api/workshop-board/sheet-product-layout/route";
import { PATCH as postcardCut } from "@/app/api/workshop-board/postcard-cut/route";
import { buildPostcardLineData, computePostcardLayout, POSTCARD_PRESETS, type PostcardOptions } from "@/lib/postcard/postcard";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";

const MM = 72 / 25.4;
const stamp = `${Date.now()}`.slice(-7);
const samplesDir = process.env.PAPER_GANG_SAMPLES_DIR;
const req = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const paper = {
  id: "it-gang-paper",
  name: `IT Gang 300gr ${stamp}`,
  gsm: 300,
  sheetWidthCm: 22.5,
  sheetHeightCm: 32,
  costPerSheet: 2,
  retailPricePerSheet: 12,
  dealerPricePerSheet: 8,
};

function lineData(preset: string, qty: number, sides: "one" | "two", o: Partial<PostcardOptions> = {}) {
  const p = POSTCARD_PRESETS.find((x) => x.id === preset)!;
  const r = buildPostcardLineData({
    paperSnapshot: paper as never,
    avgPaperCostPerSheet: null,
    presetId: p.id,
    trimWidthCm: p.trimWidthCm,
    trimHeightCm: p.trimHeightCm,
    sides,
    quantity: qty,
    options: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false, ...o },
    customerType: "retail",
  });
  if (!r.ok) throw new Error(r.code);
  if (o.format !== "A3+" || o.wholeSheet) return r.data;
  // The price would keep this run on A4+: a line laid out on A3+ all the same (as staff could choose before 2026-12-21).
  const layout = computePostcardLayout({ format: "A3+", trimWidthCm: p.trimWidthCm, trimHeightCm: p.trimHeightCm, wholeSheet: false, figuredCut: false });
  const sheetsUsed = Math.ceil(qty / layout.cardsPerSheet);
  return {
    ...r.data,
    cardsPerSheet: layout.cardsPerSheet,
    sheetsUsed,
    layout: { ...r.data.layout, ...layout, algorithmVersion: r.data.layout.algorithmVersion },
    postcard: { ...r.data.postcard!, format: "A3+" as const, sheetWidthCm: 32, sheetHeightCm: 45, paperSheetsUsed: 2 * sheetsUsed },
  };
}

async function downloaded(url: string): Promise<Buffer> {
  const key = new URL(url, "http://x").searchParams.get("key")!;
  return (await readLocalFile(key))!;
}

function keep(name: string, bytes: Buffer): void {
  if (!samplesDir) return;
  mkdirSync(samplesDir, { recursive: true });
  writeFileSync(path.join(samplesDir, name), bytes);
}

function imageCount(doc: PDFDocument): number {
  return doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image").length;
}

describe.skipIf(!isLocalDb)("integration: postcard paper layout + Purcell", () => {
  const userIds: string[] = [];
  const sessions: Record<string, string> = {};
  const orderIds: string[] = [];
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    for (const role of ["workshop", "admin"]) {
      const u = await prisma.user.create({ data: { name: `it-gang-${role}-${stamp}`, role, password: hashPassword("x-not-used") } });
      userIds.push(u.id);
      sessions[role] = await createSession(u.id);
    }
    const front = await sharp({ create: { width: 1287, height: 1795, channels: 3, background: { r: 15, g: 118, b: 110 } } }).png().toBuffer();
    const back = await sharp({ create: { width: 1287, height: 1795, channels: 3, background: { r: 71, g: 85, b: 105 } } }).png().toBuffer();
    const frontKey = `uploads/1700000000000-itGang-${stamp}-front.png`;
    const backKey = `uploads/1700000000000-itGang-${stamp}-back.png`;
    await saveLocalFile(frontKey, front);
    await saveLocalFile(backKey, back);
    const specs: Array<Array<[string, string, number, "one" | "two", Partial<PostcardOptions>]>> = [
      [
        ["a6", "pc_a6", 40, "one", {}],
        ["a5duplex", "pc_a5", 10, "two", {}],
      ],
      [
        ["a3plus", "pc_a5", 24, "two", { format: "A3+" }],
        // Purcell by the workshop's board choice (`workshopCut`).
        ["dlPurcell", "pc_dl", 3, "one", {}],
        // Purcell as an old line ordered with «Резка на Purcell» (figuredCut in the JSON, no choice stored).
        ["a6PurcellDuplex", "pc_a6", 6, "two", {}],
      ],
    ];
    for (const lines of specs) {
      const order = await prisma.order.create({
        data: { phone: `+3736${stamp}8`, clientName: "IT Gang", publicToken: nanoid(21), expiresAt: new Date(Date.now() + 86_400_000), status: "SENT_TO_WORKSHOP" },
      });
      orderIds.push(order.id);
      for (const [i, [name, preset, qty, sides, o]] of lines.entries()) {
        const data = lineData(preset, qty, sides, o);
        if (name === "a6PurcellDuplex") data.postcard = { ...data.postcard!, figuredCut: true };
        const l = await prisma.orderLine.create({
          data: {
            orderId: order.id,
            productType: "postcard",
            sortOrder: i,
            businessCardLineData: data as never,
            ...(name === "dlPurcell" ? { workshopCut: "purcell" } : {}),
          },
        });
        ids[name] = l.id;
        await prisma.file.create({ data: { orderId: order.id, orderLineId: l.id, fileUrl: frontKey, fileName: "front.png", paperType: BUSINESS_CARD_FRONT_PAPER_TYPE } });
        if (sides === "two") {
          await prisma.file.create({ data: { orderId: order.id, orderLineId: l.id, fileUrl: backKey, fileName: "back.png", paperType: BUSINESS_CARD_BACK_PAPER_TYPE } });
        }
      }
    }
  });

  afterAll(async () => {
    for (const id of orderIds) await prisma.order.delete({ where: { id } }).catch(() => undefined);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("refuses studio admins and anonymous users", async () => {
    jar.admin = null;
    expect((await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6] }))).status).toBe(401);
    jar.admin = sessions.admin!;
    expect((await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6] }))).status).toBe(403);
  });

  it("plans one file per sheet format + sides, Purcell lines inside with their sheets", async () => {
    jar.admin = sessions.workshop!;
    const res = await gang(req("/gang", { mode: "plan", orderLineIds: Object.values(ids) }));
    expect(res.status).toBe(200);
    const plan = (await res.json()) as { files: Array<{ key: string; orderLineIds: string[]; sheets: number; pages: number; purcellLineIds: string[]; fileName: string }>; problems: unknown[] };
    expect(plan.problems).toEqual([]);
    const byKey = Object.fromEntries(plan.files.map((f) => [f.key, f]));
    expect(Object.keys(byKey)).toEqual(["A4+|one", "A4+|two", "A3+|two"]);
    // A6 ×40 at 4 per sheet = 10; DL Purcell ×3 at 1 per sheet = 3.
    expect(byKey["A4+|one"]!.orderLineIds).toEqual([ids.a6, ids.dlPurcell]);
    expect(byKey["A4+|one"]!.sheets).toBe(13);
    expect(byKey["A4+|one"]!.purcellLineIds).toEqual([ids.dlPurcell]);
    // A5 duplex ×10 at 2 = 5 sheets, A6 Purcell duplex ×6 at 2 = 3 sheets → 16 pages.
    expect(byKey["A4+|two"]!.sheets).toBe(8);
    expect(byKey["A4+|two"]!.pages).toBe(16);
    expect(byKey["A4+|two"]!.fileName).toBe("postcards-300gsm-A4plus-2sides-2lines-8sheets.pdf");
  });

  it("builds the duplex A4+ file: 16 landscape A4+ pages, 4 rasters for 2 lines", async () => {
    jar.admin = sessions.workshop!;
    const res = await gang(req("/gang", { mode: "pdf", orderLineIds: Object.values(ids), fileKey: "A4+|two" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { downloadUrl: string; fileName: string; pages: number; slugsSkipped: number };
    expect(body.pages).toBe(16);
    expect(body.slugsSkipped).toBe(0);
    const bytes = await downloaded(body.downloadUrl);
    keep(body.fileName, bytes);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(16);
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(320 * MM, 1);
      expect(p.getHeight()).toBeCloseTo(225 * MM, 1);
    }
    expect(imageCount(doc)).toBe(4);
  });

  it("builds the one-sided A4+ and the A3+ files", async () => {
    jar.admin = sessions.workshop!;
    for (const [key, pages, w, h, images] of [
      ["A4+|one", 13, 320, 225, 2],
      ["A3+|two", 12, 450, 320, 2],
    ] as const) {
      const res = await gang(req("/gang", { mode: "pdf", orderLineIds: Object.values(ids), fileKey: key }));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { downloadUrl: string; fileName: string };
      const bytes = await downloaded(body.downloadUrl);
      keep(body.fileName, bytes);
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBe(pages);
      expect(doc.getPage(0).getWidth()).toBeCloseTo(w * MM, 1);
      expect(doc.getPage(0).getHeight()).toBeCloseTo(h * MM, 1);
      expect(imageCount(doc)).toBe(images);
    }
  });

  it("per-line Purcell PRINT = A4 cut-plane pages, CUT = one A4 page of red paths; guillotine «layout» unchanged", async () => {
    jar.admin = sessions.workshop!;
    const print = await sheetLayout(req("/l", { orderLineId: ids.a6PurcellDuplex, kind: "print" }));
    expect(print.status).toBe(200);
    const pb = (await print.json()) as { downloadUrl: string; fileName: string; sheets: number; perSheet: number };
    expect(pb.sheets).toBe(3);
    const pBytes = await downloaded(pb.downloadUrl);
    keep(pb.fileName, pBytes);
    const pdoc = await PDFDocument.load(pBytes);
    expect(pdoc.getPageCount()).toBe(6);
    expect(pdoc.getPage(0).getWidth()).toBeCloseTo(210 * MM, 1);
    expect(pdoc.getPage(0).getHeight()).toBeCloseTo(297 * MM, 1);

    // «Скачать макет» of a Purcell line is its PRINT.
    const layout = await sheetLayout(req("/l", { orderLineId: ids.dlPurcell }));
    expect(layout.status).toBe(200);
    expect(((await layout.json()) as { fileName: string }).fileName).toMatch(/-print\.pdf$/);

    const cut = await sheetLayout(req("/l", { orderLineId: ids.a6PurcellDuplex, kind: "cut" }));
    expect(cut.status).toBe(200);
    const cb = (await cut.json()) as { downloadUrl: string; fileName: string };
    const cBytes = await downloaded(cb.downloadUrl);
    keep(cb.fileName, cBytes);
    const cdoc = await PDFDocument.load(cBytes);
    expect(cdoc.getPageCount()).toBe(1);
    expect(cdoc.getPage(0).getWidth()).toBeCloseTo(210 * MM, 1);
    expect(imageCount(cdoc)).toBe(0);

    expect((await sheetLayout(req("/l", { orderLineId: ids.a6, kind: "cut" }))).status).toBe(409);
    const g = await sheetLayout(req("/l", { orderLineId: ids.a5duplex }));
    expect(g.status).toBe(200);
    const gb = (await g.json()) as { downloadUrl: string; fileName: string };
    const gdoc = await PDFDocument.load(await downloaded(gb.downloadUrl));
    expect(gdoc.getPageCount()).toBe(2);
  });

  it("«Рез» switch: workshop / super admin only, saved on the line, logged once, price untouched", async () => {
    const orderId = (await prisma.orderLine.findUniqueOrThrow({ where: { id: ids.a6 } })).orderId;
    const patch = (body: unknown) =>
      postcardCut(
        new NextRequest("http://localhost/api/workshop-board/postcard-cut", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    jar.admin = null;
    expect((await patch({ orderId, lineId: ids.a6, cut: "purcell" })).status).toBe(401);
    jar.admin = sessions.admin!;
    expect((await patch({ orderId, lineId: ids.a6, cut: "purcell" })).status).toBe(403);
    jar.admin = sessions.workshop!;
    expect((await patch({ orderId, lineId: ids.a6, cut: "laser" })).status).toBe(400);
    expect((await patch({ orderId, lineId: ids.a3plus, cut: "purcell" })).status).toBe(404);

    const before = await prisma.orderLine.findUniqueOrThrow({ where: { id: ids.a6 } });
    const res = await patch({ orderId, lineId: ids.a6, cut: "purcell" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ cut: "purcell", changed: true });
    const again = await patch({ orderId, lineId: ids.a6, cut: "purcell" });
    expect(await again.json()).toMatchObject({ changed: false });
    const after = await prisma.orderLine.findUniqueOrThrow({ where: { id: ids.a6 } });
    expect(after.workshopCut).toBe("purcell");
    expect(after.businessCardLineData).toEqual(before.businessCardLineData);
    const logs = await prisma.orderLog.findMany({ where: { orderId, action: "line_workshop_cut" } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ oldValue: "guillotine", newValue: "purcell" });

    // A whole sheet is not cut.
    const whole = await prisma.orderLine.create({
      data: { orderId, productType: "postcard", sortOrder: 9, businessCardLineData: lineData("pc_a6", 2, "one", { wholeSheet: true }) as never },
    });
    expect((await patch({ orderId, lineId: whole.id, cut: "purcell" })).status).toBe(409);
    await prisma.orderLine.delete({ where: { id: whole.id } });
  });

  it("the layout routes follow the switch (and an old Purcell line can go back to the guillotine)", async () => {
    jar.admin = sessions.workshop!;
    const orderOf = async (id: string) => (await prisma.orderLine.findUniqueOrThrow({ where: { id } })).orderId;
    const patch = async (id: string, cut: string) =>
      postcardCut(
        new NextRequest("http://localhost/api/workshop-board/postcard-cut", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: await orderOf(id), lineId: id, cut }),
        }),
      );
    // a6 was switched to Purcell above: 40 at 2 per sheet on the A4 plane = 20 sheets (ordered 10).
    const plan1 = (await (await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6, ids.a6PurcellDuplex] }))).json()) as {
      lines: Array<{ orderLineId: string; purcell: boolean; sheets: number; orderSheets: number }>;
    };
    const a6 = plan1.lines.find((l) => l.orderLineId === ids.a6)!;
    expect(a6).toMatchObject({ purcell: true, orderSheets: 10 });
    expect(a6.sheets).toBeGreaterThan(10);
    const print = await sheetLayout(req("/l", { orderLineId: ids.a6, kind: "print" }));
    expect(((await print.json()) as { fileName: string }).fileName).toMatch(/-print\.pdf$/);
    expect((await sheetLayout(req("/l", { orderLineId: ids.a6, kind: "cut" }))).status).toBe(200);

    expect((await patch(ids.a6, "guillotine")).status).toBe(200);
    expect((await patch(ids.a6PurcellDuplex, "guillotine")).status).toBe(200);
    const plan2 = (await (await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6, ids.a6PurcellDuplex] }))).json()) as {
      lines: Array<{ orderLineId: string; purcell: boolean; sheets: number }>;
      files: Array<{ purcellLineIds: string[] }>;
    };
    expect(plan2.lines.every((l) => !l.purcell)).toBe(true);
    expect(plan2.lines.find((l) => l.orderLineId === ids.a6)!.sheets).toBe(10);
    expect(plan2.files.flatMap((f) => f.purcellLineIds)).toEqual([]);
    expect((await sheetLayout(req("/l", { orderLineId: ids.a6PurcellDuplex, kind: "cut" }))).status).toBe(409);
    const layout = await sheetLayout(req("/l", { orderLineId: ids.a6 }));
    expect(((await layout.json()) as { fileName: string }).fileName).not.toMatch(/-print\.pdf$/);
  });

  it("leaves out lines waiting for a new layout and refuses mixed papers", async () => {
    jar.admin = sessions.workshop!;
    await prisma.orderLine.update({ where: { id: ids.a6 }, data: { productionStatus: "NEEDS_LAYOUT" } });
    const res = await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6, ids.a5duplex] }));
    const plan = (await res.json()) as { files: Array<{ orderLineIds: string[] }>; problems: Array<{ orderLineId: string; code: string }> };
    expect(plan.problems).toEqual([expect.objectContaining({ orderLineId: ids.a6, code: "line_needs_layout" })]);
    expect(plan.files.flatMap((f) => f.orderLineIds)).toEqual([ids.a5duplex]);
    await prisma.orderLine.update({ where: { id: ids.a6 }, data: { productionStatus: "WAITING" } });

    const other = lineData("pc_a6", 4, "one");
    other.paperSnapshot = { ...other.paperSnapshot, name: "Another paper 250gr" };
    await prisma.orderLine.update({ where: { id: ids.a6 }, data: { businessCardLineData: other as never } });
    const mixed = await gang(req("/gang", { mode: "plan", orderLineIds: [ids.a6, ids.a5duplex] }));
    expect(mixed.status).toBe(422);
  });
});
