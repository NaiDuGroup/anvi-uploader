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
import { loadClientChatReads } from "@/lib/comments/readReceiptsDb";

/**
 * Staff side of the client-message channel. Separate from the internal
 * `Comment` thread — these messages are visible to the order's client in their
 * cabinet. Auth is staff-only (admin / superadmin / workshop).
 *
 * `?receipt=1` answers `{ messages, receipt: { clientReadAt } }` — when the
 * client last read the chat («Прочитано клиентом · 14:05»).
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

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order || order.deletedAt) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const messages = await prisma.clientMessage.findMany({
    where: { orderId },
    include: clientMessageUserInclude,
    orderBy: { createdAt: "asc" },
  });

  await prisma.clientMessageRead.upsert({
    where: { orderId_userId: { orderId, userId: user.id } },
    update: { readAt: new Date() },
    create: { orderId, userId: user.id },
  });

  const dtos = messages.map((m) => serializeClientMessage(m, user.id));
  if (request.nextUrl.searchParams.get("receipt") !== "1") return NextResponse.json(dtos);
  const { clientReadAt } = await loadClientChatReads(orderId);
  return NextResponse.json({ messages: dtos, receipt: { clientReadAt } });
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
