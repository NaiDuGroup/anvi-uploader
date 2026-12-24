import { NextResponse } from "next/server";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { loadReminderSettings, saveReminderSettings } from "@/lib/bookkeeping/reminderLoad";
import { cleanSenderName, isReminderLang, MAX_REMINDER_INTERVAL_DAYS } from "@/lib/bookkeeping/reminders";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";

export const runtime = "nodejs";

/** «Напоминания»: interval, default language, sender name (+ the company name it falls back to). */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  const [settings, profile] = await Promise.all([loadReminderSettings(), getOrCreateCompanyProfile()]);
  return NextResponse.json({ ...settings, companyName: profile.name });
}

/** `{ intervalDays: 1…90, defaultLang: ru|ro, senderName: string | null }` — super admin only. */
export async function PUT(request: Request) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const n = body.intervalDays;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_REMINDER_INTERVAL_DAYS) {
    return NextResponse.json({ error: "invalid_interval" }, { status: 400 });
  }
  if (!isReminderLang(body.defaultLang)) return NextResponse.json({ error: "invalid_lang" }, { status: 400 });
  if (body.senderName !== null && body.senderName !== undefined && typeof body.senderName !== "string") {
    return NextResponse.json({ error: "invalid_sender" }, { status: 400 });
  }
  try {
    const before = await loadReminderSettings();
    const saved = await saveReminderSettings({ intervalDays: n, defaultLang: body.defaultLang, senderName: cleanSenderName(body.senderName) });
    if (JSON.stringify(before) !== JSON.stringify(saved)) {
      await writeAudit(actorOf(g.user), {
        action: "reminder_settings_set",
        entityType: "accounting_settings",
        entityId: "default",
        details: { ...saved, previous: before },
      });
    }
    return NextResponse.json(saved);
  } catch (error) {
    console.error("PUT /api/admin/bookkeeping/reminder-settings:", error);
    return NextResponse.json({ error: "Failed to save" }, { status: 500 });
  }
}
