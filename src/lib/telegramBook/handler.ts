/**
 * Bookkeeping bot webhook: one Telegram update → checks → conversation step → replies.
 * All IO is injected (`BookHandlerDeps`) so the route stays thin and tests never touch
 * Telegram or the database.
 *
 * Order: token (503) → secret header (401) → dedupe `update_id` → chat check → allow-list
 * (a stranger in private gets his id once per message, nothing else) → open draft of this
 * sender in this chat (older than 24 h = abandoned) → `step` → save → replies; «Отправить»
 * downloads the photos into storage and marks the entry pending. Any failure after the checks
 * is logged, the sender gets «Не получилось…», and Telegram still gets 200 (no endless retries).
 *
 * Group mode (`TELEGRAM_BOOK_CHAT_ID`): only that group, only people from the allow-list, and
 * nothing that would spam the chat — photos / documents start or join the sender's own draft,
 * plain text is taken only when his draft waits for text, other messages are ignored silently.
 * Every bot message there starts with the sender's name and replies to his message; buttons
 * carry «~<telegram id>» of their owner, so someone else's press only gets «Это запись …».
 * In any other group an allowed user's /start (or /chatid) gets the group id, nothing else.
 *
 * Menu (`menu.ts`): the persistent reply keyboard goes with /start, /menu and the last message of
 * every flow. A pressed button arrives as its exact text — in private and in the group (there as
 * an explicit exception to «plain text is ignored», still only from the allow-list) — and so do the
 * Latin commands /kupil, /nakladnaya, /klient, /otmena: they start the flow (an open draft is
 * cancelled with «Предыдущая запись отменена») or cancel.
 *
 * «📋 Должники» (/dolzhniki) is a read-only report (`debtors.ts`, data from the injected
 * `debtors` loader = the admin debt book): answered before the draft is looked at, so an open
 * draft stays as it was. Its view buttons («dbt:sum|old|over») carry no owner: any allowed user
 * may switch, the same message is edited.
 */
import { PAPER_MAX_PHOTO_BYTES, paperPhotoContentType } from "@/lib/purchasing/paperInvoiceCore";
import { bookAdminOrigin, bookBotSecret, bookBotToken, bookChatId, bookUsers, secretMatches } from "./config";
import type { BookTelegramClient } from "./client";
import { splitOwner, tagButtons } from "./buttons";
import {
  PHOTO_STEPS,
  step,
  TEXT,
  TEXT_STEPS,
  type FlowEntry,
  type FlowEvent,
  type FlowLookups,
  type Reply,
} from "./flow";
import { addressRu, shortSummaryRu, type TgBotUser, type TgKind } from "./types";
import { finishAskFromDraft, handleAskPress, parseAskData, reopenAsk, type AskRepo } from "./asks";
import { BOT_MENU, menuItemByCommand, menuItemByText, menuKeyboard, MENU_COMMAND, type BotMenuItem } from "./menu";
import { DEBTORS_TEXT, debtorsMessage, parseDebtorsData, type DebtorsBook, type DebtorsView } from "./debtors";

type Env = Readonly<Record<string, string | undefined>>;

export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
/** «Отправить»: all photos must be in storage within this time (the route has 60 s in all). */
export const PHOTO_BUDGET_MS = 40_000;
/** Photos downloaded at the same time. */
export const PHOTO_PARALLEL = 3;
export const PHOTOS_NOT_SAVED_TEXT = "Не получилось сохранить фото — нажмите «Отправить» ещё раз.";
export const UPDATE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export interface StoredEntry extends FlowEntry {
  id: string;
  telegramUserId: string;
  senderName: string;
  chatId: string;
  updatedAt: Date;
}

export interface BookRepo {
  /** Records the update id; false = seen before (a Telegram retry). */
  claimUpdate(updateId: number): Promise<boolean>;
  pruneUpdates(before: Date): Promise<void>;
  /** The sender's open draft in this chat (a private draft and a group draft never mix). */
  findOpenDraft(telegramUserId: string, chatId: string): Promise<StoredEntry | null>;
  createEntry(e: FlowEntry & { telegramUserId: string; senderName: string; chatId: string }): Promise<StoredEntry>;
  saveEntry(id: string, e: FlowEntry): Promise<void>;
  /** Draft → pending (a «🛒 Купил» note: waiting_invoice) with the stored photo keys. */
  submitEntry(id: string, photoKeys: string[], at: Date, status?: "pending" | "waiting_invoice"): Promise<void>;
}

export type PhotoTarget = "paper" | "receipt";

export interface BookHandlerDeps {
  env: Env;
  repo: BookRepo;
  /** Built from the token by the route; tests pass a fake. */
  client: BookTelegramClient;
  lookups: FlowLookups;
  /** Saves one downloaded file, returns its storage key. */
  storePhoto(target: PhotoTarget, idno: string, fileName: string, contentType: string, data: Buffer): Promise<string>;
  now?: () => Date;
  console?: Pick<Console, "error">;
  /** Admin page link for the owner notification. */
  adminUrl?: string;
  /** The bot questions about new invoices (stage 2); without it their buttons are stale. */
  asks?: AskRepo;
  /** «📋 Должники»: the admin debt book (`loadDebtBook`); without it the report says «Не получилось…». */
  debtors?: () => Promise<DebtorsBook>;
  /** «Отправить»: time for all photo downloads (default {@link PHOTO_BUDGET_MS}; tests pass less). */
  photoBudgetMs?: number;
  /** Our bot's username, lower case (`botName.ts`); null = unknown → «/cmd@any» is taken as ours. */
  botUsername?: () => Promise<string | null>;
  /** The staff group became a supergroup (its id changed): journal line + admin warning. */
  onGroupMigrated?: (fromChatId: string, toChatId: string) => Promise<void>;
}

/** A conversation event, or a read-only report the handler answers itself (the draft is not touched). */
export type BotEvent = FlowEvent | { type: "report"; report: "debtors" };

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

// ── Telegram update (the parts we read) ─────────────────────────────────────

interface TgUser {
  id: number;
  first_name?: string;
}
interface TgChat {
  id: number;
  type: string;
}
interface TgPhotoSize {
  file_id: string;
  file_size?: number;
  width?: number;
  height?: number;
}
interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  text?: string;
  /** Set on the service message when a group became a supergroup (its id changes): in the old group… */
  migrate_to_chat_id?: number;
  /** …and in the new supergroup (`chat.id` is the new id). */
  migrate_from_chat_id?: number;
  photo?: TgPhotoSize[];
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  media_group_id?: string;
}
interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: { message_id: number; chat: TgChat; reply_to_message?: { message_id: number } };
  };
}

export const STRANGER_TEXT = (id: number | string) =>
  `Этот бот только для сотрудников ANVI. Ваш Telegram id: ${id} — передайте его владельцу.`;

export const GROUP_ID_TEXT = (id: number | string) =>
  `id этой группы: ${id}. Впишите его в TELEGRAM_BOOK_CHAT_ID в Vercel и сделайте Redeploy.`;
export const GROUP_READY_TEXT = (id: number | string) => `id этой группы: ${id} — бот уже работает в ней.`;
export const NOT_YOURS_TEXT = (name: string) => `Это запись ${name}`;

const GROUP_TYPES: ReadonlySet<string> = new Set(["group", "supergroup"]);
/** Commands the bot answers in the group; anything else (other bots' commands) is ignored. */
const GROUP_COMMANDS: ReadonlySet<string> = new Set([
  "start",
  MENU_COMMAND.command,
  "cancel",
  "help",
  "chatid",
  ...BOT_MENU.map((i) => i.command),
]);

/** «/start@anvi_buh_bot payload» → «start»; not a command → null. */
export function commandName(text: string | undefined): string | null {
  const t = text?.trim();
  if (!t || !t.startsWith("/")) return null;
  return t.slice(1).split(/[\s@]/)[0]!.toLowerCase() || null;
}

/** «/start@Anvi_Buh_Bot payload» → «anvi_buh_bot» (the bot it is meant for); no «@» → null. */
export function commandTarget(text: string | undefined): string | null {
  const t = text?.trim();
  if (!t || !t.startsWith("/")) return null;
  const m = /^\/[A-Za-z0-9_]+@([A-Za-z0-9_]+)/.exec(t);
  return m ? m[1]!.toLowerCase() : null;
}

export { splitOwner, tagButtons } from "./buttons";

/**
 * Several replies in a row → one message in the group (only the last one may have buttons; the
 * menu keyboard stays when one of the joined texts asked for it and the message has no buttons).
 */
export function mergeReplies(replies: Reply[]): Reply[] {
  const out: Reply[] = [];
  let pending: string[] = [];
  let keyboard = false;
  for (const r of replies) {
    if (r.buttons?.length) {
      out.push({ text: [...pending, r.text].join("\n"), buttons: r.buttons, ...(r.summary ? { summary: true } : {}) });
      pending = [];
      keyboard = false;
    } else {
      pending.push(r.text);
      keyboard ||= r.keyboard === true;
    }
  }
  if (pending.length) out.push(keyboard ? { text: pending.join("\n"), keyboard: true } : { text: pending.join("\n") });
  return out;
}

/** A menu item → its conversation event (a report: handled before the conversation). */
export function menuEvent(item: BotMenuItem): BotEvent {
  switch (item.action.type) {
    case "flow":
      return { type: "begin", data: item.action.start };
    case "report":
      return { type: "report", report: item.action.report };
    case "cancel":
      return { type: "command", command: "cancel" };
  }
}

/** Message → conversation event (photo: the largest size; document: allowed types and size only). */
export function messageEvent(m: TgMessage): BotEvent {
  const text = m.text?.trim();
  if (text && text.startsWith("/")) {
    const cmd = commandName(text);
    const item = menuItemByCommand(cmd);
    if (item) return menuEvent(item);
    if (cmd === "start" || cmd === MENU_COMMAND.command) return { type: "command", command: "start" };
    if (cmd === "cancel") return { type: "command", command: "cancel" };
    return { type: "command", command: "help" };
  }
  const pressed = menuItemByText(text);
  if (pressed) return menuEvent(pressed);
  if (m.photo?.length) {
    const best = [...m.photo].sort(
      (a, b) => (b.file_size ?? 0) - (a.file_size ?? 0) || (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0),
    )[0]!;
    if ((best.file_size ?? 0) > PAPER_MAX_PHOTO_BYTES) return { type: "bad_file", reason: "size" };
    return { type: "file", fileId: best.file_id, mediaGroupId: m.media_group_id ?? null };
  }
  if (m.document) {
    const d = m.document;
    if (!paperPhotoContentType(d.file_name ?? "", d.mime_type ?? null)) return { type: "bad_file", reason: "type" };
    if ((d.file_size ?? 0) > PAPER_MAX_PHOTO_BYTES) return { type: "bad_file", reason: "size" };
    return { type: "file", fileId: d.file_id, mediaGroupId: m.media_group_id ?? null };
  }
  if (typeof m.text === "string") return { type: "text", text: m.text };
  return { type: "other" };
}

/** The menu keyboard for a reply that asks for it (inline buttons win: one markup per message). */
const keyboardOf = (r: Reply) => (r.keyboard && !r.buttons?.length ? menuKeyboard() : undefined);

/**
 * Where and how replies go: private chat as is; group — merged, «Имя, …», reply to his message, buttons tagged.
 * Returns the message id of the entry summary when one was sent (album photos update it later).
 */
function replier(client: BookTelegramClient, chatId: number, group: { user: TgBotUser; replyTo?: number } | null) {
  return async (replies: Reply[]): Promise<number | null> => {
    let summaryId: number | null = null;
    const list = group ? mergeReplies(replies) : replies;
    for (const r of list) {
      const keyboard = keyboardOf(r);
      const text = group ? addressRu(group.user.name, r.text) : r.text;
      const buttons = group ? tagButtons(r.buttons, group.user.id) : r.buttons;
      const opts = group ? { replyTo: group.replyTo, ...(keyboard ? { keyboard } : {}) } : keyboard ? { keyboard } : undefined;
      if (r.summary) {
        const id = await client.sendMessageId(chatId, text, buttons, opts);
        if (id) summaryId = id;
      } else {
        await client.sendMessage(chatId, text, buttons, opts);
      }
    }
    return summaryId;
  };
}

/** In the group the bot speaks only when the event is clearly meant for it. */
function groupTakes(event: FlowEvent, draft: StoredEntry | null): boolean {
  switch (event.type) {
    case "command":
    case "begin":
    case "callback":
    case "file":
      return true;
    case "bad_file":
      return draft !== null && PHOTO_STEPS.has(draft.step);
    case "text":
      return draft !== null && TEXT_STEPS.has(draft.step);
    default:
      return false;
  }
}

/**
 * Downloads the entry's files from Telegram and stores them: paper invoice / purchase →
 * `paper-invoices/<supplier idno>/…`, client paid → `receipts/<buyer idno>/…`. Up to
 * {@link PHOTO_PARALLEL} at a time, all within `photoBudgetMs` (40 s): the route must answer
 * before its 60 s run out, or Telegram's retry would be dropped as a duplicate and the press lost.
 * Throws on any failure or when the time is up (the draft stays, the sender presses again).
 */
export async function storeEntryPhotos(
  entry: Pick<FlowEntry, "kind" | "data" | "fileIds">,
  deps: Pick<BookHandlerDeps, "client" | "storePhoto" | "photoBudgetMs">,
): Promise<string[]> {
  const kind: TgKind | null = entry.kind;
  const target: PhotoTarget = kind === "client_paid" ? "receipt" : "paper";
  const idno = (kind === "client_paid" ? entry.data.buyerIdno : entry.data.supplierIdno) || "unknown";
  const keys: string[] = new Array(entry.fileIds.length);
  const one = async (i: number) => {
    const file = await deps.client.downloadFile(entry.fileIds[i]!, PAPER_MAX_PHOTO_BYTES);
    if (!file) throw new Error(`telegram file ${i + 1} not downloaded`);
    const base = file.filePath.split("/").pop() || `photo-${i + 1}.jpg`;
    const fileName = /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.jpg`;
    const contentType = paperPhotoContentType(fileName, null);
    if (!contentType) throw new Error(`telegram file ${i + 1}: type not allowed`);
    keys[i] = await deps.storePhoto(target, idno, fileName, contentType, file.data);
  };
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < entry.fileIds.length) {
      const i = next++;
      try {
        await one(i);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const budget = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      failed = true;
      reject(new Error("telegram photos: time budget exceeded"));
    }, deps.photoBudgetMs ?? PHOTO_BUDGET_MS);
  });
  try {
    const all = Promise.all(Array.from({ length: Math.min(PHOTO_PARALLEL, entry.fileIds.length) }, () => worker()));
    // A download still running when the time is up may fail later: nobody waits for it any more.
    all.catch(() => undefined);
    await Promise.race([all, budget]);
  } finally {
    clearTimeout(timer);
  }
  return keys;
}

/**
 * «📋 Должники»: loads the debt book and sends the report (as a reply in the group), or edits
 * the report message in place when a view button was pressed. A failed load → «Не получилось…».
 */
async function showDebtors(
  view: DebtorsView,
  target: { chatId: number; replyTo?: number; editId?: number },
  deps: BookHandlerDeps,
  now: Date,
  out: Pick<Console, "error">,
): Promise<void> {
  let book: DebtorsBook | null = null;
  try {
    book = deps.debtors ? await deps.debtors() : null;
    if (!book) out.error("[telegram-book] debtors: no loader");
  } catch (error) {
    out.error("[telegram-book] debtors not loaded:", error);
  }
  if (!book) {
    await deps.client.sendMessage(target.chatId, DEBTORS_TEXT.failed, undefined, target.replyTo ? { replyTo: target.replyTo } : undefined);
    return;
  }
  const { text, buttons } = debtorsMessage(book, view, { now, adminOrigin: bookAdminOrigin(deps.env) });
  if (target.editId) await deps.client.editMessage(target.chatId, target.editId, text, buttons, { html: true });
  else await deps.client.sendMessage(target.chatId, text, buttons, { html: true, ...(target.replyTo ? { replyTo: target.replyTo } : {}) });
}

export async function handleBookWebhook(
  input: { secretHeader: string | null; body: unknown },
  deps: BookHandlerDeps,
): Promise<WebhookResult> {
  const out = deps.console ?? console;
  if (!bookBotToken(deps.env)) return { status: 503, body: { error: "not_configured" } };
  const secret = bookBotSecret(deps.env);
  if (!secret) return { status: 503, body: { error: "not_configured" } };
  if (!secretMatches(input.secretHeader, secret)) return { status: 401, body: { error: "unauthorized" } };

  const update = input.body as TgUpdate | null;
  if (!update || typeof update !== "object" || typeof update.update_id !== "number") {
    return { status: 200, body: { ok: true, ignored: "bad_update" } };
  }
  const now = (deps.now ?? (() => new Date()))();
  try {
    if (!(await deps.repo.claimUpdate(update.update_id))) return { status: 200, body: { ok: true, duplicate: true } };
    if (update.update_id % 50 === 0) await deps.repo.pruneUpdates(new Date(now.getTime() - UPDATE_KEEP_MS));
  } catch (error) {
    out.error("[telegram-book] dedupe failed:", error);
    return { status: 200, body: { ok: false } };
  }

  const cb = update.callback_query;
  const msg = update.message;
  if (msg?.migrate_to_chat_id || msg?.migrate_from_chat_id) {
    // The group became a supergroup: its old id stops working. Telegram tells both chats; the
    // journal gets one line and the admin page shows the new id to put into TELEGRAM_BOOK_CHAT_ID.
    const from = String(msg.migrate_to_chat_id ? msg.chat.id : msg.migrate_from_chat_id);
    const to = String(msg.migrate_to_chat_id ?? msg.chat.id);
    out.error(`[telegram-book] chat ${from} migrated to supergroup ${to}; put the new id into TELEGRAM_BOOK_CHAT_ID`);
    if (from === bookChatId(deps.env) && deps.onGroupMigrated) {
      await deps.onGroupMigrated(from, to).catch((e) => out.error("[telegram-book] group migration not recorded:", e));
    }
    return { status: 200, body: { ok: true, ignored: "migrated" } };
  }
  const chat = cb ? cb.message?.chat : msg?.chat;
  const from = cb ? cb.from : msg?.from;
  if (!chat || !from) return { status: 200, body: { ok: true, ignored: "no_chat" } };
  const isGroup = GROUP_TYPES.has(chat.type);
  if (chat.type !== "private" && !isGroup) return { status: 200, body: { ok: true, ignored: "not_supported" } };

  const client = deps.client;
  const users = bookUsers(deps.env);
  const user = users.find((u) => u.id === String(from.id));
  const command = msg ? commandName(msg.text) : null;

  if (isGroup && command !== null && deps.botUsername) {
    // «/start@other_bot»: meant for another bot in the group (Group Privacy off shows us those too).
    const target = commandTarget(msg!.text);
    if (target) {
      const ours = await deps.botUsername().catch(() => null);
      if (ours && ours !== target) return { status: 200, body: { ok: true, ignored: "other_bot" } };
    }
  }

  if (isGroup) {
    if (String(chat.id) !== bookChatId(deps.env)) {
      // Not our group: only tell an allowed user its id (that is how the owner finds it).
      if (cb) await client.answerCallback(cb.id);
      else if (user && (command === "start" || command === "chatid")) {
        await client.sendMessage(chat.id, GROUP_ID_TEXT(chat.id), undefined, { replyTo: msg!.message_id });
      }
      return { status: 200, body: { ok: true, ignored: "other_group" } };
    }
    if (!user) {
      if (cb) await client.answerCallback(cb.id);
      return { status: 200, body: { ok: true, ignored: "not_allowed" } };
    }
    if (command === "chatid") {
      await client.sendMessage(chat.id, GROUP_READY_TEXT(chat.id), undefined, { replyTo: msg!.message_id });
      return { status: 200, body: { ok: true } };
    }
    if (command !== null && !GROUP_COMMANDS.has(command)) return { status: 200, body: { ok: true, ignored: "group_noise" } };
  } else if (!user) {
    if (cb) await client.answerCallback(cb.id);
    else await client.sendMessage(chat.id, STRANGER_TEXT(from.id));
    return { status: 200, body: { ok: true, ignored: "not_allowed" } };
  }

  const replyTo = msg ? msg.message_id : (cb?.message?.reply_to_message?.message_id ?? cb?.message?.message_id);
  const say = replier(client, chat.id, isGroup ? { user, replyTo } : null);
  const chatKey = String(chat.id);

  try {
    let event: FlowEvent;
    if (cb) {
      let data = String(cb.data ?? "");
      if (isGroup) {
        const tagged = splitOwner(data);
        if (tagged.owner && tagged.owner !== user.id) {
          const ownerName = users.find((u) => u.id === tagged.owner)?.name ?? "другого сотрудника";
          await client.answerCallback(cb.id, NOT_YOURS_TEXT(ownerName));
          return { status: 200, body: { ok: true, ignored: "not_owner" } };
        }
        data = tagged.data;
      }
      const debtorsView = parseDebtorsData(data);
      if (debtorsView) {
        // Read-only report: any allowed user may switch the view; the same message is edited.
        await client.answerCallback(cb.id);
        await showDebtors(debtorsView, { chatId: chat.id, editId: cb.message?.message_id }, deps, now, out);
        return { status: 200, body: { ok: true } };
      }
      const askPress = parseAskData(data);
      if (askPress) {
        // A bot question about a new invoice: any allowed user of the group may answer.
        if (!isGroup || !deps.asks) {
          await client.answerCallback(cb.id, TEXT.staleButton);
          return { status: 200, body: { ok: true, ignored: "stale_ask" } };
        }
        await handleAskPress(
          { ...askPress, user, chatId: chat.id, messageId: cb.message?.message_id ?? null, callbackId: cb.id },
          { repo: deps.asks, client, lookups: deps.lookups, now, console: out },
        );
        return { status: 200, body: { ok: true } };
      }
      await client.answerCallback(cb.id);
      if (cb.message) await client.clearButtons(chat.id, cb.message.message_id);
      event = { type: "callback", data };
    } else {
      const e = messageEvent(msg!);
      if (e.type === "report") {
        // Before the draft lookup: an open draft is neither cancelled nor touched.
        await showDebtors("sum", { chatId: chat.id, replyTo: isGroup ? msg!.message_id : undefined }, deps, now, out);
        return { status: 200, body: { ok: true } };
      }
      event = e;
      if (isGroup && event.type === "other") return { status: 200, body: { ok: true, ignored: "group_noise" } };
    }

    let draft = await deps.repo.findOpenDraft(user.id, chatKey);
    if (draft && now.getTime() - draft.updatedAt.getTime() > DRAFT_TTL_MS) {
      await deps.repo.saveEntry(draft.id, { ...draft, status: "cancelled" });
      if (draft.data.askId && deps.asks) {
        // An abandoned answer to a bot question: the question gets its buttons back.
        await reopenAsk(draft.data.askId, { repo: deps.asks, client }, { userId: user.id }).catch((e) =>
          out.error("[telegram-book] ask not reopened:", e),
        );
      }
      draft = null;
    }
    if (isGroup && !groupTakes(event, draft)) return { status: 200, body: { ok: true, ignored: "group_noise" } };

    const ctx = { senderName: user.name, senderIsOwner: user.owner, now, lookups: deps.lookups };
    const result = await step(draft, event, ctx);

    if (draft?.data.askId && (result.next?.status === "cancelled" || result.replaces) && deps.asks) {
      // The answer to a bot question was dropped: the question gets its buttons back.
      await reopenAsk(draft.data.askId, { repo: deps.asks, client }, { userId: user.id }).catch((e) =>
        out.error("[telegram-book] ask not reopened:", e),
      );
    }
    let saved: StoredEntry | null = draft;
    if (result.replaces && draft) {
      // A menu button mid-flow: the open draft is dropped, the new entry starts.
      await deps.repo.saveEntry(draft.id, { ...draft, status: "cancelled" });
      saved = null;
    }
    if (result.next) {
      if (saved) {
        await deps.repo.saveEntry(saved.id, result.next);
        saved = { ...saved, ...result.next };
      } else {
        saved = await deps.repo.createEntry({ ...result.next, telegramUserId: user.id, senderName: user.name, chatId: chatKey });
      }
    }
    const summaryId = await say(result.replies);
    if (summaryId && saved && result.next && saved.data.summaryMessageId !== summaryId) {
      // Remembered so that album photos arriving after the summary update its photo count.
      saved = { ...saved, data: { ...saved.data, summaryMessageId: summaryId } };
      await deps.repo.saveEntry(saved.id, saved);
    }
    if (result.editSummary && saved?.data.summaryMessageId) {
      const r = result.editSummary;
      await client.editMessage(
        chat.id,
        saved.data.summaryMessageId,
        isGroup ? addressRu(user.name, r.text) : r.text,
        isGroup ? tagButtons(r.buttons, user.id) : r.buttons,
      );
    }

    if (result.submit && saved) {
      let keys: string[];
      try {
        keys = await storeEntryPhotos(saved, deps);
      } catch (error) {
        out.error("[telegram-book] photos not stored:", error);
        // The draft stays at the summary: one more «Отправить» tries again (nothing is lost silently).
        await say([
          {
            text: PHOTOS_NOT_SAVED_TEXT,
            buttons: [[{ text: "✅ Отправить", data: "go" }], [{ text: "Отмена", data: "x" }]],
          },
        ]);
        return { status: 200, body: { ok: false } };
      }
      const isNote = saved.kind === "purchase_note";
      await deps.repo.submitEntry(saved.id, keys, now, isNote ? "waiting_invoice" : "pending");
      if (saved.data.askId && deps.asks) {
        await finishAskFromDraft(saved.data.askId, user, saved.data.paySource, { repo: deps.asks, client }).catch((e) =>
          out.error("[telegram-book] ask not closed:", e),
        );
      }
      const owner = users.find((u) => u.owner);
      if (isNote) {
        // Not on the review list yet: it waits for the invoice (the bot asks in the group then).
        await say([{ text: TEXT.noteSaved(saved.data.supplierName ?? saved.data.supplierIdno ?? "", saved.data.paySource), keyboard: true }]);
      } else if (user.owner) {
        // The owner sent it himself: not «отправлено владельцу» — he confirms it on the admin page.
        await say([{ text: [TEXT.submittedByOwner, deps.adminUrl ?? ""].filter(Boolean).join("\n"), keyboard: true }]);
      } else if (isGroup) {
        // The owner reads the group: no separate private ping, the admin link goes with the notice.
        const link = owner && deps.adminUrl ? `\n${deps.adminUrl}` : "";
        await say([{ text: `${TEXT.submitted}${link}`, keyboard: true }]);
      } else {
        await say([{ text: TEXT.submitted, keyboard: true }]);
        if (owner && owner.id !== user.id) {
          await client.sendMessage(
            owner.id,
            [`🧾 На проверку от ${user.name}: ${shortSummaryRu(saved.kind, saved.data)}`, deps.adminUrl ?? ""].filter(Boolean).join("\n"),
          );
        }
      }
    }
    return { status: 200, body: { ok: true } };
  } catch (error) {
    out.error("[telegram-book] update failed:", error);
    await say([{ text: TEXT.failed }]).catch(() => undefined);
    return { status: 200, body: { ok: false } };
  }
}
