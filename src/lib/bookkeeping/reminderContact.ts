/** «Контакты для напоминаний»: request body → row fields (pure, unit-tested). */
import { isReminderLang, MAX_REMINDER_EMAILS, normalizeMdPhone, parseEmails, type ReminderLang } from "./reminders";

export interface ContactFields {
  emails: string[];
  phone: string | null;
  contactName: string | null;
  language: ReminderLang | null;
  remindersPaused: boolean;
  pauseReason: string | null;
}

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
};

/** Errors: `invalid_email` (+ `invalid` list), `too_many_emails`, `invalid_phone`, `invalid_lang`. */
export function parseContactBody(
  body: unknown,
): ContactFields | { error: "invalid_email"; invalid: string[] } | { error: "too_many_emails" | "invalid_phone" | "invalid_lang" } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const { emails, invalid } = parseEmails(
    Array.isArray(b.emails) ? b.emails.filter((x): x is string => typeof x === "string") : typeof b.emails === "string" ? b.emails : "",
  );
  if (invalid.length > 0) return { error: "invalid_email", invalid: invalid.slice(0, 5) };
  if (emails.length > MAX_REMINDER_EMAILS) return { error: "too_many_emails" };
  const rawPhone = typeof b.phone === "string" ? b.phone.trim() : "";
  const phone = rawPhone ? normalizeMdPhone(rawPhone) : null;
  if (rawPhone && !phone) return { error: "invalid_phone" };
  const language = b.language === null || b.language === undefined || b.language === "" ? null : b.language;
  if (language !== null && !isReminderLang(language)) return { error: "invalid_lang" };
  const paused = b.remindersPaused === true;
  return {
    emails,
    phone,
    contactName: text(b.contactName, 120),
    language,
    remindersPaused: paused,
    pauseReason: paused ? text(b.pauseReason, 200) : null,
  };
}
