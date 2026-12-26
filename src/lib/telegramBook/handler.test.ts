/**
 * Webhook handler: secret check, allow-list, dedupe, private chats, the draft lifecycle and
 * the photo download on «Отправить» — against a fake repo and a mocked `fetch` (the real
 * Telegram API is never called).
 */
import { describe, expect, it, vi } from "vitest";
import { createBookClient } from "./client";
import { DRAFT_TTL_MS, handleBookWebhook, STRANGER_TEXT, type BookHandlerDeps, type BookRepo, type StoredEntry } from "./handler";
import { TEXT, type FlowLookups } from "./flow";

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
    findOpenDraft: async (uid) => entries.find((e) => e.telegramUserId === uid && e.status === "draft") ?? null,
    createEntry: async (e) => {
      const row = { ...e, id: `e${++n}`, updatedAt: NOW };
      entries.push(row);
      return row;
    },
    saveEntry: async (id, e) => {
      Object.assign(entries.find((x) => x.id === id)!, e, { updatedAt: NOW });
    },
    submitEntry: async (id, photoKeys, at) => {
      Object.assign(entries.find((x) => x.id === id)!, { status: "pending", photoKeys, submittedAt: at });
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

  it("group chats are ignored", async () => {
    const { d, tg } = deps();
    const r = await handleBookWebhook({ secretHeader: SECRET, body: msg(200, { text: "/start" }, "group") }, d);
    expect(r.body).toMatchObject({ ignored: "not_private" });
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
