import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { RATE_LIMITS, clientIpFromHeaders, hitRateLimit, rateLimitResponseInit } from "@/lib/rateLimit";
import { loadShopOrderView, shopLineDescriber } from "@/lib/shop/orders";
import { syncPaynetOrderByToken } from "@/lib/shop/paynetSettle";
import { isShopPayOnDelivery } from "@/lib/shop/payOnDelivery";
import { parseShopLang } from "@/lib/storefront/i18n";
import { loadShopLineLabels } from "@/lib/storefront/lineLabelsServer";

const NO_STORE = { "Cache-Control": "no-store" };

/** `?check=1`: at most one Paynet status call per order every few seconds (per server instance). */
const PAYNET_CHECK_GAP_MS = 2500;
/** Last check per token: when, and whether a payment was at the bank (status 3) then. */
const lastPaynetCheck = new Map<string, { at: number; bankPending: boolean }>();

/** Settles a paid Paynet order; true while a payment of it is at the bank (status 3, any attempt). */
async function checkPaynet(token: string): Promise<boolean> {
  const now = Date.now();
  const last = lastPaynetCheck.get(token);
  if (last && last.at > now - PAYNET_CHECK_GAP_MS) return last.bankPending;
  if (lastPaynetCheck.size > 2000) lastPaynetCheck.clear();
  lastPaynetCheck.set(token, { at: now, bankPending: last?.bankPending ?? false });
  let bankPending = false;
  try {
    bankPending = (await syncPaynetOrderByToken(token)) === "bank_pending";
  } catch (e) {
    // Paynet unreachable: the page shows the stored state; the notification / cron settle it later.
    console.error("[shop-order] Paynet check failed:", e);
    bankPending = last?.bankPending ?? false;
  }
  lastPaynetCheck.set(token, { at: now, bankPending });
  return bankPending;
}

/**
 * Storefront order status for the holder of its secret token (no costs,
 * phone or email; the courier address and note are included). 404
 * for studio orders. `?lang=ro|ru` names the lines in that language from the
 * catalog (the text stored at checkout is the fallback). `?check=1` (the
 * order page on load and while it waits after Paynet) first asks Paynet
 * about every attempt of a pending Paynet order and settles it when paid;
 * `paymentPending: true` while one is at the bank (status 3). While «Оплата только
 * при получении» is on, unpaid orders come as `payOnDelivery` (no «Plătește»).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const staff = await getSessionUser();
  if (!staff) {
    const limit = await hitRateLimit(RATE_LIMITS.shopOrder, clientIpFromHeaders(request.headers));
    if (!limit.allowed) {
      const { body, init } = rateLimitResponseInit(limit);
      return NextResponse.json(body, init);
    }
  }
  const { token } = await params;
  const langParam = request.nextUrl.searchParams.get("lang");
  try {
    const bankPending = request.nextUrl.searchParams.get("check") === "1" ? await checkPaynet(token) : false;
    const lang = langParam ? parseShopLang(langParam) : null;
    const labels = lang ? await loadShopLineLabels(lang) : null;
    // «Оплата только при получении» on: no unpaid order is offered online payment.
    const payOnDelivery = await isShopPayOnDelivery();
    const view = await loadShopOrderView(token, labels && lang ? shopLineDescriber(labels, lang) : undefined, { payOnDelivery });
    if (!view) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
    // A payment at the bank (Paynet 3): the page explains it and offers «check again» instead of «Plătește».
    const body = bankPending && view.canPay ? { ...view, paymentPending: true } : view;
    return NextResponse.json(body, { headers: NO_STORE });
  } catch (error) {
    console.error("[shop-order] failed:", error);
    return NextResponse.json({ error: "order_failed" }, { status: 500, headers: NO_STORE });
  }
}
