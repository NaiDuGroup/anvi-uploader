/**
 * «Напоминания о долгах»: server side (Prisma). Contacts per IDNO, the newest
 * reminder per IDNO (from «Журнал действий»), the settings, and the dialog's
 * context — the figures recomputed from the one settlements load.
 */
import type { CounterpartyContact } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { emailProviderConfigured } from "@/lib/email/send";
import { computeSettlementsReportFull } from "@/lib/settlements/load";
import { loadCutoverSettings } from "@/lib/settlements/cutoverLoad";
import { resolveStudioInfo } from "@/lib/studioInfo/studioInfo";
import { dayKeyOf } from "@/lib/shop/report/period";
import { sideOf } from "./debtBook";
import {
  contactSuggestions,
  isReminderLang,
  normalizeMdPhone,
  normalizeReminderSettings,
  pickLastReminders,
  reminderFacts,
  type ContactSuggestions,
  type LastReminder,
  type ReminderBank,
  type ReminderFacts,
  type ReminderLang,
  type ReminderSettings,
  type ReminderStudio,
} from "./reminders";

export const REMINDER_ACTION = "debt_reminder";

// ─── Settings ──────────────────────────────────────────────────────────────

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    return normalizeReminderSettings(await getOrCreateAccountingSettings());
  } catch (error) {
    console.error("reminders: settings not loaded:", error);
    return normalizeReminderSettings(null);
  }
}

export async function saveReminderSettings(s: ReminderSettings): Promise<ReminderSettings> {
  const v = normalizeReminderSettings({
    reminderIntervalDays: s.intervalDays,
    reminderDefaultLang: s.defaultLang,
    reminderSenderName: s.senderName,
  });
  const data = { reminderIntervalDays: v.intervalDays, reminderDefaultLang: v.defaultLang, reminderSenderName: v.senderName };
  await prisma.accountingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", productionCosts: {}, ...data },
    update: data,
  });
  invalidateAccountingSettings();
  return v;
}

// ─── Contacts ──────────────────────────────────────────────────────────────

export interface CounterpartyContactDto {
  idno: string;
  emails: string[];
  /** Digits with the country code. */
  phone: string | null;
  contactName: string | null;
  language: ReminderLang | null;
  remindersPaused: boolean;
  pauseReason: string | null;
  updatedAt: string;
  updatedByName: string | null;
}

export function contactDto(c: CounterpartyContact): CounterpartyContactDto {
  return {
    idno: c.idno,
    emails: c.emails,
    phone: normalizeMdPhone(c.phone),
    contactName: c.contactName,
    language: isReminderLang(c.language) ? c.language : null,
    remindersPaused: c.remindersPaused,
    pauseReason: c.pauseReason,
    updatedAt: c.updatedAt.toISOString(),
    updatedByName: c.updatedByName,
  };
}

export async function loadContact(idno: string): Promise<CounterpartyContactDto | null> {
  const c = await prisma.counterpartyContact.findUnique({ where: { idno } });
  return c ? contactDto(c) : null;
}

/** IDNOs whose reminders are on pause. */
export async function loadPausedIdnos(): Promise<Set<string>> {
  try {
    const rows = await prisma.counterpartyContact.findMany({ where: { remindersPaused: true }, select: { idno: true } });
    return new Set(rows.map((r) => r.idno));
  } catch (error) {
    console.error("reminders: paused list not loaded:", error);
    return new Set();
  }
}

/** Studio clients registered with this IDNO (their e-mail / phone / person prefill the form). */
export async function loadContactSuggestions(idno: string): Promise<ContactSuggestions> {
  const rows = await prisma.studioCustomer.findMany({
    where: { companyIdno: idno },
    select: { email: true, phone: true, personName: true },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
  return contactSuggestions(rows);
}

// ─── Reminder history ──────────────────────────────────────────────────────

/** Newest successful reminder per IDNO (all of them, or the given ones). */
export async function loadLastReminders(idnos?: readonly string[]): Promise<Map<string, LastReminder>> {
  try {
    const rows = await prisma.reconciliationAuditLog.findMany({
      where: { action: REMINDER_ACTION, counterpartyIdno: idnos ? { in: [...idnos] } : { not: null } },
      distinct: ["counterpartyIdno"],
      orderBy: [{ counterpartyIdno: "asc" }, { at: "desc" }],
      select: { counterpartyIdno: true, at: true, userName: true, details: true },
    });
    return pickLastReminders(rows);
  } catch (error) {
    console.error("reminders: history not loaded:", error);
    return new Map();
  }
}

export interface ReminderHistoryItem extends LastReminder {
  recipients: string[];
  lang: string | null;
  overdue: number | null;
}

async function loadHistory(idno: string): Promise<ReminderHistoryItem[]> {
  const rows = await prisma.reconciliationAuditLog.findMany({
    where: { action: REMINDER_ACTION, counterpartyIdno: idno },
    orderBy: { at: "desc" },
    take: 5,
    select: { counterpartyIdno: true, at: true, userName: true, details: true },
  });
  return rows.map((r) => {
    const last = pickLastReminders([r]).get(idno)!;
    const d = (r.details && typeof r.details === "object" ? r.details : {}) as Record<string, unknown>;
    return {
      ...last,
      recipients: Array.isArray(d.recipients) ? d.recipients.filter((x): x is string => typeof x === "string") : [],
      lang: typeof d.lang === "string" ? d.lang : null,
      overdue: typeof d.overdue === "number" ? d.overdue : null,
    };
  });
}

/** Time of the newest reminder e-mail to this IDNO (the one-hour guard). */
export async function loadLastEmailAt(idno: string): Promise<Date | null> {
  const row = await prisma.reconciliationAuditLog.findFirst({
    where: { action: REMINDER_ACTION, counterpartyIdno: idno, details: { path: ["channel"], equals: "email" } },
    orderBy: { at: "desc" },
    select: { at: true },
  });
  return row?.at ?? null;
}

// ─── Facts (recomputed: never taken from the browser) ──────────────────────

export interface ReminderFactsResult {
  facts: ReminderFacts;
  /** The party is on the client side of the book and owes us. */
  owes: boolean;
}

export async function loadReminderFacts(idno: string, now: Date = new Date()): Promise<ReminderFactsResult | null> {
  const { report, internals } = await computeSettlementsReportFull();
  const row = report.rows.find((r) => r.idno === idno);
  if (!row) return null;
  const facts = reminderFacts({
    row,
    open: internals.openSales.get(idno) ?? [],
    now,
    termDays: internals.paymentTermDays,
  });
  // A debt made only of invoices that look like duplicates is not asked for.
  return { facts, owes: sideOf(row) === "clients" && row.balance > 0.005 && facts.balance > 0.005 };
}

// ─── Company / studio data for the text ────────────────────────────────────

export async function loadReminderParties(settings: ReminderSettings): Promise<{
  bank: ReminderBank;
  studio: ReminderStudio;
  senderName: string;
}> {
  const profile = await getOrCreateCompanyProfile();
  const info = resolveStudioInfo(profile.studioInfo);
  const phones: string[] = [];
  for (const p of [info.mainPhone, ...info.contacts.filter((c) => c.purpose !== "platform").map((c) => c.phone)]) {
    const d = normalizeMdPhone(p);
    if (d && !phones.includes(d)) phones.push(d);
  }
  return {
    bank: { name: profile.name, fiscalCode: profile.fiscalCode, iban: profile.iban, bankName: profile.bankName },
    studio: { phones: phones.slice(0, 2), email: info.email?.trim() || null },
    senderName: settings.senderName ?? profile.name,
  };
}

// ─── Dialog context ────────────────────────────────────────────────────────

export interface ReminderContextResponse {
  idno: string;
  facts: ReminderFacts;
  owes: boolean;
  contact: CounterpartyContactDto | null;
  suggestions: ContactSuggestions;
  last: LastReminder | null;
  history: ReminderHistoryItem[];
  lastEmailAt: string | null;
  settings: ReminderSettings;
  bank: ReminderBank;
  studio: ReminderStudio;
  senderName: string;
  emailConfigured: boolean;
  /** Period of the attached act (`YYYY-MM-DD`). */
  actPeriod: { from: string; to: string };
  generatedAt: string;
}

export async function loadReminderContext(idno: string, now: Date = new Date()): Promise<ReminderContextResponse | null> {
  const [result, contact, suggestions, history, lastEmailAt, settings, cutover] = await Promise.all([
    loadReminderFacts(idno, now),
    loadContact(idno),
    loadContactSuggestions(idno),
    loadHistory(idno),
    loadLastEmailAt(idno),
    loadReminderSettings(),
    loadCutoverSettings(),
  ]);
  if (!result) return null;
  const parties = await loadReminderParties(settings);
  return {
    idno,
    facts: result.facts,
    owes: result.owes,
    contact,
    suggestions,
    last: history[0] ? { at: history[0].at, channel: history[0].channel, by: history[0].by } : null,
    history,
    lastEmailAt: lastEmailAt?.toISOString() ?? null,
    settings,
    ...parties,
    emailConfigured: emailProviderConfigured(),
    actPeriod: { from: cutover.startDate, to: dayKeyOf(now) },
    generatedAt: now.toISOString(),
  };
}
