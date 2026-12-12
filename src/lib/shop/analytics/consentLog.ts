import "server-only";
import { corporateIpRetentionCutoff } from "@/lib/corporate/retention";
import { prisma } from "@/lib/prisma";
import { COOKIE_CONSENT_LOG_RETENTION_MONTHS, type ConsentLogEntry } from "./cookieConsent";

/** Append one change of consent; the same change sent again is ignored (the id is the browser's). */
export async function storeConsentLogEntry(e: ConsentLogEntry): Promise<void> {
  await prisma.shopCookieConsent.createMany({
    data: [
      {
        id: e.id,
        consentId: e.consentId,
        analytics: e.analytics,
        marketing: e.marketing,
        textVersion: e.textVersion,
        lang: e.lang,
        action: e.action,
      },
    ],
    skipDuplicates: true,
  });
}

/** Delete log rows older than {@link COOKIE_CONSENT_LOG_RETENTION_MONTHS} calendar months; returns how many. */
export async function pruneConsentLog(now: Date = new Date()): Promise<number> {
  const cutoff = corporateIpRetentionCutoff(now, COOKIE_CONSENT_LOG_RETENTION_MONTHS);
  const res = await prisma.shopCookieConsent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return res.count;
}
