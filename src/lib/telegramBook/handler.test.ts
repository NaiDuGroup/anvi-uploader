/**
 * Webhook handler: secret check, allow-list, dedupe, private chats, the draft lifecycle and
 * the photo download on «Отправить» — against a fake repo and a mocked `fetch` (the real
 * Telegram API is never called).
 */
import { describe, expect, it, vi } from "vitest";
import { createBookClient } from "./client";
import {
  commandName,
  DRAFT_TTL_MS,
  GROUP_ID_TEXT,
  handleBookWebhook,
  mergeReplies,
  splitOwner,
  STRANGER_TEXT,
  tagButtons,
  type BookHandlerDeps,
  type BookRepo,
  type StoredEntry,
} from "./handler";
import { TEXT, type FlowLookups } from "./flow";
import { fakeAskRepo } from "./asks.testkit";
import { debtBook, debtRow } from "./debtors.testkit";
import { DEBTORS_TEXT } from "./debtors";

const SECRET = "s3cret_s3cret_s3cret_s3cret_s3cret_42";
const TOKEN = "123:TEST";
const ENV = {
  TELEGRAM_BOOK_BOT_TOKEN: TOKEN,
  TELEGRAM_BOOK_WEBHOOK_SECRET: SECRET,
  TELEGRAM_BOOK_USERS: "100=Анатолий*,200=Виталий",
};
const NOW = new Date("2026-12-26T08:00:00.000Z");
const SUP = { idno: "1003600012345", name: "PRINT SUPPLY SRL" };

const lookups: FlowLookups = {
  searchSuppliers: async () => [SUP],
  supplierName: async (idno) => (idno === SUP.idno ? SUP.name : null),
  searchOpenFiscalInvoices: async () => [],
  openFiscalInvoice: async () => null,
  openPurchaseInvoices: async () => [],
  openPurchaseInvoice: async () => null,
  topSuppliers: async () => [SUP],
  recentPurchaseInvoices: async () => [],
};

function fakeRepo() {
  const entries: Array<StoredEntry & { status: string; photoKeys?: string[]; submittedAt?: Date }> = [];
  const updates = new Set<number>();
  let n = 0;
  const repo: BookRepo = {
    claimUpdate: async (id) => {
      if (updates.has(id)) return false;
      updates.add(id);
      return true;
    },
    pruneUpdates: vi.fn(async () => {}),
    findOpenDraft: async (uid, chatId) =>
      entries.find((e) => e.telegramUserId === uid && e.chatId === chatId && e.status === "draft") ?? null,
    createEntry: async (e) => {
      const row = { ...e, id: `e${++n}`, updatedAt: NOW };
      entries.push(row);
      return row;
    },
    saveEntry: async (id, e) => {
      Object.assign(entries.find((x) => x.id === id)!, e, { updatedAt: NOW });
    },
    submitEntry: async (id, photoKeys, at, status = "pending") => {
      Object.assign(entries.find((x) => x.id === id)!, { status, photoKeys, submittedAt: at });
    },
  };
  return { repo, entries };
}

/** Fake Telegram: records Bot API calls, serves getFile + the file bytes. */
function fakeTelegram(opts: { fileFails?: boolean } = {}) {
  const calls: Array<{ method: string; body: Record<string, unknown> }> = [];
  const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`)) {
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), { status: opts.fileFails ? 404 : 200 });
    }
    const method = u.split("/").pop()!;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ method, body });
    if (method === "getFile") return Response.json({ ok: true, result: { file_path: `photos/${String(body.file_id)}.jpg`, file_size: 6 } });
    return Response.json({ ok: true, result: true });
  });
  const sent = () => calls.filter((c) => c.method === "sendMessage").map((c) => ({ chat: c.body.chat_id, text: String(c.body.text) }));
  return { calls, sent, fetch: fetchMock as unknown as typeof fetch };
}

function deps(over: Partial<BookHandlerDeps> = {}, tg = fakeTelegram(), store = fakeRepo()) {
  const stored: Array<{ target: string; idno: string; fileName: string; contentType: string; bytes: number }> = [];
  const d: BookHandlerDeps = {
    env: ENV,
    repo: store.repo,
    client: createBookClient({ token: TOKEN, fetch: tg.fetch, console: { error: () => {} } }),
    lookups,
    storePhoto: async (target, idno, fileName, contentType, data) => {
      stored.push({ target, idno, fileName, contentType, bytes: data.byteLength });
      return `paper-invoices/${idno}/1700000000000-abcdefgh-${fileName.replace(/\..*$/, "")}.jpg`;
    },
    now: () => NOW,
    console: { error: () => {} },
    adminUrl: "https://print.anvi.md/admin/bookkeeping/documents/telegram",
    ...over,
  };
  return { d, tg, store, stored };
}

let updateId = 1000;
const msg = (from: number, m: Record<string, unknown>, chatType = "private") => ({
  update_id: ++updateId,
  message: { message_id: updateId, from: { id: from }, chat: { id: from, type: chatType }, ...m },
});
/** A message in a group (chat id negative). */
const gmsg = (chatId: number, from: number, m: Record<string, unknown>, chatType = "supergroup") => ({
  update_id: ++updateId,
  message: { message_id: updateId, from: { id: from, first_name: "X" }, chat: { id: chatId, type: chatType }, ...m },
});
/** A button press in a group on a bot message that replied to the user's message `replyTo`. */
const gpress = (chatId: number, from: number, data: string, replyTo = 7) => ({
  update_id: ++updateId,
  callback_query: {
    id: `cb${updateId}`,
    from: { id: from },
    data,
    message: { message_id: 900 + updateId, chat: { id: chatId, type: "supergroup" }, reply_to_message: { message_id: replyTo } },
  },
});
const press = (from: number, data: string) => ({
  update_id: ++updateId,
  callback_query: { id: `cb${updateId}`, from: { id: from }, data, message: { message_id: 1, chat: { id: from, type: "private" } } },
});

describe("handleBookWebhook — gates", () => {
  it("no token or no secret → 503", async () => {
    const { d } = deps({ env: { ...ENV, TELEGRAM_BOOK_BOT_TOKEN: "" } });
    expect((await handleBookWebhook({ secretHeader: SECRET, body: msg(100, { text: "/start" }) }, d)).status).toBe(503);
    const { d: d2 } = deps({ env: { ...ENV, TELEGRAM_BOOK_WEBHOOK_SECRET: "" } });
    expect((await handleBookWebhook({ secretHeader: SECRET, body: msg(100, { text: "/start" }) }, d2)).status).toBe(503);
  });

  it("wrong or missing secret header → 401 and nothing happens", async () => {
    const { d, tg } = deps();
    expect((await handleBookWebhook({ secretHeader: "nope", body: msg(100, { text: "/start" }) }, d)).status).toBe(401);
    expect((await handleBookWebhook({ secretHeader: null, body: msg(100, { text: "/start" }) }, d)).status).toBe(401);
    expect(tg.calls).toEqual([]);
  });

  it("a stranger gets his id once and nothing else is stored", async () => {
    const { d, tg, store } = deps();
    const r = await handleBookWebhook({ secretHeader: SECRET, body: msg(999, { text: "/start" }) }, d);
    expect(r.status).toBe(200);
    expect(tg.sent()).toEqual([{ chat: 999, text: STRANGER_TEXT(999) }]);
    expect(store.entries).toEqual([]);
  });

  it("the same update_id twice is handled once", async () => {
    const { d, tg } = deps();
    const body = msg(200, { text: "/start" });
    await handleBookWebhook({ secretHeader: SECRET, body }, d);
    const again = await handleBookWebhook({ secretHeader: SECRET, body }, d);
    expect(again.body).toMatchObject({ duplicate: true });
    expect(tg.sent()).toHaveLength(1);
  });

  it("without TELEGRAM_BOOK_CHAT_ID every group is «another group»: plain messages ignored", async () => {
    const { d, tg } = deps();
    const r = await handleBookWebhook({ secretHeader: SECRET, body: gmsg(-555, 200, { text: "привет" }) }, d);
    expect(r.body).toMatchObject({ ignored: "other_group" });
    expect(tg.calls).toEqual([]);
  });

  it("an error inside → «Не получилось…» and still 200", async () => {
    const { d, tg } = deps({
      repo: { ...fakeRepo().repo, findOpenDraft: async () => Promise.reject(new Error("db down")) },
    });
    const r = await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "привет" }) }, d);
    expect(r.status).toBe(200);
    expect(tg.sent().at(-1)!.text).toBe(TEXT.failed);
  });
});

describe("handleBookWebhook — conversation", () => {
  it("photo → paper invoice → «Отправить»: photos downloaded and stored, entry pending, owner told", async () => {
    const { d, tg, store, stored } = deps();
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { photo: [{ file_id: "small", file_size: 10, width: 90, height: 90 }, { file_id: "BIG", file_size: 900, width: 1280, height: 960 }] }));
    expect(store.entries[0]).toMatchObject({ fileIds: ["BIG"], step: "kind", senderName: "Виталий", chatId: "200" });
    await send(press(200, "k:paper"));
    await send(press(200, `s:${SUP.idno}`));
    await send(msg(200, { text: "1 250,50" }));
    await send(msg(200, { text: "AAX0546002" }));
    await send(press(200, "d:today"));
    await send(press(200, "pay:card"));
    expect(store.entries[0]!.step).toBe("summary");
    await send(press(200, "go"));

    expect(store.entries[0]).toMatchObject({ status: "pending", submittedAt: NOW });
    expect(store.entries[0]!.photoKeys).toEqual([`paper-invoices/${SUP.idno}/1700000000000-abcdefgh-BIG.jpg`]);
    expect(stored).toEqual([{ target: "paper", idno: SUP.idno, fileName: "BIG.jpg", contentType: "image/jpeg", bytes: 6 }]);
    expect(tg.calls.filter((c) => c.method === "getFile").map((c) => c.body.file_id)).toEqual(["BIG"]);
    expect(tg.sent().some((s) => s.chat === 200 && s.text === TEXT.submitted)).toBe(true);
    const ownerMsg = tg.sent().find((s) => s.chat === "100");
    expect(ownerMsg?.text).toContain("На проверку от Виталий");
    // Every button press is answered and its keyboard removed.
    expect(tg.calls.filter((c) => c.method === "answerCallbackQuery")).toHaveLength(5);
    expect(tg.calls.filter((c) => c.method === "editMessageReplyMarkup")).toHaveLength(5);
  });

  it("a failed download keeps the draft and offers «Отправить» again", async () => {
    const tg = fakeTelegram({ fileFails: true });
    const { d, store } = deps({}, tg);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(100, { photo: [{ file_id: "P", file_size: 10 }] }));
    for (const ev of [press(100, "k:paper"), press(100, `s:${SUP.idno}`), msg(100, { text: "10" }), msg(100, { text: "A1" }), press(100, "d:today"), press(100, "pay:unpaid"), press(100, "go")]) {
      await send(ev);
    }
    expect(store.entries[0]!.status).toBe("draft");
    expect(tg.sent().at(-1)!.text).toContain("Не получилось сохранить фото");
  });

  it("documents: pdf accepted, other types refused", async () => {
    const { d, tg, store } = deps();
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { document: { file_id: "D1", file_name: "scan.pdf", mime_type: "application/pdf", file_size: 1000 } }) }, d);
    expect(store.entries[0]!.fileIds).toEqual(["D1"]);
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { document: { file_id: "D2", file_name: "a.docx", mime_type: "application/msword" } }) }, d);
    expect(store.entries[0]!.fileIds).toEqual(["D1"]);
    expect(tg.sent().at(-2)!.text).toBe(TEXT.badFileType);
  });

  it("a draft older than 24 h is abandoned: the next message starts fresh", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { photo: [{ file_id: "OLD" }] }) }, d);
    store.entries[0]!.updatedAt = new Date(NOW.getTime() - DRAFT_TTL_MS - 1000);
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "привет" }) }, d);
    expect(store.entries[0]!.status).toBe("cancelled");
    expect(tg.sent().at(-1)!.text).toBe(TEXT.menu);
  });
});

// ── Group mode ──────────────────────────────────────────────────────────────

const GROUP = -1001234567890;
const GENV = { ...ENV, TELEGRAM_BOOK_USERS: "100=Анатолий*,200=Виталий,300=Ангелина", TELEGRAM_BOOK_CHAT_ID: String(GROUP) };

function groupDeps(store = fakeRepo()) {
  return deps({ env: GENV }, fakeTelegram(), store);
}

/** sendMessage calls with chat, text, reply target and callback data of the buttons. */
function groupSent(tg: ReturnType<typeof fakeTelegram>) {
  return tg.calls
    .filter((c) => c.method === "sendMessage")
    .map((c) => {
      const markup = c.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data: string }>> } | undefined;
      return {
        chat: c.body.chat_id,
        text: String(c.body.text),
        replyTo: (c.body.reply_parameters as { message_id?: number } | undefined)?.message_id ?? null,
        data: markup?.inline_keyboard?.flat().map((b) => b.callback_data) ?? [],
      };
    });
}

const MENU_ROWS = [
  ["🛒 Купил", "📄 Накладная"],
  ["💵 Клиент заплатил", "📋 Должники"],
  ["❌ Отмена"],
];

/** The persistent reply keyboard of a sendMessage call (button texts), null without one. */
function replyKeyboard(call: { body: Record<string, unknown> }): string[][] | null {
  const m = call.body.reply_markup as { keyboard?: Array<Array<{ text: string }>>; is_persistent?: boolean; resize_keyboard?: boolean } | undefined;
  if (!m?.keyboard) return null;
  expect(m.is_persistent).toBe(true);
  expect(m.resize_keyboard).toBe(true);
  return m.keyboard.map((row) => row.map((b) => b.text));
}

describe("handleBookWebhook — group", () => {
  it("/start in an unknown group: an allowed user gets the group id, a stranger nothing", async () => {
    const { d, tg } = groupDeps();
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    const body = gmsg(-42, 200, { text: "/start@anvi_buh_bot" }, "group");
    await send(body);
    expect(groupSent(tg)).toEqual([{ chat: -42, text: GROUP_ID_TEXT(-42), replyTo: body.message.message_id, data: [] }]);
    await send(gmsg(-42, 999, { text: "/start" }, "group"));
    await send(gmsg(-42, 200, { text: "привет" }, "group"));
    await send(gmsg(-42, 200, { photo: [{ file_id: "P" }] }, "group"));
    expect(groupSent(tg)).toHaveLength(1);
    // /chatid works too
    await send(gmsg(-43, 100, { text: "/chatid" }));
    expect(groupSent(tg).at(-1)!.text).toBe(GROUP_ID_TEXT(-43));
  });

  it("someone not on the list in our group is ignored silently", async () => {
    const { d, tg, store } = groupDeps();
    await handleBookWebhook({ secretHeader: SECRET, body: gmsg(GROUP, 999, { text: "/start" }) }, d);
    await handleBookWebhook({ secretHeader: SECRET, body: gmsg(GROUP, 999, { photo: [{ file_id: "P" }] }) }, d);
    expect(tg.calls).toEqual([]);
    expect(store.entries).toEqual([]);
  });

  it("plain text without an open draft is ignored; unknown commands and stickers too", async () => {
    const { d, tg, store } = groupDeps();
    for (const m of [{ text: "Кто сегодня в студии?" }, { text: "/weather@other_bot" }, { sticker: { file_id: "S" } }]) {
      const r = await handleBookWebhook({ secretHeader: SECRET, body: gmsg(GROUP, 200, m) }, d);
      expect(r.body).toMatchObject({ ignored: "group_noise" });
    }
    expect(tg.calls).toEqual([]);
    expect(store.entries).toEqual([]);
  });

  it("/start@bot shows the menu addressed by name, as a reply, with the persistent keyboard", async () => {
    const { d, tg } = groupDeps();
    const body = gmsg(GROUP, 200, { text: "/start@anvi_buh_bot" });
    await handleBookWebhook({ secretHeader: SECRET, body }, d);
    expect(groupSent(tg)).toEqual([
      {
        chat: GROUP,
        text: `Виталий, ${TEXT.menu.charAt(0).toLowerCase()}${TEXT.menu.slice(1)}`,
        replyTo: body.message.message_id,
        data: [],
      },
    ]);
    expect(replyKeyboard(tg.calls.at(-1)!)).toEqual(MENU_ROWS);
  });

  it("photo → draft in this chat; text taken only at a text step; another member's press refused", async () => {
    const store = fakeRepo();
    const { d, tg, stored } = groupDeps(store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);

    const photo = gmsg(GROUP, 200, { photo: [{ file_id: "G1", file_size: 100 }] });
    await send(photo);
    expect(store.entries[0]).toMatchObject({ chatId: String(GROUP), telegramUserId: "200", step: "kind", fileIds: ["G1"] });
    expect(groupSent(tg).at(-1)).toMatchObject({ text: "Виталий, что это?", replyTo: photo.message.message_id });

    // While the draft waits for a button, chatter is ignored.
    const before = tg.calls.length;
    await send(gmsg(GROUP, 200, { text: "щас" }));
    expect(tg.calls.length).toBe(before);

    // Angelina presses Vitaly's button: refused, nothing changes.
    await send(gpress(GROUP, 300, "k:paper~200"));
    expect(tg.calls.at(-1)).toMatchObject({ method: "answerCallbackQuery", body: { text: "Это запись Виталий" } });
    expect(tg.calls.filter((c) => c.method === "editMessageReplyMarkup")).toHaveLength(0);
    expect(store.entries[0]!.step).toBe("kind");
    expect(store.entries).toHaveLength(1);

    // Vitaly presses it: the next question replies to his photo.
    await send(gpress(GROUP, 200, "k:paper~200", photo.message.message_id));
    expect(store.entries[0]!.step).toBe("p_supplier");
    expect(groupSent(tg).at(-1)).toMatchObject({ text: "Виталий, поставщик? Напишите часть названия или IDNO (13 цифр).", replyTo: photo.message.message_id, data: ["x~200"] });

    // Angelina's text does not touch Vitaly's draft (she has none → ignored).
    await send(gmsg(GROUP, 300, { text: SUP.idno }));
    expect(store.entries[0]!.data.supplierIdno).toBeUndefined();

    // Vitaly's text at a text step is taken.
    const idnoMsg = gmsg(GROUP, 200, { text: SUP.idno });
    await send(idnoMsg);
    expect(store.entries[0]).toMatchObject({ step: "p_amount", data: { supplierIdno: SUP.idno, supplierName: SUP.name } });
    expect(groupSent(tg).at(-1)).toMatchObject({ replyTo: idnoMsg.message.message_id });
    await send(gmsg(GROUP, 200, { text: "500" }));
    await send(gmsg(GROUP, 200, { text: "AAX1" }));
    await send(gpress(GROUP, 200, "d:today~200"));
    await send(gpress(GROUP, 200, "pay:till~200"));
    expect(store.entries[0]!.step).toBe("summary");
    await send(gpress(GROUP, 200, "go~200"));

    expect(store.entries[0]).toMatchObject({ status: "pending" });
    expect(stored).toHaveLength(1);
    const last = groupSent(tg).at(-1)!;
    expect(last.chat).toBe(GROUP);
    expect(last.text).toContain("Виталий, отправлено владельцу на проверку");
    expect(last.text).toContain("https://print.anvi.md/admin/bookkeeping/documents/telegram");
    // No separate private ping to the owner for a group entry.
    expect(groupSent(tg).some((s) => s.chat === "100")).toBe(false);
  });

  it("two people run drafts at the same time; a private draft and a group draft never mix", async () => {
    const store = fakeRepo();
    const { d } = groupDeps(store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { photo: [{ file_id: "PRIV" }] }));
    await send(gmsg(GROUP, 200, { photo: [{ file_id: "GV" }] }));
    await send(gmsg(GROUP, 300, { photo: [{ file_id: "GA" }] }));
    expect(store.entries.map((e) => [e.chatId, e.telegramUserId, e.fileIds, e.status])).toEqual([
      ["200", "200", ["PRIV"], "draft"],
      [String(GROUP), "200", ["GV"], "draft"],
      [String(GROUP), "300", ["GA"], "draft"],
    ]);
    // /cancel in the group cancels only Vitaly's group draft.
    await send(gmsg(GROUP, 200, { text: "/cancel@anvi_buh_bot" }));
    expect(store.entries.map((e) => e.status)).toEqual(["draft", "cancelled", "draft"]);
  });

  it("a wrong file in the group is ignored unless the draft waits for a photo", async () => {
    const { d, tg, store } = groupDeps();
    const docx = { document: { file_id: "D", file_name: "price.xlsx", mime_type: "application/vnd.ms-excel" } };
    await handleBookWebhook({ secretHeader: SECRET, body: gmsg(GROUP, 200, docx) }, d);
    expect(tg.calls).toEqual([]);
    expect(store.entries).toEqual([]);
  });

  it("supergroup migration is logged, nothing is answered", async () => {
    const errors: unknown[] = [];
    const { d, tg } = deps({ env: GENV, console: { error: (...a: unknown[]) => void errors.push(a.join(" ")) } });
    const r = await handleBookWebhook({ secretHeader: SECRET, body: gmsg(-77, 100, { migrate_to_chat_id: -1009 }, "group") }, d);
    expect(r.body).toMatchObject({ ignored: "migrated" });
    expect(String(errors[0])).toContain("-1009");
    expect(tg.calls).toEqual([]);
  });

  it("private chats keep their texts: no name prefix, no reply, untagged buttons, owner pinged", async () => {
    const { d, tg } = groupDeps();
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "/start@anvi_buh_bot" }) }, d);
    expect(groupSent(tg)).toEqual([{ chat: 200, text: TEXT.menu, replyTo: null, data: [] }]);
    expect(replyKeyboard(tg.calls.at(-1)!)).toEqual(MENU_ROWS);
  });
});

describe("group helpers", () => {
  it("commandName strips the @bot suffix and arguments", () => {
    expect(commandName("/start@anvi_buh_bot")).toBe("start");
    expect(commandName("/Cancel please")).toBe("cancel");
    expect(commandName("hello")).toBeNull();
    expect(commandName(undefined)).toBeNull();
  });

  it("owner tag round-trips and stays within 64 bytes for the longest button", () => {
    const tagged = tagButtons([[{ text: "x", data: `pi:${"a".repeat(36)}` }]], "1234567890123")!;
    expect(Buffer.byteLength(tagged[0]![0]!.data)).toBeLessThanOrEqual(64);
    expect(splitOwner(tagged[0]![0]!.data)).toEqual({ data: `pi:${"a".repeat(36)}`, owner: "1234567890123" });
    expect(splitOwner("pay:own")).toEqual({ data: "pay:own", owner: null });
  });

  it("mergeReplies joins texts before a message with buttons", () => {
    expect(mergeReplies([{ text: "a" }, { text: "b", buttons: [[{ text: "B", data: "b" }]] }, { text: "c" }])).toEqual([
      { text: "a\nb", buttons: [[{ text: "B", data: "b" }]] },
      { text: "c" },
    ]);
  });
});

// ── Stage 2: «🛒 Купил» notes and the bot questions ─────────────────────────

describe("handleBookWebhook — stage 2", () => {
  it("«🛒 Купил» without an invoice → saved as waiting_invoice, «Записал…», no owner ping", async () => {
    const { d, tg, store } = deps();
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    for (const ev of [press(200, "k:bought"), press(200, `s:${SUP.idno}`), press(200, "ps:till"), press(200, "np"), press(200, "go")]) {
      await send(ev);
    }
    expect(store.entries[0]).toMatchObject({ kind: "purchase_note", status: "waiting_invoice", photoKeys: [] });
    expect(tg.sent().at(-1)!.text).toBe("Записал: покупка у PRINT SUPPLY SRL, наличными из кассы. Когда придёт фактура, спрошу в группе.");
    expect(tg.sent().some((m) => m.chat === "100")).toBe(false);
  });

  /** A question already posted in the group (message 777). */
  async function withAsk() {
    const store = fakeRepo();
    const f = fakeAskRepo();
    // One table in production: the presser's photo draft must be a draft the webhook finds.
    f.repo.createPurchaseDraft = async (input) =>
      (
        await store.repo.createEntry({
          kind: "purchase_paid",
          status: "draft",
          step: "b_photo",
          data: input.data,
          fileIds: [],
          telegramUserId: input.telegramUserId,
          senderName: input.senderName,
          chatId: input.chatId,
        })
      ).id;
    const askId = (await f.repo.createAsk({
      chatId: String(GROUP),
      invoice: { id: "22222222-2222-4222-8222-222222222222", supplierIdno: SUP.idno, supplierName: SUP.name, document: "EBP000123", amount: 750, issueDate: "2026-12-26" },
      noteId: null,
      text: "🧾 Новая фактура: PRINT SUPPLY SRL",
    }))!;
    await f.repo.setAskMessage(askId, 777);
    const tg = fakeTelegram();
    const { d } = deps({ env: GENV, asks: f.repo }, tg, store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    return { f, tg, store, askId, send, ask: () => f.entries.find((e) => e.id === askId)! };
  }

  it("group: «Я покупал» → method (bound to him) → photo → «Отправить»: pending purchase, question closed", async () => {
    const { tg, store, askId, send, ask } = await withAsk();
    await send(gpress(GROUP, 300, `a:b:${askId}`));
    expect(ask().step).toBe("ask_buyer");
    expect(groupSent(tg).at(-1)).toMatchObject({ text: "Ангелина, как платили?", replyTo: 777 });
    expect(groupSent(tg).at(-1)!.data).toContain(`a:m:${askId}:c~300`);

    // Виталий presses Ангелина's button: refused by the tag.
    await send(gpress(GROUP, 200, `a:m:${askId}:c~300`));
    expect(tg.calls.at(-1)).toMatchObject({ method: "answerCallbackQuery", body: { text: "Это запись Ангелина" } });

    await send(gpress(GROUP, 300, `a:m:${askId}:c~300`));
    expect(store.entries[0]).toMatchObject({ status: "draft", step: "b_photo", telegramUserId: "300" });
    expect(groupSent(tg).at(-1)!.text).toBe("Ангелина, пришлите фото чека. Если чека нет — нажмите «Без фото».");

    await send(gmsg(GROUP, 300, { photo: [{ file_id: "R1" }] }));
    expect(store.entries[0]!.step).toBe("summary");
    await send(gpress(GROUP, 300, "go~300"));
    expect(store.entries[0]).toMatchObject({ status: "pending", kind: "purchase_paid" });
    expect(store.entries[0]!.data).toMatchObject({ paySource: "firm_card", askId, purchaseInvoiceId: "22222222-2222-4222-8222-222222222222" });
    expect(ask()).toMatchObject({ status: "answered", step: "done" });
    const edit = tg.calls.filter((c) => c.method === "editMessageText").at(-1)!;
    expect(edit.body).toMatchObject({ chat_id: String(GROUP), message_id: 777, reply_markup: { inline_keyboard: [] } });
    expect(String(edit.body.text)).toMatch(/— ответил Ангелина: картой фирмы$/);
  });

  it("group: the presser cancels his photo draft → the question gets its buttons back", async () => {
    const { tg, send, askId, ask } = await withAsk();
    await send(gpress(GROUP, 300, `a:b:${askId}`));
    await send(gpress(GROUP, 300, `a:m:${askId}:o~300`));
    await send(gpress(GROUP, 300, "x~300"));
    expect(ask()).toMatchObject({ status: "asking", step: "ask_generic" });
    const edit = tg.calls.filter((c) => c.method === "editMessageText").at(-1)!;
    const data = (edit.body.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard.flat().map((b) => b.callback_data);
    expect(data).toEqual([`a:b:${askId}`, `a:x:${askId}`, `a:t:${askId}`]);
  });

  it("question buttons outside the group are stale", async () => {
    const { tg, send, askId, ask } = await withAsk();
    await send(press(200, `a:b:${askId}`));
    expect(tg.calls.at(-1)).toMatchObject({ method: "answerCallbackQuery", body: { text: TEXT.staleButton } });
    expect(ask().step).toBe("ask_generic");
  });
});

// ── Menu buttons ────────────────────────────────────────────────────────────

describe("handleBookWebhook — menu buttons", () => {
  it("private: button texts and Latin commands start the flows", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);

    await send(msg(200, { text: "🛒 Купил" }));
    expect(store.entries.at(-1)).toMatchObject({ kind: "purchase_paid", step: "b_supplier", status: "draft", data: { bought: true } });
    expect(tg.sent().at(-1)!.text).toBe(TEXT.boughtSupplier);

    await send(msg(200, { text: "/nakladnaya" }));
    expect(store.entries.at(-1)).toMatchObject({ kind: "paper_invoice", step: "p_supplier", status: "draft" });

    await send(msg(200, { text: "/klient@anvi_buh_bot" }));
    expect(store.entries.at(-1)).toMatchObject({ kind: "client_paid", step: "c_invoice", status: "draft" });
    expect(store.entries.map((e) => e.status)).toEqual(["cancelled", "cancelled", "draft"]);
  });

  it("an open draft is cancelled with a notice and the new flow starts", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { text: "📄 Накладная" }));
    await send(msg(200, { text: SUP.idno }));
    expect(store.entries[0]).toMatchObject({ step: "p_amount" });

    await send(msg(200, { text: "💵 Клиент заплатил" }));
    expect(store.entries).toHaveLength(2);
    expect(store.entries[0]!.status).toBe("cancelled");
    expect(store.entries[1]).toMatchObject({ kind: "client_paid", step: "c_invoice", status: "draft" });
    expect(tg.sent().slice(-2).map((s) => s.text)).toEqual([TEXT.previousCancelled, TEXT.clientInvoice]);
  });

  it("«❌ Отмена» cancels (or says there is nothing to cancel) and shows the keyboard", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { text: "📄 Накладная" }));
    await send(msg(200, { text: "❌ Отмена" }));
    expect(store.entries[0]!.status).toBe("cancelled");
    expect(tg.sent().at(-1)!.text).toBe(TEXT.cancelled);
    expect(replyKeyboard(tg.calls.at(-1)!)).toEqual(MENU_ROWS);

    await send(msg(200, { text: "/otmena" }));
    expect(tg.sent().at(-1)!.text).toBe(TEXT.nothingToCancel);
    expect(replyKeyboard(tg.calls.at(-1)!)).toEqual(MENU_ROWS);
    expect(store.entries).toHaveLength(1);
  });

  it("mid-flow questions keep their inline buttons, the final «Записал…» carries the keyboard", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { text: "🛒 Купил" }));
    expect(replyKeyboard(tg.calls.filter((c) => c.method === "sendMessage").at(-1)!)).toBeNull();
    await send(press(200, `s:${SUP.idno}`));
    await send(press(200, "ps:transfer"));
    expect(store.entries[0]!.step).toBe("summary");
    await send(press(200, "go"));
    expect(store.entries[0]!.status).toBe("waiting_invoice");
    const last = tg.calls.filter((c) => c.method === "sendMessage").at(-1)!;
    expect(String(last.body.text)).toContain("Записал: покупка у PRINT SUPPLY SRL");
    expect(replyKeyboard(last)).toEqual(MENU_ROWS);
  });

  it("«Отправлено на проверку» carries the keyboard", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({}, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    for (const t of ["/nakladnaya", SUP.idno, "500", "AAX1"]) await send(msg(200, { text: t }));
    await send(press(200, "d:today"));
    await send(press(200, "pay:till"));
    await send(msg(200, { photo: [{ file_id: "P1", file_size: 10 }] }));
    await send(press(200, "go"));
    expect(store.entries[0]!.status).toBe("pending");
    const toVitaly = tg.calls.filter((c) => c.method === "sendMessage" && c.body.chat_id === 200);
    expect(toVitaly.at(-1)!.body.text).toBe(TEXT.submitted);
    expect(replyKeyboard(toVitaly.at(-1)!)).toEqual(MENU_ROWS);
  });

  it("group: menu texts and /kupil@bot from the allow-list start flows; a stranger's are ignored", async () => {
    const store = fakeRepo();
    const { d, tg } = groupDeps(store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);

    const r = await send(gmsg(GROUP, 999, { text: "🛒 Купил" }));
    expect(r.body).toMatchObject({ ignored: "not_allowed" });
    expect(tg.calls).toEqual([]);
    expect(store.entries).toEqual([]);

    const m = gmsg(GROUP, 200, { text: "📄 Накладная" });
    await send(m);
    expect(store.entries[0]).toMatchObject({ chatId: String(GROUP), telegramUserId: "200", kind: "paper_invoice", step: "p_supplier" });
    expect(groupSent(tg).at(-1)).toMatchObject({ text: "Виталий, поставщик? Напишите часть названия или IDNO (13 цифр).", replyTo: m.message.message_id, data: ["x~200"] });

    await send(gmsg(GROUP, 300, { text: "/kupil@anvi_buh_bot" }));
    expect(store.entries[1]).toMatchObject({ telegramUserId: "300", kind: "purchase_paid", step: "b_supplier" });
    // Angelina's button does not touch Vitaly's draft.
    expect(store.entries[0]!.status).toBe("draft");
  });

  it("group: a menu text replaces the sender's draft even at a text step; «Отмена» answers with the keyboard", async () => {
    const store = fakeRepo();
    const { d, tg } = groupDeps(store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(gmsg(GROUP, 200, { text: "/nakladnaya" }));
    await send(gmsg(GROUP, 200, { text: "🛒 Купил" }));
    expect(store.entries.map((e) => [e.kind, e.status])).toEqual([
      ["paper_invoice", "cancelled"],
      ["purchase_paid", "draft"],
    ]);
    // Notice and the next question are one message in the group.
    expect(groupSent(tg).at(-1)!.text).toBe(`Виталий, предыдущая запись отменена.\n${TEXT.boughtSupplier}`);

    await send(gmsg(GROUP, 200, { text: "❌ Отмена" }));
    expect(store.entries[1]!.status).toBe("cancelled");
    expect(groupSent(tg).at(-1)!.text).toBe(`Виталий, ${TEXT.cancelled.charAt(0).toLowerCase()}${TEXT.cancelled.slice(1)}`);
    expect(replyKeyboard(tg.calls.at(-1)!)).toEqual(MENU_ROWS);
  });

  it("group: the final «Отправлено…» carries the keyboard", async () => {
    const store = fakeRepo();
    const { d, tg } = groupDeps(store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(gmsg(GROUP, 200, { text: "🛒 Купил" }));
    await send(gpress(GROUP, 200, `s:${SUP.idno}~200`));
    await send(gpress(GROUP, 200, "ps:transfer~200"));
    await send(gpress(GROUP, 200, "go~200"));
    expect(store.entries[0]!.status).toBe("waiting_invoice");
    const last = tg.calls.filter((c) => c.method === "sendMessage").at(-1)!;
    expect(String(last.body.text)).toContain("Виталий, записал");
    expect(replyKeyboard(last)).toEqual(MENU_ROWS);
  });
});

// ── «📋 Должники» ───────────────────────────────────────────────────────────

describe("handleBookWebhook — «📋 Должники»", () => {
  const BOOK = debtBook([
    debtRow("1", { name: "PRUT SRL", balance: 12345, debtDays: 45, overdue: 12345 }),
    debtRow("2", { name: "Big & Co", balance: 50000, debtDays: 5 }),
    debtRow("3", { name: "Old Firm", balance: 800, debtDays: 120, overdue: 800 }),
  ]);
  const loader = () => vi.fn(async () => BOOK);
  const sends = (tg: ReturnType<typeof fakeTelegram>) => tg.calls.filter((c) => c.method === "sendMessage");
  const inlineData = (call: { body: Record<string, unknown> }) =>
    (call.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data: string }>> } | undefined)?.inline_keyboard
      ?.flat()
      .map((b) => b.callback_data) ?? [];

  it("private: the button and /dolzhniki send the HTML report with the three views", async () => {
    const debtors = loader();
    const { d, tg } = deps({ debtors });
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "📋 Должники" }) }, d);
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "/dolzhniki" }) }, d);
    expect(debtors).toHaveBeenCalledTimes(2);
    const [a, b] = sends(tg);
    for (const c of [a!, b!]) {
      expect(c.body.parse_mode).toBe("HTML");
      expect(String(c.body.text)).toMatch(/^📋 <b>Нам должны: 63 145,00 лей · 3 фирмы<\/b>/);
      expect(String(c.body.text)).toContain("1. Big &amp; Co — 50 000,00 · 5 дн.");
      expect(String(c.body.text)).toContain('<a href="https://print.anvi.md/admin/bookkeeping/clients">Все должники</a>');
      expect(inlineData(c)).toEqual(["dbt:sum", "dbt:old", "dbt:over"]);
      expect(c.body.reply_parameters).toBeUndefined();
    }
  });

  it("an open draft is kept: not cancelled, not answered for", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({ debtors: loader() }, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(msg(200, { text: "📄 Накладная" }));
    await send(msg(200, { text: SUP.idno }));
    expect(store.entries[0]).toMatchObject({ step: "p_amount", status: "draft" });
    await send(msg(200, { text: "📋 Должники" }));
    expect(store.entries).toHaveLength(1);
    expect(store.entries[0]).toMatchObject({ step: "p_amount", status: "draft" });
    expect(tg.sent().at(-1)!.text).toContain("Нам должны");
    // The draft goes on.
    await send(msg(200, { text: "500" }));
    expect(store.entries[0]!.step).not.toBe("p_amount");
  });

  it("a view button edits the same message (no new message, buttons kept, nothing cleared)", async () => {
    const { d, tg } = deps({ debtors: loader() });
    await handleBookWebhook({ secretHeader: SECRET, body: press(200, "dbt:old") }, d);
    expect(tg.calls.map((c) => c.method)).toEqual(["answerCallbackQuery", "editMessageText"]);
    const edit = tg.calls[1]!.body;
    expect(edit).toMatchObject({ chat_id: 200, message_id: 1, parse_mode: "HTML" });
    expect(String(edit.text)).toContain("<b>Самые старые долги:</b>\n1. Old Firm — 800,00 · 120 дн. ⚠️");
    expect(inlineData({ body: edit })).toEqual(["dbt:sum", "dbt:old", "dbt:over"]);

    await handleBookWebhook({ secretHeader: SECRET, body: press(200, "dbt:over") }, d);
    const over = String(tg.calls.at(-1)!.body.text);
    expect(over).toContain("<b>Только просроченные:</b>\n1. PRUT SRL");
    expect(over).not.toContain("Big &amp; Co —");
  });

  it("group: from the allow-list (button or /dolzhniki@bot) as a reply with untagged buttons; a stranger is ignored", async () => {
    const store = fakeRepo();
    const { d, tg } = deps({ env: GENV, debtors: loader() }, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);

    const r = await send(gmsg(GROUP, 999, { text: "📋 Должники" }));
    expect(r.body).toMatchObject({ ignored: "not_allowed" });
    expect(tg.calls).toEqual([]);

    const m = gmsg(GROUP, 300, { text: "📋 Должники" });
    await send(m);
    const first = sends(tg).at(-1)!;
    expect(first.body).toMatchObject({ chat_id: GROUP, parse_mode: "HTML", reply_parameters: { message_id: m.message.message_id } });
    expect(inlineData(first)).toEqual(["dbt:sum", "dbt:old", "dbt:over"]);

    await send(gmsg(GROUP, 200, { text: "/dolzhniki@anvi_buh_bot" }));
    expect(sends(tg)).toHaveLength(2);
    expect(store.entries).toEqual([]);

    // Anyone allowed may switch the view of someone else's report; a stranger's press gets nothing.
    await send(gpress(GROUP, 200, "dbt:over"));
    expect(tg.calls.at(-1)).toMatchObject({ method: "editMessageText", body: { chat_id: GROUP } });
    const before = tg.calls.length;
    await send(gpress(GROUP, 999, "dbt:sum"));
    expect(tg.calls.slice(before).map((c) => c.method)).toEqual(["answerCallbackQuery"]);
  });

  it("group: the report does not touch the sender's draft waiting for text", async () => {
    const store = fakeRepo();
    const { d } = deps({ env: GENV, debtors: loader() }, fakeTelegram(), store);
    const send = (body: unknown) => handleBookWebhook({ secretHeader: SECRET, body }, d);
    await send(gmsg(GROUP, 200, { text: "/nakladnaya" }));
    await send(gmsg(GROUP, 200, { text: "📋 Должники" }));
    expect(store.entries.map((e) => [e.kind, e.status, e.step])).toEqual([["paper_invoice", "draft", "p_supplier"]]);
  });

  it("a failed or missing loader → «Не получилось загрузить долги…», still 200", async () => {
    const failing = deps({ debtors: async () => Promise.reject(new Error("db down")) });
    const r = await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "/dolzhniki" }) }, failing.d);
    expect(r.status).toBe(200);
    expect(failing.tg.sent().at(-1)!.text).toBe(DEBTORS_TEXT.failed);

    const none = deps();
    await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "📋 Должники" }) }, none.d);
    expect(none.tg.sent().at(-1)!.text).toBe(DEBTORS_TEXT.failed);
  });
});
