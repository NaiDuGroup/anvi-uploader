import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", async () => {
  const { lfTestDb } = await import("@/lib/largeFormat/lfTestFixtures");
  return { prisma: lfTestDb(), HEAVY_TX_OPTIONS: {} };
});
vi.mock("@/lib/accounting/accountingSettings", async () => {
  const { LF_TEST_PRODUCTION_COSTS } = await import("@/lib/largeFormat/lfTestFixtures");
  return { getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: LF_TEST_PRODUCTION_COSTS })) };
});
vi.mock("@/lib/stock/unified/printers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/unified/printers")>()),
  printerInkCostPerMl: vi.fn(async () => 0.617),
}));
const viewer = vi.hoisted(() => ({ current: null as object | null }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  getMaybeCustomerUser: vi.fn(async () => viewer.current),
}));

import { LF_TEST_ROLL_ID } from "@/lib/largeFormat/lfTestFixtures";
import { POST as quoteOrder } from "./order/route";
import { POST as quoteOne } from "./route";

const BANNER = LF_TEST_ROLL_ID["BANNER MATT 1.37*50m"]!;
const ORACAL = LF_TEST_ROLL_ID["ORACAL MATT 1.27*50m"]!;
const line = (over: object = {}) => ({ largeFormatMaterialId: BANNER, printWidthCm: 200, printHeightCm: 100, quantity: 1, ...over });
const EVERY_50 = { eyelets: { mode: "spacing", spacingCm: 50 } };

async function call(post: (request: NextRequest) => Promise<Response>, body: object) {
  const res = await post(new NextRequest("http://localhost/api/large-format-quote", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
const total = async (over?: object): Promise<number> => (await call(quoteOne, line(over))).body.totalSellPriceMdl;

beforeEach(() => {
  viewer.current = { studioCustomer: { isDealer: false } };
});

describe("POST /api/large-format-quote with banner finishing", () => {
  it("adds eyelets, hem and pockets on top of the print", async () => {
    const plain = await total();
    expect(plain).toBeGreaterThan(0);
    expect(await total({ lfFinishing: null })).toBe(plain);
    // 200×100 every 50 cm: 12 eyelets × 3.5.
    expect(await total({ lfFinishing: EVERY_50 })).toBe(plain + 42);
    expect(await total({ lfFinishing: { eyelets: { mode: "count", count: 10 } } })).toBe(plain + 35);
    // Hem on three edges (4 m × 15) + top pocket (2 m × 25) + corners (4 × 3.5).
    expect(await total({ lfFinishing: { hem: true, pockets: ["top"], eyelets: { mode: "corners" } } })).toBe(plain + 60 + 50 + 14);
  });

  it("counts every piece", async () => {
    expect(await total({ quantity: 3, lfFinishing: EVERY_50 })).toBe((await total({ quantity: 3 })) + 126);
  });

  it("answers without cost data", async () => {
    const { body } = await call(quoteOne, line({ lfFinishing: EVERY_50 }));
    expect(Object.keys(body).sort()).toEqual(["calculatedLinearMeters", "customerType", "ok", "totalSellPriceMdl"]);
  });

  it("refuses bad finishing and finishing on another material", async () => {
    for (const eyelets of [{ mode: "count", count: 201 }, { mode: "spacing", spacingCm: 10 }, { mode: "corners", unitPriceMdl: 0 }]) {
      expect(await call(quoteOne, line({ lfFinishing: { eyelets } }))).toEqual({ status: 400, body: { ok: false, code: "invalid_input" } });
    }
    expect(await call(quoteOne, line({ largeFormatMaterialId: ORACAL, lfFinishing: EVERY_50 }))).toEqual({
      status: 400,
      body: { ok: false, code: "lf_finishing_banner_only" },
    });
  });

  it("needs a customer", async () => {
    viewer.current = null;
    expect((await call(quoteOne, line())).status).toBe(401);
  });
});

describe("POST /api/large-format-quote/order with banner finishing", () => {
  it("each position gets its own finishing on top of its share of the roll", async () => {
    const plain = (await call(quoteOrder, { lines: [line(), line()] })).body.lines;
    const priced = (await call(quoteOrder, { lines: [line({ lfFinishing: EVERY_50 }), line({ lfFinishing: { hem: true } })] })).body.lines;
    expect(priced[0].totalSellPriceMdl).toBe(plain[0].totalSellPriceMdl + 42);
    expect(priced[1].totalSellPriceMdl).toBe(plain[1].totalSellPriceMdl + 90);
    expect(priced[0].standaloneSellPriceMdl).toBe(await total({ lfFinishing: EVERY_50 }));
  });

  it("only the refused position has no price", async () => {
    const { body } = await call(quoteOrder, { lines: [line(), line({ largeFormatMaterialId: ORACAL, lfFinishing: EVERY_50 })] });
    expect(body.lines[0].totalSellPriceMdl).toBeGreaterThan(0);
    expect(body.lines[1]).toBeNull();
  });
});
