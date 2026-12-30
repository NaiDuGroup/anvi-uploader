import type { Locale } from "@/lib/i18n";
import { dayDotMonth } from "@/lib/photoLab/labDates";
import { dayKeyOf } from "@/lib/shop/report/period";

/** Fired when the queue or a shipment changed: the menu badge reads its count again. */
export const LAB_COUNT_CHANGED_EVENT = "photo-lab-count-changed";

/** «04.01» of an instant, by the Chisinau calendar. */
export const labDay = (iso: string): string => dayDotMonth(dayKeyOf(new Date(iso)));

export function labDateTime(iso: string, locale: Locale): string {
  const intl = { ru: "ru-RU", ro: "ro-RO", en: "en-GB" }[locale];
  return new Date(iso).toLocaleString(intl, { timeZone: "Europe/Chisinau", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export interface LabPostResult {
  ok: boolean;
  /** Error code of the answer; null when there was no answer. */
  code: string | null;
  body: Record<string, unknown> | null;
}

export async function labPost(url: string, body?: unknown): Promise<LabPostResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const code = data?.code ?? data?.error;
    return { ok: res.ok, code: res.ok ? null : typeof code === "string" ? code : null, body: data };
  } catch {
    return { ok: false, code: null, body: null };
  }
}
