import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", async () => {
  const { lfTestDb } = await import("./lfTestFixtures");
  return { prisma: lfTestDb(), HEAVY_TX_OPTIONS: {} };
});
vi.mock("@/lib/accounting/accountingSettings", async () => {
  const { LF_TEST_PRODUCTION_COSTS } = await import("./lfTestFixtures");
  return { getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: LF_TEST_PRODUCTION_COSTS })) };
});
vi.mock("@/lib/stock/unified/printers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/unified/printers")>()),
  printerInkCostPerMl: vi.fn(async () => 0.617),
}));

import { resolveLinesForAdminOrderUpdate } from "@/lib/adminOrderUpdateHelpers";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import {
  adminOrderLineSchema,
  dealerOrderUpdateSchema,
  dealerWizardOrderSchema,
  type AdminOrderLineInput,
  type UpdateAdminOrderInput,
} from "@/lib/validations";
import { lfLineHasNoFold } from "./lfFinishing";
import { lfLineExtrasRu, lfLineSummaryPartsFromRaw } from "./lfLineSummaryLabel";
import { LF_TEST_ROLL_ID } from "./lfTestFixtures";
import type { LargeFormatLineData } from "./types";

const BANNER_ID = LF_TEST_ROLL_ID["BANNER MATT 1.37*50m"]!;
const FILE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LINE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

async function shopBannerLine(): Promise<LargeFormatLineData> {
  const input = {
    productType: "large_format_print",
    largeFormatMaterialId: BANNER_ID,
    printWidthCm: 200,
    printHeightCm: 100,
    quantity: 1,
    customerType: "retail",
    lfSizePresetId: null,
    lfFinishing: { hem: true, eyelets: { mode: "spacing", spacingCm: 50 } },
    files: [{ fileName: "b.pdf", fileUrl: "shop-orders/b.pdf", copies: 1, color: "color", paperType: "large_format" }],
  } as AdminOrderLineInput;
  const { resolved } = await resolveOrderLines([input]);
  return resolved[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
}

function order(lineData: LargeFormatLineData) {
  return {
    id: "o-1",
    files: [],
    orderLines: [
      {
        id: LINE_ID,
        productType: "large_format_print",
        largeFormatMaterialId: BANNER_ID,
        largeFormatLineData: lineData,
        files: [{ id: FILE_ID, orderId: "o-1", fileName: "b.pdf", fileUrl: "shop-orders/b.pdf", copies: 1, color: "color", paperType: "large_format", pageCount: null }],
      },
    ],
  } as never;
}

describe("staff edit of a storefront wide-format line", () => {
  it("keeps the finishing the wizard does not send, re-priced at the new size", async () => {
    const data = await shopBannerLine();
    expect(data.totalSellPrice).toBe(570 + 132);
    const patch = (over: Record<string, unknown>) =>
      ({ phone: "+37369123456", lines: [{ orderLineId: LINE_ID, productType: "large_format_print", files: [{ fileId: FILE_ID }], ...over }] }) as unknown as UpdateAdminOrderInput;

    const same = await resolveLinesForAdminOrderUpdate(order(data), patch({}));
    const kept = same[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(kept.totalSellPrice).toBe(702);
    expect(kept.finishing?.eyelets?.countPerPiece).toBe(12);

    // Wider banner: the eyelets and the hem follow the new size (300×100: 16 eyelets, 8 m).
    const wider = await resolveLinesForAdminOrderUpdate(order(data), patch({ printWidthCm: 300 }));
    const w = wider[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
    expect(w.finishing).toMatchObject({ eyelets: { countPerPiece: 16 }, hem: { metersPerPiece: 8 } });

    // Explicit null clears it.
    const cleared = await resolveLinesForAdminOrderUpdate(order(data), patch({ lfFinishing: null }));
    expect((cleared[0]!.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData).finishing).toBeUndefined();
  });
});

describe("banner finishing chosen in the order wizard", () => {
  const files = [{ fileName: "b.pdf", fileUrl: "uploads/b.pdf", copies: 1, color: "color", paperType: "large_format" }];
  const line = (over: Record<string, unknown> = {}) => ({
    productType: "large_format_print",
    largeFormatMaterialId: BANNER_ID,
    printWidthCm: 200,
    printHeightCm: 100,
    quantity: 1,
    lfSizePresetId: null,
    files,
    ...over,
  });
  const dataOf = (r: { largeFormatExtras?: unknown }) =>
    (r.largeFormatExtras as { largeFormatLineData: LargeFormatLineData }).largeFormatLineData;

  it.each(["retail", "dealer"] as const)("%s create: the finishing goes on top of the same print price", async (customerType) => {
    // The dealer's body has no price tier: the route adds it, as here.
    const parsed = (over: Record<string, unknown>) =>
      customerType === "dealer"
        ? dealerWizardOrderSchema.parse({ dryRun: true, lines: [line(over)] }).lines.map((l) => ({ ...l, customerType }))
        : [adminOrderLineSchema.parse(line({ ...over, customerType }))];
    const total = async (over: Record<string, unknown>) =>
      dataOf((await resolveOrderLines(parsed(over) as AdminOrderLineInput[])).resolved[0]!).totalSellPrice;
    const print = await total({});
    expect(await total({ lfFinishing: { eyelets: { mode: "corners" } } })).toBe(print + 14);
    expect(await total({ lfFinishing: { eyelets: { mode: "spacing", spacingCm: 50 } } })).toBe(print + 42);
    expect(await total({ lfFinishing: { eyelets: { mode: "count", count: 10 } } })).toBe(print + 35);
    expect(await total({ lfFinishing: { hem: true, pockets: ["top", "bottom"] } })).toBe(print + 30 + 100);
  });

  it("two banners on one roll: the shares are pooled, the finishing is not", async () => {
    const two = (over: Record<string, unknown>) =>
      [line({ customerType: "dealer" }), line({ customerType: "dealer", printWidthCm: 60, printHeightCm: 40, ...over })] as unknown as AdminOrderLineInput[];
    const plain = await resolveOrderLines(two({}));
    const done = await resolveOrderLines(two({ lfFinishing: { eyelets: { mode: "count", count: 6 } } }));
    expect(done.lfLineTotalsMdl.get(0)).toBe(plain.lfLineTotalsMdl.get(0));
    expect(done.lfLineTotalsMdl.get(1)).toBe(plain.lfLineTotalsMdl.get(1)! + 21);
  });

  it("dealer edit: schema passes the count through, null clears", async () => {
    const edit = (lfFinishing: unknown) =>
      dealerOrderUpdateSchema.parse({ lines: [{ ...line(), orderLineId: LINE_ID, files: [{ fileId: FILE_ID }], lfFinishing }] });
    const data = await shopBannerLine();
    const resolve = async (f: unknown) =>
      dataOf((await resolveLinesForAdminOrderUpdate(order(data), edit(f) as unknown as UpdateAdminOrderInput))[0]!);
    expect((await resolve({ eyelets: { mode: "count", count: 9 } })).finishing?.eyelets).toMatchObject({ mode: "count", countPerPiece: 9 });
    expect((await resolve(null)).finishing).toBeUndefined();
  });

  it("asked, nothing chosen: only `noFinishing` is added — no price, cost or text", async () => {
    const one = async (over: Record<string, unknown>) =>
      dataOf((await resolveOrderLines([line({ customerType: "retail", ...over }) as unknown as AdminOrderLineInput])).resolved[0]!);
    const unknown = await one({});
    const asked = await one({ lfFinishing: {} });
    expect(asked).toEqual({ ...unknown, noFinishing: true });
    expect(unknown).not.toHaveProperty("noFinishing");
    expect(lfLineExtrasRu(asked)).toBeNull();
    expect(lfLineSummaryPartsFromRaw(asked)).toEqual(lfLineSummaryPartsFromRaw(unknown));
    expect([lfLineHasNoFold(asked), lfLineHasNoFold(unknown)]).toEqual([true, false]);
    // Another material or a stand set records nothing.
    expect(await one({ largeFormatMaterialId: LF_TEST_ROLL_ID["ORACAL MATT 1.27*50m"]!, printWidthCm: 100, lfFinishing: {} })).not.toHaveProperty("noFinishing");
    expect(await one({ printWidthCm: 80, printHeightCm: 180, lfFinishing: {}, lfKit: "xbanner_80x180" })).not.toHaveProperty("noFinishing");
  });

  it("edit: an old line stays unknown, an answered one stays answered, either can change", async () => {
    const base = async (over: Record<string, unknown>) =>
      dataOf((await resolveOrderLines([line({ customerType: "retail", ...over }) as unknown as AdminOrderLineInput])).resolved[0]!);
    const edit = async (data: LargeFormatLineData, over: Record<string, unknown>) =>
      dataOf(
        (await resolveLinesForAdminOrderUpdate(
          order(data),
          dealerOrderUpdateSchema.parse({
            lines: [{ ...line(), orderLineId: LINE_ID, files: [{ fileId: FILE_ID }], ...over }],
          }) as unknown as UpdateAdminOrderInput,
        ))[0]!,
      );
    const old = await base({});
    const answered = await base({ lfFinishing: {} });
    expect(await edit(old, {})).not.toHaveProperty("noFinishing");
    expect(await edit(old, { lfFinishing: null })).not.toHaveProperty("noFinishing");
    expect((await edit(old, { lfFinishing: {} })).noFinishing).toBe(true);
    expect((await edit(answered, {})).noFinishing).toBe(true);
    const hemmed = await edit(answered, { lfFinishing: { hem: true } });
    expect(hemmed.finishing?.hem).toBeDefined();
    expect(hemmed).not.toHaveProperty("noFinishing");
  });

  it("board / order card text of a wizard line", async () => {
    const { resolved } = await resolveOrderLines([
      line({ customerType: "retail", lfFinishing: { hem: true, eyelets: { mode: "count", count: 10 } } }) as unknown as AdminOrderLineInput,
    ]);
    expect(lfLineExtrasRu(dataOf(resolved[0]!))).toBe("люверсы 10 шт., проклейка по периметру (6 м)");
  });
});
