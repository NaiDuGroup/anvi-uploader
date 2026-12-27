import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { bookBotSecret, bookBotToken, bookWebhookUrl } from "@/lib/telegramBook/config";
import { createBookClient } from "@/lib/telegramBook/client";
import { bookWebhookState } from "@/lib/telegramBook/webhookState";
import { applyBotCommands } from "@/lib/telegramBook/menuSetup";

export const runtime = "nodejs";

/**
 * Bot state from Telegram: `getWebhookInfo` (the URL only, never the token) + `getMe`
 * (whether Group Privacy is off). Super admin only.
 */
export async function GET() {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const token = bookBotToken();
  return NextResponse.json(await bookWebhookState(token ? createBookClient({ token }) : null));
}

/**
 * «Подключить бота»: setWebhook(print.anvi.md/api/telegram/book, secret, message + callback_query),
 * then the commands of Telegram «Menu» (`menuWarnings` when Telegram refused them: the webhook still works).
 * Super admin only.
 */
export async function POST() {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const token = bookBotToken();
  const secret = bookBotSecret();
  if (!token || !secret) {
    return NextResponse.json(
      { error: "Бот не настроен: задайте TELEGRAM_BOOK_BOT_TOKEN и TELEGRAM_BOOK_WEBHOOK_SECRET (32+ знака) и сделайте Redeploy" },
      { status: 400 },
    );
  }
  const client = createBookClient({ token });
  const r = await client.setWebhook(bookWebhookUrl(), secret);
  if (!r.ok) {
    return NextResponse.json({ error: `Telegram не принял: ${r.description ?? "нет ответа"}` }, { status: 502 });
  }
  const menu = await applyBotCommands(client);
  return NextResponse.json({ ok: true, url: bookWebhookUrl(), menuWarnings: menu.errors });
}
