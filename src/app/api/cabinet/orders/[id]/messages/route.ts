import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CABINET_VISIBLE_ORDER_WHERE } from "@/lib/cabinetOrderScope";
import { getCustomerSessionUser } from "@/lib/auth";
import {
  clientMessageSchema,
  clientMessageUserInclude,
  serializeClientMessage,
} from "@/lib/clientMessages";
import { z } from "zod";
import { createClientMessageWithPhotos } from "@/lib/discussions/photosServer";
import { clientChatReceipt, markClientChatRead } from "@/lib/comments/readReceiptsDb";
import { lastMessageId, newestCreatedAt } from "@/lib/comments/readReceipts";

/** `through` / `seenThrough` from the client: the newest message on its screen. */
function parseCap(v: unknown): Date | null {
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v) : null;
}

/**
 * Cabinet (customer) side of the client-message channel. The customer can only
 * read/post on orders they own (`Order.clientId === user.studioCustomerId`).
 */
async function findOwnedOrder(orderId: string, studioCustomerId: string) {
  return prisma.order.findFirst({
    where: { id: orderId, clientId: studioCustomerId, ...CABINET_VISIBLE_ORDER_WHERE },
    select: { id: true },
  });
}

/**
 * GET — the chat of an own order. Staff authors come without names («Студия»).
 * - `?seen=1[&through=<iso>]`: the chat is on screen and looked at — read (badge)
 *   and the receipt watermark moves to the newest message shown.
 *   `?seen=0`: not on screen (below the fold) — nothing is marked read.
 *   No `seen` (old clients): read for the badge only, as before.
 * - `?receipt=1`: answers `{ messages, receipt: { messageId, seenAt } }` — when
 *   the studio first saw the client's last message. Never who.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCustomerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;
  const order = await findOwnedOrder(orderId, user.studioCustomerId!);
  if (!order) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const sp = request.nextUrl.searchParams;
  const seen = sp.get("seen");
  // Taken before the messages are loaded: a message committed meanwhile is never counted as read.
  const readAt = new Date();
  const messages = await prisma.clientMessage.findMany({
    where: { orderId },
    include: clientMessageUserInclude,
    orderBy: { createdAt: "asc" },
  });

  const dtos = messages.map((m) => serializeClientMessage(m, user.id, { hideStaffNames: true }));
  const wantReceipt = sp.get("receipt") === "1";
  const targetId = lastMessageId(dtos, (m) => !m.isStaff);
  const target = messages.find((m) => m.id === targetId) ?? null;
  const [, receipt] = await Promise.all([
    seen === "0"
      ? null
      : markClientChatRead(prisma, {
          orderId,
          userId: user.id,
          readAt,
          seenThrough: seen === "1" ? newestCreatedAt(messages, parseCap(sp.get("through"))) : null,
        }),
    wantReceipt ? clientChatReceipt(orderId, target, "staff") : null,
  ]);

  if (!wantReceipt) return NextResponse.json(dtos);
  return NextResponse.json({ messages: dtos, receipt });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCustomerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: orderId } = await params;
  const order = await findOwnedOrder(orderId, user.studioCustomerId!);
  if (!order) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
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

    await markClientChatRead(prisma, {
      orderId,
      userId: user.id,
      readAt: new Date(),
      seenThrough: seenCap && seenCap.getTime() <= message.createdAt.getTime() ? seenCap : null,
    });

    return NextResponse.json(serializeClientMessage(message, user.id, { hideStaffNames: true }), {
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
