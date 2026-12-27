/**
 * Telegram «Menu» of the bookkeeping bot (admin actions, the client is injected):
 *
 * - {@link applyBotCommands} — `setMyCommands` for every chat (scope default: private chats and any
 *   chat without its own list) and, when `TELEGRAM_BOOK_CHAT_ID` is set, for that group; plus
 *   `setChatMenuButton {type: "commands"}`. «Подключить бота» calls it after `setWebhook`.
 * - {@link refreshBotMenu} — «Обновить меню бота»: the same + one message to the group with the
 *   persistent keyboard, so everybody there gets the buttons without typing anything.
 *
 * Never throws: errors come back as Russian lines for the admin toast.
 */
import type { BookTelegramClient } from "./client";
import { bookChatId } from "./config";
import { botCommands, menuKeyboard } from "./menu";

type Env = Readonly<Record<string, string | undefined>>;

export const MENU_UPDATED_TEXT = "Меню бота обновлено 👇";

export interface MenuSetupResult {
  ok: boolean;
  errors: string[];
}

export interface MenuRefreshResult extends MenuSetupResult {
  /** true = posted to the group, false = Telegram refused, null = no group configured. */
  groupPosted: boolean | null;
}

type MenuClient = Pick<BookTelegramClient, "setMyCommands" | "setChatMenuButton">;

export async function applyBotCommands(client: MenuClient, env: Env = process.env): Promise<MenuSetupResult> {
  const errors: string[] = [];
  const commands = botCommands();
  const fail = (what: string, description: string | null) => errors.push(`${what}: ${description ?? "нет ответа"}`);

  const all = await client.setMyCommands(commands, { type: "default" });
  if (!all.ok) fail("Команды (личные чаты)", all.description);
  const group = bookChatId(env);
  if (group) {
    const g = await client.setMyCommands(commands, { type: "chat", chat_id: group });
    if (!g.ok) fail("Команды (группа)", g.description);
  }
  const button = await client.setChatMenuButton();
  if (!button.ok) fail("Кнопка «Меню»", button.description);
  return { ok: errors.length === 0, errors };
}

export async function refreshBotMenu(
  client: MenuClient & Pick<BookTelegramClient, "sendMessage">,
  env: Env = process.env,
): Promise<MenuRefreshResult> {
  const r = await applyBotCommands(client, env);
  const group = bookChatId(env);
  if (!group) return { ...r, groupPosted: null };
  const posted = await client.sendMessage(group, MENU_UPDATED_TEXT, undefined, { keyboard: menuKeyboard() });
  const errors = posted ? r.errors : [...r.errors, "Сообщение в группу не отправлено (бот в группе? id группы верный?)"];
  return { ok: errors.length === 0, errors, groupPosted: posted };
}
