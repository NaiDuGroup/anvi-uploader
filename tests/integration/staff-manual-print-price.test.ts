/**
 * Staff «ручная цена» on a UV / sublimation line of a client's item while the
 * studio has no rate (rate per m² and minimum both 0, as on prod): the order
 * is created and edited at the manual figure; without one it is still refused.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "admin_session" && cookieJar.admin ? { name, value: cookieJar.admin } : undefined),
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

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PrintMethodCode } from "@/lib/printMethods/methods";
import { ZERO_SUBLIMATION_CLIENT_ITEM_SETTINGS } from "@/lib/printMethods/sublimationSettings";
import { SUBLIMATION_FILE_PAPER_TYPE } from "@/lib/sublimation/sublimationConstants";
import { uvZoneFilePaperType } from "@/lib/uv/uvConstants";
import type { SublimationLineData } from "@/lib/sublimation/types";
import type { UvLineData } from "@/lib/uv/types";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const phone = `+3738${stamp}5`;

const file = (paperType: string) => ({
  fileName: "brelok.jpg",
  fileUrl: `uploads/1700000000000-itTestK0-brelok-${paperType.replace(":", "-")}.jpg`,
  copies: 1,
  color: "color" as const,
  paperType,
});

const sublLine = (manual?: number | null) => ({
  productType: "sublimation_print",
  customerType: "retail",
  sublimation: { source: "client", clientItem: { description: "Брелок", widthCm: 3.2, heightCm: 3.2 }, quantity: 1 },
  files: [file(SUBLIMATION_FILE_PAPER_TYPE)],
  ...(manual !== undefined ? { manualLineTotalMdl: manual } : {}),
});

const UV_ZONE = "z1";
const uvLine = (manual?: number | null) => ({
  productType: "uv_print",
  customerType: "retail",
  uv: {
    source: "client",
    technique: "direct",
    clientItem: { description: "Доска" },
    quantity: 1,
    zones: [{ id: UV_ZONE, placement: "front", widthCm: 10, heightCm: 10, whiteLayers: 1, varnish: false, primer: false }],
  },
  files: [file(uvZoneFilePaperType(UV_ZONE))],
  ...(manual !== undefined ? { manualLineTotalMdl: manual } : {}),
});

describe.skipIf(!isLocalDb)("integration: staff manual price on UV / sublimation without a rate", () => {
  let staffId: string;
  let staffToken: string;
  const orderIds: string[] = [];
  const savedSettings = new Map<string, Prisma.JsonValue>();

  async function setSettings(code: string, patch: (s: Record<string, unknown>) => Record<string, unknown>) {
    const row = await prisma.printMethod.findUniqueOrThrow({ where: { code }, select: { settings: true } });
    if (!savedSettings.has(code)) savedSettings.set(code, row.settings);
    const current = (row.settings ?? {}) as Record<string, unknown>;
    await prisma.printMethod.update({ where: { code }, data: { settings: patch(current) as Prisma.InputJsonValue } });
  }

  async function create(lines: unknown[]): Promise<{ status: number; body: { id?: string; code?: string; error?: string } }> {
    const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone, price: 70, lines }));
    const body = await res.json();
    if (body.id) orderIds.push(body.id);
    return { status: res.status, body };
  }
  const firstLine = (orderId: string) =>
    prisma.orderLine.findFirstOrThrow({ where: { orderId }, orderBy: { sortOrder: "asc" } });

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-manual-print-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
    await setSettings(PrintMethodCode.Sublimation, (s) => ({ ...s, clientItem: ZERO_SUBLIMATION_CLIENT_ITEM_SETTINGS }));
    await setSettings(PrintMethodCode.Uv, (s) => ({
      ...s,
      retailPricePerSqmMdl: 0,
      dealerPricePerSqmMdl: 0,
      minimumZonePriceRetailMdl: 0,
      minimumZonePriceDealerMdl: 0,
    }));
  });

  beforeEach(() => {
    cookieJar.admin = staffToken;
  });

  afterAll(async () => {
    for (const [code, settings] of savedSettings) {
      await prisma.printMethod.update({ where: { code }, data: { settings: (settings ?? {}) as Prisma.InputJsonValue } });
    }
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: staffId } });
    await prisma.$disconnect();
  });

  it("sublimation: refused without a manual price, saved and edited at the manual one", async () => {
    const refused = await create([sublLine()]);
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("subl_price_not_set");

    const ok = await create([sublLine(70)]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const line = await firstLine(ok.body.id!);
    const data = line.sublimationLineData as unknown as SublimationLineData & { manualTotalSellPriceMdl?: number };
    expect(data.pricing.totalSellPriceMdl).toBe(70);
    expect(data.manualTotalSellPriceMdl).toBe(70);
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: ok.body.id! } })).price)).toBe(70);

    // Edit: a new manual price, then an edit that does not send it keeps the stored one.
    const patch = async (manual?: number | null) =>
      patchAdminOrder(
        req(`/api/admin/orders/${ok.body.id}`, "PATCH", {
          phone,
          lines: [{ ...sublLine(manual), orderLineId: line.id }],
        }),
        ctx(ok.body.id!),
      );
    const edited = await patch(80);
    expect(edited.status, await edited.clone().text()).toBe(200);
    const kept = await patch(undefined);
    expect(kept.status, await kept.clone().text()).toBe(200);
    const after = (await firstLine(ok.body.id!)).sublimationLineData as unknown as SublimationLineData;
    expect(after.pricing.totalSellPriceMdl).toBe(80);
    // Clearing the manual price brings the rate check back.
    const cleared = await patch(null);
    expect(cleared.status).toBe(400);
    expect(await cleared.text()).toContain("subl_price_not_set");
  });

  it("UV: refused without a manual price, saved at the manual one", async () => {
    const refused = await create([uvLine()]);
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("uv_price_not_set");

    const ok = await create([uvLine(120)]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const data = (await firstLine(ok.body.id!)).uvLineData as unknown as UvLineData;
    expect(data.pricing.totalSellPriceMdl).toBe(120);
  });
});
