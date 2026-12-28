import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { RATE_LIMITS, clientIpFromHeaders, hitRateLimit, rateLimitResponseInit } from "@/lib/rateLimit";
import { accountThumbKey } from "@/lib/shop/account/data";
import { ACCOUNT_THUMB_MAX_BYTES } from "@/lib/shop/account/homeRules";
import { getShopCustomer } from "@/lib/shop/account/session";
import { readShopFileIfSmall } from "@/lib/shop/shopFiles";

const NO_STORE = { "Cache-Control": "no-store" };
const THUMB_PX = 480;
/** Largest picture opened (a small file may unpack to a huge one). */
const MAX_PIXELS = 150_000_000;

/**
 * `GET /api/shop/account/files/[id]/thumb` — a small WebP of one stored file
 * of the signed-in customer (`[id]`: its File row). 404 for anyone else's
 * file, a deleted one, a PDF or a file too big; kept only in this browser.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await getShopCustomer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  const limit = await hitRateLimit(RATE_LIMITS.shopFileThumb, clientIpFromHeaders(request.headers));
  if (!limit.allowed) {
    const { body, init } = rateLimitResponseInit(limit);
    return NextResponse.json(body, init);
  }
  const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  const key = await accountThumbKey(me.id, (await params).id);
  if (!key) return notFound();
  try {
    const got = await readShopFileIfSmall(key, ACCOUNT_THUMB_MAX_BYTES);
    if (!got || "tooBig" in got) return notFound();
    const webp = await sharp(got.bytes, { limitInputPixels: MAX_PIXELS, failOn: "none" })
      .rotate()
      .resize(THUMB_PX, THUMB_PX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return new NextResponse(new Uint8Array(webp), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=3600",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (e) {
    console.error("[shop-account-thumb] failed:", e);
    return notFound();
  }
}
