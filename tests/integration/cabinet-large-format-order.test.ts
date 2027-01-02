/**
 * Cabinet (customer portal) large-format order creation via POST /api/orders.
 *
 * Covers: tier (retail/dealer) derived from the logged-in customer's session
 * (never the client body), preset price parity, roll-stock deduction, the
 * logged-in-only guard, and a direct parity check of `resolveLargeFormatLine`.
 *
 * Needs a running app + DB (TEST_BASE_URL / PLAYWRIGHT_BASE_URL).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  baseUrl,
  testUploadKey,
} from "./helpers";
import {
  cleanupTestLfMaterial,
  createTestLfMaterial,
  rollStock,
  type TestLfMaterial,
} from "./lfMaterialSeed";
import { hashPassword } from "@/lib/auth";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { resolveLargeFormatLine } from "@/lib/adminOrderCreateHelpers";

const shouldRun = Boolean(
  process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL,
);

const CUSTOMER_SESSION_NAME = "customer_session";
const ACCOUNTING_ID = "default";
const CUSTOMER_PASSWORD = "cabinet-lf-pass-123";

function customerCookieFromResponse(res: Response): string | null {
  const list =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : [];
  for (const c of list) {
    if (c.startsWith(`${CUSTOMER_SESSION_NAME}=`)) {
      return c.split(";")[0] ?? null;
    }
  }
  const raw = res.headers.get("set-cookie");
  if (raw) {
    for (const p of raw.split(/,(?=[^;]+?=)/)) {
      const trimmed = p.trim();
      if (trimmed.startsWith(`${CUSTOMER_SESSION_NAME}=`)) {
        return trimmed.split(";")[0] ?? null;
      }
    }
  }
  return null;
}

/** Creates a studio customer + linked portal account, returns ids + phone. */
async function createPortalCustomer(opts: { isDealer: boolean; tag: string }) {
  const phone = `+3730${Date.now().toString().slice(-7)}${
    opts.isDealer ? "1" : "0"
  }`;
  const phoneNormalized = normalizedPhoneForDb(phone)!;
  const customer = await prisma.studioCustomer.create({
    data: {
      kind: "individual",
      phone,
      phoneNormalized,
      personName: `Cabinet LF ${opts.tag}`,
      isDealer: opts.isDealer,
    },
  });
  const user = await prisma.user.create({
    data: {
      name: `cabinet-lf-${opts.tag}`,
      role: "customer",
      password: hashPassword(CUSTOMER_PASSWORD),
      phoneNormalized,
      studioCustomerId: customer.id,
    },
  });
  return { customerId: customer.id, userId: user.id, phone };
}

async function cabinetLogin(phone: string): Promise<string> {
  const res = await fetch(`${baseUrl()}/api/cabinet/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, password: CUSTOMER_PASSWORD }),
  });
  if (!res.ok) {
    throw new Error(`Cabinet login failed ${res.status}: ${await res.text()}`);
  }
  const cookie = customerCookieFromResponse(res);
  if (!cookie) throw new Error("No customer_session cookie in login response");
  return cookie;
}

async function createMaterialWithPreset(tag: string) {
  const material = await createTestLfMaterial(`Cabinet LF mat ${tag}`, {
    stockLm: 50,
    costPerLm: 40,
    finalRetailPricePerLinearMeter: 200,
    finalDealerPricePerLinearMeter: 120,
    // Pin the per-meter rate so custom-size pricing is deterministic
    // regardless of the studio's global markup multipliers.
    manualFinalRetailPricePerLinearMeter: 200,
    manualFinalDealerPricePerLinearMeter: 120,
  });
  const preset = await prisma.lfMaterialSizePreset.create({
    data: {
      materialId: material.id,
      widthCm: 30,
      heightCm: 42,
      retailPriceMdl: 390,
      dealerPriceMdl: 290,
      sortOrder: 0,
      isActive: true,
    },
  });
  return { material, preset };
}

describe.skipIf(!shouldRun)("integration: cabinet LF order create", () => {
  let savedProductionCosts: Prisma.JsonValue | null = null;
  const createdCustomerIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdMaterials: TestLfMaterial[] = [];

  beforeAll(async () => {
    const acct = await prisma.accountingSettings.findUnique({
      where: { id: ACCOUNTING_ID },
    });
    savedProductionCosts = acct?.productionCosts ?? null;

    const mergedCosts =
      acct?.productionCosts != null &&
      typeof acct.productionCosts === "object" &&
      !Array.isArray(acct.productionCosts)
        ? { ...(acct.productionCosts as Record<string, unknown>) }
        : {};

    await prisma.accountingSettings.upsert({
      where: { id: ACCOUNTING_ID },
      create: {
        id: ACCOUNTING_ID,
        productionCosts: {
          ...mergedCosts,
          inkMlPerSqmLargeFormatRoll: 20,
          lfMinimumLineTotalMdl: 0,
        },
      },
      update: {
        productionCosts: {
          ...mergedCosts,
          inkMlPerSqmLargeFormatRoll: 20,
          lfMinimumLineTotalMdl: 0,
        },
      },
    });
  });

  afterAll(async () => {
    for (const m of createdMaterials) {
      await prisma.lfMaterialSizePreset.deleteMany({ where: { materialId: m.id } });
      await cleanupTestLfMaterial(m).catch(() => {});
    }
    for (const id of createdUserIds) {
      await prisma.session.deleteMany({ where: { userId: id } });
      await prisma.user.delete({ where: { id } }).catch(() => {});
    }
    for (const id of createdCustomerIds) {
      await prisma.studioCustomer.delete({ where: { id } }).catch(() => {});
    }

    await prisma.accountingSettings.update({
      where: { id: ACCOUNTING_ID },
      data: {
        productionCosts:
          savedProductionCosts === null || savedProductionCosts === undefined
            ? {}
            : savedProductionCosts,
      },
    });
    await prisma.$disconnect();
  });

  it("retail customer: preset price (no client customerType) + roll deduction", async () => {
    const who = await createPortalCustomer({ isDealer: false, tag: `r${Date.now()}` });
    createdCustomerIds.push(who.customerId);
    createdUserIds.push(who.userId);
    const { material, preset } = await createMaterialWithPreset(`r${Date.now()}`);
    createdMaterials.push(material);

    const cookie = await cabinetLogin(who.phone);
    const stockBefore = await rollStock(material.variantId);

    const res = await fetch(`${baseUrl()}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        productType: "large_format_print",
        largeFormatMaterialId: material.id,
        lfSizePresetId: preset.id,
        printWidthCm: 30,
        printHeightCm: 42,
        quantity: 2,
        files: [
          {
            fileName: "wide.pdf",
            fileUrl: testUploadKey("cabinet-lf-retail"),
            copies: 2,
            color: "color",
            paperType: "large_format",
          },
        ],
      }),
    });

    expect(res.status).toBe(201);
    const answer = (await res.json()) as { id: string };
    // The client gets no line data (it holds the studio's costs): read the order itself.
    expect(Object.keys(answer).sort()).toEqual(["id", "orderNumber", "publicToken"]);
    const body = (await prisma.order.findUniqueOrThrow({ where: { id: answer.id }, include: { orderLines: true } })) as unknown as {
      id: string;
      price: number | string | null;
      needsProcurement?: boolean;
      orderLines: Array<{
        productType: string;
        largeFormatMaterialId: string | null;
        largeFormatLineData: {
          totalSellPrice: number;
          customerType: string;
          calculatedLinearMeters: number;
        };
      }>;
    };

    const line = body.orderLines[0]!;
    expect(line.productType).toBe("large_format_print");
    expect(line.largeFormatMaterialId).toBe(material.id);
    // Tier comes from the session, not the (omitted) request body.
    expect(line.largeFormatLineData.customerType).toBe("retail");
    // 390 retail × 2 = 780, preset locks the total (no ink markup / min uplift).
    expect(line.largeFormatLineData.totalSellPrice).toBe(780);
    expect(Number(body.price)).toBe(780);
    expect(body.needsProcurement).not.toBe(true);

    const stockAfter = await rollStock(material.variantId);
    expect(stockBefore - stockAfter).toBeCloseTo(
      line.largeFormatLineData.calculatedLinearMeters,
      5,
    );

    await prisma.order.delete({ where: { id: body.id } });
  });

  it("dealer customer: a sent size preset is ignored, priced per metre (dealer tier from session)", async () => {
    const who = await createPortalCustomer({ isDealer: true, tag: `d${Date.now()}` });
    createdCustomerIds.push(who.customerId);
    createdUserIds.push(who.userId);
    const { material, preset } = await createMaterialWithPreset(`d${Date.now()}`);
    createdMaterials.push(material);

    const cookie = await cabinetLogin(who.phone);

    const res = await fetch(`${baseUrl()}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        productType: "large_format_print",
        largeFormatMaterialId: material.id,
        lfSizePresetId: preset.id,
        printWidthCm: 30,
        printHeightCm: 42,
        quantity: 2,
        files: [
          {
            fileName: "wide.pdf",
            fileUrl: testUploadKey("cabinet-lf-dealer"),
            copies: 2,
            color: "color",
            paperType: "large_format",
          },
        ],
      }),
    });

    expect(res.status).toBe(201);
    const answer = (await res.json()) as { id: string };
    // The client gets no line data (it holds the studio's costs): read the order itself.
    expect(Object.keys(answer).sort()).toEqual(["id", "orderNumber", "publicToken"]);
    const body = (await prisma.order.findUniqueOrThrow({ where: { id: answer.id }, include: { orderLines: true } })) as unknown as {
      id: string;
      price: number | string | null;
      orderLines: Array<{
        largeFormatLineData: { totalSellPrice: number; customerType: string };
      }>;
    };
    const line = body.orderLines[0]!;
    expect(line.largeFormatLineData.customerType).toBe("dealer");
    // Dealers: the size price list does not apply (owner rule 2026-12-22): not 290 × 2,
    // the same per-metre price as the custom 30 × 42.
    const perMetre = await resolveLargeFormatLine({
      largeFormatMaterialId: material.id,
      printWidthCm: 30,
      printHeightCm: 42,
      quantity: 2,
      customerType: "dealer",
    });
    expect((line.largeFormatLineData as { sizePresetSnapshot?: unknown }).sizePresetSnapshot).toBeUndefined();
    expect(line.largeFormatLineData.totalSellPrice).not.toBe(580);
    expect(line.largeFormatLineData.totalSellPrice).toBe(perMetre.totalSellPriceMdl);

    await prisma.order.delete({ where: { id: body.id } });
  });

  it("retail banner positions: finishing priced on the server, stored price = quoted price", async () => {
    const who = await createPortalCustomer({ isDealer: false, tag: `b${Date.now()}` });
    createdCustomerIds.push(who.customerId);
    createdUserIds.push(who.userId);
    const rates = { stockLm: 50, manualFinalRetailPricePerLinearMeter: 200 };
    const banner = await createTestLfMaterial("BANNER MATT 1.52*30m", rates);
    const other = await createTestLfMaterial(`Cabinet LF not banner ${Date.now()}`, rates);
    createdMaterials.push(banner, other);
    const headers = { "Content-Type": "application/json", Cookie: await cabinetLogin(who.phone) };
    const post = (path: string, body: object) =>
      fetch(`${baseUrl()}${path}`, { method: "POST", headers, body: JSON.stringify(body) });

    const fields = (materialId: string, lfFinishing?: object) => ({
      largeFormatMaterialId: materialId,
      printWidthCm: 200,
      printHeightCm: 100,
      quantity: 1,
      lfSizePresetId: null,
      ...(lfFinishing ? { lfFinishing } : {}),
    });
    const order = (lines: object[]) =>
      post("/api/orders", {
        lines: lines.map((l, i) => ({
          productType: "large_format_print",
          ...l,
          files: [{ fileName: `b${i}.pdf`, fileUrl: testUploadKey(`cabinet-banner-${i}`), copies: 1, color: "color", paperType: "large_format" }],
        })),
      });
    const saved = async (res: Response) => {
      expect(res.status).toBe(201);
      const { id } = (await res.json()) as { id: string };
      const o = await prisma.order.findUniqueOrThrow({
        where: { id },
        include: { orderLines: { orderBy: { sortOrder: "asc" } } },
      });
      await prisma.order.delete({ where: { id } });
      return {
        price: Number(o.price),
        lines: o.orderLines.map((l) => l.largeFormatLineData as { totalSellPrice: number; finishing?: { input: object; totalMdl: number } }),
      };
    };

    // One position: the order carries its price (print + 12 eyelets × 3.5).
    const every50 = { eyelets: { mode: "spacing", spacingCm: 50 } };
    const plain = ((await (await post("/api/large-format-quote", fields(banner.id))).json()) as { totalSellPriceMdl: number }).totalSellPriceMdl;
    const quote = (await (await post("/api/large-format-quote", fields(banner.id, every50))).json()) as { totalSellPriceMdl: number };
    expect(quote.totalSellPriceMdl).toBe(plain + 42);
    const one = await saved(await order([fields(banner.id, every50)]));
    expect(one.price).toBe(quote.totalSellPriceMdl);
    expect(one.lines[0]!.finishing).toMatchObject({ input: every50, totalMdl: 42 });

    // «Без люверсов», nothing else: recorded on the banner, the price as without an answer.
    const nothing = await saved(await order([fields(banner.id, {})]));
    expect(nothing.price).toBe(plain);
    expect(nothing.lines[0]).toMatchObject({ noFinishing: true, totalSellPrice: plain });
    expect(nothing.lines[0]).not.toHaveProperty("finishing");
    expect((await saved(await order([fields(banner.id)]))).lines[0]).not.toHaveProperty("noFinishing");

    // Two positions, each with its own finishing: the order quote is what gets stored.
    const two = [fields(banner.id, every50), fields(banner.id, { hem: true, pockets: ["top"] })];
    const together = (await (await post("/api/large-format-quote/order", { lines: two })).json()) as {
      lines: { totalSellPriceMdl: number }[];
    };
    const both = await saved(await order(two));
    expect(both.lines.map((l) => l.totalSellPrice)).toEqual(together.lines.map((l) => l.totalSellPriceMdl));
    expect(both.price).toBe(together.lines[0]!.totalSellPriceMdl + together.lines[1]!.totalSellPriceMdl);
    expect(both.lines.map((l) => l.finishing?.totalMdl)).toEqual([42, 110]);

    // Refused: finishing on another material, a price smuggled into the finishing.
    const wrong = await order([fields(other.id, every50)]);
    expect([wrong.status, ((await wrong.json()) as { code?: string }).code]).toEqual([400, "lf_finishing_banner_only"]);
    expect((await order([fields(banner.id, { eyelets: { mode: "corners", unitPriceMdl: 0 } })])).status).toBe(400);
  });

  it("rejects large-format orders without a customer session", async () => {
    const { material, preset } = await createMaterialWithPreset(`anon${Date.now()}`);
    createdMaterials.push(material);

    const res = await fetch(`${baseUrl()}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: "+37300000000",
        productType: "large_format_print",
        largeFormatMaterialId: material.id,
        lfSizePresetId: preset.id,
        printWidthCm: 30,
        printHeightCm: 42,
        quantity: 1,
        files: [
          {
            fileName: "wide.pdf",
            fileUrl: testUploadKey("cabinet-lf-anon"),
            copies: 1,
            color: "color",
            paperType: "large_format",
          },
        ],
      }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("large_format_requires_login");
  });

  it("resolveLargeFormatLine: preset locks total, custom uses per-meter rate", async () => {
    const { material, preset } = await createMaterialWithPreset(`unit${Date.now()}`);
    createdMaterials.push(material);

    const withPreset = await resolveLargeFormatLine({
      largeFormatMaterialId: material.id,
      printWidthCm: 30,
      printHeightCm: 42,
      quantity: 2,
      customerType: "retail",
      lfSizePresetId: preset.id,
    });
    expect(withPreset.totalSellPriceMdl).toBe(780);
    expect(withPreset.largeFormatLineData.customerType).toBe("retail");

    const dealerPreset = await resolveLargeFormatLine({
      largeFormatMaterialId: material.id,
      printWidthCm: 30,
      printHeightCm: 42,
      quantity: 2,
      customerType: "dealer",
      lfSizePresetId: preset.id,
    });
    // Dealers: the size price list does not apply (owner rule 2026-12-22) — the
    // sent preset id is ignored, the line is priced per metre like a custom size.
    const dealerCustom = await resolveLargeFormatLine({
      largeFormatMaterialId: material.id,
      printWidthCm: 30,
      printHeightCm: 42,
      quantity: 2,
      customerType: "dealer",
      lfSizePresetId: null,
    });
    expect(dealerPreset.largeFormatLineData.sizePresetSnapshot).toBeUndefined();
    expect(dealerPreset.totalSellPriceMdl).not.toBe(580);
    expect(dealerPreset.totalSellPriceMdl).toBe(dealerCustom.totalSellPriceMdl);
    expect(dealerPreset.calculatedLinearMeters).toBeGreaterThan(0);

    // Without a preset the price is driven by the per-meter rate (+ ink), so it
    // must be strictly positive and at least material rate × linear meters.
    const custom = await resolveLargeFormatLine({
      largeFormatMaterialId: material.id,
      printWidthCm: 100,
      printHeightCm: 50,
      quantity: 1,
      customerType: "retail",
      lfSizePresetId: null,
    });
    expect(custom.totalSellPriceMdl).toBeGreaterThan(0);
    expect(custom.calculatedLinearMeters).toBeGreaterThan(0);
    expect(custom.totalSellPriceMdl).toBeGreaterThanOrEqual(
      Math.round(200 * custom.calculatedLinearMeters),
    );
  });
});
