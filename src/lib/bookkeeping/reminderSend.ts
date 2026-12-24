/**
 * «Напомнить»: one reminder for one company, after a person pressed the button.
 *
 * The server recomputes the debt (balance, overdue part, invoice list) and
 * refuses when the figures the admin saw have changed since; the editable text
 * is the only part the browser provides. E-mail: to the saved contact
 * addresses with the act of reconciliation attached, refused while the
 * provider is not configured, and a second e-mail to the same IDNO within an
 * hour needs a confirmation. WhatsApp / Viber / copied text are recorded once
 * the admin confirms they sent it. Every reminder is one «Журнал действий» entry.
 *
 * All I/O comes through `deps` (see `reminderSendDeps.ts`), so the rules are unit-tested.
 */
import type { AuditActor, AuditEntry } from "@/lib/settlements/audit";
import type { EmailAttachment, OutgoingEmail, SendResult } from "@/lib/email/send";
import type { SettlementPeriod } from "@/lib/settlements/types";
import type { CounterpartyContactDto, ReminderFactsResult } from "./reminderLoad";
import {
  buildActLine,
  buildReminderSubject,
  cleanReminderText,
  EMAIL_REPEAT_GUARD_MS,
  isReminderChannel,
  isReminderLang,
  sameFigures,
  type LastReminder,
  type ReminderBank,
  type ReminderChannel,
  type ReminderLang,
  type ReminderSettings,
  type ReminderStudio,
} from "./reminders";

export interface SendReminderDeps {
  loadFacts(idno: string, now: Date): Promise<ReminderFactsResult | null>;
  loadContact(idno: string): Promise<CounterpartyContactDto | null>;
  loadLastEmailAt(idno: string): Promise<Date | null>;
  loadSettings(): Promise<ReminderSettings>;
  loadParties(settings: ReminderSettings): Promise<{ bank: ReminderBank; studio: ReminderStudio; senderName: string }>;
  actPeriod(now: Date): Promise<{ from: string; to: string }>;
  renderAct(idno: string, period: SettlementPeriod, lang: ReminderLang): Promise<{ buffer: Uint8Array; file: { ascii: string } }>;
  emailConfigured(): boolean;
  sendEmail(mail: OutgoingEmail): Promise<SendResult>;
  writeAudit(actor: AuditActor | null, entry: AuditEntry): Promise<void>;
}

export interface SendReminderRequest {
  channel: ReminderChannel;
  lang: ReminderLang;
  text: string;
  /** Figures the admin saw (stale check only; never used as the amount). */
  expected: { balance: number; overdue: number };
  /** «Отправить ещё раз» after the one-hour warning. */
  confirmRecent: boolean;
}

export type SendReminderOutcome =
  | { ok: true; last: LastReminder; email?: { status: SendResult["status"]; recipients: string[] } }
  | { ok: false; status: number; error: string; lastEmailAt?: string };

/** Request body → validated request, or the 400 error code. */
export function parseSendReminderBody(body: unknown): SendReminderRequest | { error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isReminderChannel(b.channel)) return { error: "invalid_channel" };
  if (!isReminderLang(b.lang)) return { error: "invalid_lang" };
  const text = cleanReminderText(b.text);
  if (!text) return { error: "invalid_text" };
  const e = (b.expected && typeof b.expected === "object" ? b.expected : {}) as Record<string, unknown>;
  if (typeof e.balance !== "number" || typeof e.overdue !== "number" || !Number.isFinite(e.balance) || !Number.isFinite(e.overdue)) {
    return { error: "invalid_expected" };
  }
  return {
    channel: b.channel,
    lang: b.lang,
    text,
    expected: { balance: e.balance, overdue: e.overdue },
    confirmRecent: b.confirmRecent === true,
  };
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain letter: the text as typed (paragraphs, line breaks) + the act line. */
export function reminderEmailHtml(text: string, actLine: string, lang: ReminderLang): string {
  const paras = [...text.split(/\n{2,}/), actLine]
    .map((p) => `<p style="margin:0 0 14px">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827">${paras}</body></html>`;
}

export async function sendDebtReminder(
  input: { idno: string; req: SendReminderRequest; actor: AuditActor | null; now?: Date },
  deps: SendReminderDeps,
): Promise<SendReminderOutcome> {
  const now = input.now ?? new Date();
  const { idno, req } = input;

  const [result, contact] = await Promise.all([deps.loadFacts(idno, now), deps.loadContact(idno)]);
  if (!result || !result.owes) return { ok: false, status: 409, error: "nothing_owed" };
  const f = result.facts;
  if (!sameFigures(f, req.expected)) return { ok: false, status: 409, error: "numbers_changed" };
  if (contact?.remindersPaused) return { ok: false, status: 409, error: "paused" };

  const base = {
    channel: req.channel,
    lang: req.lang,
    balance: f.balance,
    overdue: f.overdue,
    invoices: f.invoices.map((i) => i.document ?? `${i.opening ? "opening " : ""}${i.date}`),
    text: req.text,
  };
  const entry = (action: "debt_reminder" | "debt_reminder_failed", details: Record<string, unknown>): AuditEntry => ({
    action,
    entityType: "counterparty",
    entityId: idno,
    counterpartyIdno: idno,
    amount: f.balance,
    details: { ...base, ...details },
  });
  const last = (channel: ReminderChannel): LastReminder => ({ at: now.toISOString(), channel, by: input.actor?.name ?? null });

  if (req.channel !== "email") {
    if ((req.channel === "whatsapp" || req.channel === "viber") && !contact?.phone) {
      return { ok: false, status: 400, error: "no_phone" };
    }
    const recipients = req.channel === "copy" ? [] : [`+${contact!.phone}`];
    await deps.writeAudit(input.actor, entry("debt_reminder", { recipients }));
    return { ok: true, last: last(req.channel) };
  }

  const emails = contact?.emails ?? [];
  if (emails.length === 0) return { ok: false, status: 400, error: "no_email" };
  if (!req.confirmRecent) {
    const prev = await deps.loadLastEmailAt(idno);
    if (prev && now.getTime() - prev.getTime() < EMAIL_REPEAT_GUARD_MS) {
      return { ok: false, status: 409, error: "recent_email", lastEmailAt: prev.toISOString() };
    }
  }
  if (!deps.emailConfigured()) return { ok: false, status: 409, error: "email_not_configured" };

  const settings = await deps.loadSettings();
  const [parties, period] = await Promise.all([deps.loadParties(settings), deps.actPeriod(now)]);
  let attachment: EmailAttachment;
  try {
    const act = await deps.renderAct(idno, { from: period.from, to: period.to }, req.lang);
    attachment = { filename: `${act.file.ascii}.pdf`, content: act.buffer };
  } catch (error) {
    console.error("debt reminder: act not rendered:", error);
    return { ok: false, status: 500, error: "act_failed" };
  }
  const actLine = buildActLine(req.lang, period.from, period.to);
  const sent = await deps.sendEmail({
    to: emails,
    subject: buildReminderSubject(req.lang, parties.senderName),
    text: `${req.text}\n\n${actLine}`,
    html: reminderEmailHtml(req.text, actLine, req.lang),
    template: "debt_reminder",
    lang: req.lang,
    fromName: parties.senderName,
    attachments: [attachment],
  });
  if (sent.status === "failed") {
    await deps.writeAudit(input.actor, entry("debt_reminder_failed", { recipients: emails, error: sent.error ?? null }));
    return { ok: false, status: 502, error: "email_failed" };
  }
  await deps.writeAudit(
    input.actor,
    entry("debt_reminder", { recipients: emails, emailStatus: sent.status, providerId: sent.providerId ?? null, act: period }),
  );
  return { ok: true, last: last("email"), email: { status: sent.status, recipients: emails } };
}
