import { NextRequest, NextResponse } from "next/server";
import { RATE_LIMITS, clientIpFromHeaders, hitRateLimit } from "@/lib/rateLimit";
import { storeConsentLogEntry } from "@/lib/shop/analytics/consentLog";
import { CONSENT_LOG_MAX_BODY, parseConsentLogEntry } from "@/lib/shop/analytics/cookieConsent";
import { THIRD_PARTY_ON } from "@/lib/storefront/thirdPartyAnalytics";

function answer(status: number, headers: Record<string, string> = {}): NextResponse {
  return new NextResponse(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Sent by a page of this very site (browsers always set at least one of the two headers on a POST). */
function fromThisSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * Proof log of cookie consent: one row per consent given, changed or
 * withdrawn (a first refusal is never sent). No IP, user agent or account is
 * stored; the IP only feeds the shared rate limit counter. 204 = stored (or
 * stored before: the entry id makes a repeat harmless). Anything else: the
 * browser keeps the entry and tries again on the next page view.
 */
export async function POST(request: NextRequest) {
  if (!THIRD_PARTY_ON) return answer(404);
  if (!fromThisSite(request)) return answer(403);

  const limit = await hitRateLimit(RATE_LIMITS.shopConsent, clientIpFromHeaders(request.headers));
  if (!limit.allowed) return answer(429, { "Retry-After": String(limit.retryAfterSec) });

  if (Number(request.headers.get("content-length") ?? 0) > CONSENT_LOG_MAX_BODY) return answer(413);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > CONSENT_LOG_MAX_BODY) return answer(413);
    body = JSON.parse(text);
  } catch {
    return answer(400);
  }
  const entry = parseConsentLogEntry(body);
  if (!entry) return answer(400);

  try {
    await storeConsentLogEntry(entry);
  } catch (error) {
    console.error("[shop-consent] log failed:", error);
    return answer(500);
  }
  return answer(204);
}
