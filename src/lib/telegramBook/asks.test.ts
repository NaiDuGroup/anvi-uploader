/**
 * Bot questions about new purchase invoices: selection (feature start, mutes, already asked,
 * cap + overflow, not configured), note matching, every answer and double presses — against an
 * in-memory repo and a recording client (Telegram is never called).
 */
import { describe, expect, it } from "vitest";
import {
  ASK_CAP,
  ASK_TEXT,
  finishAskFromDraft,
  handleAskPress,
  matchNote,
  parseAskData,
  reopenAsk,
  runInvoiceAsks,
  selectAskInvoices,
  type AskInvoice,
  type AskNote,
} from "./asks";
import { fakeAskRepo, recordingClient } from "./asks.testkit";
import type { FlowLookups } from "./flow";
import type { TgBotUser } from "./types";

const ENV = {
  TELEGRAM_BOOK_BOT_TOKEN: "123:TEST",
  TELEGRAM_BOOK_WEBHOOK_SECRET: "s3cret_s3cret_s3cret_s3cret_s3cret_42",
  TELEGRAM_BOOK_USERS: "100=Анатолий*,200=Виталий,300=Ангелина",
  TELEGRAM_BOOK_CHAT_ID: "-100",
};
const NOW = new Date("2026-12-27T07:00:00.000Z");
const SUP = "1003600012345";
const VITALY: TgBotUser = { id: "200", name: "Виталий", owner: false };
const ANGELINA: TgBotUser = { id: "300", name: "Ангелина", owner: false };

const inv = (i: number, over: Partial<AskInvoice> = {}): AskInvoice => ({
  id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
  supplierIdno: SUP,
  supplierName: "RECLAMSERVICE SRL",
  document: `EBP${String(i).padStart(9, "0")}`,
  amount: 750,
  issueDate: "2026-12-26",
  ...over,
});

const lookups: FlowLookups = {
  searchSuppliers: async () => [],
  supplierName: async () => null,
  searchOpenFiscalInvoices: async () => [],
  openFiscalInvoice: async () => null,
  openPurchaseInvoices: async () => [],
  openPurchaseInvoice: async () => null,
  topSuppliers: async () => [],
  recentPurchaseInvoices: async () => [],
};

describe("selection", () => {
  it("skips muted suppliers, asked and reported invoices; caps at 10 and counts the rest", () => {
    const list = Array.from({ length: 14 }, (_, i) => inv(i + 1));
    list.push(inv(99, { supplierIdno: "1009999999999" }));
    const r = selectAskInvoices(list, { muted: new Set(["1009999999999"]), asked: new Set([list[0]!.id]), reported: new Set([list[1]!.id]) });
    expect(r.ask).toHaveLength(ASK_CAP);
    expect(r.ask[0]!.id).toBe(list[2]!.id);
    expect(r.rest).toBe(2);
  });

  it("note window: 14 days before … 3 days after the invoice, closest first, same supplier, used ones skipped", () => {
    const n = (id: string, day: string, supplierIdno = SUP): AskNote => ({ id, supplierIdno, senderName: "Виталий", telegramUserId: "200", day });
    const notes = [n("far", "2026-12-11"), n("edge", "2026-12-12"), n("near", "2026-12-24"), n("after", "2026-12-29"), n("late", "2026-12-30"), n("other", "2026-12-26", "1")];
    const i = { supplierIdno: SUP, issueDate: "2026-12-26" };
    expect(matchNote(notes, i)?.id).toBe("near");
    expect(matchNote(notes, i, new Set(["near"]))?.id).toBe("after");
    expect(matchNote(notes, i, new Set(["near", "after"]))?.id).toBe("edge");
    expect(matchNote([n("far", "2026-12-11"), n("late", "2026-12-30")], i)).toBeNull();
    expect(matchNote(notes, { supplierIdno: SUP, issueDate: null })).toBeNull();
  });

  it("callback data: a:<action>:<uuid>[:<arg>] fits 64 bytes with the owner tag", () => {
    const id = inv(1).id;
    expect(parseAskData(`a:m:${id}:c`)).toEqual({ action: "m", askId: id, arg: "c" });
    expect(parseAskData(`a:b:${id}`)).toEqual({ action: "b", askId: id, arg: null });
    expect(parseAskData("k:paper")).toBeNull();
    expect(Buffer.byteLength(`a:m:${id}:c~12345678901234`)).toBeLessThanOrEqual(64);
  });
});

describe("runInvoiceAsks", () => {
  it("not configured (no group id) → nothing is read or sent", async () => {
    const f = fakeAskRepo({ candidates: [inv(1)] });
    const tg = recordingClient();
    const logs: string[] = [];
    const r = await runInvoiceAsks({
      env: { ...ENV, TELEGRAM_BOOK_CHAT_ID: "" },
      repo: f.repo,
      client: tg.client,
      console: { error: () => {}, info: (m: string) => logs.push(m) },
    });
    expect(r.skipped).toBe("not_configured");
    expect(tg.calls).toEqual([]);
    expect(f.entries).toEqual([]);
    expect(logs[0]).toContain("TELEGRAM_BOOK_CHAT_ID");
  });

  it("first configured run only stores the feature start (the history is not asked)", async () => {
    const f = fakeAskRepo({ since: null, candidates: [inv(1), inv(2)] });
    const tg = recordingClient();
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    expect(r.skipped).toBe("started");
    expect(tg.calls).toEqual([]);
    const again = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    expect(again.asked).toBe(2);
  });

  it("asks at most 10 (+ «И ещё N…»), never twice, generic buttons; a failed send is asked next run", async () => {
    const f = fakeAskRepo({ candidates: Array.from({ length: 12 }, (_, i) => inv(i + 1)) });
    const tg = recordingClient();
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW, adminUrl: "https://x/tg" });
    expect(r).toMatchObject({ skipped: null, asked: 10, rest: 2, failed: 0 });
    const sends = tg.calls.filter((c) => c.method === "send");
    expect(sends).toHaveLength(11);
    expect(sends[0]!.text).toBe("🧾 Новая фактура: RECLAMSERVICE SRL, 750 лей, № EBP000000001 от 26.12.2026. Кто покупал и как платили?");
    expect(sends[0]!.chatId).toBe("-100");
    const askId = f.entries[0]!.id;
    expect(sends[0]!.buttons).toEqual([`a:b:${askId}`, `a:x:${askId}`, `a:t:${askId}`]);
    expect(sends[10]!.text).toBe("И ещё 2 новые фактуры — спрошу позже, список на странице «Из Telegram»\nhttps://x/tg");
    expect(f.entries[0]!.messageId).toBe(500);

    // Next run: the 10 are never asked again, the last 2 are.
    const tg2 = recordingClient({ failSends: true });
    const r2 = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg2.client, now: () => NOW });
    expect(r2).toMatchObject({ asked: 0, failed: 2, rest: 0 });
    expect(f.entries.filter((e) => e.kind === "invoice_ask")).toHaveLength(10);
  });

  it("QA bug 2: 250 excluded unpaid invoices (asked / muted / reported / in a maib order) + 1 new → the new one is asked", async () => {
    const MUTED = "1004444444444";
    const old = Array.from({ length: 250 }, (_, i) => inv(i + 1, i % 5 === 1 ? { supplierIdno: MUTED } : {}));
    const fresh = inv(999);
    const f = fakeAskRepo({ candidates: [...old, fresh], muted: [MUTED], inOrder: old.filter((_, i) => i % 5 === 2).map((x) => x.id) });
    // Asked before (answered «Это не покупка» or never answered) and reported in the bot.
    for (const [i, x] of old.entries()) {
      if (i % 5 === 0) await f.repo.createAsk({ chatId: "-100", invoice: x, noteId: null, text: "old" });
      if (i % 5 >= 3) await f.repo.createPendingPurchase({ telegramUserId: "200", senderName: "Виталий", chatId: "-100", data: { purchaseInvoiceId: x.id } }, NOW);
    }
    const tg = recordingClient();
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    expect(r).toMatchObject({ skipped: null, asked: 1, rest: 0, failed: 0 });
    expect(tg.calls.filter((c) => c.method === "send").map((c) => c.text)).toEqual([expect.stringContaining("№ EBP000000999")]);
  });

  it("invoices in an active maib payment order are never asked", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2)], inOrder: [inv(1).id] });
    const tg = recordingClient();
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    expect(r.asked).toBe(1);
    expect(f.entries.filter((e) => e.kind === "invoice_ask").map((e) => e.askInvoiceId)).toEqual([inv(2).id]);
  });

  it("a refused message is counted (failed) and logged, so the job line shows it", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2)] });
    const errors: string[] = [];
    const r = await runInvoiceAsks({
      env: ENV,
      repo: f.repo,
      client: recordingClient({ failSends: true }).client,
      now: () => NOW,
      console: { error: (m: string) => errors.push(m), info: () => {} },
    });
    expect(r).toMatchObject({ asked: 0, failed: 2 });
    expect(errors[0]).toContain("not sent");
    expect(f.entries).toHaveLength(0);
  });

  it("a question stuck in «— отвечает X…» for over 2 h is opened again by the run (message edited back)", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2)] });
    const tg = recordingClient();
    await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    const [a1, a2] = f.entries.filter((e) => e.kind === "invoice_ask");
    await handleAskPress({ action: "b", askId: a1!.id, arg: null, user: VITALY, chatId: -100, messageId: 500, callbackId: "cb" }, { repo: f.repo, client: tg.client, lookups, now: NOW });
    const later = new Date(NOW.getTime() + 60 * 60_000);
    await handleAskPress({ action: "b", askId: a2!.id, arg: null, user: ANGELINA, chatId: -100, messageId: 501, callbackId: "cb" }, { repo: f.repo, client: tg.client, lookups, now: later });
    tg.calls.length = 0;
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => new Date(NOW.getTime() + 2 * 3_600_000 + 60_000) });
    expect(r.reopened).toBe(1);
    expect(a1).toMatchObject({ status: "asking", step: "ask_generic" });
    expect(a1!.data.answeringUserId).toBeUndefined();
    expect(a2).toMatchObject({ step: "ask_buyer", data: { answeringName: "Ангелина" } });
    expect(tg.calls).toEqual([{ method: "edit", chatId: "-100", messageId: 500, text: a1!.data.askText, buttons: [`a:b:${a1!.id}`, `a:x:${a1!.id}`, `a:t:${a1!.id}`] }]);
  });

  it("reopenAsk for a dropped draft never undoes someone else's answer", async () => {
    const f = fakeAskRepo({ candidates: [inv(1)] });
    const tg = recordingClient();
    await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    const a = f.entries.find((e) => e.kind === "invoice_ask")!;
    await handleAskPress({ action: "b", askId: a.id, arg: null, user: ANGELINA, chatId: -100, messageId: 500, callbackId: "cb" }, { repo: f.repo, client: tg.client, lookups, now: NOW });
    expect(await reopenAsk(a.id, { repo: f.repo, client: tg.client }, { userId: VITALY.id })).toBe(false);
    expect(a.step).toBe("ask_buyer");
    expect(await reopenAsk(a.id, { repo: f.repo, client: tg.client }, { userId: ANGELINA.id })).toBe(true);
    expect(a.step).toBe("ask_generic");
  });

  it("muted suppliers are not asked", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2, { supplierIdno: "1002222222222" })], muted: [SUP] });
    const tg = recordingClient();
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    expect(r.asked).toBe(1);
    expect(f.entries[0]!.askInvoiceId).toBe(inv(2).id);
  });

  it("stops at the time budget: the rest waits for the next run", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2), inv(3)] });
    const tg = recordingClient();
    let calls = 0;
    const r = await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW, shouldStop: () => ++calls > 2 });
    expect(r).toMatchObject({ asked: 1, rest: 2 });
    expect(tg.calls.filter((c) => c.method === "send")).toHaveLength(1);
  });

  it("a waiting «Купил» note of the supplier is offered: «Похоже, это покупка …» [Да] [Нет]", async () => {
    const f = fakeAskRepo({ candidates: [inv(1), inv(2)] });
    f.addNote({ supplierIdno: SUP, senderName: "Виталий", day: "2026-12-24", paySource: "firm_card" });
    const tg = recordingClient();
    await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
    const sends = tg.calls.filter((c) => c.method === "send");
    expect(sends[0]!.text).toContain("\nПохоже, это покупка Виталий от 24.12.2026, картой фирмы — верно?");
    const ask1 = f.entries.find((e) => e.askInvoiceId === inv(1).id)!;
    expect(sends[0]!.buttons).toEqual([`a:y:${ask1.id}`, `a:n:${ask1.id}`]);
    // The same note is not offered twice in one run.
    expect(sends[1]!.text).not.toContain("Похоже");
  });
});

/** One question already in the group (message 500). */
async function asked(withNote = false) {
  const f = fakeAskRepo({ candidates: [inv(1)] });
  const note = withNote ? f.addNote({ supplierIdno: SUP, senderName: "Виталий", day: "2026-12-24", paySource: "till" }) : null;
  const tg = recordingClient();
  await runInvoiceAsks({ env: ENV, repo: f.repo, client: tg.client, now: () => NOW });
  tg.calls.length = 0;
  const ask = f.entries.find((e) => e.kind === "invoice_ask")!;
  const press = (action: string, user: TgBotUser = VITALY, arg: string | null = null, messageId = 500) =>
    handleAskPress(
      { action, askId: ask.id, arg, user, chatId: -100, messageId, callbackId: "cb" },
      { repo: f.repo, client: tg.client, lookups, now: NOW },
    );
  return { f, tg, ask, note, press };
}

describe("«И ещё N …» plural (QA)", () => {
  it("фактура / фактуры / фактур", () => {
    expect(ASK_TEXT.overflow(1)).toMatch(/^И ещё 1 новая фактура — /);
    expect(ASK_TEXT.overflow(3)).toMatch(/^И ещё 3 новые фактуры — /);
    expect(ASK_TEXT.overflow(5)).toMatch(/^И ещё 5 новых фактур — /);
    expect(ASK_TEXT.overflow(11)).toMatch(/^И ещё 11 новых фактур — /);
    expect(ASK_TEXT.overflow(22)).toMatch(/^И ещё 22 новые фактуры — /);
  });
});

describe("answers", () => {
  it("«✅ Да» → the note becomes a pending purchase of the invoice; the question is closed; a second press gets «Уже ответили»", async () => {
    const { f, tg, ask, note, press } = await asked(true);
    await press("y", ANGELINA);
    const purchase = f.entries.find((e) => e.id === note!.id)!;
    expect(purchase).toMatchObject({ kind: "purchase_paid", status: "pending", senderName: "Виталий" });
    expect(purchase.data).toMatchObject({ purchaseInvoiceId: inv(1).id, invoiceNumber: "EBP000000001", amount: 750, paySource: "till", confirmedByName: "Ангелина", askId: ask.id });
    expect(purchase.data.noInvoiceYet).toBeUndefined();
    expect(ask).toMatchObject({ status: "answered", step: "done" });
    const edit = tg.calls.find((c) => c.method === "edit")!;
    expect(edit).toMatchObject({ messageId: 500, buttons: [] });
    expect(edit.text).toMatch(/\n— ответил Ангелина: да, покупка Виталий, наличными из кассы$/);

    tg.calls.length = 0;
    await press("y");
    expect(tg.calls[0]).toEqual({ method: "answer", text: "Уже ответили" });
    expect(f.entries.filter((e) => e.kind === "purchase_paid")).toHaveLength(1);
  });

  it("«Нет, другое» → the usual buttons on the same message", async () => {
    const { tg, ask, press } = await asked(true);
    await press("n");
    expect(ask.step).toBe("ask_generic");
    const edit = tg.calls.find((c) => c.method === "edit")!;
    expect(edit.buttons).toEqual([`a:b:${ask.id}`, `a:x:${ask.id}`, `a:t:${ask.id}`]);
  });

  it("«🙋 Я покупал» → method buttons bound to the presser; another press → «Уже отвечает …»; transfer → pending at once", async () => {
    const { f, tg, ask, press } = await asked();
    await press("b");
    expect(ask).toMatchObject({ step: "ask_buyer", status: "asking" });
    const edit = tg.calls.find((c) => c.method === "edit")!;
    expect(edit.text).toMatch(/— отвечает Виталий…$/);
    const q = tg.calls.find((c) => c.method === "send")!;
    expect(q.text).toBe("Виталий, как платили?");
    expect(q.replyTo).toBe(500);
    expect(q.buttons).toEqual(["c", "t", "o", "x"].map((a) => `a:m:${ask.id}:${a}~200`));

    tg.calls.length = 0;
    await press("b", ANGELINA);
    expect(tg.calls[0]).toEqual({ method: "answer", text: "Уже отвечает Виталий" });
    // Someone else's method press (handler normally stops it by the tag) is refused here too.
    await press("m", ANGELINA, "x");
    expect(f.entries.filter((e) => e.kind === "purchase_paid")).toHaveLength(0);

    tg.calls.length = 0;
    await press("m", VITALY, "x", 501);
    const p = f.entries.find((e) => e.kind === "purchase_paid")!;
    expect(p).toMatchObject({ status: "pending", senderName: "Виталий", telegramUserId: "200" });
    expect(p.data).toMatchObject({ paySource: "transfer", purchaseInvoiceId: inv(1).id, paidDay: "2026-12-26", askId: ask.id, bought: true });
    expect(ask).toMatchObject({ status: "answered" });
    expect(tg.calls).toContainEqual({ method: "clear", chatId: -100, messageId: 501 });
    expect(tg.calls.find((c) => c.method === "edit")!.text).toMatch(/— ответил Виталий: нужно перечисление$/);
  });

  it("card / cash / own → the presser's draft at the photo step + «Пришлите фото чека» [Без фото]; closed on «Отправить»", async () => {
    const { f, tg, ask, press } = await asked();
    await press("b");
    tg.calls.length = 0;
    await press("m", VITALY, "c", 501);
    const draft = f.entries.find((e) => e.kind === "purchase_paid")!;
    expect(draft).toMatchObject({ status: "draft", step: "b_photo", chatId: "-100", telegramUserId: "200" });
    expect(draft.data).toMatchObject({ paySource: "firm_card", askId: ask.id });
    const q = tg.calls.find((c) => c.method === "send")!;
    expect(q.text).toBe("Виталий, пришлите фото чека. Если чека нет — нажмите «Без фото».");
    expect(q.buttons).toEqual(["np~200", "x~200"]);
    expect(ask.status).toBe("asking");

    tg.calls.length = 0;
    await finishAskFromDraft(ask.id, VITALY, "firm_card", { repo: f.repo, client: tg.client });
    expect(ask.status).toBe("answered");
    expect(tg.calls[0]!.text).toMatch(/— ответил Виталий: картой фирмы$/);
  });

  it("a cancelled photo draft reopens the question with the usual buttons", async () => {
    const { f, tg, ask, press } = await asked();
    await press("b");
    tg.calls.length = 0;
    await reopenAsk(ask.id, { repo: f.repo, client: tg.client });
    expect(ask).toMatchObject({ step: "ask_generic", status: "asking" });
    expect(ask.data.answeringUserId).toBeUndefined();
    expect(tg.calls[0]).toMatchObject({ method: "edit", buttons: [`a:b:${ask.id}`, `a:x:${ask.id}`, `a:t:${ask.id}`] });
  });

  it("«Это не покупка» → answered, no entry; «Больше не спрашивать?» → Да mutes the supplier", async () => {
    const { f, tg, ask, press } = await asked();
    await press("x");
    expect(ask).toMatchObject({ status: "answered", step: "done" });
    expect(ask.data.answer).toBe("not_purchase");
    expect(f.entries.filter((e) => e.kind === "purchase_paid")).toHaveLength(0);
    expect(tg.calls.find((c) => c.method === "edit")!.text).toMatch(/— ответил Виталий: это не покупка$/);
    const q = tg.calls.find((c) => c.method === "send")!;
    expect(q.text).toBe("Виталий, больше не спрашивать про RECLAMSERVICE SRL?");
    expect(q.buttons).toEqual([`a:u:${ask.id}~200`, `a:k:${ask.id}~200`]);

    tg.calls.length = 0;
    await press("u", VITALY, null, 502);
    expect(f.mutes.get(SUP)).toMatchObject({ mode: "not_purchase", byName: "Виталий" });
    expect(tg.calls.find((c) => c.method === "edit")).toMatchObject({ messageId: 502, text: "Виталий, больше не спрашиваю про RECLAMSERVICE SRL." });

    // QA: a second «Да» (or «Нет») → «Уже ответили», nothing recorded again.
    tg.calls.length = 0;
    f.mutes.clear();
    await press("u", VITALY, null, 502);
    await press("k", VITALY, null, 502);
    expect(f.mutes.size).toBe(0);
    expect(tg.calls.filter((c) => c.method === "answer").map((c) => c.text)).toEqual(["Уже ответили", "Уже ответили"]);
    expect(tg.calls.filter((c) => c.method === "edit")).toHaveLength(0);
  });

  it("«Всегда перечислением» → mute (always_transfer) + a pending transfer for this invoice; double press refused", async () => {
    const { f, tg, ask, press } = await asked();
    await press("t", ANGELINA);
    expect(f.mutes.get(SUP)).toMatchObject({ mode: "always_transfer", byName: "Ангелина" });
    const p = f.entries.find((e) => e.kind === "purchase_paid")!;
    expect(p).toMatchObject({ status: "pending", senderName: "Ангелина" });
    expect(p.data).toMatchObject({ paySource: "transfer", purchaseInvoiceId: inv(1).id });
    expect(ask.status).toBe("answered");
    expect(tg.calls.find((c) => c.method === "edit")!.text).toMatch(/— ответил Ангелина: всегда перечислением$/);

    tg.calls.length = 0;
    await press("t");
    await press("x");
    expect(tg.calls.filter((c) => c.method === "answer").map((c) => c.text)).toEqual(["Уже ответили", "Уже ответили"]);
    expect(f.entries.filter((e) => e.kind === "purchase_paid")).toHaveLength(1);
  });

  it("«Да» on a note cancelled meanwhile → the usual buttons instead", async () => {
    const { tg, ask, note, press } = await asked(true);
    note!.status = "cancelled";
    await press("y");
    expect(ask.step).toBe("ask_generic");
    expect(tg.calls.find((c) => c.method === "edit")!.buttons).toEqual([`a:b:${ask.id}`, `a:x:${ask.id}`, `a:t:${ask.id}`]);
  });
});
