import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { bookBotToken } from "@/lib/telegramBook/config";
import { createBookClient } from "@/lib/telegramBook/client";
import { refreshBotMenu } from "@/lib/telegramBook/menuSetup";

export const runtime = "nodejs";

/**
 * «Обновить меню бота»: the commands in Telegram «Menu» again (private chats + the group) and one
 * message «Меню бота обновлено 👇» with the persistent keyboard to `TELEGRAM_BOOK_CHAT_ID` (only
 * when it is set). Super admin only. 200 `{ ok, groupPosted }` / 502 `{ error }` with every refusal.
 */
export async function POST() {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const token = bookBotToken();
  if (!token) {
    return NextResponse.json({ error: "Бот не настроен: задайте TELEGRAM_BOOK_BOT_TOKEN и сделайте Redeploy" }, { status: 400 });
  }
  const r = await refreshBotMenu(createBookClient({ token }));
  if (!r.ok) return NextResponse.json({ error: `Telegram не принял: ${r.errors.join("; ")}`, groupPosted: r.groupPosted }, { status: 502 });
  return NextResponse.json({ ok: true, groupPosted: r.groupPosted });
}
