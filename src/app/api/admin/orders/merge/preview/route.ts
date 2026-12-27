import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { canMergeOrders } from "@/lib/roles";
import { ORDER_MERGE_MAX } from "@/lib/orderMerge/orderMergeRules";
import { loadMergeOrders, mergeFingerprint, mergePreviewOrder } from "@/lib/orderMerge/orderMergeServer";

const schema = z.object({ orderIds: z.array(z.string().min(1).max(64)).min(1).max(ORDER_MERGE_MAX * 5) });

/** «Объединить в один заказ»: what the dialog shows. Reads only; the merge itself checks everything again. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canMergeOrders(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Validation failed" }, { status: 400 });

  try {
    const orders = await loadMergeOrders(parsed.data.orderIds);
    return NextResponse.json({
      orders: orders.map((o) => ({ ...mergePreviewOrder(o), fingerprint: mergeFingerprint(o) })),
    });
  } catch (error) {
    console.error("Failed to load orders to merge:", error);
    return NextResponse.json({ error: "Failed to load orders" }, { status: 500 });
  }
}
