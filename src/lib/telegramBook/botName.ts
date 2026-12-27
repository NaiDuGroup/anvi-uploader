/**
 * Our bot's username (lower case) for «/start@other_bot» in the group: from Telegram's getMe,
 * remembered for the life of the server instance; while getMe does not answer —
 * `TELEGRAM_BOOK_BOT_USERNAME` if set, else null (the caller then keeps the old behaviour).
 * getMe is asked only when a command with «@…» actually comes, and at most every 10 min after a failure.
 */
import type { BookTelegramClient } from "./client";
import { bookBotUsernameEnv } from "./config";

type Env = Readonly<Record<string, string | undefined>>;

export const BOT_NAME_RETRY_MS = 10 * 60 * 1000;

let known: string | null = null;
let failedAt = 0;

export function botUsernameResolver(client: Pick<BookTelegramClient, "getMe">, env: Env, now: () => number = Date.now) {
  return async (): Promise<string | null> => {
    if (known) return known;
    if (now() - failedAt >= BOT_NAME_RETRY_MS) {
      const me = await client.getMe().catch(() => null);
      const name = me?.username?.trim().replace(/^@/, "").toLowerCase() || null;
      if (name) {
        known = name;
        return name;
      }
      failedAt = now();
    }
    return bookBotUsernameEnv(env);
  };
}

/** Tests only: forget the remembered name. */
export function resetBotUsernameCache(): void {
  known = null;
  failedAt = 0;
}
