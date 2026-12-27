import { describe, expect, it } from "vitest";
import { step, TEXT, type FlowCtx, type FlowEntry, type FlowEvent, type FlowLookups, type FlowResult } from "./flow";

const SUP = { idno: "1003600012345", name: "PRINT SUPPLY SRL" };
const FISCAL = { id: "11111111-1111-1111-1111-111111111111", document: "EBN000123", buyerName: "FIRMA SRL", buyerIdno: "1009600000001", amount: 1250 };
const PURCHASE = {
  id: "22222222-2222-2222-2222-222222222222",
  document: "EAA000555666",
  supplierIdno: SUP.idno,
  issueDate: "2026-12-20",
  amount: 480.5,
};

const lookups: FlowLookups = {
  searchSuppliers: async (q) => (q.toLowerCase().includes("print") ? [SUP] : []),
  supplierName: async (idno) => (idno === SUP.idno ? SUP.name : null),
  searchOpenFiscalInvoices: async (q) => (q.includes("123") || q.toLowerCase().includes("firma") ? [FISCAL] : []),
  openFiscalInvoice: async (id) => (id === FISCAL.id ? FISCAL : null),
  openPurchaseInvoices: async (idno) => (idno === SUP.idno ? [PURCHASE] : []),
  openPurchaseInvoice: async (id) => (id === PURCHASE.id ? PURCHASE : null),
  topSuppliers: async () => [SUP],
  recentPurchaseInvoices: async (idno) => (idno === SUP.idno ? [PURCHASE] : []),
};

const NOW = new Date("2026-12-26T08:00:00.000Z");
const ctx = (owner = false): FlowCtx => ({ senderName: "Виталий", senderIsOwner: owner, now: NOW, lookups });

/** Runs events in order, carrying the state like the handler does. */
async function run(events: FlowEvent[], owner = false, start: FlowEntry | null = null) {
  let entry = start;
  let last: FlowResult = { next: null, replies: [] };
  for (const ev of events) {
    last = await step(entry, ev, ctx(owner));
    if (last.next) entry = last.next.status === "cancelled" ? null : last.next;
  }
  return { entry, last };
}

const text = (t: string): FlowEvent => ({ type: "text", text: t });
const cb = (data: string): FlowEvent => ({ type: "callback", data });
const photo = (id: string, mediaGroupId?: string): FlowEvent => ({ type: "file", fileId: id, mediaGroupId });
const buttons = (r: FlowResult) => r.replies.flatMap((x) => x.buttons ?? []).flat().map((b) => b.data);

describe("menu and drafts", () => {
  it("/start or text without a draft → the menu keyboard (no inline buttons); nothing saved", async () => {
    for (const ev of [{ type: "command", command: "start" } as const, text("привет")]) {
      const r = await step(null, ev, ctx());
      expect(r.next).toBeNull();
      expect(r.replies[0]).toEqual({ text: TEXT.menu, keyboard: true });
      expect(buttons(r)).toEqual([]);
    }
  });

  it("a photo without a draft → new draft holding it, «Что это?»", async () => {
    const r = await step(null, photo("F1"), ctx());
    expect(r.next).toMatchObject({ kind: null, step: "kind", fileIds: ["F1"], status: "draft" });
    expect(r.replies[0]!.text).toBe(TEXT.whatIsIt);
    expect(buttons(r)).toEqual(["k:paper", "k:client", "k:bought", "x"]);
  });

  it("album photos join silently; a 4th photo outside the album is announced", async () => {
    const { entry, last } = await run([photo("F1", "G"), photo("F2", "G"), photo("F3", "G")]);
    expect(entry!.fileIds).toEqual(["F1", "F2", "F3"]);
    expect(last.replies).toEqual([]);
    const r = await step(entry, photo("F4"), ctx());
    expect(r.next!.fileIds).toHaveLength(4);
    expect(r.replies[0]!.text).toBe(TEXT.photoAdded(4));
  });

  it("at most 10 photos", async () => {
    const events = Array.from({ length: 11 }, (_, i) => photo(`F${i}`));
    const { entry, last } = await run(events);
    expect(entry!.fileIds).toHaveLength(10);
    expect(last.replies[0]!.text).toBe(TEXT.tooManyPhotos);
  });

  it("an album over 10 photos: «Больше 10 фото не помещается — лишние не сохранены» once per album (QA)", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => photo(`F${i}`, "G1"));
    const { entry } = await run(ten);
    expect(entry!.fileIds).toHaveLength(10);
    const r1 = await step(entry, photo("X1", "G2"), ctx());
    expect(r1.replies.map((r) => r.text)).toEqual([TEXT.tooManyPhotos]);
    expect(TEXT.tooManyPhotos).toBe("Больше 10 фото не помещается — лишние не сохранены.");
    const r2 = await step(r1.next, photo("X2", "G2"), ctx());
    expect(r2.replies).toEqual([]);
    expect(r2.next!.fileIds).toHaveLength(10);
  });

  it("album photos after the summary update it in place: «Фото: 3», not «Фото: 1» (QA)", async () => {
    const { entry } = await run([cb("k:paper"), cb(`s:${SUP.idno}`), text("100"), text("AAX0546002"), cb("d:today"), cb("pay:till")]);
    expect(entry!.step).toBe("p_photo");
    const r1 = await step(entry, photo("A1", "ALB"), ctx());
    expect(r1.next!.step).toBe("summary");
    expect(r1.replies.at(-1)).toMatchObject({ summary: true });
    expect(r1.replies.at(-1)!.text).toContain("Фото: 1");
    const r2 = await step(r1.next, photo("A2", "ALB"), ctx());
    expect(r2.replies).toEqual([]);
    expect(r2.editSummary!.text).toContain("Фото: 2");
    const r3 = await step(r2.next, photo("A3", "ALB"), ctx());
    expect(r3.editSummary!.text).toContain("Фото: 3");
    expect(r3.editSummary!.buttons!.flat().map((b) => b.data)).toEqual(["go", "x"]);
  });

  it("/cancel and «Отмена» cancel the draft; /start drops it and shows the menu", async () => {
    const draft = (await step(null, photo("F1"), ctx())).next!;
    expect((await step(draft, { type: "command", command: "cancel" }, ctx())).next!.status).toBe("cancelled");
    expect((await step(draft, cb("x"), ctx())).next!.status).toBe("cancelled");
    const s = await step(draft, { type: "command", command: "start" }, ctx());
    expect(s.next!.status).toBe("cancelled");
    expect(s.replies.map((r) => r.text)).toEqual([TEXT.draftCancelled, TEXT.menu]);
  });

  it("a stale button re-asks the current question; text on a button step asks for a button", async () => {
    const draft = (await step(null, photo("F1"), ctx())).next!;
    const r = await step(draft, cb("m:cash"), ctx());
    expect(r.replies[0]!.text).toBe(TEXT.staleButton);
    expect(r.next).toBe(draft);
    const t = await step(draft, text("накладная"), ctx());
    expect(t.replies[0]!.text).toBe(TEXT.useButtons);
  });
});

describe("paper invoice", () => {
  it("photo first → kind → supplier search → amount → number → date → paid → summary → send", async () => {
    const { entry, last } = await run([
      photo("F1"),
      cb("k:paper"),
      text("print"),
      cb(`s:${SUP.idno}`),
      text("11 681,04"),
      text("ААХ 0546002"),
      cb("d:yest"),
      cb("pay:till"),
    ]);
    expect(entry).toMatchObject({
      kind: "paper_invoice",
      step: "summary",
      fileIds: ["F1"],
      data: {
        supplierIdno: SUP.idno,
        supplierName: SUP.name,
        totalAmount: 11681.04,
        number: "ААХ 0546002",
        issueDate: "2026-12-25",
        payment: "cash",
        cashSource: "till",
      },
    });
    expect(last.replies[0]!.text).toContain("Сумма: 11 681,04 лей");
    expect(buttons(last)).toEqual(["go", "x"]);
    const sent = await step(entry, cb("go"), ctx());
    expect(sent.submit).toBe(true);
  });

  it("menu first: photo is asked last; an unknown IDNO asks for the name; «Своими деньгами» = staff / owner", async () => {
    const steps: FlowEvent[] = [cb("k:paper"), text("1003600099999"), text("Новая фирма SRL"), text("500"), text("12/45"), text("24.12"), cb("pay:own")];
    const { entry, last } = await run(steps);
    expect(entry!.step).toBe("p_photo");
    expect(entry!.data).toMatchObject({ supplierIdno: "1003600099999", supplierName: "Новая фирма SRL", payment: "cash", cashSource: "staff" });
    expect(last.replies[0]!.text).toBe(TEXT.photoPaper);
    const done = await step(entry, photo("P1"), ctx());
    expect(done.next!.step).toBe("summary");
    const owner = await run(steps, true);
    expect(owner.entry!.data.cashSource).toBe("owner");
  });

  it("bad amount, e-Factura number and future date are refused with the reason", async () => {
    const { entry } = await run([cb("k:paper"), cb(`s:${SUP.idno}`)]);
    // s:<idno> on the supplier step works without a search first.
    expect(entry!.step).toBe("p_amount");
    expect((await step(entry, text("abc"), ctx())).replies[0]!.text).toBe(TEXT.amountBad);
    const withAmount = (await step(entry, text("100"), ctx())).next!;
    expect((await step(withAmount, text("EAA123456789"), ctx())).replies[0]!.text).toContain("номер e-Factura");
    const withNumber = (await step(withAmount, text("AAX0546002"), ctx())).next!;
    expect((await step(withNumber, text("31.12.2026"), ctx())).replies[0]!.text).toBe(TEXT.dateFuture);
    // A day ahead without a year: ask for the year (it is not silently last year).
    const r = await step(withNumber, text("31.12"), ctx());
    expect(r.replies[0]!.text).toBe(TEXT.dateFutureNoYear);
    expect(r.next!.data.issueDate).toBeUndefined();
  });

  it("«go» before the entry is complete does nothing", async () => {
    const { entry } = await run([cb("k:paper")]);
    const r = await step(entry, cb("go"), ctx());
    expect(r.submit).toBeUndefined();
    expect(r.replies[0]!.text).toBe(TEXT.staleButton);
  });
});

describe("client paid", () => {
  it("search → invoice → cash → bon photo asked → «Без бона» → summary", async () => {
    const { entry, last } = await run([cb("k:client"), text("123"), cb(`fi:${FISCAL.id}`), cb("m:cash")]);
    expect(entry!.step).toBe("c_bon");
    expect(buttons(last)).toEqual(["nb", "x"]);
    const r = await step(entry, cb("nb"), ctx());
    expect(r.next).toMatchObject({
      step: "summary",
      data: { fiscalInvoiceId: FISCAL.id, invoiceNumber: "EBN000123", buyerIdno: FISCAL.buyerIdno, amount: 1250, method: "cash", noBon: true },
    });
    expect(r.replies[0]!.text).toContain("без бона");
  });

  it("a photo already in the draft is the bon", async () => {
    const { entry } = await run([photo("B1"), cb("k:client"), text("firma"), cb(`fi:${FISCAL.id}`), cb("m:card")]);
    expect(entry).toMatchObject({ step: "summary", fileIds: ["B1"], data: { method: "card" } });
  });

  it("search results are buttons; nothing found says so; a paid invoice is refused", async () => {
    const { entry } = await run([cb("k:client")]);
    const found = await step(entry, text("firma"), ctx());
    expect(buttons(found)).toEqual([`fi:${FISCAL.id}`, "x"]);
    expect(found.replies[0]!.buttons![0]![0]!.text).toContain("EBN000123 · FIRMA SRL · 1 250 лей");
    expect((await step(entry, text("zzz"), ctx())).replies[0]!.text).toContain("Не нашёл открытую фактуру");
    const gone = await step(entry, cb("fi:33333333-3333-3333-3333-333333333333"), ctx());
    expect(gone.replies[0]!.text).toBe(TEXT.clientInvoiceGone);
  });
});

describe("client paid — an invoice that looks paid by bank already (QA DUCONT)", () => {
  const PAID = { ...FISCAL, id: "44444444-4444-4444-4444-444444444444", document: "EBP000646732", amount: 597, bankPaid: { amount: 597, day: "2026-12-22" } };
  const ctxBank = (): FlowCtx => ({
    ...ctx(),
    lookups: { ...lookups, searchOpenFiscalInvoices: async () => [PAID, FISCAL], openFiscalInvoice: async (id) => (id === PAID.id ? PAID : null) },
  });

  it("the list warns «⚠️ похоже, уже оплачена по банку: перевод 597,00 от 22.12»", async () => {
    const { entry } = await run([cb("k:client")]);
    const found = await step(entry, text("ducont"), ctxBank());
    expect(found.replies[0]!.text).toBe("Выберите фактуру:\nEBP000646732: ⚠️ похоже, уже оплачена по банку: перевод 597,00 от 22.12");
  });

  it("picking it warns again, the warning stays in the summary; nothing is blocked", async () => {
    const { entry } = await run([cb("k:client")]);
    const picked = await step(entry, cb(`fi:${PAID.id}`), ctxBank());
    expect(picked.replies[0]!.text).toBe("EBP000646732: ⚠️ похоже, уже оплачена по банку: перевод 597,00 от 22.12");
    expect(picked.replies[1]!.text).toBe(TEXT.method);
    expect(picked.next!.data.bankPaidHint).toEqual({ amount: 597, day: "2026-12-22" });
    const withMethod = (await step(picked.next, cb("m:cash"), ctxBank())).next!;
    const summary = await step(withMethod, cb("nb"), ctxBank());
    expect(summary.replies[0]!.text).toContain("⚠️ Похоже, уже оплачена по банку: перевод 597 лей от 22.12.2026");
  });
});

describe("purchase paid", () => {
  it("firm card → supplier → existing invoice → photo → summary", async () => {
    const { entry, last } = await run([cb("k:purchase"), cb("ps:firm_card"), text("print"), cb(`s:${SUP.idno}`)]);
    expect(entry!.step).toBe("u_invoice");
    expect(buttons(last)).toEqual([`pi:${PURCHASE.id}`, "ni", "x"]);
    const picked = (await step(entry, cb(`pi:${PURCHASE.id}`), ctx())).next!;
    expect(picked).toMatchObject({
      step: "u_photo",
      data: { paySource: "firm_card", purchaseInvoiceId: PURCHASE.id, amount: 480.5, invoiceNumber: "EAA000555666", paidDay: "2026-12-26" },
    });
    expect((await step(picked, photo("C1"), ctx())).next!.step).toBe("summary");
  });

  it("«Накладной в программе нет» → amount, number, date like a paper invoice", async () => {
    const { entry } = await run([cb("k:purchase"), cb("ps:own"), cb(`s:${SUP.idno}`), cb("ni"), text("300,50"), text("AAX0000001"), cb("d:today"), photo("C1")]);
    expect(entry).toMatchObject({
      step: "summary",
      data: { paySource: "own", noInvoice: true, amount: 300.5, number: "AAX0000001", issueDate: "2026-12-26", paidDay: "2026-12-26" },
    });
  });

  it("no unpaid invoices → only «Накладной в программе нет»", async () => {
    const { last } = await run([cb("k:purchase"), cb("ps:till"), text("1003600099999"), text("Магазин SRL")]);
    expect(last.replies[0]!.text).toBe(TEXT.invoiceNone("Магазин SRL"));
    expect(buttons(last)).toEqual(["ni", "x"]);
  });
});

describe("«🛒 Купил» (stage 2)", () => {
  it("menu → top suppliers as buttons + «🔎 Другой»; typed text works as a search too", async () => {
    const r = await step(null, cb("k:bought"), ctx());
    expect(r.next).toMatchObject({ kind: "purchase_paid", step: "b_supplier", data: { bought: true } });
    expect(r.replies[0]!.text).toBe(TEXT.boughtSupplier);
    expect(buttons(r)).toEqual([`s:${SUP.idno}`, "so", "x"]);
    const typed = await step(r.next, text("print"), ctx());
    expect(buttons(typed)).toEqual([`s:${SUP.idno}`, "x"]);
  });

  it("«🔎 Другой» → search → supplier with a recent invoice → offered «EAA… · 480,50 · 20.12» + «Фактуры ещё нет»", async () => {
    const { entry, last } = await run([cb("k:bought"), cb("so"), text("print"), cb(`s:${SUP.idno}`)]);
    expect(entry!.step).toBe("b_invoice");
    expect(buttons(last)).toEqual([`pi:${PURCHASE.id}`, "nf", "x"]);
    expect(last.replies[0]!.buttons![0]![0]!.text).toBe("EAA000555666 · 480,50 · 20.12");
  });

  it("invoice picked → how paid → photo → summary «Отправить» (no number / sum / date questions)", async () => {
    const { entry, last } = await run([cb("k:bought"), cb(`s:${SUP.idno}`), cb(`pi:${PURCHASE.id}`), cb("ps:firm_card")]);
    expect(entry!.step).toBe("b_photo");
    expect(buttons(last)).toEqual(["np", "x"]);
    const done = await step(entry, photo("C1"), ctx());
    expect(done.next).toMatchObject({
      kind: "purchase_paid",
      step: "summary",
      data: { purchaseInvoiceId: PURCHASE.id, paySource: "firm_card", invoiceNumber: "EAA000555666", amount: 480.5, paidDay: "2026-12-26" },
    });
    expect(buttons(done)).toEqual(["go", "x"]);
    expect(done.replies[0]!.text).toContain("Фактура: EAA000555666 от 20.12.2026");
    expect((await step(done.next, cb("go"), ctx())).submit).toBe(true);
  });

  it("«Фактуры ещё нет» → a note; «Нужно перечисление» skips the photo", async () => {
    const { entry, last } = await run([cb("k:bought"), cb(`s:${SUP.idno}`), cb("nf"), cb("ps:transfer")]);
    expect(entry).toMatchObject({ kind: "purchase_note", step: "summary", data: { noInvoiceYet: true, paySource: "transfer", paidDay: "2026-12-26" } });
    expect(last.replies[0]!.text).toContain("Фактуры ещё нет");
    expect(last.replies[0]!.text).toContain("Как платили: Нужно перечисление");
  });

  it("a supplier without recent invoices becomes a note at once (no invoice question)", async () => {
    const { entry, last } = await run([cb("k:bought"), text("1003600099999"), text("Магазин SRL")]);
    expect(entry).toMatchObject({ kind: "purchase_note", step: "b_source", data: { supplierName: "Магазин SRL", noInvoiceYet: true } });
    expect(buttons(last)).toEqual(["ps:firm_card", "ps:till", "ps:own", "ps:transfer", "x"]);
  });

  it("«Без фото» → summary; a photo sent earlier counts (photo step skipped)", async () => {
    const noPhoto = await run([cb("k:bought"), cb(`s:${SUP.idno}`), cb("nf"), cb("ps:till"), cb("np")]);
    expect(noPhoto.entry).toMatchObject({ step: "summary", data: { noPhoto: true } });
    expect(noPhoto.last.submit).toBeUndefined();
    const early = await run([photo("P1"), cb("k:bought"), cb(`s:${SUP.idno}`), cb("nf"), cb("ps:own")]);
    expect(early.entry).toMatchObject({ step: "summary", fileIds: ["P1"] });
  });

  it("answer to a bot question: «Без фото» sends at once", async () => {
    const start: FlowEntry = {
      kind: "purchase_paid",
      status: "draft",
      step: "b_photo",
      fileIds: [],
      data: { bought: true, supplierIdno: SUP.idno, supplierName: SUP.name, purchaseInvoiceId: PURCHASE.id, paySource: "own", askId: "q1" },
    };
    const r = await step(start, cb("np"), ctx());
    expect(r.submit).toBe(true);
    expect(r.replies).toEqual([]);
    expect(r.next).toMatchObject({ step: "summary", data: { noPhoto: true } });
  });

  it("an old «Мы оплатили покупку» button still starts the stage-1 flow", async () => {
    const r = await step(null, cb("k:purchase"), ctx());
    expect(r.next).toMatchObject({ kind: "purchase_paid", step: "u_source" });
    expect(r.next!.data.bought).toBeUndefined();
  });
});
