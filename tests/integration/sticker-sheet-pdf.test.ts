/**
 * «Наклейки на листе» workshop downloads end to end on a real (local)
 * database, route handler in-process: a sticker line «по контуру» with a
 * transparent ribbon PNG → PRINT (a page per sheet) / CUT (one page, red
 * only) / preview (thumbnail + traced line); roles; print-only lines.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { nanoid } from "nanoid";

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
import { saveLocalFile, readLocalFile } from "@/lib/local-storage";
import { POST as stickerPdf } from "@/app/api/workshop-board/sticker-sheet-pdf/route";
import { ribbonBannerPng } from "@/lib/cutContour/testShapes";
import { buildStickerSheetLineData } from "@/lib/stickerSheet/stickerSheet";

const stamp = `${Date.now()}`.slice(-7);
const req = (body: unknown) =>
  new NextRequest("http://localhost/api/workshop-board/sticker-sheet-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function lineData(cut: boolean) {
  const r = buildStickerSheetLineData({
    paperSnapshot: { id: "p", name: "Самоклейка IT", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
    avgPaperCostPerSheet: null,
    shape: "contour",
    widthMm: 90,
    heightMm: 20,
    cut,
    format: "A3+",
    quantityMode: "pieces",
    quantity: 102,
    customerType: "retail",
  });
  if (!r.ok) throw new Error(r.code);
  return r.data;
}

/** Stored layout file (local storage) behind a download URL. */
async function downloaded(url: string): Promise<Buffer> {
  const key = new URL(url, "http://x").searchParams.get("key")!;
  return (await readLocalFile(key))!;
}

describe.skipIf(!isLocalDb)("integration: sticker sheet PDFs", () => {
  const userIds: string[] = [];
  const sessions: Record<string, string> = {};
  let orderId = "";
  let orderNumber = 0;
  let cutLineId = "";
  let printOnlyLineId = "";
  let bannerKey = "";

  beforeAll(async () => {
    for (const role of ["workshop", "superadmin", "admin"]) {
      const u = await prisma.user.create({ data: { name: `it-sticker-${role}-${stamp}`, role, password: hashPassword("x-not-used") } });
      userIds.push(u.id);
      sessions[role] = await createSession(u.id);
    }
    const order = await prisma.order.create({
      data: { phone: `+3736${stamp}9`, publicToken: nanoid(21), expiresAt: new Date(Date.now() + 86_400_000), status: "SENT_TO_WORKSHOP" },
    });
    orderId = order.id;
    orderNumber = order.orderNumber;
    const key = `uploads/1700000000000-itSticker-${stamp}-banner.png`;
    await saveLocalFile(key, await ribbonBannerPng());
    bannerKey = key;
    for (const [i, cut] of [true, false].entries()) {
      const l = await prisma.orderLine.create({
        data: { orderId, productType: "sticker_sheet", sortOrder: i, businessCardLineData: lineData(cut) as never },
      });
      await prisma.file.create({ data: { orderId, orderLineId: l.id, fileUrl: key, fileName: "banner.png" } });
      if (cut) cutLineId = l.id;
      else printOnlyLineId = l.id;
    }
  });

  afterAll(async () => {
    if (orderId) await prisma.order.delete({ where: { id: orderId } }).catch(() => undefined);
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it("admin (studio) and anonymous are refused; workshop and super admin get the files", async () => {
    jar.admin = null;
    expect((await stickerPdf(req({ orderLineId: cutLineId, kind: "print" }))).status).toBe(401);
    jar.admin = sessions.admin!;
    expect((await stickerPdf(req({ orderLineId: cutLineId, kind: "print" }))).status).toBe(403);
    jar.admin = sessions.superadmin!;
    expect((await stickerPdf(req({ orderLineId: cutLineId, kind: "cut" }))).status).toBe(200);
  });

  it("PRINT: 2 sheets of 51, page = A3 (printed 100 % on SRA3+); CUT: one page, same page, red paths only", async () => {
    jar.admin = sessions.workshop!;
    const p = await stickerPdf(req({ orderLineId: cutLineId, kind: "print" }));
    expect(p.status, await p.clone().text()).toBe(200);
    const pj = (await p.json()) as { downloadUrl: string; fileName: string; sheets: number; perSheet: number; tracedFallback: boolean };
    expect(pj.fileName).toBe(`stickers-${orderNumber}-1-A3plus-2sheets-print.pdf`);
    expect(pj.sheets).toBe(2);
    expect(pj.perSheet).toBe(51);
    const pdf = (await downloaded(pj.downloadUrl)).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
    expect(pdf).toMatch(/\/MediaBox \[ 0 0 841\.88\d* 1190\.55\d* \]/);

    const c = await stickerPdf(req({ orderLineId: cutLineId, kind: "cut" }));
    const cj = (await c.json()) as { downloadUrl: string; fileName: string; tracedFallback: boolean };
    expect(cj.fileName).toBe(`stickers-${orderNumber}-1-A3plus-2sheets-cut.pdf`);
    expect(cj.tracedFallback).toBe(false);
    const cutPdf = (await downloaded(cj.downloadUrl)).toString("latin1");
    expect(cutPdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    expect(cutPdf).not.toMatch(/\/Subtype\s*\/Image/);
    expect(cutPdf).toMatch(/\/MediaBox \[ 0 0 841\.88\d* 1190\.55\d* \]/);
  });

  it("preview: thumbnail + traced line; print-only line has no CUT", async () => {
    jar.admin = sessions.workshop!;
    const r = await stickerPdf(req({ orderLineId: cutLineId, kind: "preview" }));
    const j = (await r.json()) as { thumb: string | null; cutD: string | null; fallbackReason: string | null };
    expect(j.thumb).toMatch(/^data:image\/webp;base64,/);
    expect(j.cutD).toMatch(/^M[\d.]+ [\d.]+L/);
    expect(j.fallbackReason).toBeNull();
    const noCut = await stickerPdf(req({ orderLineId: printOnlyLineId, kind: "cut" }));
    expect(noCut.status).toBe(422);
    expect(((await noCut.json()) as { message: string }).message).toMatch(/без резки/);
    const p = await stickerPdf(req({ orderLineId: printOnlyLineId, kind: "print" }));
    expect(p.status).toBe(200);
    const pdf = (await downloaded(((await p.json()) as { downloadUrl: string }).downloadUrl)).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
  });

  it("a line with 2 files is refused with a Russian message (only one artwork per sticker line)", async () => {
    jar.admin = sessions.workshop!;
    const extra = await prisma.file.create({
      data: { orderId, orderLineId: printOnlyLineId, fileUrl: "uploads/none.png", fileName: "second.png" },
    });
    const r = await stickerPdf(req({ orderLineId: printOnlyLineId, kind: "print" }));
    expect(r.status).toBe(422);
    expect(((await r.json()) as { message: string }).message).toMatch(/^На позиции 2 файла: .*разделите на отдельные строки/);
    await prisma.file.delete({ where: { id: extra.id } });
  });

  it("a stored line that no longer fits the A3 page: Russian message, not a raw code", async () => {
    jar.admin = sessions.workshop!;
    const data = lineData(true);
    const big = { ...data, stickerSheet: { ...data.stickerSheet!, widthMm: 295, heightMm: 415 } };
    const l = await prisma.orderLine.create({ data: { orderId, productType: "sticker_sheet", sortOrder: 5, businessCardLineData: big as never } });
    await prisma.file.create({ data: { orderId, orderLineId: l.id, fileUrl: bannerKey, fileName: "big.png" } });
    const r = await stickerPdf(req({ orderLineId: l.id, kind: "print" }));
    const j = (await r.json()) as { error: string; message: string };
    expect(r.status).toBe(422);
    expect(j.error).toBe("sticker_does_not_fit_sheet");
    expect(j.message).toMatch(/^Наклейка 295×415 мм не помещается на страницу A3 \(297×420 мм\)/);
  });

  it("«Пакет файлов»: a pooled line prints every design with its copies; preview lists the files", async () => {
    jar.admin = sessions.workshop!;
    const data = lineData(true);
    const pooled = { ...data, quantity: 60, sheetsUsed: 2, stickerSheet: { ...data.stickerSheet!, pooled: true } };
    const l = await prisma.orderLine.create({ data: { orderId, productType: "sticker_sheet", sortOrder: 6, businessCardLineData: pooled as never } });
    await prisma.file.create({ data: { orderId, orderLineId: l.id, fileUrl: bannerKey, fileName: "b-design.png", copies: 40 } });
    await prisma.file.create({ data: { orderId, orderLineId: l.id, fileUrl: bannerKey, fileName: "a-design.png", copies: 20 } });
    const p = await stickerPdf(req({ orderLineId: l.id, kind: "print" }));
    expect(p.status, await p.clone().text()).toBe(200);
    const pj = (await p.json()) as { pages: number; perSheet: number };
    expect(pj.perSheet).toBe(51);
    expect(pj.pages).toBe(2);
    const c = await stickerPdf(req({ orderLineId: l.id, kind: "cut" }));
    const cutPdf = (await downloaded(((await c.json()) as { downloadUrl: string }).downloadUrl)).toString("latin1");
    expect(cutPdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
    const pv = (await (await stickerPdf(req({ orderLineId: l.id, kind: "preview" }))).json()) as { files: Array<{ fileName: string; copies: number }> };
    expect(pv.files.map((f) => [f.fileName, f.copies])).toEqual([
      ["a-design.png", 20],
      ["b-design.png", 40],
    ]);
  });

  it("«Нужен макет» lines are not printed", async () => {
    jar.admin = sessions.workshop!;
    await prisma.orderLine.update({ where: { id: cutLineId }, data: { productionStatus: "NEEDS_LAYOUT" } });
    expect((await stickerPdf(req({ orderLineId: cutLineId, kind: "print" }))).status).toBe(409);
    await prisma.orderLine.update({ where: { id: cutLineId }, data: { productionStatus: "WAITING" } });
  });
});
