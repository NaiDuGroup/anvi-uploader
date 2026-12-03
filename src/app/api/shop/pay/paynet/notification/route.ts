import { NextRequest, NextResponse } from "next/server";
import { runAfter } from "@/lib/runAfter";
import { paynetConfig } from "@/lib/shop/paynet";
import { handlePaynetNotification } from "@/lib/shop/paynetNotification";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Paynet → us: payment notification (the callback URL Paynet has on file
 * for the merchant, e.g. https://anvi.md/api/shop/pay/paynet/notification).
 * See `handlePaynetNotification`: 401 bad Hash, 400 not a notification, 503
 * Paynet off; any validly signed one → 200 at once, and the order is
 * settled after the answer (`after()`) from Paynet's own GET (paid 4 / 6
 * with the order total; FAIL → `failed` for the current attempt). If that
 * fails, the order page check (`?check=1`) and the daily reconcile cron
 * settle it. No cookies, no rate limit (the Hash keeps others out).
 */
export async function POST(request: NextRequest) {
  const cfg = paynetConfig();
  if (!cfg) return NextResponse.json({ error: "not_configured" }, { status: 503, headers: NO_STORE });

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400, headers: NO_STORE });
  }
  const { status, body, task } = handlePaynetNotification(raw, request.headers.get("hash"), cfg);
  if (task) runAfter(task);
  return NextResponse.json(body, { status, headers: NO_STORE });
}
