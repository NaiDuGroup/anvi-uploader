/**
 * Bookkeeping bot → Telegram Bot API (plain `fetch`, injectable for tests; same timeout /
 * no-URL-in-logs style as the staff alerts in `src/lib/notify/telegram.ts`).
 * Plain text messages by default (no parse mode): names with «<», «&» need no escaping. A message
 * sent with `html: true` (the «📋 Должники» report) is Telegram HTML: its author escapes the text.
 */
import type { Button } from "./flow";

const TIMEOUT_MS = 8000;
const DOWNLOAD_TIMEOUT_MS = 20000;
/** Telegram's limit is 4096 characters per message. */
const MAX_LENGTH = 4000;

export interface BookClientDeps {
  token: string;
  fetch?: typeof fetch;
  console?: Pick<Console, "error">;
}

export interface TgWebhookInfo {
  url: string;
  pendingUpdateCount: number;
  lastErrorDate: number | null;
  lastErrorMessage: string | null;
}

export interface TgBotInfo {
  username: string | null;
  /** false = Group Privacy is on: in groups the bot gets only commands, replies and mentions (no photos). */
  canReadAllGroupMessages: boolean;
}

export interface SendOptions {
  /** Sent as a reply to this message of the same chat (still sent if that message is gone). */
  replyTo?: number;
  /**
   * Persistent reply keyboard (rows of button texts) under the input field; ignored when the
   * message has inline buttons (one markup per message). It stays on screen until replaced.
   */
  keyboard?: string[][];
  /** Telegram HTML (`parse_mode: "HTML"`): the text must already be escaped. */
  html?: boolean;
}

/** `setMyCommands` scope: every chat without a narrower list, or one chat (the staff group). */
export type TgCommandScope = { type: "default" } | { type: "chat"; chat_id: string | number };

export interface TgCallResult {
  ok: boolean;
  description: string | null;
}

export interface BookTelegramClient {
  sendMessage(chatId: string | number, text: string, buttons?: Button[][], opts?: SendOptions): Promise<boolean>;
  /** Like {@link sendMessage}, returns the new message id (null when Telegram refused). */
  sendMessageId(chatId: string | number, text: string, buttons?: Button[][], opts?: SendOptions): Promise<number | null>;
  /** Replaces the text (and the buttons: none when omitted) of a bot message. */
  editMessage(chatId: string | number, messageId: number, text: string, buttons?: Button[][], opts?: { html?: boolean }): Promise<boolean>;
  answerCallback(callbackId: string, text?: string): Promise<void>;
  /** Removes the inline keyboard of a message whose button was pressed. */
  clearButtons(chatId: string | number, messageId: number): Promise<void>;
  /** getFile + download; null when Telegram refuses or the file is too big. */
  downloadFile(fileId: string, maxBytes: number): Promise<{ data: Buffer; filePath: string } | null>;
  getWebhookInfo(): Promise<TgWebhookInfo | null>;
  /** getMe: username + whether Group Privacy is off; null when Telegram does not answer. */
  getMe(): Promise<TgBotInfo | null>;
  setWebhook(url: string, secret: string): Promise<{ ok: boolean; description: string | null }>;
  /** The commands in Telegram's «Menu» for the scope. */
  setMyCommands(commands: Array<{ command: string; description: string }>, scope: TgCommandScope): Promise<TgCallResult>;
  /** The «Menu» button of private chats opens the command list. */
  setChatMenuButton(): Promise<TgCallResult>;
}

type ApiResult<T> = { ok: boolean; result?: T; description?: string };

export function createBookClient(deps: BookClientDeps): BookTelegramClient {
  const doFetch = deps.fetch ?? fetch;
  const out = deps.console ?? console;
  const base = `https://api.telegram.org/bot${deps.token}`;

  async function call<T>(method: string, body: Record<string, unknown>, timeout = TIMEOUT_MS): Promise<ApiResult<T>> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await doFetch(`${base}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const json = (await res.json().catch(() => null)) as ApiResult<T> | null;
      if (!res.ok || !json?.ok) {
        const description = `${res.status} ${json?.description ?? ""}`.trim().slice(0, 300);
        out.error(`[telegram-book] ${method} failed: ${description}`);
        return { ok: false, description };
      }
      return json;
    } catch (e) {
      // Never log the URL: it holds the bot token.
      const description = (e instanceof Error ? e.name : String(e)).slice(0, 300);
      out.error(`[telegram-book] ${method} failed: ${description}`);
      return { ok: false, description };
    } finally {
      clearTimeout(timer);
    }
  }

  const keyboard = (buttons: Button[][] | undefined) => ({
    inline_keyboard: (buttons ?? []).map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))),
  });
  const clip = (text: string) => (text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text);

  async function send(chatId: string | number, text: string, buttons?: Button[][], opts?: SendOptions): Promise<number | null> {
    const body: Record<string, unknown> = { chat_id: chatId, text: clip(text), disable_web_page_preview: true };
    if (opts?.html) body.parse_mode = "HTML";
    if (buttons?.length) body.reply_markup = keyboard(buttons);
    else if (opts?.keyboard?.length) {
      body.reply_markup = {
        keyboard: opts.keyboard.map((row) => row.map((text) => ({ text }))),
        is_persistent: true,
        resize_keyboard: true,
      };
    }
    if (opts?.replyTo) body.reply_parameters = { message_id: opts.replyTo, allow_sending_without_reply: true };
    const r = await call<{ message_id?: number }>("sendMessage", body);
    if (!r.ok) return null;
    return typeof r.result?.message_id === "number" ? r.result.message_id : 0;
  }

  return {
    async sendMessage(chatId, text, buttons, opts) {
      return (await send(chatId, text, buttons, opts)) !== null;
    },
    sendMessageId: send,
    async editMessage(chatId, messageId, text, buttons, opts) {
      const r = await call("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text: clip(text),
        disable_web_page_preview: true,
        reply_markup: keyboard(buttons),
        ...(opts?.html ? { parse_mode: "HTML" } : {}),
      });
      return r.ok;
    },
    async answerCallback(callbackId, text) {
      await call("answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) });
    },
    async clearButtons(chatId, messageId) {
      await call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
    },
    async downloadFile(fileId, maxBytes) {
      const info = await call<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
      const filePath = info.result?.file_path;
      if (!info.ok || !filePath) return null;
      if (info.result?.file_size && info.result.file_size > maxBytes) return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), DOWNLOAD_TIMEOUT_MS);
      try {
        const res = await doFetch(`https://api.telegram.org/file/bot${deps.token}/${filePath}`, { signal: ctrl.signal });
        if (!res.ok) {
          out.error(`[telegram-book] file download failed: ${res.status}`);
          return null;
        }
        const data = Buffer.from(await res.arrayBuffer());
        if (data.byteLength === 0 || data.byteLength > maxBytes) return null;
        return { data, filePath };
      } catch (e) {
        out.error(`[telegram-book] file download failed: ${(e instanceof Error ? e.name : String(e)).slice(0, 300)}`);
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
    async getWebhookInfo() {
      const r = await call<{ url?: string; pending_update_count?: number; last_error_date?: number; last_error_message?: string }>(
        "getWebhookInfo",
        {},
      );
      if (!r.ok || !r.result) return null;
      return {
        url: r.result.url ?? "",
        pendingUpdateCount: r.result.pending_update_count ?? 0,
        lastErrorDate: r.result.last_error_date ?? null,
        lastErrorMessage: r.result.last_error_message ?? null,
      };
    },
    async getMe() {
      const r = await call<{ username?: string; can_read_all_group_messages?: boolean }>("getMe", {});
      if (!r.ok || !r.result) return null;
      return { username: r.result.username ?? null, canReadAllGroupMessages: r.result.can_read_all_group_messages === true };
    },
    async setWebhook(url, secret) {
      const r = await call("setWebhook", {
        url,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
        // One update at a time: album photos and fast taps are handled in order.
        max_connections: 1,
      });
      return { ok: r.ok, description: r.ok ? null : r.description ?? null };
    },
    async setMyCommands(commands, scope) {
      const r = await call("setMyCommands", { commands, scope });
      return { ok: r.ok, description: r.ok ? null : r.description ?? null };
    },
    async setChatMenuButton() {
      const r = await call("setChatMenuButton", { menu_button: { type: "commands" } });
      return { ok: r.ok, description: r.ok ? null : r.description ?? null };
    },
  };
}
