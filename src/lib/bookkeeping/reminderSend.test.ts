import { describe, expect, it, vi } from "vitest";
import type { AuditEntry } from "@/lib/settlements/audit";
import type { OutgoingEmail, SendResult } from "@/lib/email/send";
import type { CounterpartyContactDto, ReminderFactsResult } from "./reminderLoad";
import { parseSendReminderBody, reminderEmailHtml, sendDebtReminder, type SendReminderDeps, type SendReminderRequest } from "./reminderSend";

const IDNO = "1003600012345";
const NOW = new Date("2026-12-25T08:00:00.000Z");
const ACTOR = { id: "u1", name: "Ana" };

const FACTS: ReminderFactsResult = {
  owes: true,
  facts: {
    idno: IDNO,
    name: "Floare SRL",
    balance: 3500,
    overdue: 3000,
    termDays: 14,
    invoices: [{ document: "EBN000123", date: "2026-11-01", amount: 3000, remainder: 3000, opening: false, daysOverdue: 40, dueDate: "2026-11-15" }],
    notDue: { count: 1, total: 500 },
  },
};

const CONTACT: CounterpartyContactDto = {
  idno: IDNO,
  emails: ["buh@floare.md", "office@floare.md"],
  phone: "37379545631",
  contactName: "Maria",
  language: "ro",
  remindersPaused: false,
  pauseReason: null,
  updatedAt: NOW.toISOString(),
  updatedByName: "Ana",
};

function setup(over: Partial<{
  facts: ReminderFactsResult | null;
  contact: CounterpartyContactDto | null;
  lastEmailAt: Date | null;
  configured: boolean;
  send: SendResult;
  renderFails: boolean;
}> = {}) {
  const audits: Array<{ actor: unknown; entry: AuditEntry }> = [];
  const mails: OutgoingEmail[] = [];
  const renderAct = vi.fn(async () => {
    if (over.renderFails) throw new Error("pdf");
    return { buffer: new Uint8Array([37, 80, 68, 70]), file: { ascii: "act-sverki-floare-1003600012345" } };
  });
  const deps: SendReminderDeps = {
    loadFacts: async () => ("facts" in over ? over.facts! : FACTS),
    loadContact: async () => ("contact" in over ? over.contact! : CONTACT),
    loadLastEmailAt: async () => over.lastEmailAt ?? null,
    loadSettings: async () => ({ intervalDays: 7, defaultLang: "ru", senderName: null }),
    loadParties: async () => ({
      bank: { name: "ANVI", fiscalCode: "1", iban: "MD1", bankName: "MAIB" },
      studio: { phones: [], email: null },
      senderName: "ANVI Studio",
    }),
    actPeriod: async () => ({ from: "2026-01-01", to: "2026-12-25" }),
    renderAct,
    emailConfigured: () => over.configured ?? true,
    sendEmail: async (m) => {
      mails.push(m);
      return over.send ?? { provider: "resend", status: "sent", providerId: "re_1" };
    },
    writeAudit: async (actor, entry) => {
      audits.push({ actor, entry });
    },
  };
  return { deps, audits, mails, renderAct };
}

const req = (r: Partial<SendReminderRequest> = {}): SendReminderRequest => ({
  channel: "whatsapp",
  lang: "ro",
  text: "Bună ziua! Datoria 3 500,00 MDL.",
  expected: { balance: 3500, overdue: 3000 },
  confirmRecent: false,
  ...r,
});

const run = (r: SendReminderRequest, s: ReturnType<typeof setup>) => sendDebtReminder({ idno: IDNO, req: r, actor: ACTOR, now: NOW }, s.deps);

describe("parseSendReminderBody", () => {
  it("accepts a valid body and refuses bad channel / language / text / figures", () => {
    expect(parseSendReminderBody({ channel: "viber", lang: "ru", text: " Hi ", expected: { balance: 1, overdue: 0 } })).toEqual({
      channel: "viber",
      lang: "ru",
      text: "Hi",
      expected: { balance: 1, overdue: 0 },
      confirmRecent: false,
    });
    expect(parseSendReminderBody({ channel: "sms", lang: "ru", text: "x", expected: { balance: 1, overdue: 0 } })).toEqual({ error: "invalid_channel" });
    expect(parseSendReminderBody({ channel: "copy", lang: "en", text: "x", expected: { balance: 1, overdue: 0 } })).toEqual({ error: "invalid_lang" });
    expect(parseSendReminderBody({ channel: "copy", lang: "ru", text: "x".repeat(4001), expected: { balance: 1, overdue: 0 } })).toEqual({ error: "invalid_text" });
    expect(parseSendReminderBody({ channel: "copy", lang: "ru", text: "x", expected: { balance: "1", overdue: 0 } })).toEqual({ error: "invalid_expected" });
    expect(parseSendReminderBody(null)).toEqual({ error: "invalid_channel" });
  });
});

describe("sendDebtReminder: the server recomputes", () => {
  it("refuses when the figures changed since the dialog was opened (a payment came in)", async () => {
    const s = setup();
    expect(await run(req({ expected: { balance: 5000, overdue: 3000 } }), s)).toEqual({ ok: false, status: 409, error: "numbers_changed" });
    expect(s.audits).toEqual([]);
  });

  it("refuses when the company owes nothing now, or is unknown", async () => {
    expect(await run(req(), setup({ facts: { ...FACTS, owes: false } }))).toMatchObject({ status: 409, error: "nothing_owed" });
    expect(await run(req(), setup({ facts: null }))).toMatchObject({ status: 409, error: "nothing_owed" });
  });

  it("refuses a paused company", async () => {
    const s = setup({ contact: { ...CONTACT, remindersPaused: true, pauseReason: "суд" } });
    expect(await run(req(), s)).toMatchObject({ status: 409, error: "paused" });
    expect(s.audits).toEqual([]);
  });

  it("journal amounts come from the server's figures, never from the browser", async () => {
    const s = setup();
    const out = await run(req({ channel: "copy" }), s);
    expect(out).toEqual({ ok: true, last: { at: NOW.toISOString(), channel: "copy", by: "Ana" } });
    expect(s.audits).toHaveLength(1);
    expect(s.audits[0]!.entry).toMatchObject({
      action: "debt_reminder",
      counterpartyIdno: IDNO,
      amount: 3500,
      details: { channel: "copy", lang: "ro", balance: 3500, overdue: 3000, invoices: ["EBN000123"], recipients: [] },
    });
    expect(s.audits[0]!.actor).toEqual(ACTOR);
  });
});

describe("sendDebtReminder: WhatsApp / Viber", () => {
  it("records one entry with the phone", async () => {
    const s = setup();
    expect(await run(req({ channel: "viber" }), s)).toMatchObject({ ok: true, last: { channel: "viber" } });
    expect(s.audits[0]!.entry.details).toMatchObject({ channel: "viber", recipients: ["+37379545631"], text: "Bună ziua! Datoria 3 500,00 MDL." });
    expect(s.mails).toEqual([]);
  });

  it("needs a phone", async () => {
    const s = setup({ contact: { ...CONTACT, phone: null } });
    expect(await run(req({ channel: "whatsapp" }), s)).toEqual({ ok: false, status: 400, error: "no_phone" });
    expect(await run(req({ channel: "whatsapp" }), setup({ contact: null }))).toMatchObject({ error: "no_phone" });
  });
});

describe("sendDebtReminder: e-mail", () => {
  it("sends to all contact addresses with the act attached and records it", async () => {
    const s = setup();
    const out = await run(req({ channel: "email" }), s);
    expect(out).toEqual({
      ok: true,
      last: { at: NOW.toISOString(), channel: "email", by: "Ana" },
      email: { status: "sent", recipients: ["buh@floare.md", "office@floare.md"] },
    });
    expect(s.renderAct).toHaveBeenCalledWith(IDNO, { from: "2026-01-01", to: "2026-12-25" }, "ro");
    const m = s.mails[0]!;
    expect(m.to).toEqual(["buh@floare.md", "office@floare.md"]);
    expect(m.subject).toBe("ANVI Studio — act de verificare și memento de plată");
    expect(m.fromName).toBe("ANVI Studio");
    expect(m.template).toBe("debt_reminder");
    expect(m.attachments).toEqual([{ filename: "act-sverki-floare-1003600012345.pdf", content: new Uint8Array([37, 80, 68, 70]) }]);
    expect(m.text).toBe("Bună ziua! Datoria 3 500,00 MDL.\n\nÎn anexă — actul de verificare a decontărilor pentru perioada 01.01.2026 – 25.12.2026.");
    expect(s.audits[0]!.entry).toMatchObject({
      action: "debt_reminder",
      details: { channel: "email", recipients: ["buh@floare.md", "office@floare.md"], emailStatus: "sent", providerId: "re_1" },
    });
  });

  it("needs an address", async () => {
    expect(await run(req({ channel: "email" }), setup({ contact: { ...CONTACT, emails: [] } }))).toEqual({ ok: false, status: 400, error: "no_email" });
  });

  it("one-hour guard: a second e-mail needs a confirmation", async () => {
    const recent = new Date(NOW.getTime() - 20 * 60_000);
    const s = setup({ lastEmailAt: recent });
    expect(await run(req({ channel: "email" }), s)).toEqual({ ok: false, status: 409, error: "recent_email", lastEmailAt: recent.toISOString() });
    expect(s.mails).toEqual([]);
    expect(await run(req({ channel: "email", confirmRecent: true }), s)).toMatchObject({ ok: true });
    expect(s.mails).toHaveLength(1);
    // Older than an hour: no question asked.
    const s2 = setup({ lastEmailAt: new Date(NOW.getTime() - 61 * 60_000) });
    expect(await run(req({ channel: "email" }), s2)).toMatchObject({ ok: true });
    // WhatsApp right after an e-mail is fine.
    expect(await run(req({ channel: "whatsapp" }), setup({ lastEmailAt: recent }))).toMatchObject({ ok: true });
  });

  it("refused while the provider is not configured (nothing logged as a reminder)", async () => {
    const s = setup({ configured: false });
    expect(await run(req({ channel: "email" }), s)).toEqual({ ok: false, status: 409, error: "email_not_configured" });
    expect(s.mails).toEqual([]);
    expect(s.audits).toEqual([]);
  });

  it("a provider failure is journaled as debt_reminder_failed (not a reminder)", async () => {
    const s = setup({ send: { provider: "resend", status: "failed", error: "403 domain not verified" } });
    expect(await run(req({ channel: "email" }), s)).toEqual({ ok: false, status: 502, error: "email_failed" });
    expect(s.audits.map((a) => a.entry.action)).toEqual(["debt_reminder_failed"]);
    expect(s.audits[0]!.entry.details).toMatchObject({ error: "403 domain not verified" });
  });

  it("act rendering failure: nothing sent", async () => {
    const s = setup({ renderFails: true });
    expect(await run(req({ channel: "email" }), s)).toEqual({ ok: false, status: 500, error: "act_failed" });
    expect(s.mails).toEqual([]);
  });

  it("HTML escapes the admin's text", () => {
    const html = reminderEmailHtml("Hi <b>x</b> & co\nline 2\n\npara", "Act", "ru");
    expect(html).toContain("Hi &lt;b&gt;x&lt;/b&gt; &amp; co<br>line 2</p><p style=\"margin:0 0 14px\">para</p>");
    expect(html).toContain(">Act</p>");
  });
});
