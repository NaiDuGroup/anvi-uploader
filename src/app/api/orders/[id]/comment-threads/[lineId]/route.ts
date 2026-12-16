import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { eventForAction } from "@/lib/comments/threads";
import { addThreadEvent, isLineThreadResolved, loadThreadEvents, lockLineThread } from "@/lib/comments/threadsDb";

const bodySchema = z.object({ action: z.enum(["resolve", "reopen"]) });

/**
 * «Ветка решена» / «Открыть снова» for one line's thread of the staff
 * discussion. Staff only (customers and the accountant have no session here).
 * Pressing it in the state the thread is already in changes nothing.
 * Answers the order's thread log.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: orderId, lineId } = await params;

  let action: "resolve" | "reopen";
  try {
    action = bodySchema.parse(await request.json()).action;
  } catch {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const line = await prisma.orderLine.findUnique({
    where: { id: lineId },
    select: { orderId: true, order: { select: { deletedAt: true } } },
  });
  if (!line || line.orderId !== orderId || line.order.deletedAt) {
    return NextResponse.json({ error: "Line not found" }, { status: 404 });
  }

  // Read + write under a per-line lock: parallel presses log one event, not several.
  const kind = await prisma.$transaction(async (tx) => {
    await lockLineThread(tx, lineId);
    const next = eventForAction(action, await isLineThreadResolved(lineId, tx));
    if (next) await addThreadEvent(tx, { orderId, orderLineId: lineId, kind: next, byUserId: user.id });
    return next;
  });
  return NextResponse.json({ changed: kind !== null, events: await loadThreadEvents(orderId) });
}
