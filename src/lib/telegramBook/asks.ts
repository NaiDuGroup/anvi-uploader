/**
 * The bot writes first: «🧾 Новая фактура: … Кто покупал и как платили?» in the staff group about
 * every new purchase e-Factura (stage 2). All IO is injected (`AskRepo`, the Telegram client), so
 * the selection, the note matching and every answer are unit-tested without Telegram or a DB.
 *
 * Run (after the nightly purchases sync, inside its time budget, never failing it):
 * not configured → nothing; first configured run → only stores the feature start (the history is
 * never asked); then up to {@link ASK_CAP} questions, oldest invoice first, one extra line when more
 * wait («И ещё N…», they are asked next run).
 *
 * A question is an `invoice_ask` entry: status `asking` until answered. Its `step` is the claim key
 * of the answers (a second press finds the step moved on and gets «Уже ответили»):
 *  ask (note match shown) → [Да] note becomes a pending purchase | [Нет] → ask_generic;
 *  ask_generic → [Я покупал] ask_buyer | [Это не покупка] answered (+ «Больше не спрашивать?»)
 *              | [Всегда перечислением] answered + mute + pending transfer;
 *  ask_buyer → method: transfer → pending at once; card / cash / own → a draft of the presser at
 *              the photo step (the usual draft machinery takes the photo; «Без фото» sends it).
 * Every answer edits the question: buttons gone, «— ответил <имя>: <способ>» appended.
 * Nothing changes a balance before the owner's «Верно».
 *
 * «— отвечает X…» never sticks: the question is open again (generic buttons, the message edited
 * back) when X's draft is dropped for any reason (cancel, a menu button, 24 h stale, a draft for
 * another question) — and when X did not move on within {@link ASK_BUYER_TIMEOUT_MS} (2 h from
 * «Я покупал», again from the payment way picked): on the next press on that question or the next run.
 *
 * Selection happens in the database (`candidateInvoices`): already asked, muted suppliers,
 * reported in the bot, in a maib payment order, paid — all left out in the query itself, so
 * nothing excluded can fill the window and silence the questions.
 */
import { chisinauToday } from "@/lib/purchasing/paperInvoiceCore";
import { pluralRu } from "@/lib/settlements/plural";
import { bookBotToken, bookChatId } from "./config";
import type { BookTelegramClient } from "./client";
import { tagButtons } from "./buttons";
import { ask, PAY_SOURCE_BUTTON_TEXT, TEXT, type Button, type FlowEntry, type FlowLookups } from "./flow";
import { shiftDay } from "./parse";
import { addressRu, dayRu, formatLei, PAY_SOURCE_LOWER_RU, type TgBotUser, type TgData, type TgMuteMode, type TgPaySource } from "./types";

type Env = Readonly<Record<string, string | undefined>>;

/** Questions per run; the rest wait for the next run. */
export const ASK_CAP = 10;
/** «— отвечает X…» longer than this (no payment way / no «Отправить») → the question opens again. */
export const ASK_BUYER_TIMEOUT_MS = 2 * 60 * 60 * 1000;
/** A «🛒 Купил» note matches an invoice issued up to 3 days before … 14 days after the purchase. */
export const NOTE_DAYS_BEFORE_ISSUE = 14;
export const NOTE_DAYS_AFTER_ISSUE = 3;

export const ASK_TEXT = {
  question: (supplier: string, amount: number | null, document: string, issueDate: string | null) =>
    `🧾 Новая фактура: ${supplier}, ${formatLei(amount)}, № ${document} от ${dayRu(issueDate)}. Кто покупал и как платили?`,
  noteGuess: (name: string, day: string, source: TgPaySource | undefined) =>
    `Похоже, это покупка ${name} от ${dayRu(day)}${source ? `, ${PAY_SOURCE_LOWER_RU[source]}` : ""} — верно?`,
  overflow: (n: number) => `И ещё ${n} ${pluralRu(n, "новая фактура", "новые фактуры", "новых фактур")} — спрошу позже, список на странице «Из Telegram»`,
  answered: (name: string, what: string) => `— ответил ${name}: ${what}`,
  answering: (name: string) => `— отвечает ${name}…`,
  closed: "— вопрос закрыт владельцем",
  already: "Уже ответили",
  busy: (name: string) => `Уже отвечает ${name}`,
  expired: "Прошло больше 2 часов — вопрос снова открыт. Нажмите «🙋 Я покупал» ещё раз.",
  failedSends: (n: number) => `вопросы в Telegram не отправлены: ${n}`,
  noteGone: "Эта покупка уже не ждёт фактуру — выберите вариант ниже.",
  method: "как платили?",
  mute: (supplier: string) => `Больше не спрашивать про ${supplier}?`,
  muted: (supplier: string) => `Больше не спрашиваю про ${supplier}.`,
  keep: (supplier: string) => `Хорошо, про ${supplier} буду спрашивать.`,
  recorded: "Записано. Владелец проверит.",
  whatNote: (name: string, source: TgPaySource | undefined) => `да, покупка ${name}${source ? `, ${PAY_SOURCE_LOWER_RU[source]}` : ""}`,
  whatNotPurchase: "это не покупка",
  whatAlwaysTransfer: "всегда перечислением",
} as const;

// ── Data ────────────────────────────────────────────────────────────────────

export interface AskInvoice {
  id: string;
  supplierIdno: string;
  supplierName: string | null;
  document: string;
  amount: number | null;
  /** YYYY-MM-DD (Chișinău). */
  issueDate: string | null;
}

export interface AskNote {
  id: string;
  supplierIdno: string;
  senderName: string;
  telegramUserId: string;
  paySource?: TgPaySource;
  /** YYYY-MM-DD: the day of the purchase. */
  day: string;
}

export interface AskRow {
  id: string;
  status: string;
  step: string;
  chatId: string;
  messageId: number | null;
  data: TgData;
  /** Last change of the row (the «Я покупал» time of questions stuck before `answeringAt` existed). */
  updatedAt?: Date;
}

/** A draft `createPurchaseDraft` closed to make room (one open draft per person in the group). */
export interface ClosedDraft {
  id: string;
  /** The question it answered, if any (reopened). */
  askId: string | null;
}

/** A purchase entry an answer creates (`pending`, or a `draft` of the presser at the photo step). */
export interface AskEntryInput {
  telegramUserId: string;
  senderName: string;
  chatId: string;
  data: TgData;
}

export interface AskRepo {
  /** The feature start; `started` = stored just now (first configured run: ask nothing). */
  asksSince(now: Date): Promise<{ since: Date; started: boolean }>;
  /**
   * Invoices to ask about, oldest first, at most `limit`, and how many there are in all. Live
   * e-Factura purchase invoices first seen since `since` (not paper / historical, XML read), and —
   * in the query itself — not cash / receipt-marked, no confirmed payment, no transfer mark, not
   * in an active maib payment order, not asked yet, supplier not muted, not reported in the bot.
   */
  candidateInvoices(since: Date, limit: number): Promise<{ invoices: AskInvoice[]; total: number }>;
  /** Open questions in `ask_buyer` whose «Я покупал» (or last step) is older than `before`. */
  staleBuyerAsks(before: Date): Promise<AskRow[]>;
  /** «🛒 Купил» notes waiting for an invoice of these suppliers. */
  waitingNotes(idnos: string[]): Promise<AskNote[]>;
  /** Notes already offered by a question still open. */
  notesInOpenAsks(): Promise<Set<string>>;
  /** Stores a question; null when this invoice already has one (unique). */
  createAsk(input: { chatId: string; invoice: AskInvoice; noteId: string | null; text: string }): Promise<string | null>;
  setAskMessage(id: string, messageId: number | null): Promise<void>;
  /** The message did not go out: the question is removed (asked again next run). */
  dropAsk(id: string): Promise<void>;

  findAsk(id: string): Promise<AskRow | null>;
  /**
   * Moves an open question on, only from one of `fromSteps` (status `asking`); the data patch is
   * merged. false = somebody else was first.
   */
  claimAsk(id: string, fromSteps: string[], patch: { step: string; status?: "asking" | "answered"; data?: Partial<TgData> }): Promise<boolean>;
  /** A note still `waiting_invoice` → a pending `purchase_paid` of this invoice; false when it is not waiting any more. */
  noteToPurchase(noteId: string, data: Partial<TgData>, at: Date): Promise<boolean>;
  findNote(noteId: string): Promise<(AskNote & { status: string }) | null>;
  createPendingPurchase(input: AskEntryInput, at: Date): Promise<string>;
  /** A draft of the presser in the group at the photo step (his older drafts there are closed and returned). */
  createPurchaseDraft(input: AskEntryInput): Promise<{ id: string; closed: ClosedDraft[] }>;
  mute(input: { idno: string; name: string | null; mode: TgMuteMode; byName: string }): Promise<void>;
}

// ── Pure parts ──────────────────────────────────────────────────────────────

/**
 * What to ask now (oldest first, at most `cap`) and how many wait for the next run — the rule the
 * database query applies (`candidateInvoices`); kept pure for the in-memory test repo.
 */
export function selectAskInvoices(
  candidates: readonly AskInvoice[],
  skip: { muted: ReadonlySet<string>; asked: ReadonlySet<string>; reported: ReadonlySet<string> },
  cap = ASK_CAP,
): { ask: AskInvoice[]; rest: number } {
  const open = candidates.filter((c) => !skip.muted.has(c.supplierIdno) && !skip.asked.has(c.id) && !skip.reported.has(c.id));
  return { ask: open.slice(0, cap), rest: Math.max(open.length - cap, 0) };
}

const dayNum = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/**
 * The note of the same supplier whose purchase day is within [issue − 14, issue + 3], closest
 * first (a tie → the earlier purchase). Notes in `used` are skipped.
 */
export function matchNote(
  notes: readonly AskNote[],
  invoice: Pick<AskInvoice, "supplierIdno" | "issueDate">,
  used: ReadonlySet<string> = new Set(),
): AskNote | null {
  if (!invoice.issueDate) return null;
  const from = shiftDay(invoice.issueDate, NOTE_DAYS_BEFORE_ISSUE);
  const to = shiftDay(invoice.issueDate, -NOTE_DAYS_AFTER_ISSUE);
  const issue = dayNum(invoice.issueDate);
  const fit = notes
    .filter((n) => n.supplierIdno === invoice.supplierIdno && !used.has(n.id) && n.day >= from && n.day <= to)
    .sort((a, b) => Math.abs(dayNum(a.day) - issue) - Math.abs(dayNum(b.day) - issue) || a.day.localeCompare(b.day));
  return fit[0] ?? null;
}

export const askAction = (action: string, askId: string, arg?: string) => `a:${action}:${askId}${arg ? `:${arg}` : ""}`;

/** «a:b:<id>» → parts; anything else → null. */
export function parseAskData(data: string): { action: string; askId: string; arg: string | null } | null {
  const m = /^a:([a-z]):([0-9a-f-]{36})(?::([a-z]))?$/i.exec(data);
  return m ? { action: m[1]!, askId: m[2]!, arg: m[3] ?? null } : null;
}

const METHOD_CODE: Record<string, TgPaySource> = { c: "firm_card", t: "till", o: "own", x: "transfer" };
const CODE_OF: Record<TgPaySource, string> = { firm_card: "c", till: "t", own: "o", transfer: "x" };

export function genericAskButtons(askId: string): Button[][] {
  return [
    [{ text: "🙋 Я покупал", data: askAction("b", askId) }],
    [
      { text: "Это не покупка", data: askAction("x", askId) },
      { text: "Всегда перечислением", data: askAction("t", askId) },
    ],
  ];
}

export function noteAskButtons(askId: string): Button[][] {
  return [
    [
      { text: "✅ Да", data: askAction("y", askId) },
      { text: "Нет, другое", data: askAction("n", askId) },
    ],
  ];
}

export function methodButtons(askId: string): Button[][] {
  return (["firm_card", "till", "own", "transfer"] as const).map((v) => [
    { text: PAY_SOURCE_BUTTON_TEXT[v], data: askAction("m", askId, CODE_OF[v]) },
  ]);
}

export function askQuestionText(inv: AskInvoice, note: AskNote | null): string {
  const q = ASK_TEXT.question(inv.supplierName ?? inv.supplierIdno, inv.amount, inv.document, inv.issueDate);
  return note ? `${q}\n${ASK_TEXT.noteGuess(note.senderName, note.day, note.paySource)}` : q;
}

// ── Run ─────────────────────────────────────────────────────────────────────

export interface AskRunDeps {
  env: Env;
  repo: AskRepo;
  /** Built from the token by the caller; null = no token. */
  client: BookTelegramClient | null;
  now?: () => Date;
  /** The job's time budget: no new message once it says stop. */
  shouldStop?: () => boolean;
  console?: Pick<Console, "error" | "info">;
  adminUrl?: string;
}

export interface AskRunResult {
  skipped: "not_configured" | "started" | "time_budget" | null;
  asked: number;
  /** Waiting for the next run (cap or time). */
  rest: number;
  /** Telegram refused the message (asked again next run). */
  failed: number;
  /** Stuck «— отвечает X…» questions opened again (2 h timeout). */
  reopened?: number;
}

/** «— отвечает X…» since (ms): the stored time, else the row's last change; null = unknown. */
export function answeringSince(row: Pick<AskRow, "data" | "updatedAt">): number | null {
  const at = row.data.answeringAt ? Date.parse(row.data.answeringAt) : NaN;
  if (Number.isFinite(at)) return at;
  return row.updatedAt ? row.updatedAt.getTime() : null;
}

/** An open question stuck in «— отвечает X…» for longer than 2 h. */
export function buyerExpired(row: Pick<AskRow, "status" | "step" | "data" | "updatedAt">, now: Date): boolean {
  if (row.status !== "asking" || row.step !== "ask_buyer") return false;
  const since = answeringSince(row);
  return since !== null && now.getTime() - since > ASK_BUYER_TIMEOUT_MS;
}

export async function runInvoiceAsks(deps: AskRunDeps): Promise<AskRunResult> {
  const out = deps.console ?? console;
  const now = (deps.now ?? (() => new Date()))();
  const stop = deps.shouldStop ?? (() => false);
  const chatId = bookChatId(deps.env);
  if (!bookBotToken(deps.env) || !chatId || !deps.client) {
    out.info("[telegram-book] asks: TELEGRAM_BOOK_CHAT_ID or the token is not set — no questions");
    return { skipped: "not_configured", asked: 0, rest: 0, failed: 0 };
  }
  if (stop()) return { skipped: "time_budget", asked: 0, rest: 0, failed: 0 };
  const { since, started } = await deps.repo.asksSince(now);
  if (started) return { skipped: "started", asked: 0, rest: 0, failed: 0 };

  // Stuck «— отвечает X…» (no payment way / no «Отправить» for 2 h): open again first.
  let reopened = 0;
  for (const row of await deps.repo.staleBuyerAsks(new Date(now.getTime() - ASK_BUYER_TIMEOUT_MS))) {
    if (stop()) break;
    try {
      if (await reopenAsk(row.id, { repo: deps.repo, client: deps.client }, { expiredAt: now })) reopened += 1;
    } catch (error) {
      out.error("[telegram-book] stuck question not reopened:", error);
    }
  }

  const { invoices, total } = await deps.repo.candidateInvoices(since, ASK_CAP);
  if (invoices.length === 0) return { skipped: null, asked: 0, rest: 0, failed: 0, reopened };
  const [notes, inOpenAsks] = await Promise.all([
    deps.repo.waitingNotes([...new Set(invoices.map((i) => i.supplierIdno))]),
    deps.repo.notesInOpenAsks(),
  ]);

  const used = new Set(inOpenAsks);
  let done = 0;
  let failed = 0;
  let rest = Math.max(total - invoices.length, 0);
  for (const [i, inv] of invoices.entries()) {
    if (stop()) {
      rest += invoices.length - i;
      break;
    }
    const note = matchNote(notes, inv, used);
    if (note) used.add(note.id);
    const text = askQuestionText(inv, note);
    const askId = await deps.repo.createAsk({ chatId, invoice: inv, noteId: note?.id ?? null, text });
    if (!askId) continue;
    const messageId = await deps.client.sendMessageId(chatId, text, note ? noteAskButtons(askId) : genericAskButtons(askId));
    if (messageId === null) {
      // Not sent (bot removed from the group, the group id changed…): asked again next run; the job line says so.
      await deps.repo.dropAsk(askId);
      failed += 1;
      out.error(`[telegram-book] question about ${inv.document} not sent to ${chatId}`);
      continue;
    }
    await deps.repo.setAskMessage(askId, messageId > 0 ? messageId : null);
    done += 1;
  }
  if (rest > 0 && !stop()) {
    await deps.client.sendMessage(chatId, [ASK_TEXT.overflow(rest), deps.adminUrl ?? ""].filter(Boolean).join("\n"));
  }
  return { skipped: null, asked: done, rest, failed, reopened };
}

// ── Answers ─────────────────────────────────────────────────────────────────

export interface AskAnswerDeps {
  repo: AskRepo;
  client: BookTelegramClient;
  lookups: FlowLookups;
  now: Date;
  console?: Pick<Console, "error">;
}

export interface AskPress {
  action: string;
  askId: string;
  arg: string | null;
  user: TgBotUser;
  chatId: number;
  /** The message whose button was pressed. */
  messageId: number | null;
  callbackId: string;
}

/** The question with an answer line appended, buttons gone. */
async function closeQuestion(deps: { client: BookTelegramClient }, row: AskRow, line: string): Promise<void> {
  if (!row.messageId) return;
  const base = row.data.askText ?? "";
  await deps.client.editMessage(row.chatId, row.messageId, `${base}\n${line}`);
}

function purchaseData(row: AskRow, user: TgBotUser, paySource: TgPaySource, today: string): TgData {
  const d = row.data;
  return {
    bought: true,
    supplierIdno: d.supplierIdno,
    supplierName: d.supplierName,
    purchaseInvoiceId: d.purchaseInvoiceId,
    invoiceNumber: d.invoiceNumber,
    amount: d.amount,
    issueDate: d.issueDate,
    paySource,
    // The purchase was around the invoice day (the answer may come days later).
    paidDay: d.issueDate && d.issueDate <= today ? d.issueDate : today,
    senderIsOwner: user.owner,
    askId: row.id,
  };
}

/** One press on a question button (the handler already checked the group, the user and the owner tag). */
export async function handleAskPress(p: AskPress, deps: AskAnswerDeps): Promise<void> {
  const { client, repo } = deps;
  let row = await repo.findAsk(p.askId);
  const today = chisinauToday(deps.now);
  const toast = (text?: string) => client.answerCallback(p.callbackId, text);
  const supplier = row?.data.supplierName ?? row?.data.supplierIdno ?? "";
  const addressed = (text: string) => addressRu(p.user.name, text);

  // «Больше не спрашивать?» answers come after the question is closed.
  if (p.action === "u" || p.action === "k") {
    if (!row || row.data.answer !== "not_purchase") return toast(ASK_TEXT.already);
    // One answer only: a second «Да» / «Нет» (double tap, an old message) gets «Уже ответили».
    if (!(await repo.claimAsk(row.id, ["done"], { step: "done_mute", data: { muteAnswer: p.action === "u" ? "mute" : "keep" } }))) {
      return toast(ASK_TEXT.already);
    }
    await toast();
    if (p.action === "u" && row.data.supplierIdno) {
      await repo.mute({ idno: row.data.supplierIdno, name: row.data.supplierName ?? null, mode: "not_purchase", byName: p.user.name });
    }
    if (p.messageId) {
      await client.editMessage(p.chatId, p.messageId, addressed(p.action === "u" ? ASK_TEXT.muted(supplier) : ASK_TEXT.keep(supplier)));
    }
    return;
  }

  if (row && buyerExpired(row, deps.now)) {
    // «— отвечает X…» for over 2 h: open again for everybody, then take this press as usual.
    if (await reopenAsk(row.id, deps, { expiredAt: deps.now })) {
      if (p.action === "m") {
        await toast(ASK_TEXT.expired);
        if (p.messageId) await client.clearButtons(p.chatId, p.messageId);
        return;
      }
      row = await repo.findAsk(p.askId);
    }
  }

  if (!row || row.status !== "asking") {
    await toast(ASK_TEXT.already);
    if (p.messageId) await client.clearButtons(p.chatId, p.messageId);
    return;
  }

  switch (p.action) {
    case "y": {
      const noteId = row.data.noteId;
      if (!noteId || row.step !== "ask") return toast(ASK_TEXT.already);
      const note = await repo.findNote(noteId);
      if (!note || note.status !== "waiting_invoice") {
        // The note was cancelled meanwhile: the usual buttons instead.
        if (!(await repo.claimAsk(row.id, ["ask"], { step: "ask_generic", data: { noteRejected: true } }))) return toast(ASK_TEXT.already);
        await toast(ASK_TEXT.noteGone);
        if (row.messageId) await client.editMessage(row.chatId, row.messageId, row.data.askText ?? "", genericAskButtons(row.id));
        return;
      }
      const claimed = await repo.claimAsk(row.id, ["ask"], {
        step: "done",
        status: "answered",
        data: { answer: "note", answeredByName: p.user.name },
      });
      if (!claimed) return toast(ASK_TEXT.already);
      const d = row.data;
      const ok = await repo.noteToPurchase(
        noteId,
        {
          purchaseInvoiceId: d.purchaseInvoiceId,
          invoiceNumber: d.invoiceNumber,
          amount: d.amount,
          issueDate: d.issueDate,
          supplierName: d.supplierName,
          askId: row.id,
          confirmedByName: p.user.name,
          noInvoiceYet: undefined,
        },
        deps.now,
      );
      if (!ok) {
        // Lost a race with «Отменить» on the admin page: reopen with the usual buttons.
        await repo.claimAsk(row.id, ["done"], { step: "ask_generic", status: "asking", data: { noteRejected: true } }).catch(() => false);
        await toast(ASK_TEXT.noteGone);
        if (row.messageId) await client.editMessage(row.chatId, row.messageId, row.data.askText ?? "", genericAskButtons(row.id));
        return;
      }
      await toast(ASK_TEXT.recorded);
      await closeQuestion(deps, row, ASK_TEXT.answered(p.user.name, ASK_TEXT.whatNote(note.senderName, note.paySource)));
      return;
    }
    case "n": {
      if (!(await repo.claimAsk(row.id, ["ask"], { step: "ask_generic", data: { noteRejected: true } }))) return toast(ASK_TEXT.already);
      await toast();
      if (row.messageId) await client.editMessage(row.chatId, row.messageId, row.data.askText ?? "", genericAskButtons(row.id));
      return;
    }
    case "b": {
      const claimed = await repo.claimAsk(row.id, ["ask", "ask_generic"], {
        step: "ask_buyer",
        data: { answeringUserId: p.user.id, answeringName: p.user.name, answeringAt: deps.now.toISOString() },
      });
      if (!claimed) {
        const again = await repo.findAsk(row.id);
        return toast(again?.data.answeringName ? ASK_TEXT.busy(again.data.answeringName) : ASK_TEXT.already);
      }
      await toast();
      if (row.messageId) await client.editMessage(row.chatId, row.messageId, `${row.data.askText ?? ""}\n${ASK_TEXT.answering(p.user.name)}`);
      await client.sendMessage(p.chatId, addressed(ASK_TEXT.method), tagButtons(methodButtons(row.id), p.user.id), {
        replyTo: row.messageId ?? undefined,
      });
      return;
    }
    case "m": {
      const source = p.arg ? METHOD_CODE[p.arg] : undefined;
      if (!source || row.step !== "ask_buyer" || row.data.answeringUserId !== p.user.id) return toast(ASK_TEXT.already);
      const input: AskEntryInput = {
        telegramUserId: p.user.id,
        senderName: p.user.name,
        chatId: String(p.chatId),
        data: purchaseData(row, p.user, source, today),
      };
      if (source === "transfer") {
        const claimed = await repo.claimAsk(row.id, ["ask_buyer"], {
          step: "done",
          status: "answered",
          data: { answer: "bought", answeredByName: p.user.name },
        });
        if (!claimed) return toast(ASK_TEXT.already);
        await repo.createPendingPurchase(input, deps.now);
        await toast(ASK_TEXT.recorded);
        if (p.messageId) await client.clearButtons(p.chatId, p.messageId);
        await closeQuestion(deps, row, ASK_TEXT.answered(p.user.name, PAY_SOURCE_LOWER_RU.transfer));
        return;
      }
      // Card / cash / own: the photo comes as the presser's own draft; the question closes on «Отправить».
      // The 2 h of «— отвечает…» start again from here (time to take the photo).
      if (!(await repo.claimAsk(row.id, ["ask_buyer"], { step: "ask_buyer", data: { answeringAt: deps.now.toISOString() } }))) {
        return toast(ASK_TEXT.already);
      }
      await toast();
      if (p.messageId) await client.clearButtons(p.chatId, p.messageId);
      const { closed } = await repo.createPurchaseDraft(input);
      // His draft for another question was dropped to make room: that question opens again.
      for (const c of closed) {
        if (c.askId && c.askId !== row.id) {
          await reopenAsk(c.askId, deps, { userId: p.user.id }).catch((e) => deps.console?.error("[telegram-book] ask not reopened:", e));
        }
      }
      const draft: FlowEntry = { kind: "purchase_paid", status: "draft", step: "b_photo", data: input.data, fileIds: [] };
      const q = await ask(draft, { senderName: p.user.name, senderIsOwner: p.user.owner, now: deps.now, lookups: deps.lookups });
      const dropped = closed.some((c) => !c.askId);
      await client.sendMessage(
        p.chatId,
        addressed(dropped ? `${TEXT.previousCancelled}\n${q.text}` : q.text),
        tagButtons(q.buttons, p.user.id),
        { replyTo: row.messageId ?? undefined },
      );
      return;
    }
    case "x": {
      const claimed = await repo.claimAsk(row.id, ["ask", "ask_generic"], {
        step: "done",
        status: "answered",
        data: { answer: "not_purchase", answeredByName: p.user.name },
      });
      if (!claimed) return toast(ASK_TEXT.already);
      await toast();
      await closeQuestion(deps, row, ASK_TEXT.answered(p.user.name, ASK_TEXT.whatNotPurchase));
      await client.sendMessage(
        p.chatId,
        addressed(ASK_TEXT.mute(supplier)),
        tagButtons(
          [
            [
              { text: "Да", data: askAction("u", row.id) },
              { text: "Нет", data: askAction("k", row.id) },
            ],
          ],
          p.user.id,
        ),
        { replyTo: row.messageId ?? undefined },
      );
      return;
    }
    case "t": {
      const claimed = await repo.claimAsk(row.id, ["ask", "ask_generic"], {
        step: "done",
        status: "answered",
        data: { answer: "always_transfer", answeredByName: p.user.name },
      });
      if (!claimed) return toast(ASK_TEXT.already);
      if (row.data.supplierIdno) {
        await repo.mute({ idno: row.data.supplierIdno, name: row.data.supplierName ?? null, mode: "always_transfer", byName: p.user.name });
      }
      await repo.createPendingPurchase(
        { telegramUserId: p.user.id, senderName: p.user.name, chatId: String(p.chatId), data: purchaseData(row, p.user, "transfer", today) },
        deps.now,
      );
      await toast(ASK_TEXT.recorded);
      await closeQuestion(deps, row, ASK_TEXT.answered(p.user.name, ASK_TEXT.whatAlwaysTransfer));
      return;
    }
    default:
      await toast(ASK_TEXT.already);
  }
}

/**
 * The presser's photo draft was sent: the question is answered («— ответил Виталий: картой фирмы»).
 * Also when it was opened again meanwhile (2 h) and nobody took it; not when someone else is answering.
 */
export async function finishAskFromDraft(
  askId: string,
  user: TgBotUser,
  source: TgPaySource | undefined,
  deps: Pick<AskAnswerDeps, "repo" | "client">,
): Promise<void> {
  const row = await deps.repo.findAsk(askId);
  if (!row || row.status !== "asking") return;
  if (row.step === "ask_buyer" && row.data.answeringUserId && row.data.answeringUserId !== user.id) return;
  const from = row.step === "ask_buyer" ? ["ask_buyer"] : ["ask", "ask_generic"];
  const claimed = await deps.repo.claimAsk(askId, from, {
    step: "done",
    status: "answered",
    data: { answer: "bought", answeredByName: user.name },
  });
  if (!claimed) return;
  await closeQuestion(deps, row, ASK_TEXT.answered(user.name, source ? PAY_SOURCE_LOWER_RU[source] : "—"));
}

/**
 * «— отвечает X…» ends: the question is open again with the usual buttons (message edited back).
 * `userId`: only when X is that person (his draft was dropped — never someone else's answer);
 * `expiredAt`: only when X has been at it for over 2 h. true = reopened.
 */
export async function reopenAsk(
  askId: string,
  deps: Pick<AskAnswerDeps, "repo" | "client">,
  opts: { userId?: string; expiredAt?: Date } = {},
): Promise<boolean> {
  const row = await deps.repo.findAsk(askId);
  if (!row || row.status !== "asking" || row.step !== "ask_buyer") return false;
  if (opts.userId && row.data.answeringUserId && row.data.answeringUserId !== opts.userId) return false;
  if (opts.expiredAt && !buyerExpired(row, opts.expiredAt)) return false;
  const claimed = await deps.repo.claimAsk(askId, ["ask_buyer"], {
    step: "ask_generic",
    data: { answeringUserId: undefined, answeringName: undefined, answeringAt: undefined },
  });
  if (!claimed) return false;
  if (row.messageId) await deps.client.editMessage(row.chatId, row.messageId, row.data.askText ?? "", genericAskButtons(askId));
  return true;
}
