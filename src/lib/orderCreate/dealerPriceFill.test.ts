import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { fillDealerOrderPrice } from "./dealerPriceFill";

const custom = (quantity: number, manualUnitPriceMdl?: number) =>
  ({
    input: { productType: "custom_item", quantity, customItem: { name: "Подушка" }, files: [] },
    customItemExtras: { customItemData: { name: "Подушка", quantity } },
    ...(manualUnitPriceMdl !== undefined ? { manualUnitPriceMdl } : {}),
  }) as unknown as ResolvedAdminOrderLine;
const uv = (total: number) =>
  ({
    input: { productType: "uv_print", files: [{ fileName: "a", fileUrl: "u", copies: 1 }] },
    uvExtras: { uvLineData: { pricing: { totalSellPriceMdl: total } } },
  }) as unknown as ResolvedAdminOrderLine;

describe("admin PATCH safety net: dealer order price from its lines", () => {
  it("fills an empty price once every line is priced (+ the charged urgency fee)", async () => {
    expect(
      await fillDealerOrderPrice({ price: null, isDealerClient: true, resolved: [custom(5, 80), uv(120)], chargedUrgencyFeeMdl: 0 }),
    ).toBe(520);
    expect(
      await fillDealerOrderPrice({ price: null, isDealerClient: true, resolved: [custom(5, 80), uv(120)], chargedUrgencyFeeMdl: 50 }),
    ).toBe(570);
  });

  it("stays empty while a line is unpriced", async () => {
    expect(
      await fillDealerOrderPrice({ price: null, isDealerClient: true, resolved: [custom(5), uv(120)], chargedUrgencyFeeMdl: 0 }),
    ).toBeNull();
  });

  it("never replaces a typed price, never touches a retail order", async () => {
    expect(
      await fillDealerOrderPrice({ price: 999, isDealerClient: true, resolved: [custom(5, 80)], chargedUrgencyFeeMdl: 0 }),
    ).toBe(999);
    expect(
      await fillDealerOrderPrice({ price: null, isDealerClient: false, resolved: [custom(5, 80)], chargedUrgencyFeeMdl: 0 }),
    ).toBeNull();
  });
});
