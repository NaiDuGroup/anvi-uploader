/**
 * «✅ Проверено» / «❌ Отклонено» to the sender through the bookkeeping bot (server only).
 * Without a token nothing is sent (the entry is still reviewed).
 */
import { bookBotToken } from "./config";
import { createBookClient, type BookClientDeps } from "./client";

export function bookNotifier(
  deps: Pick<BookClientDeps, "fetch"> & { env?: Readonly<Record<string, string | undefined>> } = {},
): ((chatId: string, text: string) => Promise<boolean>) | undefined {
  const token = bookBotToken(deps.env ?? process.env);
  if (!token) return undefined;
  const client = createBookClient({ token, fetch: deps.fetch });
  return (chatId, text) => client.sendMessage(chatId, text);
}
