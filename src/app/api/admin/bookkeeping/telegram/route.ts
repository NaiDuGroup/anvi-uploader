import { NextRequest, NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { isSuperAdmin } from "@/lib/roles";
import { bookBotStatus } from "@/lib/telegramBook/config";
import { pendingGroupMigration } from "@/lib/telegramBook/groupMigration";
import { countPendingBookEntries, listBookEntries } from "@/lib/telegramBook/server";
import type { TgListResponse } from "@/lib/telegramBook/types";

export const runtime = "nodejs";

/**
 * «Из Telegram»: entries waiting for «Верно» + the last 50 checked + «Ждут фактуру», open bot
 * questions and muted suppliers (super admin + accountant read).
 * `?count=1` → `{ pendingCount }` only («Сегодня»). The bot status (never the token) is super admin only.
 */
export async function GET(request: NextRequest) {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    if (request.nextUrl.searchParams.get("count") === "1") {
      return NextResponse.json({ pendingCount: await countPendingBookEntries() });
    }
    const { pending, checked, waiting, asks, mutes, asksWaiting } = await listBookEntries();
    const body: TgListResponse = { pending, checked, pendingCount: pending.length, waiting, asks, mutes, asksWaiting };
    if (isSuperAdmin(g.user.role)) {
      body.status = {
        ...bookBotStatus(),
        groupMigratedTo: await pendingGroupMigration().catch((error) => {
          console.error("[telegram-book] group migration not read:", error);
          return null;
        }),
      };
    }
    return NextResponse.json(body);
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/telegram:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
