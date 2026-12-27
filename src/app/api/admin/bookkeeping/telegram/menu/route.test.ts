/** «Обновить меню бота»: super admin only; commands again; the keyboard goes to the group only when it is set. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const guard = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/lib/settlements/guard", () => ({
  requireSuperAdmin: async () =>
    guard.allowed ? { user: { id: "u1", role: "superadmin" } } : { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) },
}));

import { POST } from "./route";

const calls: Array<{ method: string; body: Record<string, unknown> }> = [];

beforeEach(() => {
  guard.allowed = true;
  calls.length = 0;
  vi.stubEnv("TELEGRAM_BOOK_BOT_TOKEN", "123:TEST");
  vi.stubEnv("TELEGRAM_BOOK_CHAT_ID", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ method: String(url).split("/").pop()!, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
      return Response.json({ ok: true, result: true });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/admin/bookkeeping/telegram/menu", () => {
  it("without a group: commands + menu button, no message", async () => {
    const res = await POST();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, groupPosted: null });
    expect(calls.map((c) => c.method)).toEqual(["setMyCommands", "setChatMenuButton"]);
  });

  it("with a group: commands for both scopes and one message with the keyboard to the group", async () => {
    vi.stubEnv("TELEGRAM_BOOK_CHAT_ID", "-1001234567890");
    const res = await POST();
    expect(await res.json()).toEqual({ ok: true, groupPosted: true });
    expect(calls.map((c) => c.method)).toEqual(["setMyCommands", "setMyCommands", "setChatMenuButton", "sendMessage"]);
    expect(calls[3]!.body).toMatchObject({ chat_id: "-1001234567890", text: "Меню бота обновлено 👇", reply_markup: { is_persistent: true } });
  });

  it("not a super admin → 403, Telegram not called; no token → 400", async () => {
    guard.allowed = false;
    expect((await POST()).status).toBe(403);
    guard.allowed = true;
    vi.stubEnv("TELEGRAM_BOOK_BOT_TOKEN", "");
    expect((await POST()).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
