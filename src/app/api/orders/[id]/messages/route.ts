import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import {
  clientMessageSchema,
  clientMessageUserInclude,
  serializeClientMessage,
} from "@/lib/clientMessages";
import { z } from "zod";
import { createClientMessageWithPhotos } from "@/lib/discussions/photosServer";
import { clientChatReceipt, markClientChatRead, orderClientHasCabinet } from "@/lib/comments/readReceiptsDb";
import { lastMessageId, newestCreatedAt } from "@/lib/comments/readReceipts";

/** `through` / `seenThrough` from the client: the newest message on its screen. */
function parseCap(v: unknown): Date | null {
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v) : null;
}

/**
 * Staff side of the client-message channel. Separate from the internal
 * `Comment` thread — these messages are visible to the order's client in their
 * cabinet. Auth is staff-only (admin / superadmin / workshop).
 *
 * - `?seen=1[&through=<iso>]`: someone is looking at the chat — besides the
 *   unread badge, the receipt watermark moves to the newest message shown.
 *   `?seen=0`: the panel is not looked at — nothing is marked read.
 *   No `seen` (old clients): only the unread badge, as before.
 * - `?receipt=1`: answers `{ messages, receipt, readBefore }`; `receipt` = when
 *   the client first saw the last studio message (`null` when the client has no
 *   cabinet), `readBefore` = the reader's watermark before this load («Новое»).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;
  const sp = request.nextUrl.searchParams;
  const seen = sp.get("seen");

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const wantReceipt = sp.get("receipt") === "1";
  const [messages, myRead] = await Promise.all([
    prisma.clientMessage.findMany({
      where: { orderId },
      include: clientMessageUserInclude,
      orderBy: { createdAt: "asc" },
    }),
    wantReceipt
      ? prisma.clientMessageRead.findUnique({ where: { orderId_userId: { orderId, userId: user.id } }, select: { readAt: true } })
      : Promise.resolve(null),
  ]);

  const dtos = messages.map((m) => serializeClientMessage(m, user.id));
  const targetId = lastMessageId(dtos, (m) => m.isStaff);
  const target = messages.find((m) => m.id === targetId) ?? null;
  // Up to the newest message of this answer, never up to the clock: one that is still being saved is not read.
  const newest = newestCreatedAt(messages);
  const [, receipt, hasCabinet] = await Promise.all([
    seen === "0" || !newest
      ? null
      : markClientChatRead(prisma, {
          orderId,
          userId: user.id,
          readTo: newest,
          at: new Date(),
          seenThrough: seen === "1" ? newestCreatedAt(messages, parseCap(sp.get("through"))) : null,
        }),
    wantReceipt ? clientChatReceipt(orderId, target, "customer") : null,
    wantReceipt ? orderClientHasCabinet(orderId) : false,
  ]);

  if (!wantReceipt) return NextResponse.json(dtos);
  return NextResponse.json({ messages: dtos, receipt: hasCabinet ? receipt : null, readBefore: myRead?.readAt ?? null });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  try {
    const body = await request.json();
    const { text, attachments } = clientMessageSchema.parse(body);
    // The newest message that was on the writer's screen (they saw the chat up to it).
    const seenCap = parseCap((body as { seenThrough?: unknown })?.seenThrough);

    const created = await createClientMessageWithPhotos({ orderId, userId: user.id, text, attachments });
    if (!created.ok) {
      return NextResponse.json({ error: created.error }, { status: created.status });
    }
    const message = created.message;

    // Read up to what was on the writer's screen: a client's message that came meanwhile stays unread.
    const seenThrough = seenCap && seenCap.getTime() <= message.createdAt.getTime() ? seenCap : null;
    await markClientChatRead(prisma, {
      orderId,
      userId: user.id,
      readTo: seenThrough ?? message.createdAt,
      at: new Date(),
      seenThrough,
    });

    return NextResponse.json(serializeClientMessage(message, user.id), {
      status: 201,
    });
  } catch (error) {
    console.error("Failed to create client message:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to create message" },
      { status: 500 },
    );
  }
}
