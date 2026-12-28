import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getMaybeCustomerUser } from "@/lib/auth";
import {
  AdminOrderResolveError,
  assertLfFinishingOnBanner,
  resolveLargeFormatLine,
  withLfLineExtras,
} from "@/lib/adminOrderCreateHelpers";
import { LF_ROLL_PACK_MAX_QUANTITY } from "@/lib/largeFormat/largeFormatRollConstants";
import { lfFinishingInputSchema } from "@/lib/largeFormat/lfFinishing";
import type { LargeFormatCustomerType } from "@/lib/largeFormat/types";
import { lfSheetFormatLabel } from "@/lib/largeFormat/lfSheet";
import { LF_CONTOUR_CUT_MAX_QUANTITY, lfContourCutInputSchema } from "@/lib/largeFormat/lfContourCut";

const quoteSchema = z.object({
  largeFormatMaterialId: z.string().uuid().optional(),
  materialFamilyKey: z.string().min(1).optional(),
  printWidthCm: z.number().positive(),
  printHeightCm: z.number().positive(),
  quantity: z.number().int().min(1).max(LF_CONTOUR_CUT_MAX_QUANTITY),
  lfSizePresetId: z.string().uuid().nullable().optional(),
  /** «Резка по контуру» (ORACAL MATT / GLOSS): frames + cut fee on top of the print. */
  contourCut: lfContourCutInputSchema.nullable().optional(),
  /** Banner finishing (eyelets, hem, pockets) on top of the print. */
  lfFinishing: lfFinishingInputSchema.nullable().optional(),
}).refine((data) => data.quantity <= LF_ROLL_PACK_MAX_QUANTITY || data.contourCut != null, {
  // Cut lines are priced by frames, not the roll pack: up to LF_CONTOUR_CUT_MAX_QUANTITY pieces.
  message: "quantity_too_large",
}).refine((data) => data.largeFormatMaterialId || data.materialFamilyKey, {
  message: "Either largeFormatMaterialId or materialFamilyKey must be provided",
}).refine((data) => !(data.largeFormatMaterialId && data.materialFamilyKey), {
  message: "Cannot provide both largeFormatMaterialId and materialFamilyKey",
});

/**
 * Price quote for a single large-format line. Uses the exact same server-side
 * resolver as order creation (`resolveLargeFormatLine`) so the quoted total
 * always equals the price charged on submit. The retail/dealer tier is derived
 * from the logged-in customer's `isDealer` flag — never trusted from the client.
 * Returns only the final sell total + linear meters (no cost breakdown).
 */
export async function POST(request: NextRequest) {
  const customer = await getMaybeCustomerUser();
  if (!customer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsed: z.infer<typeof quoteSchema>;
  try {
    parsed = quoteSchema.parse(await request.json());
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_input" }, { status: 400 });
  }

  const customerType: LargeFormatCustomerType =
    customer.studioCustomer?.isDealer === true ? "dealer" : "retail";

  try {
    const res = await resolveLargeFormatLine({
      largeFormatMaterialId: parsed.largeFormatMaterialId,
      materialFamilyKey: parsed.materialFamilyKey,
      printWidthCm: parsed.printWidthCm,
      printHeightCm: parsed.printHeightCm,
      quantity: parsed.quantity,
      customerType,
      lfSizePresetId: parsed.lfSizePresetId ?? null,
      contourCut: parsed.contourCut ?? null,
    });
    const data = withLfLineExtras(res.largeFormatLineData, { lfFinishing: parsed.lfFinishing ?? null });
    assertLfFinishingOnBanner(data);
    return NextResponse.json({
      ok: true,
      totalSellPriceMdl: data.finishing ? data.totalSellPrice : res.totalSellPriceMdl,
      calculatedLinearMeters: res.calculatedLinearMeters,
      // Sheet material (VATMAN A1): whole sheets instead of roll metres.
      ...(res.largeFormatLineData.sheetLayout
        ? {
            sheetsCount: res.largeFormatLineData.sheetLayout.sheetsCount,
            sheetFormat: lfSheetFormatLabel(res.largeFormatLineData.sheetLayout),
          }
        : {}),
      ...(res.largeFormatLineData.contourCut
        ? {
            contourCut: {
              frames: res.largeFormatLineData.contourCut.frames ?? 0,
              contourMeters: res.largeFormatLineData.contourCut.contourMeters ?? 0,
              feeMdl: res.largeFormatLineData.contourCut.feeMdl ?? 0,
            },
          }
        : {}),
      customerType,
    });
  } catch (error) {
    if (error instanceof AdminOrderResolveError) {
      return NextResponse.json({ ok: false, code: error.message }, { status: 400 });
    }
    console.error("Failed to quote large format line:", error);
    return NextResponse.json({ ok: false, code: "quote_failed" }, { status: 500 });
  }
}
