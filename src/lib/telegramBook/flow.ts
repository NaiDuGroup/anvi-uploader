/**
 * Bookkeeping bot conversation: a state machine without IO (unit-tested). The webhook
 * handler loads the sender's open draft, calls {@link step} with one event and saves `next`,
 * sends `replies`, and on `submit` copies the photos to storage and marks the entry pending.
 *
 * The next question is always «the first field still missing» of the kind
 * ({@link nextStep}), so every answer just sets a field and asks what comes next.
 */
import {
  chisinauToday,
  numberErrorCode,
  PAPER_ERROR_TEXT,
  PAPER_MAX_PHOTOS,
  parsePaperInvoiceNumber,
} from "@/lib/purchasing/paperInvoiceCore";
import { parseAmountText, parseDayText, parseIdnoText, shiftDay } from "./parse";
import { menuHelpLines } from "./menu";
import {
  dayRu,
  formatLei,
  isTgPaySource,
  PAY_SOURCE_LOWER_RU,
  summaryLinesRu,
  type TgData,
  type TgKind,
  type TgPaySource,
} from "./types";

export type Step =
  | "menu"
  | "kind"
  | "p_supplier"
  | "p_supplier_name"
  | "p_amount"
  | "p_number"
  | "p_date"
  | "p_paid"
  | "p_photo"
  | "c_invoice"
  | "c_method"
  | "c_bon"
  | "u_source"
  | "u_supplier"
  | "u_supplier_name"
  | "u_invoice"
  | "u_amount"
  | "u_number"
  | "u_date"
  | "u_photo"
  // «🛒 Купил» (stage 2)
  | "b_supplier"
  | "b_supplier_search"
  | "b_supplier_name"
  | "b_invoice"
  | "b_source"
  | "b_photo"
  | "summary";

export interface FlowEntry {
  /** Only the kinds a conversation makes (never `invoice_ask`). */
  kind: TgKind | null;
  /** The flow only produces drafts and cancellations; «pending» is set by the handler on submit. */
  status: "draft" | "cancelled";
  step: Step;
  data: TgData;
  fileIds: string[];
}

export interface FiscalPick {
  id: string;
  document: string;
  buyerName: string | null;
  buyerIdno: string | null;
  amount: number | null;
  /** An unlinked bank transfer of the buyer looks like this invoice's payment (`bankPaidHint.ts`). */
  bankPaid?: { amount: number; day: string } | null;
}

export interface PurchasePick {
  id: string;
  document: string;
  supplierIdno: string | null;
  /** YYYY-MM-DD. */
  issueDate: string | null;
  amount: number | null;
}

export interface FlowLookups {
  searchSuppliers(q: string): Promise<Array<{ idno: string; name: string }>>;
  supplierName(idno: string): Promise<string | null>;
  /** Open fiscal invoices (settle-pos filter) by number fragment / buyer name / IDNO, up to 6. */
  searchOpenFiscalInvoices(q: string): Promise<FiscalPick[]>;
  /** One fiscal invoice if it is still open, else null. */
  openFiscalInvoice(id: string): Promise<FiscalPick | null>;
  /** Unpaid purchase invoices of a supplier, newest first, up to 6. */
  openPurchaseInvoices(idno: string): Promise<PurchasePick[]>;
  /** One purchase invoice if it is still unpaid, else null. */
  openPurchaseInvoice(id: string): Promise<PurchasePick | null>;
  /** «🛒 Купил»: top 8 suppliers by purchase invoices in the last 90 days (muted «не покупка» left out). */
  topSuppliers(): Promise<Array<{ idno: string; name: string }>>;
  /** «🛒 Купил»: unpaid live invoices of the supplier issued in the last 14 days, newest first, up to 6. */
  recentPurchaseInvoices(idno: string): Promise<PurchasePick[]>;
}

export interface FlowCtx {
  senderName: string;
  senderIsOwner: boolean;
  now: Date;
  lookups: FlowLookups;
}

export type FlowEvent =
  | { type: "command"; command: "start" | "cancel" | "help" }
  /** A menu button / Latin command: start this kind (the kind-button data), an open draft is replaced. */
  | { type: "begin"; data: string }
  | { type: "text"; text: string }
  | { type: "callback"; data: string }
  | { type: "file"; fileId: string; mediaGroupId?: string | null }
  | { type: "bad_file"; reason: "type" | "size" }
  | { type: "other" };

export interface Button {
  text: string;
  /** callback_data, ≤ 64 bytes. */
  data: string;
}

export interface Reply {
  text: string;
  buttons?: Button[][];
  /** Show the persistent menu keyboard under the input field (only when there are no inline buttons). */
  keyboard?: boolean;
  /** The entry summary: the handler remembers its message to update the photo count (album photos come one by one). */
  summary?: boolean;
}

export interface FlowResult {
  /** State to save; null = no draft before and none now (nothing to save). */
  next: FlowEntry | null;
  replies: Reply[];
  /** «Отправить на проверку» pressed on a complete entry. */
  submit?: boolean;
  /** `next` is a new entry: the open draft must be cancelled and `next` created (a menu button mid-flow). */
  replaces?: boolean;
  /** An album photo joined after the summary went out: the summary message is edited to this (new photo count). */
  editSummary?: Reply;
}

// ── Texts ───────────────────────────────────────────────────────────────────

export const TEXT = {
  menu: "Что записать? Нажмите кнопку внизу 👇\nМожно сразу прислать фото — я спрошу, что это.",
  whatIsIt: "Что это?",
  cancelled: "Отменено. Новая запись — кнопкой внизу.",
  nothingToCancel: "Нечего отменять.",
  draftCancelled: "Прежний черновик отменён.",
  previousCancelled: "Предыдущая запись отменена.",
  staleButton: "Эта кнопка уже не действует.",
  useButtons: "Выберите вариант кнопкой ниже.",
  sendPhoto: "Пришлите фото (можно несколько).",
  other: "Пришлите текст, фото или нажмите кнопку.",
  help: [
    "Бот для бухгалтерии ANVI: накладные поставщиков, оплаты клиентов на месте, наши покупки и кто нам должен.",
    "",
    "Кнопки внизу экрана (они же — в «Меню» слева от поля ввода):",
    ...menuHelpLines(),
    "",
    "Можно сразу прислать фото — я спрошу, что это. Кнопки пропали — /menu.",
    "Ничего не меняется в сальдо, пока владелец не нажмёт «Верно».",
  ].join("\n"),
  submitted: "Отправлено владельцу на проверку. Сальдо изменится после проверки.",
  submittedByOwner: "Записано — подтвердите на странице «Из Telegram». Сальдо изменится после «Верно».",
  failed: "Не получилось, попробуйте ещё раз.",
  photoAdded: (n: number) => `📎 Фото добавлено (${n}).`,
  tooManyPhotos: `Больше ${PAPER_MAX_PHOTOS} фото не помещается — лишние не сохранены.`,
  badFileType: "Этот файл не подходит: можно фото, jpg, png, webp, heic или pdf.",
  badFileSize: "Файл больше 20 МБ — пришлите поменьше.",
  supplier: "Поставщик? Напишите часть названия или IDNO (13 цифр).",
  supplierShort: "Напишите хотя бы 2 буквы названия или IDNO (13 цифр).",
  supplierNone: (q: string) => `Не нашёл поставщика «${q}». Напишите другую часть названия или IDNO (13 цифр).`,
  supplierPick: "Выберите поставщика:",
  supplierName: (idno: string) => `Фирмы с IDNO ${idno} в программе ещё нет. Как она называется?`,
  supplierNameBad: "Напишите название фирмы (2–200 знаков).",
  amount: "Сумма с НДС? Например: 11 681,04",
  amountBad: "Не понял сумму. Напишите, например: 1250 или 11 681,04",
  number: "Номер накладной? Например: AAX0546002",
  date: "Дата накладной? Нажмите кнопку или напишите, например: 24.12 или 24.12.2026",
  dateBad: "Не понял дату. Напишите, например: 24.12 или 24.12.2026",
  dateFuture: "Дата не может быть позже сегодняшнего дня.",
  dateFutureNoYear: "Дата в будущем — напишите дату с годом, например: 24.12.2026",
  paid: "Накладная оплачена?",
  photoPaper: "Пришлите фото накладной (можно несколько страниц).",
  photoPurchase: "Пришлите фото чека или накладной.",
  clientInvoice: "Какая фактура? Напишите номер (например EBN000123), название фирмы или IDNO.",
  clientInvoiceShort: "Напишите хотя бы 3 знака: номер фактуры, название фирмы или IDNO.",
  clientInvoiceNone: (q: string) =>
    `Не нашёл открытую фактуру по «${q}». Напишите другой номер, название фирмы или IDNO.`,
  clientInvoicePick: "Выберите фактуру:",
  bankPaid: (amount: number, day: string) => `⚠️ похоже, уже оплачена по банку: перевод ${amountShort(amount)} от ${dayShort(day)}`,
  clientInvoiceGone: "Эта фактура уже оплачена или не найдена. Выберите другую.",
  method: "Как заплатил клиент?",
  bon: "Пришлите фото бона фискального. Если бона не было — нажмите «Без бона».",
  source: "Чем платили?",
  invoicePick: (name: string) => `Какую накладную ${name} оплатили?`,
  invoiceNone: (name: string) => `Неоплаченных накладных ${name} в программе нет.`,
  invoiceGone: "Эта накладная уже оплачена или не найдена. Выберите другую.",
  summary: "Проверьте и отправьте на проверку (можно добавить ещё фото):",
  boughtSupplier: "У кого купили? Выберите или нажмите «🔎 Другой».",
  boughtSupplierType: "У кого купили? Напишите часть названия или IDNO (13 цифр).",
  boughtInvoice: (name: string) => `Фактура ${name} уже есть? Выберите её или нажмите «Фактуры ещё нет».`,
  boughtSource: "Как платили?",
  boughtPhoto: "Пришлите фото чека. Если чека нет — нажмите «Без фото».",
  boughtSummary: "Проверьте и отправьте:",
  noteSaved: (supplier: string, source: TgPaySource | undefined) =>
    `Записал: покупка у ${supplier}${source ? `, ${PAY_SOURCE_LOWER_RU[source]}` : ""}. Когда придёт фактура, спрошу в группе.`,
} as const;

const CANCEL_ROW: Button[] = [{ text: "Отмена", data: "x" }];

const KIND_BUTTONS: Button[][] = [
  [{ text: "📄 Накладная поставщика", data: "k:paper" }],
  [{ text: "💵 Клиент заплатил", data: "k:client" }],
  [{ text: "🛒 Купил", data: "k:bought" }],
];

/** «k:purchase» = the stage-1 «Мы оплатили покупку» (old buttons still in chats keep working). */
const KIND_BY_DATA: Record<string, TgKind> = {
  "k:paper": "paper_invoice",
  "k:client": "client_paid",
  "k:purchase": "purchase_paid",
  "k:bought": "purchase_paid",
};

/** /start, /menu and «nothing to do»: the persistent keyboard (the kinds are its buttons). */
export const MENU_REPLY: Reply = { text: TEXT.menu, keyboard: true };

export const PHOTO_STEPS: ReadonlySet<Step> = new Set(["p_photo", "u_photo", "c_bon", "b_photo"]);
/** Steps that wait for typed text (in the group only these take plain messages). */
export const TEXT_STEPS: ReadonlySet<Step> = new Set([
  "p_supplier",
  "u_supplier",
  "p_supplier_name",
  "u_supplier_name",
  "p_amount",
  "u_amount",
  "p_number",
  "u_number",
  "p_date",
  "u_date",
  "c_invoice",
  // «🛒 Купил»: the supplier buttons step takes a typed name too.
  "b_supplier",
  "b_supplier_search",
  "b_supplier_name",
]);
const BUTTON_STEPS: ReadonlySet<Step> = new Set([
  "kind",
  "p_paid",
  "c_method",
  "u_source",
  "u_invoice",
  "b_invoice",
  "b_source",
  "summary",
]);

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** «750,00» (no currency, for a button). */
function amountShort(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(n)
    .replace(/[\u00a0\u202f]/g, " ");
}

/** «2026-12-26» → «26.12». */
const dayShort = (day: string | null) => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[2]}.${m[1]}` : "—";
};

/** «🛒 Купил» invoice button: «EBP000123 · 750,00 · 26.12». */
export function boughtInvoiceButton(p: PurchasePick): Button {
  return { text: cut(`${p.document} · ${amountShort(p.amount)} · ${dayShort(p.issueDate)}`, 60), data: `pi:${p.id}` };
}

/** The «🛒 Купил» flow: a stage-2 purchase draft or a note. */
const isBought = (kind: TgKind | null, d: TgData) => (kind === "purchase_paid" || kind === "purchase_note") && d.bought === true;

/** Buttons «Как платили?» (shared with the bot questions about new invoices). */
export const PAY_SOURCE_BUTTON_TEXT: Record<TgPaySource, string> = {
  firm_card: "💳 Карта фирмы",
  till: "💵 Наличные из кассы",
  own: "👛 Свои деньги",
  transfer: "🏦 Нужно перечисление",
};

// ── Next question ───────────────────────────────────────────────────────────

/** The first field still missing → the step that asks for it («summary» = complete). */
export function nextStep(kind: TgKind | null, d: TgData, files: number): Step {
  if (isBought(kind, d)) {
    if (!d.supplierIdno) return d.supplierSearch ? "b_supplier_search" : "b_supplier";
    if (!d.supplierName) return "b_supplier_name";
    if (!d.purchaseInvoiceId && !d.noInvoiceYet) return "b_invoice";
    if (!d.paySource) return "b_source";
    // «Нужно перечисление»: nothing was paid, no receipt to photograph.
    if (d.paySource !== "transfer" && files < 1 && !d.noPhoto) return "b_photo";
    return "summary";
  }
  if (kind === "paper_invoice") {
    if (!d.supplierIdno) return "p_supplier";
    if (!d.supplierName) return "p_supplier_name";
    if (d.totalAmount == null) return "p_amount";
    if (!d.number) return "p_number";
    if (!d.issueDate) return "p_date";
    if (!d.payment) return "p_paid";
    if (files < 1) return "p_photo";
    return "summary";
  }
  if (kind === "client_paid") {
    if (!d.fiscalInvoiceId) return "c_invoice";
    if (!d.method) return "c_method";
    if (files < 1 && !d.noBon) return "c_bon";
    return "summary";
  }
  if (kind === "purchase_paid") {
    if (!d.paySource) return "u_source";
    if (!d.supplierIdno) return "u_supplier";
    if (!d.supplierName) return "u_supplier_name";
    if (!d.purchaseInvoiceId && !d.noInvoice) return "u_invoice";
    if (d.noInvoice) {
      if (d.amount == null) return "u_amount";
      if (!d.number) return "u_number";
      if (!d.issueDate) return "u_date";
    }
    if (files < 1) return "u_photo";
    return "summary";
  }
  return "kind";
}

/** The question of a step (with its buttons). */
export async function ask(entry: FlowEntry, ctx: FlowCtx): Promise<Reply> {
  const d = entry.data;
  switch (entry.step) {
    case "menu":
      return MENU_REPLY;
    case "kind":
      return { text: TEXT.whatIsIt, buttons: [...KIND_BUTTONS, CANCEL_ROW] };
    case "p_supplier":
    case "u_supplier":
      return { text: TEXT.supplier, buttons: [CANCEL_ROW] };
    case "p_supplier_name":
    case "u_supplier_name":
      return { text: TEXT.supplierName(d.supplierIdno ?? ""), buttons: [CANCEL_ROW] };
    case "p_amount":
    case "u_amount":
      return { text: TEXT.amount, buttons: [CANCEL_ROW] };
    case "p_number":
    case "u_number":
      return { text: TEXT.number, buttons: [CANCEL_ROW] };
    case "p_date":
    case "u_date":
      return {
        text: TEXT.date,
        buttons: [
          [
            { text: "Сегодня", data: "d:today" },
            { text: "Вчера", data: "d:yest" },
          ],
          CANCEL_ROW,
        ],
      };
    case "p_paid":
      return {
        text: TEXT.paid,
        buttons: [
          [{ text: "Не оплачена", data: "pay:unpaid" }],
          [{ text: "Наличными из кассы", data: "pay:till" }],
          [{ text: "Своими деньгами", data: "pay:own" }],
          [{ text: "Картой фирмы", data: "pay:card" }],
          CANCEL_ROW,
        ],
      };
    case "p_photo":
      return { text: TEXT.photoPaper, buttons: [CANCEL_ROW] };
    case "u_photo":
      return { text: TEXT.photoPurchase, buttons: [CANCEL_ROW] };
    case "c_invoice":
      return { text: TEXT.clientInvoice, buttons: [CANCEL_ROW] };
    case "c_method":
      return {
        text: TEXT.method,
        buttons: [
          [
            { text: "Наличные", data: "m:cash" },
            { text: "Карта", data: "m:card" },
          ],
          CANCEL_ROW,
        ],
      };
    case "c_bon":
      return { text: TEXT.bon, buttons: [[{ text: "Без бона", data: "nb" }], CANCEL_ROW] };
    case "u_source":
      return {
        text: TEXT.source,
        buttons: [
          [{ text: "Карта фирмы", data: "ps:firm_card" }],
          [{ text: "Свои деньги", data: "ps:own" }],
          [{ text: "Касса", data: "ps:till" }],
          CANCEL_ROW,
        ],
      };
    case "u_invoice": {
      const name = d.supplierName ?? d.supplierIdno ?? "";
      const list = d.supplierIdno ? await ctx.lookups.openPurchaseInvoices(d.supplierIdno) : [];
      const rows: Button[][] = list.map((p) => [
        { text: cut(`${p.document} · ${dayRu(p.issueDate)} · ${formatLei(p.amount)}`, 60), data: `pi:${p.id}` },
      ]);
      rows.push([{ text: "Накладной в программе нет", data: "ni" }], CANCEL_ROW);
      return { text: list.length ? TEXT.invoicePick(name) : TEXT.invoiceNone(name), buttons: rows };
    }
    case "b_supplier": {
      const top = await ctx.lookups.topSuppliers();
      if (top.length === 0) return { text: TEXT.boughtSupplierType, buttons: [CANCEL_ROW] };
      return {
        text: TEXT.boughtSupplier,
        buttons: [
          ...top.slice(0, 8).map((t) => [{ text: cut(t.name, 60), data: `s:${t.idno}` }]),
          [{ text: "🔎 Другой", data: "so" }],
          CANCEL_ROW,
        ],
      };
    }
    case "b_supplier_search":
      return { text: TEXT.boughtSupplierType, buttons: [CANCEL_ROW] };
    case "b_supplier_name":
      return { text: TEXT.supplierName(d.supplierIdno ?? ""), buttons: [CANCEL_ROW] };
    case "b_invoice": {
      const name = d.supplierName ?? d.supplierIdno ?? "";
      const list = d.supplierIdno ? await ctx.lookups.recentPurchaseInvoices(d.supplierIdno) : [];
      return {
        text: TEXT.boughtInvoice(name),
        buttons: [...list.map((p) => [boughtInvoiceButton(p)]), [{ text: "Фактуры ещё нет", data: "nf" }], CANCEL_ROW],
      };
    }
    case "b_source":
      return {
        text: TEXT.boughtSource,
        buttons: [
          ...(["firm_card", "till", "own", "transfer"] as const).map((v) => [{ text: PAY_SOURCE_BUTTON_TEXT[v], data: `ps:${v}` }]),
          CANCEL_ROW,
        ],
      };
    case "b_photo":
      return { text: TEXT.boughtPhoto, buttons: [[{ text: "Без фото", data: "np" }], CANCEL_ROW] };
    case "summary":
      if (isBought(entry.kind, d)) {
        return {
          text: [TEXT.boughtSummary, "", ...summaryLinesRu(entry.kind, d, ctx.senderName, entry.fileIds.length)].join("\n"),
          buttons: [[{ text: "✅ Отправить", data: "go" }], CANCEL_ROW],
          summary: true,
        };
      }
      return {
        text: [TEXT.summary, "", ...summaryLinesRu(entry.kind, d, ctx.senderName, entry.fileIds.length)].join("\n"),
        buttons: [[{ text: "✅ Отправить на проверку", data: "go" }], CANCEL_ROW],
        summary: true,
      };
  }
}

/**
 * «🛒 Купил»: the supplier is known → if it has no unpaid invoice of the last 14 days the entry
 * becomes a note at once («Фактуры ещё нет» without asking).
 */
async function setBoughtSupplier(entry: FlowEntry, idno: string, name: string | null, ctx: FlowCtx): Promise<FlowResult> {
  const data: TgData = { ...entry.data, supplierIdno: idno, supplierName: name ?? undefined };
  delete data.supplierSearch;
  let kind = entry.kind;
  if (name && !data.purchaseInvoiceId) {
    const recent = await ctx.lookups.recentPurchaseInvoices(idno);
    if (recent.length === 0) {
      data.noInvoiceYet = true;
      data.paidDay = chisinauToday(ctx.now);
      kind = "purchase_note";
    }
  }
  return advance({ ...entry, kind, data }, ctx);
}

/** Sets the next step and returns its question. */
async function advance(entry: FlowEntry, ctx: FlowCtx, before: Reply[] = []): Promise<FlowResult> {
  const next: FlowEntry = { ...entry, step: nextStep(entry.kind, entry.data, entry.fileIds.length) };
  return { next, replies: [...before, await ask(next, ctx)] };
}

function newEntry(
  ctx: FlowCtx,
  kind: TgKind | null,
  fileIds: string[] = [],
  mediaGroupId?: string | null,
  bought = false,
): FlowEntry {
  const data: TgData = { senderIsOwner: ctx.senderIsOwner };
  if (mediaGroupId) data.mediaGroupId = mediaGroupId;
  if (bought) data.bought = true;
  return { kind, status: "draft", step: kind ? nextStep(kind, data, fileIds.length) : "kind", data, fileIds };
}

// ── Step ────────────────────────────────────────────────────────────────────

export async function step(entry: FlowEntry | null, event: FlowEvent, ctx: FlowCtx): Promise<FlowResult> {
  if (event.type === "command") {
    if (event.command === "help") {
      return { next: entry, replies: [{ text: TEXT.help }, entry ? await ask(entry, ctx) : MENU_REPLY] };
    }
    if (event.command === "cancel") {
      if (!entry) return { next: null, replies: [{ text: TEXT.nothingToCancel, keyboard: true }] };
      return { next: { ...entry, status: "cancelled" }, replies: [{ text: TEXT.cancelled, keyboard: true }] };
    }
    // /start: a fresh menu (an open draft is dropped).
    return {
      next: entry ? { ...entry, status: "cancelled" } : null,
      replies: entry ? [{ text: TEXT.draftCancelled }, MENU_REPLY] : [MENU_REPLY],
    };
  }

  if (event.type === "begin") return begin(entry, event.data, ctx);

  if (!entry) return startWithout(event, ctx);

  if (event.type === "callback" && event.data === "x") {
    return { next: { ...entry, status: "cancelled" }, replies: [{ text: TEXT.cancelled, keyboard: true }] };
  }
  if (event.type === "file") return addFile(entry, event.fileId, event.mediaGroupId ?? null, ctx);
  if (event.type === "bad_file") {
    return { next: entry, replies: [{ text: event.reason === "size" ? TEXT.badFileSize : TEXT.badFileType }, await ask(entry, ctx)] };
  }
  if (event.type === "other") return { next: entry, replies: [{ text: TEXT.other }, await ask(entry, ctx)] };
  if (event.type === "callback") return onCallback(entry, event.data, ctx);
  return onText(entry, event.text.trim(), ctx);
}

/**
 * A menu button / command: a new entry of that kind. Photos already sent and waiting for «Что это?»
 * get the kind (nothing is lost); any other open draft is cancelled with a short notice.
 */
async function begin(entry: FlowEntry | null, data: string, ctx: FlowCtx): Promise<FlowResult> {
  const kind = KIND_BY_DATA[data];
  if (!kind) return { next: entry, replies: [MENU_REPLY] };
  if (entry && entry.step === "kind" && !entry.data.askId) return onCallback(entry, data, ctx);
  const fresh = newEntry(ctx, kind, [], null, data === "k:bought");
  const question = await ask(fresh, ctx);
  if (!entry) return { next: fresh, replies: [question] };
  return { next: fresh, replaces: true, replies: [{ text: TEXT.previousCancelled }, question] };
}

async function startWithout(event: FlowEvent, ctx: FlowCtx): Promise<FlowResult> {
  if (event.type === "file") {
    const entry = newEntry(ctx, null, [event.fileId], event.mediaGroupId);
    return { next: entry, replies: [await ask(entry, ctx)] };
  }
  if (event.type === "callback") {
    const kind = KIND_BY_DATA[event.data];
    if (kind) {
      const entry = newEntry(ctx, kind, [], null, event.data === "k:bought");
      return { next: entry, replies: [await ask(entry, ctx)] };
    }
    return { next: null, replies: [{ text: TEXT.staleButton }, MENU_REPLY] };
  }
  if (event.type === "bad_file") {
    return { next: null, replies: [{ text: event.reason === "size" ? TEXT.badFileSize : TEXT.badFileType }, MENU_REPLY] };
  }
  return { next: null, replies: [MENU_REPLY] };
}

async function addFile(entry: FlowEntry, fileId: string, mediaGroupId: string | null, ctx: FlowCtx): Promise<FlowResult> {
  const sameAlbum = mediaGroupId !== null && entry.data.mediaGroupId === mediaGroupId;
  if (entry.fileIds.includes(fileId)) return { next: entry, replies: [] };
  if (entry.fileIds.length >= PAPER_MAX_PHOTOS) {
    // An album over the limit: told once per album (its other photos come one by one).
    if (mediaGroupId === null) return { next: entry, replies: [{ text: TEXT.tooManyPhotos }] };
    if (entry.data.overflowAlbum === mediaGroupId) return { next: entry, replies: [] };
    return { next: { ...entry, data: { ...entry.data, overflowAlbum: mediaGroupId } }, replies: [{ text: TEXT.tooManyPhotos }] };
  }
  const data: TgData = { ...entry.data };
  if (mediaGroupId) data.mediaGroupId = mediaGroupId;
  else delete data.mediaGroupId;
  const next: FlowEntry = { ...entry, data, fileIds: [...entry.fileIds, fileId] };
  if (PHOTO_STEPS.has(entry.step)) return advance(next, ctx);
  // Album photos after the first one join silently (one question per album); a summary already
  // sent is updated in place, so it counts every photo.
  if (sameAlbum) {
    if (entry.step === "summary") return { next, replies: [], editSummary: await ask(next, ctx) };
    return { next, replies: [] };
  }
  return { next, replies: [{ text: TEXT.photoAdded(next.fileIds.length) }, await ask(next, ctx)] };
}

const ownCash = (ctx: FlowCtx) => (ctx.senderIsOwner ? "owner" : "staff") as "owner" | "staff";

async function onCallback(entry: FlowEntry, data: string, ctx: FlowCtx): Promise<FlowResult> {
  const stale = async () => ({ next: entry, replies: [{ text: TEXT.staleButton }, await ask(entry, ctx)] });
  const set = (patch: Partial<TgData>, kind?: TgKind) =>
    advance({ ...entry, kind: kind ?? entry.kind, data: { ...entry.data, ...patch } }, ctx);
  const s = entry.step;
  const today = chisinauToday(ctx.now);

  if (data.startsWith("k:")) {
    const kind = KIND_BY_DATA[data];
    if (!kind || s !== "kind") return stale();
    return set(data === "k:bought" ? { bought: true } : {}, kind);
  }
  if (data.startsWith("s:")) {
    const idno = data.slice(2);
    const boughtStep = s === "b_supplier" || s === "b_supplier_search";
    if ((s !== "p_supplier" && s !== "u_supplier" && !boughtStep) || !/^\d{13}$/.test(idno)) return stale();
    const name = await ctx.lookups.supplierName(idno);
    if (boughtStep) return setBoughtSupplier(entry, idno, name, ctx);
    return set({ supplierIdno: idno, supplierName: name ?? undefined });
  }
  if (data === "so") {
    if (s !== "b_supplier") return stale();
    return set({ supplierSearch: true });
  }
  if (data === "nf") {
    if (s !== "b_invoice") return stale();
    return advance(
      {
        ...entry,
        kind: "purchase_note",
        data: { ...entry.data, noInvoiceYet: true, purchaseInvoiceId: undefined, paidDay: today },
      },
      ctx,
    );
  }
  if (data === "np") {
    if (s !== "b_photo") return stale();
    const next: FlowEntry = { ...entry, data: { ...entry.data, noPhoto: true } };
    // An answer to a bot question: «Без фото» sends it at once (no summary step).
    if (entry.data.askId && nextStep(next.kind, next.data, next.fileIds.length) === "summary") {
      return { next: { ...next, step: "summary" }, replies: [], submit: true };
    }
    return advance(next, ctx);
  }
  if (data === "d:today" || data === "d:yest") {
    if (s !== "p_date" && s !== "u_date") return stale();
    return set({ issueDate: data === "d:today" ? today : shiftDay(today, 1) });
  }
  if (data.startsWith("pay:")) {
    if (s !== "p_paid") return stale();
    const v = data.slice(4);
    if (v === "unpaid") return set({ payment: "unpaid", cashSource: undefined });
    if (v === "till") return set({ payment: "cash", cashSource: "till" });
    if (v === "own") return set({ payment: "cash", cashSource: ownCash(ctx) });
    if (v === "card") return set({ payment: "card", cashSource: undefined });
    return stale();
  }
  if (data.startsWith("fi:")) {
    if (s !== "c_invoice") return stale();
    const inv = await ctx.lookups.openFiscalInvoice(data.slice(3));
    if (!inv) return { next: entry, replies: [{ text: TEXT.clientInvoiceGone }, await ask(entry, ctx)] };
    const next: FlowEntry = {
      ...entry,
      data: {
        ...entry.data,
        fiscalInvoiceId: inv.id,
        invoiceNumber: inv.document,
        buyerName: inv.buyerName ?? undefined,
        buyerIdno: inv.buyerIdno ?? undefined,
        amount: inv.amount ?? undefined,
        bankPaidHint: inv.bankPaid ?? undefined,
      },
    };
    return advance(next, ctx, inv.bankPaid ? [{ text: `${inv.document}: ${TEXT.bankPaid(inv.bankPaid.amount, inv.bankPaid.day)}` }] : []);
  }
  if (data === "m:cash" || data === "m:card") {
    if (s !== "c_method") return stale();
    return set({ method: data === "m:cash" ? "cash" : "card" });
  }
  if (data === "nb") {
    if (s !== "c_bon") return stale();
    return set({ noBon: true });
  }
  if (data.startsWith("ps:")) {
    const v = data.slice(3);
    if (s === "b_source" && isTgPaySource(v)) return set({ paySource: v });
    if (s !== "u_source" || (v !== "firm_card" && v !== "own" && v !== "till")) return stale();
    return set({ paySource: v });
  }
  if (data.startsWith("pi:") && s === "b_invoice") {
    const inv = await ctx.lookups.openPurchaseInvoice(data.slice(3));
    if (!inv || inv.supplierIdno !== entry.data.supplierIdno) {
      return { next: entry, replies: [{ text: TEXT.invoiceGone }, await ask(entry, ctx)] };
    }
    return advance(
      {
        ...entry,
        kind: "purchase_paid",
        data: {
          ...entry.data,
          purchaseInvoiceId: inv.id,
          invoiceNumber: inv.document,
          issueDate: inv.issueDate ?? undefined,
          amount: inv.amount ?? undefined,
          noInvoiceYet: undefined,
          paidDay: today,
        },
      },
      ctx,
    );
  }
  if (data.startsWith("pi:")) {
    if (s !== "u_invoice") return stale();
    const inv = await ctx.lookups.openPurchaseInvoice(data.slice(3));
    if (!inv || inv.supplierIdno !== entry.data.supplierIdno) {
      return { next: entry, replies: [{ text: TEXT.invoiceGone }, await ask(entry, ctx)] };
    }
    return set({
      purchaseInvoiceId: inv.id,
      invoiceNumber: inv.document,
      issueDate: inv.issueDate ?? undefined,
      amount: inv.amount ?? undefined,
      noInvoice: undefined,
      paidDay: today,
    });
  }
  if (data === "ni") {
    if (s !== "u_invoice") return stale();
    return set({ noInvoice: true, purchaseInvoiceId: undefined, paidDay: today });
  }
  if (data === "go") {
    if (s !== "summary" || nextStep(entry.kind, entry.data, entry.fileIds.length) !== "summary") return stale();
    return { next: entry, replies: [], submit: true };
  }
  return stale();
}

async function onText(entry: FlowEntry, text: string, ctx: FlowCtx): Promise<FlowResult> {
  const s = entry.step;
  const again = async (msg: string) => ({ next: entry, replies: [{ text: msg }, await ask(entry, ctx)] });
  const set = (patch: Partial<TgData>) => advance({ ...entry, data: { ...entry.data, ...patch } }, ctx);

  if (PHOTO_STEPS.has(s)) return again(TEXT.sendPhoto);
  if (BUTTON_STEPS.has(s)) return again(TEXT.useButtons);

  switch (s) {
    case "menu":
      return { next: entry, replies: [MENU_REPLY] };
    case "p_supplier":
    case "u_supplier":
    case "b_supplier":
    case "b_supplier_search": {
      const bought = s === "b_supplier" || s === "b_supplier_search";
      const idno = parseIdnoText(text);
      if (idno) {
        const name = await ctx.lookups.supplierName(idno);
        if (bought) return setBoughtSupplier(entry, idno, name, ctx);
        return set({ supplierIdno: idno, supplierName: name ?? undefined });
      }
      if (text.length < 2) return { next: entry, replies: [{ text: TEXT.supplierShort, buttons: [CANCEL_ROW] }] };
      const found = (await ctx.lookups.searchSuppliers(text)).slice(0, 6);
      if (found.length === 0) return { next: entry, replies: [{ text: TEXT.supplierNone(cut(text, 60)), buttons: [CANCEL_ROW] }] };
      return {
        next: entry,
        replies: [
          {
            text: TEXT.supplierPick,
            buttons: [...found.map((f) => [{ text: cut(`${f.name} · ${f.idno}`, 60), data: `s:${f.idno}` }]), CANCEL_ROW],
          },
        ],
      };
    }
    case "p_supplier_name":
    case "u_supplier_name":
    case "b_supplier_name": {
      const name = text.replace(/\s+/g, " ").trim();
      if (name.length < 2 || name.length > 200) return again(TEXT.supplierNameBad);
      if (s === "b_supplier_name") return setBoughtSupplier(entry, entry.data.supplierIdno ?? "", name, ctx);
      return set({ supplierName: name });
    }
    case "p_amount":
    case "u_amount": {
      const n = parseAmountText(text);
      if (n == null) return again(TEXT.amountBad);
      return set(s === "p_amount" ? { totalAmount: n } : { amount: n });
    }
    case "p_number":
    case "u_number": {
      const parsed = parsePaperInvoiceNumber(text);
      if (!parsed.ok) return again(PAPER_ERROR_TEXT[numberErrorCode(parsed.error)]);
      return set({ number: text.replace(/\s+/g, " ").trim().slice(0, 60) });
    }
    case "p_date":
    case "u_date": {
      const r = parseDayText(text, ctx.now);
      if (!r.ok) {
        return again(r.error === "future" ? TEXT.dateFuture : r.error === "future_no_year" ? TEXT.dateFutureNoYear : TEXT.dateBad);
      }
      return set({ issueDate: r.day });
    }
    case "c_invoice": {
      if (text.length < 3) return { next: entry, replies: [{ text: TEXT.clientInvoiceShort, buttons: [CANCEL_ROW] }] };
      const found = (await ctx.lookups.searchOpenFiscalInvoices(text)).slice(0, 6);
      if (found.length === 0) {
        return { next: entry, replies: [{ text: TEXT.clientInvoiceNone(cut(text, 60)), buttons: [CANCEL_ROW] }] };
      }
      // Invoices that look paid by an unlinked bank transfer: said in the text (a button is too short).
      const warnings = found.flatMap((f) => (f.bankPaid ? [`${f.document}: ${TEXT.bankPaid(f.bankPaid.amount, f.bankPaid.day)}`] : []));
      return {
        next: entry,
        replies: [
          {
            text: [TEXT.clientInvoicePick, ...warnings].join("\n"),
            buttons: [
              ...found.map((f) => [
                { text: cut(`${f.document} · ${cut(f.buyerName ?? "—", 24)} · ${formatLei(f.amount)}`, 60), data: `fi:${f.id}` },
              ]),
              CANCEL_ROW,
            ],
          },
        ],
      };
    }
    default:
      return { next: entry, replies: [await ask(entry, ctx)] };
  }
}
