import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteDiscussionObjects, discussionKeysForOrders } from "@/lib/discussions/photosServer";

const TRASH_RETENTION_DAYS = 31;

export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const cutoff = new Date(Date.now() - TRASH_RETENTION_DAYS * 86_400_000);

    const where = {
      deletedAt: { not: null, lt: cutoff },
      // Dealer-cancelled orders stay: the dealer's cabinet keeps showing them as «Отменён».
      cancelledAt: null,
      // Absorbed orders stay: their number and public link lead to the merged order (they go with it).
      mergedIntoId: null,
    };
    // Chat photos are permanent objects (`discussions/`): remove them with the orders.
    const doomed = await prisma.order.findMany({ where, select: { id: true } });
    const photoKeys = await discussionKeysForOrders(doomed.map((o) => o.id));
    const { count } = await prisma.order.deleteMany({ where });
    await deleteDiscussionObjects(photoKeys);

    return NextResponse.json({ ok: true, purged: count });
  } catch (error) {
    console.error("Trash cleanup failed:", error);
    return NextResponse.json(
      { error: "Trash cleanup failed" },
      { status: 500 },
    );
  }
}

/** Vercel Cron invokes routes with GET; POST stays for manual runs. */
export { POST as GET };
