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
import { loadClientChatReads } from "@/lib/comments/readReceiptsDb";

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
 * GET — the chat of an own order.
 * - `?seen=0`: the chat is not on screen (below the fold): the client's read
 *   mark stays where it was. Without it, loading = reading (as before).
 * - `?receipt=1`: answers `{ messages, receipt: { studioReadAt } }` — when the
 *   studio last read the chat. Never who: staff names stay hidden.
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

  const messages = await prisma.clientMessage.findMany({
    where: { orderId },
    include: clientMessageUserInclude,
    orderBy: { createdAt: "asc" },
  });

  if (request.nextUrl.searchParams.get("seen") !== "0") {
    await prisma.clientMessageRead.upsert({
      where: { orderId_userId: { orderId, userId: user.id } },
      update: { readAt: new Date() },
      create: { orderId, userId: user.id },
    });
  }

  const dtos = messages.map((m) => serializeClientMessage(m, user.id));
  if (request.nextUrl.searchParams.get("receipt") !== "1") return NextResponse.json(dtos);
  const { studioReadAt } = await loadClientChatReads(orderId);
  return NextResponse.json({ messages: dtos, receipt: { studioReadAt } });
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

    const created = await createClientMessageWithPhotos({ orderId, userId: user.id, text, attachments });
    if (!created.ok) {
      return NextResponse.json({ error: created.error }, { status: created.status });
    }
    const message = created.message;

    await prisma.clientMessageRead.upsert({
      where: { orderId_userId: { orderId, userId: user.id } },
      update: { readAt: new Date() },
      create: { orderId, userId: user.id },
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
