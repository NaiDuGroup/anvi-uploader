import type { Locale } from "@/lib/i18n/types";
import { countEn, countRo, countRu, pluralRu } from "./plural";
import type {
  CardMerchantSource,
  CategorySource,
  AgingBucketKey,
  CounterpartyCategoryCode,
  LedgerEntryKind,
  SettlementFlag,
  SettlementState,
} from "./types";

export type SettlementFilter =
  | "all"
  | "they_owe"
  | "we_owe"
  | "we_overpaid"
  | "they_overpaid"
  | "check"
  | "unclassified"
  | "service";

export const SETTLEMENT_FILTERS: SettlementFilter[] = [
  "all",
  "they_owe",
  "we_owe",
  "we_overpaid",
  "they_overpaid",
  "check",
  "unclassified",
  "service",
];

/** «Дата начала учёта» (page header, settings dialog, counterparty card). Dates come formatted. */
export interface CutoverLabels {
  /** «Учёт с 01.01.2026». */
  since: (start: string) => string;
  change: string;
  /** Page note; `window` = «окт–дек 2025», null when there is no carry-over. */
  note: (start: string, window: string | null) => string;
  dialogTitle: string;
  dialogHint: string;
  startDate: string;
  carryMonths: string;
  carryHint: (window: string | null) => string;
  save: string;
  cancel: string;
  saved: string;
  error: string;
  invalid: string;
  /**
   * Card header (auto): «Входящее сальдо X: аванс/переплата прошлых лет Y +
   * неоплачено за окт–дек 2025 Z; списано старых неоплаченных W». Amounts formatted.
   */
  openingAuto: (p: { amount: string; advance: string; window: string | null; unpaid: string; writtenOff: string }) => string;
  /** Appended when old invoices are paid after the start: «; старые, оплаченные после 01.01.2026, V». */
  openingLinked: (amount: string, start: string) => string;
  /** «Входящее сальдо X на 01.02.2026 (вручную)». */
  openingManual: (amount: string, date: string) => string;
  /** Ledger first line: «Входящее сальдо на 01.01.2026». */
  openingLine: (date: string) => string;
  archiveTitle: (date: string, count: number) => string;
  archiveHint: string;
  carried: string;
  carriedHint: string;
  /** Manual opening dated before the start. */
  manualIgnored: (asOf: string, start: string) => string;
}

export interface SettlementLabels {
  title: string;
  hint: string;
  cutover: CutoverLabels;
  search: string;
  sumTheyOwe: string;
  sumWeOwe: string;
  sumWeOverpaid: string;
  sumTheyOverpaid: string;
  sumCheck: string;
  sumUnclassified: string;
  filters: Record<SettlementFilter, string>;
  colParty: string;
  colSalesInvoiced: string;
  colReceived: string;
  colPurchasesInvoiced: string;
  colPaid: string;
  colBalance: string;
  colState: string;
  colCategory: string;
  states: Record<SettlementState, string>;
  categories: Record<CounterpartyCategoryCode, string>;
  /** Longer explanation of a short category name (tooltip in the picker). */
  categoryHints: Partial<Record<CounterpartyCategoryCode, string>>;
  noCategory: string;
  /** Empty option of the category picker when the party has an automatic category. */
  autoCategory: (name: string) => string;
  categorySource: Record<CategorySource, string>;
  empty: string;
  loadError: string;
  saveError: string;
  showMore: (n: number) => string;
  rowsCount: (n: number) => string;
  purchasesWithoutTotals: (n: number) => string;
  ledgerTitle: string;
  ledgerEmpty: string;
  ledgerKinds: Record<LedgerEntryKind, string>;
  /** A negative sales invoice (or a positive supplier one): a reversal that lowers the debt. */
  stornoKind: string;
  colDate: string;
  colDocument: string;
  colAmount: string;
  colRunning: string;
  payerVia: string;
  flagText: (f: SettlementFlag, money: (n: number) => string, date: (iso: string) => string) => string;
  checkPill: string;
  age: AgeLabels;
  paidByCard: (money: string) => string;
  paidByReceipt: (money: string) => string;
  paidByCash: (money: string) => string;
  /** cash_out ledger note: «наличными (касса) · note». */
  cashOutText: (source: string | null, note: string | null) => string;
  receiptOutText: (ref: string | null, method: string | null) => string;
  cardSourceShort: Record<"alias" | "name" | "amount", string>;
  card: {
    title: string;
    hint: string;
    attributed: string;
    unattributed: string;
    ignored: string;
    byAmount: (n: number) => string;
    countSum: (n: number, money: string) => string;
    colMerchant: string;
    colCount: string;
    colSum: string;
    colLast: string;
    colSupplier: string;
    sources: Record<Exclude<CardMerchantSource, null>, string>;
    partly: (attributed: number, total: number) => string;
    pick: string;
    change: string;
    notSupplier: string;
    reset: string;
    /** New state after «Сбросить» (back to automatic attribution). */
    resetDone: string;
    /** Restores the state before this session's change. */
    undo: string;
    search: string;
    noMatches: string;
    bindIdno: (idno: string) => string;
    cancel: string;
    allDone: string;
    showAttributed: (n: number) => string;
    hideAttributed: string;
    saveError: string;
  };
  cardPage: CardPageLabels;
}

/** «Дней долга»: column, chips, aging strip, row badges. */
export interface AgeLabels {
  col: string;
  /** Column header tooltip. */
  colHint: string;
  /** Phone card: «N дн.». */
  daysShort: (n: number) => string;
  /** Under the day count: date of the oldest open invoice. */
  since: (date: string) => string;
  openInvoices: (n: number) => string;
  /** Strip title, e.g. «Возраст долга». */
  stripTitle: string;
  buckets: Record<AgingBucketKey, string>;
  chips: Record<"all" | "gt30" | "gt60" | "gt180", string>;
  /** Strip: rows without a dated invoice. */
  undated: (n: number) => string;
  badgeDuplicate: string;
  badgeDuplicateHint: string;
  badgeMutual: string;
  badgeMutualHint: string;
}

export type PeriodPreset = "all" | "this_year" | "last_year" | "custom";

export interface CardPageLabels {
  back: string;
  open: string;
  notFound: string;
  balanceText: (n: number, money: (n: number) => string) => string;
  balanceToday: string;
  /** Card header for service categories (no debt is computed). */
  serviceNoDebt: string;
  serviceMoved: (paid: string, received: string) => string;
  totSalesInvoiced: string;
  totReceived: string;
  totPurchasesInvoiced: string;
  totPaid: string;
  totalsHint: string;
  presets: Record<PeriodPreset, string>;
  from: string;
  to: string;
  colDebit: string;
  colCredit: string;
  debitHint: string;
  creditHint: string;
  colKind: string;
  colDescription: string;
  openingRow: string;
  closingRow: string;
  turnoverRow: string;
  noMovements: string;
  ob: {
    title: string;
    hint: string;
    none: string;
    add: string;
    edit: string;
    date: string;
    amount: string;
    side: string;
    theyOwe: string;
    weOwe: string;
    note: string;
    save: string;
    remove: string;
    removeConfirm: string;
    cancel: string;
    saved: string;
    removed: string;
    error: string;
    invalid: string;
    afterFirstDoc: (date: string) => string;
    asOf: (date: string) => string;
  };
  act: {
    download: string;
    lang: string;
    error: string;
  };
}

const RU: SettlementLabels = {
  cutover: {
    since: (d) => `Учёт с ${d}`,
    change: "изменить",
    note: (d, w) =>
      w
        ? `Учёт ведётся с ${d}. Документы раньше считаются закрытыми (кроме авансов/переплат и неоплаченного за ${w}).`
        : `Учёт ведётся с ${d}. Документы раньше считаются закрытыми.`,
    dialogTitle: "Дата начала учёта",
    dialogHint:
      "Сальдо считается только по документам с этой даты; платежи с неё — всегда. Входящее сальдо на неё — весь итог истории минус списание: неоплаченные фактуры старше периода переноса считаются оплаченными наличными и списываются (кроме оплаченных позже по подтверждённой связи). Авансы и переплаты переносятся полностью, неоплаченное за период переноса — тоже. Документы раньше даты — в архиве. Сальдо, заданное вручную на эту дату или позже, заменяет автоматическое.",
    startDate: "Учёт с",
    carryMonths: "Перенос, месяцев",
    carryHint: (w) => (w ? `Перенос: документы за ${w}.` : "Без переноса: входящее сальдо 0, кроме заданного вручную."),
    save: "Сохранить",
    cancel: "Отмена",
    saved: "Дата начала учёта сохранена",
    error: "Не удалось сохранить дату начала учёта.",
    invalid: "Укажите дату и число месяцев от 0 до 24.",
    openingAuto: ({ amount, advance, window, unpaid, writtenOff }) =>
      `Входящее сальдо ${amount}: аванс/переплата прошлых лет ${advance} + неоплачено${window ? ` за ${window}` : ""} ${unpaid}; списано старых неоплаченных ${writtenOff}`,
    openingLinked: (a, d) => `; старые фактуры, оплаченные после ${d}: ${a}`,
    openingManual: (a, d) => `Входящее сальдо ${a} на ${d} (вручную)`,
    openingLine: (d) => `Входящее сальдо на ${d}`,
    archiveTitle: (d, n) => `Архив до ${d} · ${countRu(n, "документ", "документа", "документов")}`,
    archiveHint: "Видно, но в сальдо не считается — только через входящее сальдо.",
    carried: "перенос",
    carriedHint: "Документ за период переноса: неоплаченное по нему переносится, а не списывается.",
    manualIgnored: (asOf, d) => `Начальное сальдо на ${asOf} раньше начала учёта (${d}) — не учитывается. Поставьте дату ${d} или позже.`,
  },
  title: "Взаиморасчёты",
  hint: "Сальдо по каждому IDNO с обеих сторон: наши фактуры и оплаты клиентов, фактуры поставщиков и наши платежи. Плюс — нам должны, минус — мы должны.",
  search: "Название или IDNO",
  sumTheyOwe: "Нам должны",
  sumWeOwe: "Мы должны",
  sumWeOverpaid: "Заплатили вперёд (поставщикам)",
  sumTheyOverpaid: "Мы должны клиентам",
  sumCheck: "Проверить",
  sumUnclassified: "Не размечено",
  filters: {
    all: "Все",
    they_owe: "Нам должны",
    we_owe: "Мы должны",
    we_overpaid: "Мы переплатили",
    they_overpaid: "Нам переплатили",
    // Counts counterparties; the summary card «Проверить» counts signals.
    check: "С сигналами",
    unclassified: "Не размечено",
    service: "Служебные",
  },
  colParty: "Контрагент",
  colSalesInvoiced: "Мы выставили",
  colReceived: "Нам заплатили",
  colPurchasesInvoiced: "Нам выставили",
  colPaid: "Мы заплатили",
  colBalance: "Сальдо",
  colState: "Состояние",
  colCategory: "Категория",
  states: {
    they_owe: "Клиент должен",
    we_owe: "Мы должны",
    we_overpaid: "Мы переплатили",
    they_overpaid: "Клиент переплатил",
    settled: "Закрыто",
    unclassified: "Не размечено",
    service: "Служебный",
  },
  categories: {
    supplier: "Поставщик",
    customer: "Клиент",
    tax: "Налоги",
    own: "Свои счета",
    bank: "Банк",
    staff: "Сотрудник / директор",
    courier: "Курьер",
    no_efactura: "Без e-Factura",
    other: "Прочее",
  },
  categoryHints: {
    no_efactura: "Без e-Factura (аренда, акты, бумажные фактуры): платим без электронных фактур — долг не считается.",
    courier: "Курьер (EVS): долг — его фактуры за доставку минус наши оплаты. Наложенные платежи от него — деньги покупателей, на долг не влияют.",
  },
  noCategory: "Не размечено",
  autoCategory: (name) => `Авто: ${name}`,
  categorySource: {
    manual: "вручную",
    default: "по умолчанию",
    auto: "по фактурам",
    operational: "из «Не клиенты»",
  },
  empty: "Нет контрагентов под этот фильтр.",
  loadError: "Не удалось загрузить взаиморасчёты.",
  saveError: "Не удалось сохранить категорию.",
  showMore: (n) => `Показать ещё ${n}`,
  rowsCount: (n) => countRu(n, "контрагент", "контрагента", "контрагентов"),
  purchasesWithoutTotals: (n) =>
    `${countRu(n, "фактура", "фактуры", "фактур")} поставщиков ещё без сумм (загрузка истории не закончена) — сальдо по закупкам может быть неполным.`,
  ledgerTitle: "Документы и платежи",
  ledgerEmpty: "Движений нет.",
  ledgerKinds: {
    opening_balance: "Входящее сальдо",
    sale_invoice: "Наша фактура",
    payment_in: "Оплата нам",
    receipt: "Чек (B/f)",
    historical_invoice: "Бумажная фактура",
    refund: "Возврат клиенту",
    purchase_invoice: "Фактура поставщика",
    payment_out: "Наш платёж",
    card_payment_out: "Оплата картой",
    receipt_out: "Оплачено на месте",
    cash_out: "Оплачено наличными",
    write_off: "Списание остатка",
    cash_pko: "Оплата наличными (ПКО)",
  },
  stornoKind: "Сторно / корректировка",
  colDate: "Дата",
  colDocument: "Документ",
  colAmount: "Сумма",
  colRunning: "Сальдо",
  payerVia: "плательщик",
  flagText: (f, money, date) => {
    if (f.kind === "duplicate_sale") {
      return `Две фактуры по ${money(f.amount)} (${f.documents.join(", ")}; ${f.dates.map(date).join(" и ")}), а оплата такой суммы одна — возможен дубль.`;
    }
    if (f.kind === "payment_without_invoice") {
      return `Оплата без нашей фактуры рядом (±60 дней): ${money(f.amount)}, ${f.dates.map(date).join(", ")}.`;
    }
    if (f.kind === "supplier_overpaid") {
      return `Поставщику заплачено больше, чем выставлено, на ${money(f.amount)}.`;
    }
    return `Одинаковая сумма ${money(f.amount)} оплачена дважды (${f.dates.map(date).join(" и ")}), а фактура на неё одна.`;
  },
  checkPill: "Проверить",
  age: {
    col: "Дней долга",
    colHint: "Сколько дней не оплачена самая старая фактура (оплаты закрывают фактуры по порядку, от старых к новым)",
    daysShort: (n) => `${n} дн.`,
    since: (date) => `с ${date}`,
    openInvoices: (n) => `открыто: ${countRu(n, "фактура", "фактуры", "фактур")}`,
    stripTitle: "Возраст долга",
    buckets: { "0_30": "0–30 дн.", "31_60": "31–60 дн.", "61_90": "61–90 дн.", "91_180": "91–180 дн.", "180_plus": "180+ дн." },
    chips: { all: "Все", gt30: "> 30 дней", gt60: "> 60 дней", gt180: "> 180 дней" },
    undated: (n) => `без даты: ${n}`,
    badgeDuplicate: "возможен дубль",
    badgeDuplicateHint: "Две одинаковые фактуры и одна оплата — сумма долга может быть завышена",
    badgeMutual: "взаимозачёт",
    badgeMutualHint: "Это и клиент, и поставщик: сальдо считается за вычетом встречных фактур",
  },
  paidByCard: (m) => `в т.ч. картой ${m}`,
  paidByReceipt: (m) => `в т.ч. на месте (B/f) ${m}`,
  paidByCash: (m) => `в т.ч. наличными ${m}`,
  cashOutText: (source, note) =>
    [`наличными (${source === "till" ? "из кассы" : source === "owner" ? "лично владелец" : source === "staff" ? "свои деньги сотрудника" : "источник не известен"})`, typeof note === "string" ? note.trim() : null]
      .filter(Boolean)
      .join(" · "),
  receiptOutText: (ref, method) =>
    `оплачено на месте: ${ref?.trim() || "B/f"}${method === "card" ? " (карта)" : method === "cash" ? " (наличные)" : ""}`,
  cardSourceShort: { alias: "вручную", name: "по названию", amount: "по сумме" },
  card: {
    title: "Оплаты картой",
    hint: "Покупки по корпоративной карте банк проводит как платёж в MAIB. Привязанные к поставщику считаются нашей оплатой ему; остальные остаются банковскими операциями.",
    attributed: "Привязано к поставщикам",
    unattributed: "Не привязано",
    ignored: "Не поставщик",
    byAmount: (n) => `из них ${n} ${pluralRu(n, "покупка", "покупки", "покупок")} — по совпадению суммы с фактурой`,
    countSum: (n, m) => `${n} шт. · ${m}`,
    colMerchant: "Продавец (из банка)",
    colCount: "Покупок",
    colSum: "Сумма",
    colLast: "Последняя",
    colSupplier: "Поставщик",
    sources: {
      alias: "вручную",
      ignored: "не поставщик",
      name: "по названию",
      amount: "по сумме",
      mixed: "частично по сумме",
    },
    partly: (a, t) => `привязано ${a} из ${t}`,
    pick: "Выбрать поставщика",
    change: "Изменить",
    notSupplier: "Не поставщик",
    reset: "Сбросить (авто)",
    resetDone: "автоматически",
    undo: "Отменить",
    search: "Название или IDNO поставщика",
    noMatches: "Никого не найдено.",
    bindIdno: (idno) => `Привязать к IDNO ${idno}`,
    cancel: "Отмена",
    allDone: "Все покупки картой разобраны.",
    showAttributed: (n) => `Показать привязанные и «не поставщик» (${n})`,
    hideAttributed: "Скрыть привязанные",
    saveError: "Не удалось сохранить привязку.",
  },
  cardPage: {
    back: "Все контрагенты",
    open: "Открыть карточку",
    notFound: "По этому IDNO нет ни документов, ни платежей.",
    balanceText: (n, money) =>
      n > 0 ? `Нам должны ${money(n)}` : n < 0 ? `Мы должны ${money(-n)}` : "Расчёты закрыты",
    balanceToday: "Сальдо на сегодня",
    serviceNoDebt: "Долг не считается",
    serviceMoved: (paid, received) => [paid && `Заплатили ${paid}`, received && `Получили ${received}`].filter(Boolean).join(" · ") || "Движений нет",
    totSalesInvoiced: "Выставлено нами",
    totReceived: "Получено от них",
    totPurchasesInvoiced: "Получено от них фактур",
    totPaid: "Оплачено нами",
    totalsHint: "Суммы за выбранный период, без начального сальдо.",
    presets: { all: "Всё время", this_year: "Этот год", last_year: "Прошлый год", custom: "Период" },
    from: "С",
    to: "По",
    colDebit: "Дебет",
    colCredit: "Кредит",
    debitHint: "увеличивает их долг нам",
    creditHint: "уменьшает их долг нам",
    colKind: "Вид",
    colDescription: "Описание",
    openingRow: "Сальдо на начало периода",
    closingRow: "Сальдо на конец периода",
    turnoverRow: "Обороты за период",
    noMovements: "За этот период движений нет.",
    ob: {
      title: "Входящее сальдо вручную (от бухгалтера)",
      hint: "Сальдо на дату начала учёта (или позже) от бухгалтера. Заменяет автоматическое входящее сальдо; документы раньше этой даты уходят в архив. Дата раньше начала учёта не учитывается.",
      none: "Не задано",
      add: "Задать",
      edit: "Изменить",
      date: "На дату",
      amount: "Сумма, MDL",
      side: "Кто должен",
      theyOwe: "Нам должны",
      weOwe: "Мы должны",
      note: "Комментарий",
      save: "Сохранить",
      remove: "Удалить",
      removeConfirm: "Удалить начальное сальдо?",
      cancel: "Отмена",
      saved: "Начальное сальдо сохранено",
      removed: "Начальное сальдо удалено",
      error: "Не удалось сохранить начальное сальдо.",
      invalid: "Укажите дату и сумму больше нуля.",
      afterFirstDoc: (date) =>
        `Первый документ — ${date}. Сальдо обычно ставят на дату до него, иначе ранние документы посчитаются дважды.`,
      asOf: (date) => `на ${date}`,
    },
    act: {
      download: "Скачать акт",
      lang: "Язык акта",
      error: "Не удалось сформировать акт сверки.",
    },
  },
};

const RO: SettlementLabels = {
  cutover: {
    since: (d) => `Evidența de la ${d}`,
    change: "modifică",
    note: (d, w) =>
      w
        ? `Evidența se ține de la ${d}. Documentele anterioare se consideră închise (cu excepția avansurilor/plăților în plus și a neachitatului pe ${w}).`
        : `Evidența se ține de la ${d}. Documentele anterioare se consideră închise.`,
    dialogTitle: "Data începutului evidenței",
    dialogHint:
      "Soldul se calculează doar din documentele de la această dată; plățile de la ea — întotdeauna. Soldul de intrare — tot istoricul minus anularea: facturile neachitate mai vechi decât perioada de transfer se consideră achitate în numerar și se anulează (cu excepția celor achitate ulterior printr-o legătură confirmată). Avansurile și plățile în plus se transferă integral, la fel și neachitatul din perioada de transfer. Documentele anterioare stau în arhivă. Soldul introdus manual la această dată sau mai târziu îl înlocuiește pe cel automat.",
    startDate: "Evidența de la",
    carryMonths: "Transfer, luni",
    carryHint: (w) => (w ? `Transfer: documentele pe ${w}.` : "Fără transfer: sold de intrare 0, în afară de cel introdus manual."),
    save: "Salvează",
    cancel: "Anulează",
    saved: "Data începutului evidenței a fost salvată",
    error: "Nu s-a putut salva data începutului evidenței.",
    invalid: "Indicați data și numărul de luni de la 0 la 24.",
    openingAuto: ({ amount, advance, window, unpaid, writtenOff }) =>
      `Sold de intrare ${amount}: avans/plată în plus din anii trecuți ${advance} + neachitat${window ? ` pe ${window}` : ""} ${unpaid}; facturi vechi neachitate anulate ${writtenOff}`,
    openingLinked: (a, d) => `; facturi vechi achitate după ${d}: ${a}`,
    openingManual: (a, d) => `Sold de intrare ${a} la ${d} (manual)`,
    openingLine: (d) => `Sold de intrare la ${d}`,
    archiveTitle: (d, n) => `Arhivă până la ${d} · ${countRo(n, "document", "documente")}`,
    archiveHint: "Vizibil, dar nu intră în sold — doar prin soldul de intrare.",
    carried: "transfer",
    carriedHint: "Document din perioada de transfer: neachitatul se transferă, nu se anulează.",
    manualIgnored: (asOf, d) =>
      `Soldul inițial la ${asOf} e anterior începutului evidenței (${d}) — nu se ia în calcul. Puneți data ${d} sau mai târziu.`,
  },
  title: "Decontări",
  hint: "Soldul pe fiecare IDNO pe ambele părți: facturile noastre și plățile clienților, facturile furnizorilor și plățile noastre. Plus — ni se datorează, minus — datorăm noi.",
  search: "Denumire sau IDNO",
  sumTheyOwe: "Ni se datorează",
  sumWeOwe: "Datorăm",
  sumWeOverpaid: "Am plătit în plus (furnizori)",
  sumTheyOverpaid: "Datorăm clienților",
  sumCheck: "De verificat",
  sumUnclassified: "Neclasificat",
  filters: {
    all: "Toți",
    they_owe: "Ni se datorează",
    we_owe: "Datorăm",
    we_overpaid: "Am plătit în plus",
    they_overpaid: "Ne-au plătit în plus",
    check: "Cu semnale",
    unclassified: "Neclasificat",
    service: "De serviciu",
  },
  colParty: "Contragent",
  colSalesInvoiced: "Am facturat",
  colReceived: "Ne-au plătit",
  colPurchasesInvoiced: "Ne-au facturat",
  colPaid: "Am plătit",
  colBalance: "Sold",
  colState: "Stare",
  colCategory: "Categorie",
  states: {
    they_owe: "Clientul datorează",
    we_owe: "Datorăm",
    we_overpaid: "Am plătit în plus",
    they_overpaid: "Clientul a plătit în plus",
    settled: "Închis",
    unclassified: "Neclasificat",
    service: "De serviciu",
  },
  categories: {
    supplier: "Furnizor",
    customer: "Client",
    tax: "Impozite",
    own: "Conturi proprii",
    bank: "Bancă",
    staff: "Angajat / director",
    courier: "Curier",
    no_efactura: "Fără e-Factura",
    other: "Altele",
  },
  categoryHints: {
    no_efactura: "Fără e-Factura (chirie, acte, facturi pe hârtie): plătim fără facturi electronice — datoria nu se calculează.",
    courier: "Curier (EVS): datoria — facturile lui pentru livrare minus plățile noastre. Rambursurile de la el sunt banii cumpărătorilor și nu influențează datoria.",
  },
  noCategory: "Neclasificat",
  autoCategory: (name) => `Auto: ${name}`,
  categorySource: {
    manual: "manual",
    default: "implicit",
    auto: "după facturi",
    operational: "din «Nu sunt clienți»",
  },
  empty: "Niciun contragent pentru acest filtru.",
  loadError: "Nu s-au putut încărca decontările.",
  saveError: "Nu s-a putut salva categoria.",
  showMore: (n) => `Arată încă ${n}`,
  rowsCount: (n) => countRo(n, "contragent", "contragenți"),
  purchasesWithoutTotals: (n) =>
    `${countRo(n, "factură", "facturi")} de la furnizori încă fără sume (importul istoricului nu e gata) — soldul achizițiilor poate fi incomplet.`,
  ledgerTitle: "Documente și plăți",
  ledgerEmpty: "Nicio mișcare.",
  ledgerKinds: {
    opening_balance: "Sold de intrare",
    sale_invoice: "Factura noastră",
    payment_in: "Plată primită",
    receipt: "Bon fiscal (B/f)",
    historical_invoice: "Factură pe hârtie",
    refund: "Restituire client",
    purchase_invoice: "Factura furnizorului",
    payment_out: "Plata noastră",
    card_payment_out: "Plată cu cardul",
    receipt_out: "Achitat pe loc",
    cash_out: "Achitat în numerar",
    write_off: "Anulare sold",
    cash_pko: "Plată numerar (PKO)",
  },
  stornoKind: "Stornare / corectare",
  colDate: "Data",
  colDocument: "Document",
  colAmount: "Suma",
  colRunning: "Sold",
  payerVia: "plătitor",
  flagText: (f, money, date) => {
    if (f.kind === "duplicate_sale") {
      return `Două facturi de ${money(f.amount)} (${f.documents.join(", ")}; ${f.dates.map(date).join(" și ")}), dar o singură plată de această sumă — posibil dublură.`;
    }
    if (f.kind === "payment_without_invoice") {
      return `Plată fără factura noastră în apropiere (±60 de zile): ${money(f.amount)}, ${f.dates.map(date).join(", ")}.`;
    }
    if (f.kind === "supplier_overpaid") {
      return `Furnizorului i s-a plătit cu ${money(f.amount)} mai mult decât a facturat.`;
    }
    return `Aceeași sumă ${money(f.amount)} a fost plătită de două ori (${f.dates.map(date).join(" și ")}), dar factura e una singură.`;
  },
  checkPill: "De verificat",
  age: {
    col: "Zile datorie",
    colHint: "De câte zile nu e achitată cea mai veche factură (plățile închid facturile în ordine, de la cele vechi)",
    daysShort: (n) => `${n} zile`,
    since: (date) => `din ${date}`,
    openInvoices: (n) => `deschise: ${countRo(n, "factură", "facturi")}`,
    stripTitle: "Vechimea datoriei",
    buckets: { "0_30": "0–30 zile", "31_60": "31–60 zile", "61_90": "61–90 zile", "91_180": "91–180 zile", "180_plus": "180+ zile" },
    chips: { all: "Toate", gt30: "> 30 zile", gt60: "> 60 zile", gt180: "> 180 zile" },
    undated: (n) => `fără dată: ${n}`,
    badgeDuplicate: "posibil dublură",
    badgeDuplicateHint: "Două facturi egale și o singură plată: suma datoriei poate fi supraevaluată",
    badgeMutual: "compensare",
    badgeMutualHint: "Este și client, și furnizor: soldul se calculează după compensarea facturilor reciproce",
  },
  paidByCard: (m) => `inclusiv cu cardul ${m}`,
  paidByReceipt: (m) => `inclusiv pe loc (B/f) ${m}`,
  paidByCash: (m) => `inclusiv în numerar ${m}`,
  cashOutText: (source, note) =>
    [`în numerar (${source === "till" ? "din casă" : source === "owner" ? "personal proprietarul" : source === "staff" ? "banii angajatului" : "sursă necunoscută"})`, typeof note === "string" ? note.trim() : null]
      .filter(Boolean)
      .join(" · "),
  receiptOutText: (ref, method) =>
    `achitat pe loc: ${ref?.trim() || "B/f"}${method === "card" ? " (card)" : method === "cash" ? " (numerar)" : ""}`,
  cardSourceShort: { alias: "manual", name: "după denumire", amount: "după sumă" },
  card: {
    title: "Plăți cu cardul",
    hint: "Banca înregistrează cumpărăturile cu cardul corporativ ca plată către MAIB. Cele legate de un furnizor contează ca plata noastră către el; restul rămân operațiuni bancare.",
    attributed: "Legate de furnizori",
    unattributed: "Nelegate",
    ignored: "Nu e furnizor",
    byAmount: (n) => `dintre ele ${countRo(n, "cumpărătură", "cumpărături")} — după coincidența sumei cu factura`,
    countSum: (n, m) => `${n} buc. · ${m}`,
    colMerchant: "Comerciant (din bancă)",
    colCount: "Cumpărături",
    colSum: "Suma",
    colLast: "Ultima",
    colSupplier: "Furnizor",
    sources: {
      alias: "manual",
      ignored: "nu e furnizor",
      name: "după denumire",
      amount: "după sumă",
      mixed: "parțial după sumă",
    },
    partly: (a, t) => `legate ${a} din ${t}`,
    pick: "Alege furnizorul",
    change: "Modifică",
    notSupplier: "Nu e furnizor",
    reset: "Resetează (auto)",
    resetDone: "automat",
    undo: "Anulează",
    search: "Denumirea sau IDNO furnizorului",
    noMatches: "Nu s-a găsit nimic.",
    bindIdno: (idno) => `Leagă de IDNO ${idno}`,
    cancel: "Renunță",
    allDone: "Toate cumpărăturile cu cardul sunt repartizate.",
    showAttributed: (n) => `Arată cele legate și «nu e furnizor» (${n})`,
    hideAttributed: "Ascunde cele legate",
    saveError: "Nu s-a putut salva legătura.",
  },
  cardPage: {
    back: "Toți contragenții",
    open: "Deschide fișa",
    notFound: "Pentru acest IDNO nu există nici documente, nici plăți.",
    balanceText: (n, money) =>
      n > 0 ? `Ni se datorează ${money(n)}` : n < 0 ? `Datorăm ${money(-n)}` : "Decontări închise",
    balanceToday: "Soldul la zi",
    serviceNoDebt: "Datoria nu se calculează",
    serviceMoved: (paid, received) => [paid && `Am plătit ${paid}`, received && `Am primit ${received}`].filter(Boolean).join(" · ") || "Fără mișcări",
    totSalesInvoiced: "Facturat de noi",
    totReceived: "Primit de la ei",
    totPurchasesInvoiced: "Facturat de ei",
    totPaid: "Plătit de noi",
    totalsHint: "Sume pentru perioada aleasă, fără soldul inițial.",
    presets: { all: "Toată perioada", this_year: "Anul curent", last_year: "Anul trecut", custom: "Perioadă" },
    from: "De la",
    to: "Până la",
    colDebit: "Debit",
    colCredit: "Credit",
    debitHint: "mărește datoria lor față de noi",
    creditHint: "micșorează datoria lor față de noi",
    colKind: "Tip",
    colDescription: "Descriere",
    openingRow: "Sold la începutul perioadei",
    closingRow: "Sold la sfârșitul perioadei",
    turnoverRow: "Rulaj pe perioadă",
    noMovements: "Nicio mișcare în această perioadă.",
    ob: {
      title: "Sold de intrare manual (de la contabil)",
      hint: "Soldul de la contabil la data începutului evidenței (sau mai târziu). Înlocuiește soldul de intrare automat; documentele anterioare acestei date trec în arhivă. O dată anterioară începutului evidenței nu se ia în calcul.",
      none: "Nestabilit",
      add: "Stabilește",
      edit: "Modifică",
      date: "La data",
      amount: "Suma, MDL",
      side: "Cine datorează",
      theyOwe: "Ni se datorează",
      weOwe: "Datorăm",
      note: "Comentariu",
      save: "Salvează",
      remove: "Șterge",
      removeConfirm: "Ștergeți soldul inițial?",
      cancel: "Renunță",
      saved: "Soldul inițial a fost salvat",
      removed: "Soldul inițial a fost șters",
      error: "Nu s-a putut salva soldul inițial.",
      invalid: "Indicați data și o sumă mai mare de zero.",
      afterFirstDoc: (date) =>
        `Primul document — ${date}. De obicei soldul se stabilește la o dată anterioară, altfel documentele timpurii vor fi numărate de două ori.`,
      asOf: (date) => `la ${date}`,
    },
    act: {
      download: "Descarcă actul",
      lang: "Limba actului",
      error: "Nu s-a putut genera actul de verificare.",
    },
  },
};

const EN: SettlementLabels = {
  cutover: {
    since: (d) => `Accounting from ${d}`,
    change: "change",
    note: (d, w) =>
      w
        ? `Settlements are kept from ${d}. Earlier documents count as closed (except advances/overpayments and what is unpaid for ${w}).`
        : `Settlements are kept from ${d}. Earlier documents count as closed.`,
    dialogTitle: "Accounting start date",
    dialogHint:
      "Balances count only documents from this date; payments from it always count. The opening balance is the whole history minus a write-off: unpaid invoices older than the carry-over period are presumed paid in cash and written off (unless paid later through a confirmed link). Advances and overpayments carry over in full, as do unpaid carry-over invoices. Earlier documents are archived. A balance set by hand on this date or later replaces the automatic one.",
    startDate: "Accounting from",
    carryMonths: "Carry-over, months",
    carryHint: (w) => (w ? `Carry-over: documents for ${w}.` : "No carry-over: opening balance 0 unless set by hand."),
    save: "Save",
    cancel: "Cancel",
    saved: "Accounting start date saved",
    error: "Could not save the accounting start date.",
    invalid: "Enter a date and 0 to 24 months.",
    openingAuto: ({ amount, advance, window, unpaid, writtenOff }) =>
      `Opening balance ${amount}: past years' advance/overpayment ${advance} + unpaid${window ? ` for ${window}` : ""} ${unpaid}; old unpaid written off ${writtenOff}`,
    openingLinked: (a, d) => `; old invoices paid after ${d}: ${a}`,
    openingManual: (a, d) => `Opening balance ${a} on ${d} (set by hand)`,
    openingLine: (d) => `Opening balance on ${d}`,
    archiveTitle: (d, n) => `Archive before ${d} · ${countEn(n, "document", "documents")}`,
    archiveHint: "Visible, not counted in the balance — only through the opening balance.",
    carried: "carry-over",
    carriedHint: "Document from the carry-over period: its unpaid rest carries over, not written off.",
    manualIgnored: (asOf, d) => `The opening balance as of ${asOf} is before the accounting start (${d}) — ignored. Use ${d} or later.`,
  },
  title: "Settlements",
  hint: "Balance per fiscal code on both sides: our invoices and client payments, supplier invoices and our payments. Plus — they owe us, minus — we owe them.",
  search: "Name or IDNO",
  sumTheyOwe: "Owed to us",
  sumWeOwe: "We owe",
  sumWeOverpaid: "We overpaid (suppliers)",
  sumTheyOverpaid: "We owe clients",
  sumCheck: "To check",
  sumUnclassified: "Unclassified",
  filters: {
    all: "All",
    they_owe: "Owed to us",
    we_owe: "We owe",
    we_overpaid: "We overpaid",
    they_overpaid: "Overpaid to us",
    check: "With signals",
    unclassified: "Unclassified",
    service: "Service",
  },
  colParty: "Counterparty",
  colSalesInvoiced: "We invoiced",
  colReceived: "They paid",
  colPurchasesInvoiced: "They invoiced",
  colPaid: "We paid",
  colBalance: "Balance",
  colState: "State",
  colCategory: "Category",
  states: {
    they_owe: "Client owes",
    we_owe: "We owe",
    we_overpaid: "We overpaid",
    they_overpaid: "Client overpaid",
    settled: "Settled",
    unclassified: "Unclassified",
    service: "Service",
  },
  categories: {
    supplier: "Supplier",
    customer: "Client",
    tax: "Taxes",
    own: "Own accounts",
    bank: "Bank",
    staff: "Staff / director",
    courier: "Courier",
    no_efactura: "No e-Factura",
    other: "Other",
  },
  categoryHints: {
    no_efactura: "No e-Factura (rent, acts, paper invoices): we pay without electronic invoices — no debt is computed.",
    courier: "Courier (EVS): the debt is its delivery invoices minus our payments. Cash on delivery it passes on is buyers' money and does not affect the debt.",
  },
  noCategory: "Unclassified",
  autoCategory: (name) => `Auto: ${name}`,
  categorySource: {
    manual: "manual",
    default: "default",
    auto: "from invoices",
    operational: "from «Not clients»",
  },
  empty: "No counterparties for this filter.",
  loadError: "Could not load settlements.",
  saveError: "Could not save the category.",
  showMore: (n) => `Show ${n} more`,
  rowsCount: (n) => countEn(n, "counterparty", "counterparties"),
  purchasesWithoutTotals: (n) =>
    `${countEn(n, "supplier invoice", "supplier invoices")} still without totals (history import not finished) — purchase balances may be incomplete.`,
  ledgerTitle: "Documents and payments",
  ledgerEmpty: "No movements.",
  ledgerKinds: {
    opening_balance: "Opening balance",
    sale_invoice: "Our invoice",
    payment_in: "Payment to us",
    receipt: "Receipt (B/f)",
    historical_invoice: "Paper invoice",
    refund: "Refund to client",
    purchase_invoice: "Supplier invoice",
    payment_out: "Our payment",
    card_payment_out: "Card payment",
    receipt_out: "Paid on the spot",
    cash_out: "Paid in cash",
    write_off: "Balance write-off",
    cash_pko: "Cash payment (PKO)",
  },
  stornoKind: "Reversal / correction",
  colDate: "Date",
  colDocument: "Document",
  colAmount: "Amount",
  colRunning: "Balance",
  payerVia: "payer",
  flagText: (f, money, date) => {
    if (f.kind === "duplicate_sale") {
      return `Two invoices of ${money(f.amount)} (${f.documents.join(", ")}; ${f.dates.map(date).join(" and ")}) but only one payment of that amount — possible duplicate.`;
    }
    if (f.kind === "payment_without_invoice") {
      return `Payment with no invoice nearby (±60 days): ${money(f.amount)}, ${f.dates.map(date).join(", ")}.`;
    }
    if (f.kind === "supplier_overpaid") {
      return `Supplier paid ${money(f.amount)} more than invoiced.`;
    }
    return `Same amount ${money(f.amount)} paid twice (${f.dates.map(date).join(" and ")}) with one invoice.`;
  },
  checkPill: "To check",
  age: {
    col: "Days owed",
    colHint: "Days since the oldest unpaid invoice (payments close invoices oldest first)",
    daysShort: (n) => `${n} d`,
    since: (date) => `since ${date}`,
    openInvoices: (n) => `open: ${countEn(n, "invoice", "invoices")}`,
    stripTitle: "Debt age",
    buckets: { "0_30": "0–30 d", "31_60": "31–60 d", "61_90": "61–90 d", "91_180": "91–180 d", "180_plus": "180+ d" },
    chips: { all: "All", gt30: "> 30 days", gt60: "> 60 days", gt180: "> 180 days" },
    undated: (n) => `undated: ${n}`,
    badgeDuplicate: "possible duplicate",
    badgeDuplicateHint: "Two equal invoices and one payment: the debt may be overstated",
    badgeMutual: "mutual offset",
    badgeMutualHint: "Both a client and a supplier: the balance nets the invoices of both sides",
  },
  paidByCard: (m) => `incl. by card ${m}`,
  paidByReceipt: (m) => `incl. on the spot (B/f) ${m}`,
  paidByCash: (m) => `incl. in cash ${m}`,
  cashOutText: (source, note) =>
    [`in cash (${source === "till" ? "from the till" : source === "owner" ? "owner personally" : source === "staff" ? "employee's own money" : "source unknown"})`, typeof note === "string" ? note.trim() : null]
      .filter(Boolean)
      .join(" · "),
  receiptOutText: (ref, method) =>
    `paid on the spot: ${ref?.trim() || "B/f"}${method === "card" ? " (card)" : method === "cash" ? " (cash)" : ""}`,
  cardSourceShort: { alias: "manual", name: "by name", amount: "by amount" },
  card: {
    title: "Card payments",
    hint: "The bank books company-card purchases as a payment to MAIB. Those linked to a supplier count as our payment to them; the rest stay bank operations.",
    attributed: "Linked to suppliers",
    unattributed: "Not linked",
    ignored: "Not a supplier",
    byAmount: (n) => `of them ${countEn(n, "purchase", "purchases")} by amount matching an invoice`,
    countSum: (n, m) => `${n} pcs · ${m}`,
    colMerchant: "Merchant (from bank)",
    colCount: "Purchases",
    colSum: "Amount",
    colLast: "Last",
    colSupplier: "Supplier",
    sources: {
      alias: "manual",
      ignored: "not a supplier",
      name: "by name",
      amount: "by amount",
      mixed: "partly by amount",
    },
    partly: (a, t) => `linked ${a} of ${t}`,
    pick: "Pick supplier",
    change: "Change",
    notSupplier: "Not a supplier",
    reset: "Reset (auto)",
    resetDone: "automatic",
    undo: "Undo",
    search: "Supplier name or IDNO",
    noMatches: "Nothing found.",
    bindIdno: (idno) => `Link to IDNO ${idno}`,
    cancel: "Cancel",
    allDone: "All card purchases are sorted out.",
    showAttributed: (n) => `Show linked and «not a supplier» (${n})`,
    hideAttributed: "Hide linked",
    saveError: "Could not save the link.",
  },
  cardPage: {
    back: "All counterparties",
    open: "Open card",
    notFound: "No documents or payments for this IDNO.",
    balanceText: (n, money) =>
      n > 0 ? `They owe us ${money(n)}` : n < 0 ? `We owe ${money(-n)}` : "Settled",
    balanceToday: "Balance today",
    serviceNoDebt: "No debt is computed",
    serviceMoved: (paid, received) => [paid && `Paid ${paid}`, received && `Received ${received}`].filter(Boolean).join(" · ") || "No movements",
    totSalesInvoiced: "Invoiced by us",
    totReceived: "Received from them",
    totPurchasesInvoiced: "Invoiced by them",
    totPaid: "Paid by us",
    totalsHint: "Totals for the selected period, opening balance excluded.",
    presets: { all: "All time", this_year: "This year", last_year: "Last year", custom: "Period" },
    from: "From",
    to: "To",
    colDebit: "Debit",
    colCredit: "Credit",
    debitHint: "raises their debt to us",
    creditHint: "lowers their debt to us",
    colKind: "Type",
    colDescription: "Description",
    openingRow: "Balance at period start",
    closingRow: "Balance at period end",
    turnoverRow: "Turnover for the period",
    noMovements: "No movements in this period.",
    ob: {
      title: "Opening balance by hand (from the accountant)",
      hint: "The accountant's balance on the accounting start date (or later). Replaces the automatic opening balance; documents before that date go to the archive. A date before the accounting start is ignored.",
      none: "Not set",
      add: "Set",
      edit: "Change",
      date: "As of",
      amount: "Amount, MDL",
      side: "Who owes",
      theyOwe: "They owe us",
      weOwe: "We owe",
      note: "Comment",
      save: "Save",
      remove: "Delete",
      removeConfirm: "Delete the opening balance?",
      cancel: "Cancel",
      saved: "Opening balance saved",
      removed: "Opening balance deleted",
      error: "Could not save the opening balance.",
      invalid: "Enter a date and an amount above zero.",
      afterFirstDoc: (date) =>
        `First document — ${date}. The balance is usually set before it, otherwise early documents count twice.`,
      asOf: (date) => `as of ${date}`,
    },
    act: {
      download: "Download act",
      lang: "Act language",
      error: "Could not build the reconciliation act.",
    },
  },
};

/** Exposed for tests (every leaf filled, RO without Cyrillic). */
export const SETTLEMENT_LABELS: Readonly<Record<Locale, SettlementLabels>> = { ru: RU, ro: RO, en: EN };

export function getSettlementLabels(locale: Locale): SettlementLabels {
  return SETTLEMENT_LABELS[locale] ?? RO;
}

/**
 * Carry-over window as months: «окт–дек 2025», «нояб. 2025 – янв. 2026», null without one.
 * `windowStart` inclusive, `start` exclusive (YYYY-MM-DD).
 */
export function formatCutoverWindow(windowStart: string, start: string, locale: Locale): string | null {
  if (windowStart >= start) return null;
  const tag = locale === "ru" ? "ru-RU" : locale === "en" ? "en-GB" : "ro-RO";
  const last = new Date(new Date(`${start}T12:00:00.000Z`).getTime() - 86_400_000);
  const first = new Date(`${windowStart}T12:00:00.000Z`);
  const month = (d: Date) =>
    new Intl.DateTimeFormat(tag, { month: "short", timeZone: "UTC" }).format(d).replace(/\.$/, "");
  const y1 = first.getUTCFullYear();
  const y2 = last.getUTCFullYear();
  const sameMonth = y1 === y2 && first.getUTCMonth() === last.getUTCMonth();
  if (sameMonth) return `${month(first)} ${y1}`;
  if (y1 === y2) return `${month(first)}–${month(last)} ${y2}`;
  return `${month(first)} ${y1} – ${month(last)} ${y2}`;
}
