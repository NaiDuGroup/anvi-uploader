import { NextRequest, NextResponse } from "next/server";
import { discussionActorFor } from "@/lib/discussions/access";
import { discardPendingPhoto } from "@/lib/discussions/photosServer";
import { isDiscussionChannel, isOrderIdForKey } from "@/lib/discussions/photos";

/**
 * × on an uploaded but unsent draft photo: deletes the object and its pending
 * row. Only the uploader's own photo of this order + chat, and only while no
 * message has it (a sent photo is never touched here). Body: `{ orderId, channel, key }`.
 */
export async function POST(request: NextRequest) {
  let body: { orderId?: unknown; channel?: unknown; key?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { orderId, channel, key } = body;
  if (typeof orderId !== "string" || !isOrderIdForKey(orderId) || !isDiscussionChannel(channel) || typeof key !== "string") {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const actor = await discussionActorFor(orderId, channel);
  if (!actor.ok) {
    return NextResponse.json({ error: actor.status === 401 ? "Unauthorized" : "Not found" }, { status: actor.status });
  }
  const removed = await discardPendingPhoto({ orderId, channel, key, userId: actor.userId });
  return removed ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
