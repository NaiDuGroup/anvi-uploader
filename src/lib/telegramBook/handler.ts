/**
 * Bookkeeping bot webhook: one Telegram update → checks → conversation step → replies.
 * All IO is injected (`BookHandlerDeps`) so the route stays thin and tests never touch
 * Telegram or the database.
 *
 * Order: token (503) → secret header (401) → dedupe `update_id` → private chats only →
 * allow-list (a stranger gets his id once per message, nothing else) → open draft (older
 * than 24 h = abandoned) → `step` → save → replies; «Отправить» downloads the photos into
 * storage and marks the entry pending. Any failure after the checks is logged, the sender
 * gets «Не получилось…», and Telegram still gets 200 (no endless retries).
 */
import { PAPER_MAX_PHOTO_BYTES, paperPhotoContentType } from "@/lib/purchasing/paperInvoiceCore";
import { bookBotSecret, bookBotToken, bookUsers, secretMatches } from "./config";
import type { BookTelegramClient } from "./client";
import { step, TEXT, type FlowEntry, type FlowEvent, type FlowLookups, type Reply } from "./flow";
import { shortSummaryRu, type TgKind } from "./types";

type Env = Readonly<Record<string, string | undefined>>;

export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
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
  findOpenDraft(telegramUserId: string): Promise<StoredEntry | null>;
  createEntry(e: FlowEntry & { telegramUserId: string; senderName: string; chatId: string }): Promise<StoredEntry>;
  saveEntry(id: string, e: FlowEntry): Promise<void>;
  /** Draft → pending with the stored photo keys. */
  submitEntry(id: string, photoKeys: string[], at: Date): Promise<void>;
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
}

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
  photo?: TgPhotoSize[];
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  media_group_id?: string;
}
interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: TgChat } };
}

export const STRANGER_TEXT = (id: number | string) =>
  `Этот бот только для сотрудников ANVI. Ваш Telegram id: ${id} — передайте его владельцу.`;

/** Message → conversation event (photo: the largest size; document: allowed types and size only). */
export function messageEvent(m: TgMessage): FlowEvent {
  const text = m.text?.trim();
  if (text && text.startsWith("/")) {
    const cmd = text.slice(1).split(/[\s@]/)[0]!.toLowerCase();
    if (cmd === "start") return { type: "command", command: "start" };
    if (cmd === "cancel" || cmd === "otmena") return { type: "command", command: "cancel" };
    return { type: "command", command: "help" };
  }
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

async function sendAll(client: BookTelegramClient, chatId: string | number, replies: Reply[]): Promise<void> {
  for (const r of replies) await client.sendMessage(chatId, r.text, r.buttons);
}

/**
 * Downloads the entry's files from Telegram and stores them: paper invoice / purchase →
 * `paper-invoices/<supplier idno>/…`, client paid → `receipts/<buyer idno>/…`. Throws on any failure.
 */
export async function storeEntryPhotos(
  entry: Pick<FlowEntry, "kind" | "data" | "fileIds">,
  deps: Pick<BookHandlerDeps, "client" | "storePhoto">,
): Promise<string[]> {
  const kind: TgKind | null = entry.kind;
  const target: PhotoTarget = kind === "client_paid" ? "receipt" : "paper";
  const idno = (kind === "client_paid" ? entry.data.buyerIdno : entry.data.supplierIdno) || "unknown";
  const keys: string[] = [];
  for (const [i, fileId] of entry.fileIds.entries()) {
    const file = await deps.client.downloadFile(fileId, PAPER_MAX_PHOTO_BYTES);
    if (!file) throw new Error(`telegram file ${i + 1} not downloaded`);
    const base = file.filePath.split("/").pop() || `photo-${i + 1}.jpg`;
    const fileName = /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}.jpg`;
    const contentType = paperPhotoContentType(fileName, null);
    if (!contentType) throw new Error(`telegram file ${i + 1}: type not allowed`);
    keys.push(await deps.storePhoto(target, idno, fileName, contentType, file.data));
  }
  return keys;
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
  const chat = cb ? cb.message?.chat : msg?.chat;
  const from = cb ? cb.from : msg?.from;
  if (!chat || !from || chat.type !== "private") return { status: 200, body: { ok: true, ignored: "not_private" } };

  const client = deps.client;
  const users = bookUsers(deps.env);
  const user = users.find((u) => u.id === String(from.id));
  if (!user) {
    if (cb) await client.answerCallback(cb.id);
    else await client.sendMessage(chat.id, STRANGER_TEXT(from.id));
    return { status: 200, body: { ok: true, ignored: "not_allowed" } };
  }

  try {
    let event: FlowEvent;
    if (cb) {
      await client.answerCallback(cb.id);
      if (cb.message) await client.clearButtons(chat.id, cb.message.message_id);
      event = { type: "callback", data: String(cb.data ?? "") };
    } else {
      event = messageEvent(msg!);
    }

    let draft = await deps.repo.findOpenDraft(user.id);
    if (draft && now.getTime() - draft.updatedAt.getTime() > DRAFT_TTL_MS) {
      await deps.repo.saveEntry(draft.id, { ...draft, status: "cancelled" });
      draft = null;
    }
    const ctx = { senderName: user.name, senderIsOwner: user.owner, now, lookups: deps.lookups };
    const result = await step(draft, event, ctx);

    let saved: StoredEntry | null = draft;
    if (result.next) {
      if (draft) {
        await deps.repo.saveEntry(draft.id, result.next);
        saved = { ...draft, ...result.next };
      } else {
        saved = await deps.repo.createEntry({ ...result.next, telegramUserId: user.id, senderName: user.name, chatId: String(chat.id) });
      }
    }
    await sendAll(client, chat.id, result.replies);

    if (result.submit && saved) {
      let keys: string[];
      try {
        keys = await storeEntryPhotos(saved, deps);
      } catch (error) {
        out.error("[telegram-book] photos not stored:", error);
        await client.sendMessage(chat.id, "Не получилось сохранить фото. Нажмите «Отправить на проверку» ещё раз.", [
          [{ text: "✅ Отправить на проверку", data: "go" }],
          [{ text: "Отмена", data: "x" }],
        ]);
        return { status: 200, body: { ok: false } };
      }
      await deps.repo.submitEntry(saved.id, keys, now);
      await client.sendMessage(chat.id, TEXT.submitted);
      const owner = users.find((u) => u.owner);
      if (owner && owner.id !== user.id) {
        await client.sendMessage(
          owner.id,
          [`🧾 На проверку от ${user.name}: ${shortSummaryRu(saved.kind, saved.data)}`, deps.adminUrl ?? ""].filter(Boolean).join("\n"),
        );
      }
    }
    return { status: 200, body: { ok: true } };
  } catch (error) {
    out.error("[telegram-book] update failed:", error);
    await client.sendMessage(chat.id, TEXT.failed).catch(() => false);
    return { status: 200, body: { ok: false } };
  }
}
