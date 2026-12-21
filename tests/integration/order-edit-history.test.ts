/**
 * The history of an order edit, through the wizard's own routes: the case of
 * order #11956 (an archive line replaced by four card sheets, another paper for
 * the flyers, a price and a note) must read as whole words, file by file.
 *
 * Route handlers in-process against a LOCAL database (refuses any other).
 * `KEEP_HISTORY_ORDER=1` leaves the order in the database, to look at the drawer.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { getDictionary } from "@/lib/i18n";
import { describeHistoryEntry, type HistoryEntry } from "@/lib/orderHistoryFormat";
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { GET as getHistory } from "@/app/api/orders/[id]/history/route";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3736${STAMP}`;
const KEEP = process.env.KEEP_HISTORY_ORDER === "1";
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe.skipIf(!isLocalDb)("integration: order edit in the history", () => {
  const papers: Record<string, string> = {};
  let staffId = "";
  let orderId = "";

  beforeAll(async () => {
    for (const gsm of [105, 150, 300]) {
      const p = await prisma.sheetPaper.create({
        data: {
          name: `A4+ ${gsm}gr`, gsm, sheetWidthCm: 22.5, sheetHeightCm: 32, stockSheets: 1000,
          costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 7, sortOrder: 1_000_000,
        },
      });
      papers[gsm] = p.id;
    }
    const staff = await prisma.user.create({
      data: { name: `it-history-${STAMP}@anvi.test`, displayName: "Anatolie", role: "superadmin", password: hashPassword("x-not-used") },
    });
    staffId = staff.id;
    jar.admin = await createSession(staff.id);
  });

  afterAll(async () => {
    if (!KEEP) {
      await prisma.order.deleteMany({ where: { phone: PHONE } });
      await prisma.sheetPaper.deleteMany({ where: { id: { in: Object.values(papers) } } });
      await prisma.user.deleteMany({ where: { id: staffId } });
    }
    await prisma.$disconnect();
  });

  const face = (name: string, copies: number, back = false) => ({
    fileName: name,
    fileUrl: `uploads/it-${STAMP}-${name.replace(/\s+/g, "_")}`,
    copies,
    color: "color",
    paperType: back ? BUSINESS_CARD_BACK_PAPER_TYPE : BUSINESS_CARD_FRONT_PAPER_TYPE,
  });
  const PACK = "5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti.7z";

  /** What the drawer prints for the newest edit entry. */
  async function lastEdit(locale: "ru" | "ro"): Promise<string[]> {
    const res = await getHistory(req("GET"), ctx(orderId));
    expect(res.status).toBe(200);
    const entries = (await res.json()) as HistoryEntry[];
    const d = describeHistoryEntry(entries.find((e) => e.field === "order_structure")!, getDictionary(locale));
    return (d.changes ?? []).flatMap((b) => [
      `[${b.label}]`,
      ...b.rows.flatMap((r) => [[r.title, r.note && `(${r.note})`, r.value].filter(Boolean).join(" "), ...r.subs.map((s) => `- ${s.text}`)]),
    ]).map((l) => l.replace(/\u00a0/g, " "));
  }

  it("#11956: the archive goes, four card sheets come, the flyers get another paper", async () => {
    const created = await createAdminOrder(
      req("POST", {
        phone: PHONE,
        clientName: "Asociație obștească",
        notes: "Срочно",
        lines: [
          { productType: "paper_print", files: [{ fileName: PACK, fileUrl: `uploads/it-${STAMP}-pack.7z`, copies: 1, color: "color", paperType: "A4" }] },
          {
            productType: "flyer", sheetPaperId: papers[105], cardSides: "two", cardPresetId: "flyer_a5", quantity: 100,
            files: [face("Flyer A front.pdf", 100), face("Flyer A back.pdf", 100, true)],
          },
        ],
      }),
    );
    const order = (await created.json()) as { id: string };
    expect(created.status, JSON.stringify(order)).toBe(201);
    orderId = order.id;

    const flyer = await prisma.orderLine.findFirstOrThrow({ where: { orderId, productType: "flyer" }, include: { files: true } });
    const res = await patchAdminOrder(
      req("PATCH", {
        phone: PHONE,
        clientName: "Asociație obștească",
        notes: "Срочно\nРезать карточки по меткам, наборы не смешивать",
        price: 3544,
        lines: [
          ...["003", "004", "001", "002"].map((set) => ({
            productType: "postcard", sheetPaperId: papers[300], cardSides: "two", cardPresetId: "pc_a6", quantity: 4,
            postcard: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
            files: [face(`Set ${set} - 8 cartonase - FRONT.jpg`, 4), face(`Set ${set} - 8 cartonase - BACK.jpg`, 4, true)],
          })),
          {
            orderLineId: flyer.id, productType: "flyer", sheetPaperId: papers[150], cardSides: "two", cardPresetId: "flyer_a5",
            quantity: 100, flyerLamination: "matte",
            files: flyer.files.map((f) => ({ fileId: f.id, copies: 100, color: "color", paperType: f.paperType })),
          },
        ],
      }),
      ctx(orderId),
    );
    expect(res.status, await res.clone().text()).toBe(200);

    const set = (n: string) => `Set ${n} - 8 cartonase - FRONT.jpg, Set ${n} - 8 cartonase - BACK.jpg`;
    const ru = await lastEdit("ru");
    expect(ru.filter((l) => !l.startsWith("Цена"))).toEqual([
      "[Добавлено]",
      "Открытки и карточки 4 позиции по 4 шт",
      "- A4+ 300gr · 2 стороны",
      `- Позиция 1: ${set("003")}`,
      `- Позиция 2: ${set("004")}`,
      `- Позиция 3: ${set("001")}`,
      `- Позиция 4: ${set("002")}`,
      "[Удалено]",
      "Печать на бумаге 1 шт",
      "- A4",
      `- Файлы: ${PACK}`,
      "[Изменено]",
      "Флаеры (позиция 5)",
      "- было A4+ 105gr → стало A4+ 150gr",
      "- отделка: добавлено «ламинация мат»",
      "Заметки",
      "- добавлено: «Резать карточки по меткам, наборы не смешивать»",
    ]);
    expect(ru.find((l) => l.startsWith("Цена"))).toMatch(/→ (стала )?3544 лей$/);
    // Never costs or raw keys in what is stored.
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId, field: "order_structure" }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log.metadata)).not.toMatch(/cost|purchase|avg/i);
  });

  it("saving the same again writes no entry", async () => {
    const count = () => prisma.orderLog.count({ where: { orderId, field: "order_structure" } });
    const before = await count();
    const o = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
    });
    const res = await patchAdminOrder(
      req("PATCH", {
        phone: PHONE, clientName: o.clientName, notes: o.notes, price: Number(o.price),
        lines: o.orderLines.map((l) => ({
          orderLineId: l.id, productType: l.productType, sheetPaperId: l.sheetPaperId, cardSides: "two",
          cardPresetId: l.productType === "flyer" ? "flyer_a5" : "pc_a6",
          quantity: l.productType === "flyer" ? 100 : 4,
          ...(l.productType === "postcard"
            ? { postcard: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } }
            : {}),
          files: l.files.map((f) => ({ fileId: f.id, copies: f.copies, color: "color", paperType: f.paperType })),
        })),
      }),
      ctx(orderId),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await count()).toBe(before);
  });
});
