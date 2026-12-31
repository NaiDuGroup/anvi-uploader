import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getMaybeCustomerUser } from "@/lib/auth";
import { AdminOrderResolveError, assertLfFinishingOnBanner } from "@/lib/adminOrderCreateHelpers";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import { LF_ROLL_PACK_MAX_QUANTITY } from "@/lib/largeFormat/largeFormatRollConstants";
import { LF_CONTOUR_CUT_MAX_QUANTITY, lfContourCutInputSchema } from "@/lib/largeFormat/lfContourCut";
import { lfFinishingInputSchema } from "@/lib/largeFormat/lfFinishing";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import type { LargeFormatCustomerType } from "@/lib/largeFormat/types";
import type { AdminOrderLineInput } from "@/lib/validations";

const lineSchema = z
  .object({
    largeFormatMaterialId: z.string().uuid().optional(),
    materialFamilyKey: z.string().min(1).max(200).optional(),
    printWidthCm: z.number().positive(),
    printHeightCm: z.number().positive(),
    quantity: z.number().int().min(1).max(LF_CONTOUR_CUT_MAX_QUANTITY),
    lfSizePresetId: z.string().uuid().nullable().optional(),
    contourCut: lfContourCutInputSchema.nullable().optional(),
    /** Banner finishing on top of the line's print price (the dealer wizard adds it itself and does not send it). */
    lfFinishing: lfFinishingInputSchema.nullable().optional(),
  })
  .refine((d) => d.quantity <= LF_ROLL_PACK_MAX_QUANTITY || d.contourCut != null, { message: "quantity_too_large" })
  .refine((d) => Boolean(d.largeFormatMaterialId) !== Boolean(d.materialFamilyKey), {
    message: "Exactly one of largeFormatMaterialId or materialFamilyKey",
  });

const bodySchema = z.object({ lines: z.array(lineSchema).min(1).max(50) });

type QuoteLine = z.infer<typeof lineSchema>;

/** One priced line of the answer: its total and, in a shared roll layout, its price alone. */
interface QuotedLine {
  totalSellPriceMdl: number;
  standaloneSellPriceMdl?: number;
}

function toOrderLine(l: QuoteLine, customerType: LargeFormatCustomerType): AdminOrderLineInput {
  return {
    productType: "large_format_print",
    customerType,
    ...(l.largeFormatMaterialId ? { largeFormatMaterialId: l.largeFormatMaterialId } : {}),
    ...(l.materialFamilyKey ? { materialFamilyKey: l.materialFamilyKey } : {}),
    printWidthCm: l.printWidthCm,
    printHeightCm: l.printHeightCm,
    quantity: l.quantity,
    lfSizePresetId: l.lfSizePresetId ?? null,
    contourCut: l.contourCut ?? null,
    lfFinishing: l.lfFinishing ?? null,
    files: [],
  } as AdminOrderLineInput;
}

/** Price the lines together exactly as order create does (`resolveOrderLines`: shared roll layouts included). */
async function priceTogether(
  lines: readonly QuoteLine[],
  customerType: LargeFormatCustomerType,
): Promise<QuotedLine[]> {
  const { resolved, lfLineTotalsMdl, lfStandaloneTotalsMdl } = await resolveOrderLines(
    lines.map((l) => toOrderLine(l, customerType)),
  );
  return resolved.map((r, i) => {
    const data = parseLargeFormatLineData(r.largeFormatExtras?.largeFormatLineData);
    if (data) assertLfFinishingOnBanner(data);
    const total = lfLineTotalsMdl.get(i) ?? data?.totalSellPrice ?? 0;
    const printAlone = lfStandaloneTotalsMdl.get(i);
    const alone = printAlone === undefined ? undefined : printAlone + (data?.finishing?.totalMdl ?? 0);
    return { totalSellPriceMdl: total, ...(alone !== undefined ? { standaloneSellPriceMdl: alone } : {}) };
  });
}

/**
 * Price quote of ALL the wide-format lines of an order at once (dealer wizard
 * step 1; the client form with two or more positions). Runs the very resolver order create uses
 * (`resolveOrderLines`): same-material lines share one roll layout and split
 * its price (`lfPooledAllocation.ts`), so the row prices shown before the
 * confirm step equal the confirm step and the saved order. The tier comes
 * from the logged-in customer's `isDealer` — never from the request. Totals
 * only, no costs.
 *
 * A line the server refuses (e.g. it does not fit the roll) comes back as
 * null; the other lines are priced together without it.
 */
export async function POST(request: NextRequest) {
  const customer = await getMaybeCustomerUser();
  if (!customer) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let lines: QuoteLine[];
  try {
    lines = bodySchema.parse(await request.json()).lines;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_input" }, { status: 400 });
  }
  const customerType: LargeFormatCustomerType = customer.studioCustomer?.isDealer === true ? "dealer" : "retail";

  try {
    try {
      return NextResponse.json({ ok: true, customerType, lines: await priceTogether(lines, customerType) });
    } catch (error) {
      if (!(error instanceof AdminOrderResolveError)) throw error;
    }
    // Some line is refused: find it (each alone), then price the others together.
    const okAlone = await Promise.all(
      lines.map(async (l) => {
        try {
          await priceTogether([l], customerType);
          return true;
        } catch (error) {
          if (error instanceof AdminOrderResolveError) return false;
          throw error;
        }
      }),
    );
    const keep = lines.flatMap((l, i) => (okAlone[i] ? [{ l, i }] : []));
    const out: (QuotedLine | null)[] = lines.map(() => null);
    if (keep.length > 0) {
      try {
        const priced = await priceTogether(
          keep.map((k) => k.l),
          customerType,
        );
        keep.forEach((k, j) => {
          out[k.i] = priced[j]!;
        });
      } catch (error) {
        if (!(error instanceof AdminOrderResolveError)) throw error;
      }
    }
    return NextResponse.json({ ok: true, customerType, lines: out });
  } catch (error) {
    console.error("Failed to quote large format order lines:", error);
    return NextResponse.json({ ok: false, code: "quote_failed" }, { status: 500 });
  }
}
