/**
 * In-memory `AskRepo` + a recording Telegram client for the unit tests of the bot questions
 * (no database, no Telegram). Test-only: imported by *.test.ts files.
 */
import type { BookTelegramClient } from "./client";
import { answeringSince, selectAskInvoices, type AskEntryInput, type AskInvoice, type AskNote, type AskRepo, type AskRow, type ClosedDraft } from "./asks";
import type { Button } from "./flow";
import type { TgData, TgMuteMode } from "./types";

export interface FakeEntry {
  id: string;
  kind: string;
  status: string;
  step: string;
  telegramUserId: string;
  senderName: string;
  chatId: string;
  messageId: number | null;
  askInvoiceId: string | null;
  data: TgData;
  submittedAt: Date | null;
  updatedAt: Date;
}

/**
 * `candidates` = the unpaid invoices since the start; the repo applies the same exclusions the
 * SQL does (muted, asked, reported, `inOrder` = in an active maib payment order) before the limit.
 */
export function fakeAskRepo(init: { since?: Date | null; candidates?: AskInvoice[]; muted?: string[]; inOrder?: string[] } = {}) {
  let since = init.since === undefined ? new Date("2026-12-01T00:00:00Z") : init.since;
  const entries: FakeEntry[] = [];
  const mutes = new Map<string, { mode: TgMuteMode; byName: string; name: string | null }>(
    (init.muted ?? []).map((idno) => [idno, { mode: "not_purchase" as TgMuteMode, byName: "x", name: null }]),
  );
  const candidates = [...(init.candidates ?? [])];
  const inOrder = new Set(init.inOrder ?? []);
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

  const addNote = (note: { supplierIdno: string; senderName: string; telegramUserId?: string; day: string; paySource?: TgData["paySource"]; status?: string }) => {
    const e: FakeEntry = {
      id: uuid(),
      kind: "purchase_note",
      status: note.status ?? "waiting_invoice",
      step: "summary",
      telegramUserId: note.telegramUserId ?? "200",
      senderName: note.senderName,
      chatId: "-100",
      messageId: null,
      askInvoiceId: null,
      data: { bought: true, supplierIdno: note.supplierIdno, supplierName: "SUP", paySource: note.paySource, paidDay: note.day, noInvoiceYet: true },
      submittedAt: new Date(`${note.day}T10:00:00Z`),
      updatedAt: new Date(),
    };
    entries.push(e);
    return e;
  };

  const toNote = (e: FakeEntry): AskNote => ({
    id: e.id,
    supplierIdno: e.data.supplierIdno!,
    senderName: e.senderName,
    telegramUserId: e.telegramUserId,
    paySource: e.data.paySource,
    day: e.data.paidDay!,
  });

  const clean = (d: TgData): TgData => JSON.parse(JSON.stringify(d)) as TgData;

  const repo: AskRepo = {
    async asksSince(now) {
      if (since) return { since, started: false };
      since = now;
      return { since: now, started: true };
    },
    async candidateInvoices(_since, limit) {
      const asked = new Set(entries.filter((e) => e.askInvoiceId).map((e) => e.askInvoiceId!));
      const reported = new Set(
        entries
          .filter((e) => e.kind === "purchase_paid" && ["pending", "processing", "confirmed"].includes(e.status))
          .map((e) => e.data.purchaseInvoiceId)
          .filter((v): v is string => !!v),
      );
      const open = candidates.filter((c) => !inOrder.has(c.id));
      const r = selectAskInvoices(open, { muted: new Set(mutes.keys()), asked, reported }, limit);
      return { invoices: r.ask, total: r.ask.length + r.rest };
    },
    async staleBuyerAsks(before) {
      return entries
        .filter((e) => e.kind === "invoice_ask" && e.status === "asking" && e.step === "ask_buyer")
        .filter((e) => (answeringSince({ data: e.data, updatedAt: e.updatedAt }) ?? Infinity) < before.getTime())
        .map((e) => ({ id: e.id, status: e.status, step: e.step, chatId: e.chatId, messageId: e.messageId, data: { ...e.data }, updatedAt: e.updatedAt }));
    },
    async waitingNotes(idnos) {
      return entries.filter((e) => e.kind === "purchase_note" && e.status === "waiting_invoice" && idnos.includes(e.data.supplierIdno ?? "")).map(toNote);
    },
    async notesInOpenAsks() {
      return new Set(entries.filter((e) => e.kind === "invoice_ask" && e.status === "asking" && e.data.noteId).map((e) => e.data.noteId!));
    },
    async createAsk({ chatId, invoice, noteId, text }) {
      if (entries.some((e) => e.askInvoiceId === invoice.id)) return null;
      const e: FakeEntry = {
        id: uuid(),
        kind: "invoice_ask",
        status: "asking",
        step: noteId ? "ask" : "ask_generic",
        telegramUserId: "0",
        senderName: "бот",
        chatId,
        messageId: null,
        askInvoiceId: invoice.id,
        data: clean({
          purchaseInvoiceId: invoice.id,
          supplierIdno: invoice.supplierIdno,
          supplierName: invoice.supplierName ?? undefined,
          invoiceNumber: invoice.document,
          amount: invoice.amount ?? undefined,
          issueDate: invoice.issueDate ?? undefined,
          noteId: noteId ?? undefined,
          askText: text,
        }),
        submittedAt: new Date(),
        updatedAt: new Date(),
      };
      entries.push(e);
      return e.id;
    },
    async setAskMessage(id, messageId) {
      entries.find((e) => e.id === id)!.messageId = messageId;
    },
    async dropAsk(id) {
      const i = entries.findIndex((e) => e.id === id);
      if (i >= 0) entries.splice(i, 1);
    },
    async findAsk(id) {
      const e = entries.find((x) => x.id === id && x.kind === "invoice_ask");
      if (!e) return null;
      const row: AskRow = { id: e.id, status: e.status, step: e.step, chatId: e.chatId, messageId: e.messageId, data: { ...e.data }, updatedAt: e.updatedAt };
      return row;
    },
    async claimAsk(id, fromSteps, patch) {
      const e = entries.find((x) => x.id === id && x.kind === "invoice_ask");
      if (!e) return false;
      const fromStatus = fromSteps.includes("done") ? e.status : "asking";
      if (e.status !== fromStatus || !fromSteps.includes(e.step)) return false;
      e.step = patch.step;
      if (patch.status) e.status = patch.status;
      if (patch.data) e.data = clean({ ...e.data, ...patch.data });
      e.updatedAt = new Date();
      return true;
    },
    async noteToPurchase(noteId, patch, at) {
      const e = entries.find((x) => x.id === noteId && x.kind === "purchase_note" && x.status === "waiting_invoice");
      if (!e) return false;
      e.kind = "purchase_paid";
      e.status = "pending";
      e.data = clean({ ...e.data, ...patch });
      e.submittedAt = e.submittedAt ?? at;
      return true;
    },
    async findNote(noteId) {
      const e = entries.find((x) => x.id === noteId);
      return e ? { ...toNote(e), status: e.status } : null;
    },
    async createPendingPurchase(input: AskEntryInput, at) {
      const e: FakeEntry = {
        id: uuid(),
        kind: "purchase_paid",
        status: "pending",
        step: "summary",
        telegramUserId: input.telegramUserId,
        senderName: input.senderName,
        chatId: input.chatId,
        messageId: null,
        askInvoiceId: null,
        data: clean(input.data),
        submittedAt: at,
        updatedAt: new Date(),
      };
      entries.push(e);
      return e.id;
    },
    async createPurchaseDraft(input: AskEntryInput) {
      const closed: ClosedDraft[] = [];
      for (const e of entries) {
        if (e.telegramUserId === input.telegramUserId && e.chatId === input.chatId && e.status === "draft") {
          e.status = "cancelled";
          closed.push({ id: e.id, askId: e.data.askId ?? null });
        }
      }
      const e: FakeEntry = {
        id: uuid(),
        kind: "purchase_paid",
        status: "draft",
        step: "b_photo",
        telegramUserId: input.telegramUserId,
        senderName: input.senderName,
        chatId: input.chatId,
        messageId: null,
        askInvoiceId: null,
        data: clean(input.data),
        submittedAt: null,
        updatedAt: new Date(),
      };
      entries.push(e);
      return { id: e.id, closed };
    },
    async mute({ idno, name, mode, byName }) {
      mutes.set(idno, { mode, byName, name });
    },
  };
  return { repo, entries, mutes, addNote, candidates, inOrder };
}

export interface ClientCall {
  method: "send" | "edit" | "answer" | "clear";
  chatId?: string | number;
  messageId?: number;
  text?: string;
  buttons?: string[];
  replyTo?: number;
}

/** Records every call; `sendMessageId` answers 500, 501, … (or null when `failSends`). */
export function recordingClient(opts: { failSends?: boolean } = {}) {
  const calls: ClientCall[] = [];
  let next = 500;
  const flat = (b?: Button[][]) => (b ?? []).flat().map((x) => x.data);
  const client: BookTelegramClient = {
    async sendMessage(chatId, text, buttons, o) {
      calls.push({ method: "send", chatId, text, buttons: flat(buttons), replyTo: o?.replyTo });
      return !opts.failSends;
    },
    async sendMessageId(chatId, text, buttons, o) {
      calls.push({ method: "send", chatId, text, buttons: flat(buttons), replyTo: o?.replyTo });
      return opts.failSends ? null : next++;
    },
    async editMessage(chatId, messageId, text, buttons) {
      calls.push({ method: "edit", chatId, messageId, text, buttons: flat(buttons) });
      return true;
    },
    async answerCallback(_id, text) {
      calls.push({ method: "answer", text });
    },
    async clearButtons(chatId, messageId) {
      calls.push({ method: "clear", chatId, messageId });
    },
    async downloadFile() {
      return null;
    },
    async getWebhookInfo() {
      return null;
    },
    async getMe() {
      return null;
    },
    async setWebhook() {
      return { ok: true, description: null };
    },
    async setMyCommands() {
      return { ok: true, description: null };
    },
    async setChatMenuButton() {
      return { ok: true, description: null };
    },
  };
  return { client, calls };
}
