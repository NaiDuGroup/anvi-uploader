import { NextRequest, NextResponse } from "next/server";
import { bookBotToken, bookAdminOrigin } from "@/lib/telegramBook/config";
import { createBookClient } from "@/lib/telegramBook/client";
import { botUsernameResolver } from "@/lib/telegramBook/botName";
import { recordGroupMigration } from "@/lib/telegramBook/groupMigration";
import { handleBookWebhook } from "@/lib/telegramBook/handler";
import { prismaBookLookups, prismaBookRepo, storeBookPhoto } from "@/lib/telegramBook/server";
import { prismaAskRepo } from "@/lib/telegramBook/asksServer";
import { loadDebtBook } from "@/lib/bookkeeping/debtBookLoad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Bookkeeping Telegram bot webhook (public: Telegram calls it). Checked by the
 * `X-Telegram-Bot-Api-Secret-Token` header and the allow-list; see `src/lib/telegramBook/handler.ts`
 * and docs/telegram-book-bot.md. API routes never pass the admin middleware (its API matcher only
 * takes accountant session cookies), so nothing else is needed to let Telegram in.
 */
export async function POST(request: NextRequest) {
  const token = bookBotToken();
  if (!token) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const body = await request.json().catch(() => null);
  const client = createBookClient({ token });
  const result = await handleBookWebhook(
    { secretHeader: request.headers.get("x-telegram-bot-api-secret-token"), body },
    {
      env: process.env,
      repo: prismaBookRepo,
      client,
      lookups: prismaBookLookups,
      storePhoto: storeBookPhoto,
      adminUrl: `${bookAdminOrigin()}/admin/bookkeeping/documents/telegram`,
      asks: prismaAskRepo,
      // «📋 Должники»: the same debt book as «Бухгалтерия → Клиенты».
      debtors: loadDebtBook,
      botUsername: botUsernameResolver(client, process.env),
      onGroupMigrated: recordGroupMigration,
    },
  );
  return NextResponse.json(result.body, { status: result.status });
}
