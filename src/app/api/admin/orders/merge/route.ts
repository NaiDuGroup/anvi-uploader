import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canMergeOrders } from "@/lib/roles";
import { orderMergeRu } from "@/lib/i18n/orderMerge/ru";
import { mergeErrorResponse } from "@/lib/orderMerge/orderMergeErrors";
import { ORDER_MERGE_MAX } from "@/lib/orderMerge/orderMergeRules";
import { mergeOrders, OrderMergeError } from "@/lib/orderMerge/orderMergeServer";

const schema = z
  .object({
    keepId: z.string().min(1).max(64),
    /** Every order of the merge, the kept one too, with the state the admin saw (`/preview`). */
    orders: z
      .array(z.object({ id: z.string().min(1).max(64), fingerprint: z.string().min(1).max(64) }))
      .min(1)
      .max(ORDER_MERGE_MAX * 5),
  })
  .refine((v) => v.orders.some((o) => o.id === v.keepId), { message: "keepId is not among the orders" });

/** «Объединить в один заказ». The same request again answers with the merged order (`alreadyMerged`). */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canMergeOrders(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Validation failed" }, { status: 400 });

  try {
    const result = await mergeOrders({
      keepId: parsed.data.keepId,
      fingerprints: new Map(parsed.data.orders.map((o) => [o.id, o.fingerprint])),
      userId: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof OrderMergeError) return mergeErrorResponse(error);
    console.error("Failed to merge orders:", error);
    return NextResponse.json({ error: orderMergeRu.failed }, { status: 500 });
  }
}
