import { NextRequest, NextResponse } from "next/server";
import { CORPORATE_IP_RETENTION_MONTHS } from "@/lib/corporate/retention";
import { eraseOldCorporateRequestIps } from "@/lib/corporate/retentionJob";
import { pruneConsentLog } from "@/lib/shop/analytics/consentLog";
import { COOKIE_CONSENT_LOG_RETENTION_MONTHS } from "@/lib/shop/analytics/cookieConsent";
import { SHOP_EVENTS_RETENTION_DAYS } from "@/lib/shop/analytics/events";
import { pruneShopEvents } from "@/lib/shop/analytics/ingest";

/**
 * Daily storefront privacy retention (privacy policy «Cât timp păstrăm datele»):
 * delete funnel events older than 180 days («Statistică anonimă»), erase
 * the IP / user agent of «Pentru companii» requests older than 12 months and
 * delete cookie consent log rows older than 36 months. The jobs are
 * independent: one failing does not stop the others (its count is null and
 * the answer is 500, so the cron shows red).
 */
export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const run = async (name: string, job: (now: Date) => Promise<number>): Promise<number | null> => {
    try {
      return await job(now);
    } catch (error) {
      console.error(`[shop-events-retention] ${name} failed:`, error);
      return null;
    }
  };
  const deleted = await run("shop events", pruneShopEvents);
  const corporateIpsErased = await run("corporate request IPs", eraseOldCorporateRequestIps);
  const consentLogDeleted = await run("cookie consent log", pruneConsentLog);
  const ok = deleted != null && corporateIpsErased != null && consentLogDeleted != null;
  return NextResponse.json(
    {
      ok,
      deleted,
      retentionDays: SHOP_EVENTS_RETENTION_DAYS,
      corporateIpsErased,
      corporateIpRetentionMonths: CORPORATE_IP_RETENTION_MONTHS,
      consentLogDeleted,
      consentLogRetentionMonths: COOKIE_CONSENT_LOG_RETENTION_MONTHS,
    },
    { status: ok ? 200 : 500 },
  );
}

/** Vercel Cron invokes routes with GET; POST stays for manual runs. */
export { POST as GET };
