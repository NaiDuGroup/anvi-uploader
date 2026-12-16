import { NextRequest, NextResponse } from "next/server";
import { nanoid } from "nanoid";
import { getPresignedUploadUrl } from "@/lib/r2";
import { RATE_LIMITS, hitRateLimit, rateLimitResponseInit } from "@/lib/rateLimit";
import { recordPendingPhoto } from "@/lib/discussions/photosServer";
import { discussionActorFor } from "@/lib/discussions/access";
import {
  buildDiscussionPhotoKey,
  checkDiscussionPhoto,
  isDiscussionChannel,
  isOrderIdForKey,
} from "@/lib/discussions/photos";

const isLocalDev = process.env.R2_ACCOUNT_ID === "local-dev";

/**
 * Presigned PUT for one chat photo: `discussions/<orderId>/<channel>/…`
 * (no lifecycle rule — kept for good). Body: `{ orderId, channel, contentType, fileSize, fileName? }`.
 * Staff: any order, both channels. A cabinet client: own order, client chat only.
 * The key is built here; the size and type are signed into the URL.
 */
export async function POST(request: NextRequest) {
  let body: { orderId?: unknown; channel?: unknown; contentType?: unknown; fileSize?: unknown; fileName?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const { orderId, channel } = body;
  if (typeof orderId !== "string" || !isOrderIdForKey(orderId) || !isDiscussionChannel(channel)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const photo = checkDiscussionPhoto(body.contentType, body.fileSize);
  if (!photo.ok) return NextResponse.json({ error: photo.error }, { status: photo.status });

  const actor = await discussionActorFor(orderId, channel);
  if (!actor.ok) {
    return NextResponse.json({ error: actor.status === 401 ? "Unauthorized" : "Not found" }, { status: actor.status });
  }
  if (actor.kind === "customer") {
    // Per client account: 60 photos / 10 min.
    const limit = await hitRateLimit(RATE_LIMITS.discussionPhotoUpload, `user:${actor.userId}`);
    if (!limit.allowed) {
      const { body: errBody, init } = rateLimitResponseInit(limit);
      return NextResponse.json(errBody, init);
    }
  }

  try {
    const key = buildDiscussionPhotoKey({ orderId, channel, mime: photo.mime, now: Date.now(), id: nanoid(12) });
    // Pending until a message takes it; × or the daily cron removes it otherwise.
    await recordPendingPhoto({
      orderId,
      channel,
      key,
      fileName: typeof body.fileName === "string" ? body.fileName : "photo",
      mime: photo.mime,
      size: photo.size,
      uploadedById: actor.userId,
    });
    if (isLocalDev) {
      const host = request.headers.get("host") ?? "localhost:3000";
      const protocol = request.headers.get("x-forwarded-proto") ?? "http";
      return NextResponse.json({
        uploadUrl: `${protocol}://${host}/api/upload-url?key=${encodeURIComponent(key)}`,
        key,
        contentType: photo.mime,
      });
    }
    const uploadUrl = await getPresignedUploadUrl(key, photo.mime, "uploads", { contentLength: photo.size });
    return NextResponse.json({ uploadUrl, key, contentType: photo.mime });
  } catch (error) {
    console.error("discussion photo upload url failed:", error);
    return NextResponse.json({ error: "Failed to generate upload URL" }, { status: 500 });
  }
}
