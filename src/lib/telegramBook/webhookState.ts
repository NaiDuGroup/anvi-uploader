/**
 * What the «Бот для бухгалтерии» block asks Telegram (super admin status endpoint only):
 * webhook state (`getWebhookInfo`) + `getMe` — is Group Privacy off (the bot then sees photos
 * in the group). The client is injected: tests pass a fake, never the real API.
 */
import type { BookTelegramClient } from "./client";
import { bookWebhookUrl } from "./config";

type Env = Readonly<Record<string, string | undefined>>;

export interface BookWebhookState {
  connected: boolean;
  reachable: boolean;
  url?: string;
  expectedUrl: string;
  pendingUpdateCount?: number;
  lastErrorAt?: string | null;
  lastErrorMessage?: string | null;
  /** From getMe; null when Telegram did not answer it. */
  bot?: { username: string | null; canReadAllGroupMessages: boolean } | null;
}

export async function bookWebhookState(
  client: Pick<BookTelegramClient, "getWebhookInfo" | "getMe"> | null,
  env: Env = process.env,
): Promise<BookWebhookState> {
  const expectedUrl = bookWebhookUrl(env);
  if (!client) return { connected: false, reachable: false, expectedUrl };
  const [info, me] = await Promise.all([client.getWebhookInfo(), client.getMe()]);
  if (!info) return { connected: false, reachable: false, expectedUrl, bot: me };
  return {
    reachable: true,
    connected: info.url === expectedUrl,
    url: info.url,
    expectedUrl,
    pendingUpdateCount: info.pendingUpdateCount,
    lastErrorAt: info.lastErrorDate ? new Date(info.lastErrorDate * 1000).toISOString() : null,
    lastErrorMessage: info.lastErrorMessage,
    bot: me,
  };
}
