/**
 * The button menu: the one list, the Latin commands, the keyboard, `setMyCommands` payloads and
 * «Обновить меню бота» — against a mocked `fetch` (the real Telegram API is never called).
 */
import { describe, expect, it, vi } from "vitest";
import { createBookClient } from "./client";
import { BOT_MENU, botCommands, menuItemByCommand, menuItemByText, menuKeyboard } from "./menu";
import { applyBotCommands, MENU_UPDATED_TEXT, refreshBotMenu } from "./menuSetup";
import { step, TEXT, type FlowCtx, type FlowEntry, type FlowLookups } from "./flow";
import { menuEvent } from "./handler";

const TOKEN = "123:TEST";
const GROUP = "-1001234567890";

function fakeTelegram(fail: ReadonlySet<string> = new Set()) {
  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const method = String(url).split("/").pop()!;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ method, body });
    if (fail.has(method)) return Response.json({ ok: false, description: "Bad Request: nope" }, { status: 400 });
    return Response.json({ ok: true, result: method === "sendMessage" ? { message_id: 5 } : true });
  });
  const client = createBookClient({ token: TOKEN, fetch: fetchMock as unknown as typeof fetch, console: { error: () => {} } });
  return { calls, client };
}

describe("menu list", () => {
  it("commands are Latin lowercase (Telegram rule) with Russian descriptions, /menu included", () => {
    const cmds = botCommands();
    expect(cmds.map((c) => c.command)).toEqual(["kupil", "nakladnaya", "klient", "dolzhniki", "menu", "otmena"]);
    expect(cmds.find((c) => c.command === "dolzhniki")!.description).toBe("Кто нам должен");
    for (const c of cmds) {
      expect(c.command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(c.description).toMatch(/[А-Яа-я]/);
      expect(c.description.length).toBeLessThanOrEqual(256);
    }
  });

  it("keyboard: two buttons per row in the list order, «Отмена» alone at the bottom", () => {
    expect(menuKeyboard()).toEqual([
      ["🛒 Купил", "📄 Накладная"],
      ["💵 Клиент заплатил", "📋 Должники"],
      ["❌ Отмена"],
    ]);
    expect(menuKeyboard().flat()).toEqual(BOT_MENU.map((i) => i.text));
  });

  it("a pressed button is recognised by its exact text (spaces, case and emoji variation do not matter)", () => {
    expect(menuItemByText("🛒 Купил")?.id).toBe("bought");
    expect(menuItemByText("  📄  накладная ")?.id).toBe("paper");
    expect(menuItemByText("💵 Клиент заплатил")?.id).toBe("client");
    expect(menuItemByText("❌\uFE0F Отмена")?.id).toBe("cancel");
    expect(menuItemByText("📋 Должники")?.id).toBe("debtors");
    expect(menuItemByText("Купил")).toBeNull();
    expect(menuItemByText("Купил скотч у PRINT SUPPLY")).toBeNull();
    expect(menuItemByText("")).toBeNull();
    expect(menuItemByText(undefined)).toBeNull();
  });

  it("Latin commands map to the items and to the same flows as the kind buttons", () => {
    expect(menuEvent(menuItemByCommand("kupil")!)).toEqual({ type: "begin", data: "k:bought" });
    expect(menuEvent(menuItemByCommand("nakladnaya")!)).toEqual({ type: "begin", data: "k:paper" });
    expect(menuEvent(menuItemByCommand("klient")!)).toEqual({ type: "begin", data: "k:client" });
    expect(menuEvent(menuItemByCommand("otmena")!)).toEqual({ type: "command", command: "cancel" });
    expect(menuEvent(menuItemByCommand("dolzhniki")!)).toEqual({ type: "report", report: "debtors" });
    expect(menuItemByCommand("start")).toBeNull();
    expect(menuItemByCommand(null)).toBeNull();
  });

  it("/help explains every button", () => {
    for (const i of BOT_MENU) expect(TEXT.help).toContain(i.text);
    expect(TEXT.help).toContain("/menu");
  });
});

// ── Flow: a menu button ─────────────────────────────────────────────────────

const SUP = { idno: "1003600012345", name: "PRINT SUPPLY SRL" };
const lookups: FlowLookups = {
  searchSuppliers: async () => [SUP],
  supplierName: async () => SUP.name,
  searchOpenFiscalInvoices: async () => [],
  openFiscalInvoice: async () => null,
  openPurchaseInvoices: async () => [],
  openPurchaseInvoice: async () => null,
  topSuppliers: async () => [SUP],
  recentPurchaseInvoices: async () => [],
};
const ctx: FlowCtx = { senderName: "Виталий", senderIsOwner: false, now: new Date("2026-12-26T08:00:00.000Z"), lookups };

describe("flow — begin", () => {
  it("without a draft: a new entry of that kind and its first question", async () => {
    const r = await step(null, { type: "begin", data: "k:paper" }, ctx);
    expect(r.replaces).toBeUndefined();
    expect(r.next).toMatchObject({ kind: "paper_invoice", step: "p_supplier", status: "draft" });
    expect(r.replies.map((x) => x.text)).toEqual([TEXT.supplier]);

    const b = await step(null, { type: "begin", data: "k:bought" }, ctx);
    expect(b.next).toMatchObject({ kind: "purchase_paid", step: "b_supplier", data: { bought: true } });
  });

  it("an open draft mid-flow is replaced: notice + the new question", async () => {
    const draft: FlowEntry = { kind: "paper_invoice", status: "draft", step: "p_amount", data: { supplierIdno: SUP.idno }, fileIds: [] };
    const r = await step(draft, { type: "begin", data: "k:client" }, ctx);
    expect(r.replaces).toBe(true);
    expect(r.next).toMatchObject({ kind: "client_paid", step: "c_invoice", data: {} });
    expect(r.replies.map((x) => x.text)).toEqual([TEXT.previousCancelled, TEXT.clientInvoice]);
  });

  it("photos waiting for «Что это?» keep their files and get the kind", async () => {
    const draft = (await step(null, { type: "file", fileId: "F1" }, ctx)).next!;
    const r = await step(draft, { type: "begin", data: "k:paper" }, ctx);
    expect(r.replaces).toBeUndefined();
    expect(r.next).toMatchObject({ kind: "paper_invoice", step: "p_supplier", fileIds: ["F1"] });
  });

  it("«Отмена»: cancels with the keyboard, or says there is nothing to cancel", async () => {
    const draft = (await step(null, { type: "file", fileId: "F1" }, ctx)).next!;
    const c = await step(draft, { type: "command", command: "cancel" }, ctx);
    expect(c.next!.status).toBe("cancelled");
    expect(c.replies).toEqual([{ text: TEXT.cancelled, keyboard: true }]);
    const n = await step(null, { type: "command", command: "cancel" }, ctx);
    expect(n.next).toBeNull();
    expect(n.replies).toEqual([{ text: TEXT.nothingToCancel, keyboard: true }]);
  });
});

// ── setMyCommands / «Обновить меню бота» ────────────────────────────────────

describe("applyBotCommands / refreshBotMenu", () => {
  it("default scope always, the group scope only when TELEGRAM_BOOK_CHAT_ID is set, + menu button", async () => {
    const a = fakeTelegram();
    expect(await applyBotCommands(a.client, {})).toEqual({ ok: true, errors: [] });
    expect(a.calls.map((c) => c.method)).toEqual(["setMyCommands", "setChatMenuButton"]);
    expect(a.calls[0]!.body).toEqual({ commands: botCommands(), scope: { type: "default" } });
    expect(a.calls[1]!.body).toEqual({ menu_button: { type: "commands" } });

    const b = fakeTelegram();
    await applyBotCommands(b.client, { TELEGRAM_BOOK_CHAT_ID: GROUP });
    expect(b.calls.map((c) => c.method)).toEqual(["setMyCommands", "setMyCommands", "setChatMenuButton"]);
    expect(b.calls[1]!.body).toEqual({ commands: botCommands(), scope: { type: "chat", chat_id: GROUP } });
  });

  it("refusals come back as lines for the toast", async () => {
    const t = fakeTelegram(new Set(["setChatMenuButton"]));
    const r = await applyBotCommands(t.client, {});
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual(["Кнопка «Меню»: 400 Bad Request: nope"]);
  });

  it("posts «Меню бота обновлено 👇» with the persistent keyboard to the group only when it is configured", async () => {
    const none = fakeTelegram();
    expect(await refreshBotMenu(none.client, {})).toEqual({ ok: true, errors: [], groupPosted: null });
    expect(none.calls.some((c) => c.method === "sendMessage")).toBe(false);

    const g = fakeTelegram();
    expect(await refreshBotMenu(g.client, { TELEGRAM_BOOK_CHAT_ID: GROUP })).toEqual({ ok: true, errors: [], groupPosted: true });
    const sent = g.calls.filter((c) => c.method === "sendMessage");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({
      chat_id: GROUP,
      text: MENU_UPDATED_TEXT,
      reply_markup: { keyboard: menuKeyboard().map((row) => row.map((text) => ({ text }))), is_persistent: true, resize_keyboard: true },
    });

    const bad = fakeTelegram(new Set(["sendMessage"]));
    const r = await refreshBotMenu(bad.client, { TELEGRAM_BOOK_CHAT_ID: GROUP });
    expect(r).toMatchObject({ ok: false, groupPosted: false });
    expect(r.errors[0]).toContain("Сообщение в группу не отправлено");
  });

  it("inline buttons win over the keyboard (one markup per message)", async () => {
    const t = fakeTelegram();
    await t.client.sendMessage(1, "x", [[{ text: "A", data: "a" }]], { keyboard: menuKeyboard() });
    expect(t.calls[0]!.body.reply_markup).toEqual({ inline_keyboard: [[{ text: "A", callback_data: "a" }]] });
  });
});
