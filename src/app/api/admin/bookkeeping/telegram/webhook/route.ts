import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { bookBotSecret, bookBotToken, bookWebhookUrl } from "@/lib/telegramBook/config";
import { createBookClient } from "@/lib/telegramBook/client";

export const runtime = "nodejs";

/** Bot webhook state from Telegram (`getWebhookInfo`; the URL only, never the token). Super admin only. */
export async function GET() {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const token = bookBotToken();
  const expected = bookWebhookUrl();
  if (!token) return NextResponse.json({ connected: false, reachable: false, expectedUrl: expected });
  const info = await createBookClient({ token }).getWebhookInfo();
  if (!info) return NextResponse.json({ connected: false, reachable: false, expectedUrl: expected });
  return NextResponse.json({
    reachable: true,
    connected: info.url === expected,
    url: info.url,
    expectedUrl: expected,
    pendingUpdateCount: info.pendingUpdateCount,
    lastErrorAt: info.lastErrorDate ? new Date(info.lastErrorDate * 1000).toISOString() : null,
    lastErrorMessage: info.lastErrorMessage,
  });
}

/** «Подключить бота»: setWebhook(print.anvi.md/api/telegram/book, secret, message + callback_query). Super admin only. */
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
  const r = await createBookClient({ token }).setWebhook(bookWebhookUrl(), secret);
  if (!r.ok) {
    return NextResponse.json({ error: `Telegram не принял: ${r.description ?? "нет ответа"}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true, url: bookWebhookUrl() });
}
