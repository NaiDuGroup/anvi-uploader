/**
 * «Бухгалтерия» stage 1 labels: tabs, «Сегодня», the debt book, «Деньги без фактуры».
 * Plain words for the owner (no accounting jargon); ru / ro / en.
 */
import type { Locale } from "@/lib/i18n/types";
import type { CheckType } from "@/lib/settlements/types";
import type { ClientFilter, MoneyDecision, SupplierFilter } from "./debtBook";

const ruPlural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

export interface BookkeepingLabels {
  subtitle: string;
  tabs: { today: string; clients: string; suppliers: string; documents: string; results: string; questions: string };
  sub: {
    clientsDebts: string;
    clientsChecks: string;
    suppliersDebts: string;
    suppliersInvoices: string;
    suppliersReview: string;
    suppliersPayments: string;
    /** Stage 4: maib payment orders created from «К оплате». */
    suppliersOrders: string;
    docsSales: string;
    docsBank: string;
    docsStatements: string;
    docsBalances: string;
    docsJournal: string;
    /** Bookkeeping Telegram bot entries. */
    docsTelegram: string;
  };
  common: {
    all: string;
    loading: string;
    loadError: string;
    retry: string;
    days: (n: number) => string;
    invoices: (n: number) => string;
    companies: (n: number) => string;
    payments: (n: number) => string;
    open: string;
  };
  today: {
    title: string;
    hint: string;
    header: { theyOwe: string; weOweSuppliers: string; money: string };
    queue: {
      title: string;
      hint: string;
      empty: string;
      counts: (suggested: number, unmatched: number) => string;
      /** Payments before «Дата начала учёта», collapsed. */
      oldTitle: (date: string, n: number) => string;
      oldWarning: (date: string) => string;
      oldConfirmTitle: string;
    };
    money: { title: string; hint: string; empty: string };
    overdue: { title: string; hint: (term: number) => string; empty: string; line: (days: number | null) => string };
    checks: {
      title: string;
      hint: string;
      empty: string;
      notBuilt: string;
      /** Why «Проверки» shows more: «Не оплачено поставщику» lives in «Поставщикам к оплате». */
      withoutUnpaid: (n: number, all: number) => string;
    };
    suppliers: { title: string; hint: (term: number) => string; empty: string; line: (days: number | null, invoices: number) => string };
    purchases: {
      title: string;
      hint: string;
      empty: string;
      count: (n: number) => string;
      /** «N фактур у M поставщиков · без правила: K». */
      bySuppliers: (invoices: number, suppliers: number, withoutRule: number) => string;
    };
    /** «Оплаты поставщикам на подтверждение». */
    supplierPayments: { title: string; hint: string; empty: string };
    questions: { title: string; hint: string; empty: string; counts: (open: number, answered: number) => string };
    seeAll: string;
  };
  book: {
    clientsTitle: string;
    suppliersTitle: string;
    clientTiles: { oweUs: string; overdue: (term: number) => string; weOwe: string };
    supplierTiles: { weOwe: string; overpaid: string; toPayLink: string };
    clientFilters: Record<ClientFilter, string>;
    supplierFilters: Record<SupplierFilter, string>;
    search: string;
    sortTitle: string;
    sortAmount: string;
    sortAge: string;
    colCompany: string;
    colBalance: string;
    colOverdue: string;
    colAge: string;
    colLastPayment: string;
    colInvoices: string;
    empty: string;
    oweUs: (amount: string) => string;
    weOweThem: (amount: string) => string;
    settled: string;
    overdueOf: (amount: string) => string;
    ageDays: (n: number) => string;
    lastPayment: (date: string) => string;
    noPayments: string;
    showMore: (n: number) => string;
    rowsCount: (n: number) => string;
    termNote: (term: number) => string;
    supplierNote: string;
    settlePos: string;
    balancesLink: string;
  };
  money: {
    title: string;
    hint: string;
    empty: string;
    colPayer: string;
    colDate: string;
    colAmount: string;
    colPurpose: string;
    withoutInvoice: (amount: string) => string;
    link: string;
    linkHint: string;
    decisions: Record<MoneyDecision, string>;
    decisionHints: Record<MoneyDecision, string>;
    decidedTitle: (n: number) => string;
    decidedBy: (who: string | null, date: string) => string;
    undo: string;
    saved: string;
    error: string;
    confirmTitle: Record<MoneyDecision, string>;
    confirmText: (payer: string, amount: string) => string;
    cancel: string;
  };
  card: { remind: string; backClients: string; backSuppliers: string; actTitle: string };
  term: { label: string; hint: string; inline: (n: number) => string };
  checkTypes: Record<CheckType, string>;
  /** «Нам должны» split: current period first, prior years and unsigned invoices apart. */
  debtSplit: {
    /** «с 1 января 2026» (the start day, YYYY-MM-DD). */
    since: (day: string) => string;
    prior: (amount: string) => string;
    unsigned: (amount: string) => string;
    /** Part of the unsigned that looks like duplicates. */
    duplicates: (amount: string) => string;
    unsignedChip: string;
    duplicateChip: string;
    priorChip: string;
    /** Hint under the split (what the parts mean). */
    hint: string;
    /** Tile «Нам должны»: all firms owing (the chip count) when it differs from the current-period count. */
    allFirms: (companies: string) => string;
    /** «из них …» line under one big «Нам должны» (Итоги, Сальдо): the same split as on «Сегодня». */
    ofLead: string;
    /** Name of the current part when no start day is set. */
    currentNoStart: string;
    currentPart: (since: string, amount: string) => string;
    priorPart: (amount: string) => string;
    unsignedPart: (amount: string) => string;
  };
}

const MONTHS_RU = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS_RO = ["ianuarie", "februarie", "martie", "aprilie", "mai", "iunie", "iulie", "august", "septembrie", "octombrie", "noiembrie", "decembrie"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `2026-01-01` → `1 января 2026` (by the month names given); other input as is. */
function longDay(day: string, months: readonly string[]): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!m) return day;
  return `${Number(m[3])} ${months[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

const CHECKS_RU: Record<CheckType, string> = {
  duplicate_sale: "Похоже на двойную фактуру",
  payment_without_invoice: "Оплата без фактуры",
  supplier_overpaid: "Заплатили вперёд поставщику",
  duplicate_payment: "Похоже на двойную оплату",
  supplier_unpaid: "Не оплачено поставщику",
  payment_unmatched: "Оплата поставщику без фактуры",
  card_unattributed: "Покупки картой без поставщика",
  low_confidence_sales: "Сомнительные привязки оплат",
  vat_anomaly: "Странный НДС в фактуре",
  receipt_and_bank: "Оплачено и чеком, и банком",
  over_allocated: "Привязано больше суммы фактуры",
  stale_link: "Привязка устарела",
  receipt_early: "Чек раньше фактуры",
  receipt_shared: "Один чек на две фактуры",
  paper_like_efactura: "Бумажная накладная похожа на e-Factura",
};

const CHECKS_RO: Record<CheckType, string> = {
  duplicate_sale: "Pare o factură dublă",
  payment_without_invoice: "Plată fără factură",
  supplier_overpaid: "Plătit în avans furnizorului",
  duplicate_payment: "Pare o plată dublă",
  supplier_unpaid: "Neachitat furnizorului",
  payment_unmatched: "Plată către furnizor fără factură",
  card_unattributed: "Cumpărături cu cardul fără furnizor",
  low_confidence_sales: "Legături de plăți îndoielnice",
  vat_anomaly: "TVA ciudat în factură",
  receipt_and_bank: "Plătit și cu bon, și prin bancă",
  over_allocated: "Legat peste suma facturii",
  stale_link: "Legătură învechită",
  receipt_early: "Bon fiscal înaintea facturii",
  receipt_shared: "Un bon pe două facturi",
  paper_like_efactura: "Factura pe hârtie seamănă cu o e-Factura",
};

const CHECKS_EN: Record<CheckType, string> = {
  duplicate_sale: "Looks like a double invoice",
  payment_without_invoice: "Payment without an invoice",
  supplier_overpaid: "Paid a supplier ahead",
  duplicate_payment: "Looks like a double payment",
  supplier_unpaid: "Supplier not paid",
  payment_unmatched: "Supplier payment without an invoice",
  card_unattributed: "Card purchases without a supplier",
  low_confidence_sales: "Doubtful payment links",
  vat_anomaly: "Odd VAT on an invoice",
  receipt_and_bank: "Paid by receipt and by bank",
  over_allocated: "Linked above the invoice total",
  stale_link: "Outdated link",
  receipt_early: "Receipt before the invoice",
  receipt_shared: "One receipt on two invoices",
  paper_like_efactura: "Paper invoice looks like an e-Factura",
};

const RU: BookkeepingLabels = {
  subtitle: "Кто кому должен, что сделать сегодня, документы для бухгалтера",
  tabs: { today: "Сегодня", clients: "Клиенты", suppliers: "Поставщики", documents: "Документы", results: "Итоги", questions: "Вопросы бухгалтеру" },
  sub: {
    clientsDebts: "Долги клиентов",
    clientsChecks: "Проверить ошибки",
    suppliersDebts: "Кому мы должны",
    suppliersInvoices: "Фактуры поставщиков",
    suppliersReview: "Разбор закупок",
    suppliersPayments: "Платежи поставщикам",
    suppliersOrders: "Платёжки",
    docsSales: "Продажи",
    docsBank: "Операции банка",
    docsStatements: "Выписки",
    docsBalances: "Сальдо всех фирм",
    docsJournal: "Журнал действий",
    docsTelegram: "Из Telegram",
  },
  common: {
    all: "Все",
    loading: "Загрузка…",
    loadError: "Не удалось загрузить. Обновите страницу.",
    retry: "Повторить",
    days: (n) => `${n} ${ruPlural(n, "день", "дня", "дней")}`,
    invoices: (n) => `${n} ${ruPlural(n, "фактура", "фактуры", "фактур")}`,
    companies: (n) => `${n} ${ruPlural(n, "фирма", "фирмы", "фирм")}`,
    payments: (n) => `${n} ${ruPlural(n, "платёж", "платежа", "платежей")}`,
    open: "Открыть",
  },
  today: {
    title: "Сегодня",
    hint: "Что ждёт вас сегодня. Всё посчитано по фактурам e-Factura и выписке банка.",
    header: { theyOwe: "Нам должны", weOweSuppliers: "Мы должны поставщикам", money: "Деньги без фактуры" },
    queue: {
      title: "Платежи на подтверждение",
      hint: "Деньги пришли на счёт — подтвердите, за какую фактуру.",
      empty: "Нет платежей на подтверждение",
      counts: (s, u) => `С подсказкой: ${s} · без подсказки: ${u}`,
      oldConfirmTitle: "Привязать старый платёж?",
      oldTitle: (d, n) => `Старые, до ${d} (${n})`,
      oldWarning: (d) => `Платежи до начала учёта. Привязка к фактуре изменит входящее сальдо на ${d} и текущие долги — подтверждайте, только если уверены.`,
    },
    money: {
      title: "Деньги без фактуры",
      hint: "Платежи, за которые у клиента нет нашей фактуры (аванс или переплата). Решите: привязать, ждать фактуру или вернуть.",
      empty: "Нет денег без фактуры",
    },
    overdue: {
      title: "Просроченные долги",
      hint: (t) => `Клиенты, которые не заплатили дольше ${t} ${ruPlural(t, "дня", "дней", "дней")}.`,
      empty: "Просроченных долгов нет",
      line: (d) => (d === null ? "" : `долг ${d} ${ruPlural(d, "день", "дня", "дней")}`),
    },
    checks: {
      title: "Проверить ошибки",
      hint: "Программа заметила странное: двойные фактуры, лишние оплаты и т. п.",
      empty: "Ошибок не найдено",
      notBuilt: "Проверки сейчас не посчитались — откройте список позже.",
      withoutUnpaid: (n, all) =>
          `Без ${n} «Не оплачено поставщику» — они в блоке «Поставщикам к оплате». На странице «Проверки» всего ${all}.`,
    },
    suppliers: {
      title: "Поставщикам к оплате",
      hint: (t) => `Фактуры поставщиков, не оплаченные дольше срока (${t} ${ruPlural(t, "день", "дня", "дней")}).`,
      empty: "Нет старых неоплаченных фактур поставщиков",
      line: (d, n) => [d === null ? "" : `${d} ${ruPlural(d, "день", "дня", "дней")}`, `${n} ${ruPlural(n, "фактура", "фактуры", "фактур")}`].filter(Boolean).join(" · "),
    },
    purchases: {
      title: "Закупки к разбору",
      hint: "Фактуры поставщиков, где товар ещё не разнесён по складу.",
      empty: "Все закупки разобраны",
      count: (n) => `${n} ${ruPlural(n, "фактура ждёт", "фактуры ждут", "фактур ждут")} разбора`,
      bySuppliers: (i, s, k) =>
        `${i} ${ruPlural(i, "фактура", "фактуры", "фактур")} у ${s} ${ruPlural(s, "поставщика", "поставщиков", "поставщиков")} · без правила: ${k}`,
    },
    supplierPayments: {
      title: "Оплаты поставщикам на подтверждение",
      hint: "Программа нашла, какую фактуру закрывает наш платёж. Подтвердите или отклоните.",
      empty: "Нет оплат поставщикам на подтверждение",
    },
    questions: {
      title: "Вопросы бухгалтеру",
      hint: "Открытые вопросы и ответы бухгалтера.",
      empty: "Открытых вопросов нет",
      counts: (o, a) => `Ждут ответа: ${o} · есть ответ: ${a}`,
    },
    seeAll: "Все",
  },
  book: {
    clientsTitle: "Долги клиентов",
    suppliersTitle: "Кому мы должны",
    clientTiles: { oweUs: "Нам должны", overdue: (t) => `Просрочено (больше ${t} дн.)`, weOwe: "Мы должны клиентам" },
    supplierTiles: { weOwe: "Мы должны поставщикам", overpaid: "Заплатили вперёд", toPayLink: "Старые неоплаченные — на «Сегодня»" },
    clientFilters: { owe_us: "Нам должны", overdue: "Просрочено", remind: "Не напоминали", we_owe: "Мы должны", all: "Все" },
    supplierFilters: { we_owe: "Мы должны", overpaid: "Заплатили вперёд", all: "Все" },
    search: "Название или IDNO",
    sortTitle: "Сортировка",
    sortAmount: "По сумме",
    sortAge: "По сроку",
    colCompany: "Фирма",
    colBalance: "Сальдо",
    colOverdue: "Просрочено",
    colAge: "Самая старая фактура",
    colLastPayment: "Последняя оплата",
    colInvoices: "Фактур",
    empty: "Никого не найдено.",
    oweUs: (a) => `должны нам ${a}`,
    weOweThem: (a) => `мы должны ${a}`,
    settled: "в расчёте",
    overdueOf: (a) => `просрочено ${a}`,
    ageDays: (n) => `${n} ${ruPlural(n, "день", "дня", "дней")}`,
    lastPayment: (d) => `оплата ${d}`,
    noPayments: "оплат не было",
    showMore: (n) => `Показать ещё ${n}`,
    rowsCount: (n) => `${n} ${ruPlural(n, "фирма", "фирмы", "фирм")}`,
    termNote: (t) => `Просрочено = фактура не оплачена дольше ${t} ${ruPlural(t, "дня", "дней", "дней")}. Сальдо = наши фактуры − их оплаты (с даты начала учёта).`,
    supplierNote: "Мы должны = их фактуры − наши оплаты (банк, карта, чек, наличные), с даты начала учёта.",
    settlePos: "Оплачено на кассе",
    balancesLink: "Все фирмы с категориями — «Документы → Сальдо всех фирм»",
  },
  money: {
    title: "Деньги без фактуры",
    hint: "Платежи, за которые у клиента нет нашей фактуры (аванс или переплата).",
    empty: "Нет денег без фактуры.",
    colPayer: "Кто заплатил",
    colDate: "Дата",
    colAmount: "Сумма",
    colPurpose: "Назначение",
    withoutInvoice: (a) => `без фактуры ${a}`,
    link: "Привязать к фактуре",
    linkHint: "Открыть платежи этого клиента в очереди",
    decisions: { advance: "Аванс — фактура будет", refund: "Вернуть деньги" },
    decisionHints: {
      advance: "Фактуру выставим позже — убрать с «Сегодня»",
      refund: "Деньги надо вернуть клиенту — убрать с «Сегодня» и записать в журнал",
    },
    decidedTitle: (n) => `Уже решено: ${n}`,
    decidedBy: (who, d) => `${who ?? "—"}, ${d}`,
    undo: "Вернуть на «Сегодня»",
    saved: "Сохранено",
    error: "Не удалось сохранить",
    confirmTitle: { advance: "Аванс — фактура будет?", refund: "Вернуть деньги?" },
    confirmText: (p, a) => `${p}: ${a}. Платёж уйдёт с «Сегодня», запись появится в «Журнале действий». Это можно отменить.`,
    cancel: "Отмена",
  },
  card: {
    remind: "Напомнить",
    backClients: "Клиенты",
    backSuppliers: "Поставщики",
    actTitle: "Акт сверки",
  },
  term: {
    label: "Срок оплаты, дней",
    hint: "После этого срока неоплаченная фактура считается просроченной.",
    inline: (n) => `срок оплаты ${n} ${ruPlural(n, "день", "дня", "дней")}`,
  },
  checkTypes: CHECKS_RU,
  debtSplit: {
    since: (d) => `с ${longDay(d, MONTHS_RU)}`,
    prior: (a) => `+ прошлые годы: ${a}`,
    unsigned: (a) => `+ не подписаны клиентом: ${a}`,
    duplicates: (a) => `из них похоже на дубли: ${a}`,
    unsignedChip: "не подписана клиентом",
    duplicateChip: "похоже на дубль — аннулировать в e-Factura",
    priorChip: "прошлые годы",
    hint: "Главная цифра — долг по фактурам с даты начала учёта, подписанным клиентом. Прошлые годы и неподписанные фактуры показаны отдельно и в просрочку не входят.",
    allFirms: (c) => `всего ${c} — вместе с прошлыми годами и неподписанными`,
    ofLead: "из них",
    currentNoStart: "текущий долг",
    currentPart: (since, a) => `${since}: ${a}`,
    priorPart: (a) => `прошлые годы: ${a}`,
    unsignedPart: (a) => `не подписаны клиентом: ${a}`,
  },
};

const RO: BookkeepingLabels = {
  subtitle: "Cine cui datorează, ce e de făcut azi, documente pentru contabil",
  tabs: { today: "Azi", clients: "Clienți", suppliers: "Furnizori", documents: "Documente", results: "Rezultate", questions: "Întrebări contabilului" },
  sub: {
    clientsDebts: "Datoriile clienților",
    clientsChecks: "De verificat",
    suppliersDebts: "Cui datorăm",
    suppliersInvoices: "Facturi furnizori",
    suppliersReview: "Analiza achizițiilor",
    suppliersPayments: "Plăți către furnizori",
    suppliersOrders: "Ordine de plată",
    docsSales: "Vânzări",
    docsBank: "Operațiuni bancare",
    docsStatements: "Extrase",
    docsBalances: "Soldul tuturor firmelor",
    docsJournal: "Jurnal de acțiuni",
    docsTelegram: "Din Telegram",
  },
  common: {
    all: "Toate",
    loading: "Se încarcă…",
    loadError: "Nu s-a putut încărca. Reîncărcați pagina.",
    retry: "Reîncearcă",
    days: (n) => `${n} ${n === 1 ? "zi" : "zile"}`,
    invoices: (n) => `${n} ${n === 1 ? "factură" : "facturi"}`,
    companies: (n) => `${n} ${n === 1 ? "firmă" : "firme"}`,
    payments: (n) => `${n} ${n === 1 ? "plată" : "plăți"}`,
    open: "Deschide",
  },
  today: {
    title: "Azi",
    hint: "Ce vă așteaptă azi. Totul e calculat din e-Factura și extrasul bancar.",
    header: { theyOwe: "Ni se datorează", weOweSuppliers: "Datorăm furnizorilor", money: "Bani fără factură" },
    queue: {
      title: "Plăți de confirmat",
      hint: "Au venit bani în cont — confirmați pentru ce factură.",
      empty: "Nu sunt plăți de confirmat",
      counts: (s, u) => `Cu sugestie: ${s} · fără sugestie: ${u}`,
      oldConfirmTitle: "Legați plata veche?",
      oldTitle: (d, n) => `Vechi, până la ${d} (${n})`,
      oldWarning: (d) => `Plăți dinaintea începutului evidenței. Legarea de o factură va schimba soldul inițial la ${d} și datoriile curente — confirmați doar dacă sunteți siguri.`,
    },
    money: {
      title: "Bani fără factură",
      hint: "Plăți pentru care clientul nu are factura noastră (avans sau plată în plus). Decideți: legați, așteptați factura sau returnați.",
      empty: "Nu sunt bani fără factură",
    },
    overdue: {
      title: "Datorii restante",
      hint: (t) => `Clienți care nu au plătit mai mult de ${t} zile.`,
      empty: "Nu sunt datorii restante",
      line: (d) => (d === null ? "" : `datorie de ${d} zile`),
    },
    checks: {
      title: "De verificat",
      hint: "Programul a observat ceva ciudat: facturi duble, plăți în plus etc.",
      empty: "Nu s-au găsit erori",
      notBuilt: "Verificările nu s-au calculat acum — deschideți lista mai târziu.",
      withoutUnpaid: (n, all) =>
          `Fără ${n} «Neachitat furnizorului» — sunt în blocul «De plătit furnizorilor». Pe pagina «Verificări» în total ${all}.`,
    },
    suppliers: {
      title: "De plătit furnizorilor",
      hint: (t) => `Facturi de la furnizori neachitate peste termen (${t} zile).`,
      empty: "Nu sunt facturi vechi neachitate",
      line: (d, n) => [d === null ? "" : `${d} zile`, `${n} ${n === 1 ? "factură" : "facturi"}`].filter(Boolean).join(" · "),
    },
    purchases: {
      title: "Achiziții de analizat",
      hint: "Facturi de la furnizori cu marfa încă nerepartizată pe stoc.",
      empty: "Toate achizițiile sunt analizate",
      count: (n) => `${n} ${n === 1 ? "factură așteaptă" : "facturi așteaptă"}`,
      bySuppliers: (i, s, k) => `${i} ${i === 1 ? "factură" : "facturi"} de la ${s} ${s === 1 ? "furnizor" : "furnizori"} · fără regulă: ${k}`,
    },
    supplierPayments: {
      title: "Plăți către furnizori de confirmat",
      hint: "Programul a găsit ce factură închide plata noastră. Confirmați sau respingeți.",
      empty: "Nu sunt plăți către furnizori de confirmat",
    },
    questions: {
      title: "Întrebări contabilului",
      hint: "Întrebări deschise și răspunsurile contabilului.",
      empty: "Nu sunt întrebări deschise",
      counts: (o, a) => `Așteaptă răspuns: ${o} · cu răspuns: ${a}`,
    },
    seeAll: "Toate",
  },
  book: {
    clientsTitle: "Datoriile clienților",
    suppliersTitle: "Cui datorăm",
    clientTiles: { oweUs: "Ni se datorează", overdue: (t) => `Restant (peste ${t} zile)`, weOwe: "Datorăm clienților" },
    supplierTiles: { weOwe: "Datorăm furnizorilor", overpaid: "Plătit în avans", toPayLink: "Cele vechi neachitate — pe «Azi»" },
    clientFilters: { owe_us: "Ne datorează", overdue: "Restant", remind: "Fără memento", we_owe: "Datorăm", all: "Toate" },
    supplierFilters: { we_owe: "Datorăm", overpaid: "Plătit în avans", all: "Toate" },
    search: "Denumire sau IDNO",
    sortTitle: "Sortare",
    sortAmount: "După sumă",
    sortAge: "După termen",
    colCompany: "Firmă",
    colBalance: "Sold",
    colOverdue: "Restant",
    colAge: "Cea mai veche factură",
    colLastPayment: "Ultima plată",
    colInvoices: "Facturi",
    empty: "Nu s-a găsit nimeni.",
    oweUs: (a) => `ne datorează ${a}`,
    weOweThem: (a) => `datorăm ${a}`,
    settled: "achitat",
    overdueOf: (a) => `restant ${a}`,
    ageDays: (n) => `${n} zile`,
    lastPayment: (d) => `plată ${d}`,
    noPayments: "fără plăți",
    showMore: (n) => `Arată încă ${n}`,
    rowsCount: (n) => `${n} ${n === 1 ? "firmă" : "firme"}`,
    termNote: (t) => `Restant = factură neachitată mai mult de ${t} zile. Sold = facturile noastre − plățile lor (de la data începerii evidenței).`,
    supplierNote: "Datorăm = facturile lor − plățile noastre (bancă, card, bon, numerar), de la data începerii evidenței.",
    settlePos: "Achitat la casă",
    balancesLink: "Toate firmele cu categorii — «Documente → Soldul tuturor firmelor»",
  },
  money: {
    title: "Bani fără factură",
    hint: "Plăți pentru care clientul nu are factura noastră (avans sau plată în plus).",
    empty: "Nu sunt bani fără factură.",
    colPayer: "Cine a plătit",
    colDate: "Data",
    colAmount: "Suma",
    colPurpose: "Destinația",
    withoutInvoice: (a) => `fără factură ${a}`,
    link: "Leagă de o factură",
    linkHint: "Deschide plățile acestui client în coadă",
    decisions: { advance: "Avans — factura va fi", refund: "De returnat banii" },
    decisionHints: {
      advance: "Factura o emitem mai târziu — scoate de pe «Azi»",
      refund: "Banii trebuie returnați — scoate de pe «Azi» și notează în jurnal",
    },
    decidedTitle: (n) => `Deja decis: ${n}`,
    decidedBy: (who, d) => `${who ?? "—"}, ${d}`,
    undo: "Înapoi pe «Azi»",
    saved: "Salvat",
    error: "Nu s-a putut salva",
    confirmTitle: { advance: "Avans — factura va fi?", refund: "De returnat banii?" },
    confirmText: (p, a) => `${p}: ${a}. Plata dispare de pe «Azi», apare o înregistrare în «Jurnal de acțiuni». Se poate anula.`,
    cancel: "Anulare",
  },
  card: {
    remind: "Amintește",
    backClients: "Clienți",
    backSuppliers: "Furnizori",
    actTitle: "Act de verificare",
  },
  term: {
    label: "Termen de plată, zile",
    hint: "După acest termen factura neachitată e restantă.",
    inline: (n) => `termen de plată ${n} zile`,
  },
  checkTypes: CHECKS_RO,
  debtSplit: {
    since: (d) => `din ${longDay(d, MONTHS_RO)}`,
    prior: (a) => `+ anii trecuți: ${a}`,
    unsigned: (a) => `+ nesemnate de client: ${a}`,
    duplicates: (a) => `din care par dubluri: ${a}`,
    unsignedChip: "nesemnată de client",
    duplicateChip: "pare dublură — anulați în e-Factura",
    priorChip: "anii trecuți",
    hint: "Cifra principală — datoria pe facturile de la data începerii evidenței, semnate de client. Anii trecuți și facturile nesemnate sunt arătate separat și nu intră în restanțe.",
    allFirms: (c) => `în total ${c} — împreună cu anii trecuți și facturile nesemnate`,
    ofLead: "dintre care",
    currentNoStart: "datoria curentă",
    currentPart: (since, a) => `${since}: ${a}`,
    priorPart: (a) => `anii trecuți: ${a}`,
    unsignedPart: (a) => `nesemnate de client: ${a}`,
  },
};

const EN: BookkeepingLabels = {
  subtitle: "Who owes whom, today's tasks, documents for the accountant",
  tabs: { today: "Today", clients: "Clients", suppliers: "Suppliers", documents: "Documents", results: "Results", questions: "Questions for accountant" },
  sub: {
    clientsDebts: "Client debts",
    clientsChecks: "To check",
    suppliersDebts: "Who we owe",
    suppliersInvoices: "Supplier invoices",
    suppliersReview: "Purchase review",
    suppliersPayments: "Supplier payments",
    suppliersOrders: "Payment orders",
    docsSales: "Sales",
    docsBank: "Bank operations",
    docsStatements: "Statements",
    docsBalances: "All balances",
    docsJournal: "Action log",
    docsTelegram: "From Telegram",
  },
  common: {
    all: "All",
    loading: "Loading…",
    loadError: "Could not load. Refresh the page.",
    retry: "Retry",
    days: (n) => `${n} ${n === 1 ? "day" : "days"}`,
    invoices: (n) => `${n} ${n === 1 ? "invoice" : "invoices"}`,
    companies: (n) => `${n} ${n === 1 ? "company" : "companies"}`,
    payments: (n) => `${n} ${n === 1 ? "payment" : "payments"}`,
    open: "Open",
  },
  today: {
    title: "Today",
    hint: "What needs you today. Everything comes from e-Factura and the bank statement.",
    header: { theyOwe: "Owed to us", weOweSuppliers: "We owe suppliers", money: "Money without an invoice" },
    queue: {
      title: "Payments to confirm",
      hint: "Money arrived — confirm which invoice it pays.",
      empty: "No payments to confirm",
      counts: (s, u) => `With a suggestion: ${s} · without: ${u}`,
      oldConfirmTitle: "Link an old payment?",
      oldTitle: (d, n) => `Old, before ${d} (${n})`,
      oldWarning: (d) => `Payments before the accounting start. Linking one changes the opening balance on ${d} and the current debts — confirm only if sure.`,
    },
    money: {
      title: "Money without an invoice",
      hint: "Payments with no invoice of ours behind them (advance or overpayment). Link it, wait for the invoice or refund.",
      empty: "No money without an invoice",
    },
    overdue: {
      title: "Overdue debts",
      hint: (t) => `Clients who have not paid for more than ${t} days.`,
      empty: "No overdue debts",
      line: (d) => (d === null ? "" : `owed for ${d} days`),
    },
    checks: {
      title: "Errors to check",
      hint: "Odd things found: double invoices, extra payments and so on.",
      empty: "No errors found",
      notBuilt: "Checks could not be computed now — open the list later.",
      withoutUnpaid: (n, all) =>
          `Without ${n} «Supplier unpaid» — they are in «Suppliers to pay». The checks page shows ${all} in total.`,
    },
    suppliers: {
      title: "Suppliers to pay",
      hint: (t) => `Supplier invoices unpaid past the term (${t} days).`,
      empty: "No old unpaid supplier invoices",
      line: (d, n) => [d === null ? "" : `${d} days`, `${n} ${n === 1 ? "invoice" : "invoices"}`].filter(Boolean).join(" · "),
    },
    purchases: {
      title: "Purchases to review",
      hint: "Supplier invoices whose goods are not yet put into stock.",
      empty: "All purchases reviewed",
      count: (n) => `${n} ${n === 1 ? "invoice waits" : "invoices wait"}`,
      bySuppliers: (i, s, k) => `${i} ${i === 1 ? "invoice" : "invoices"} from ${s} ${s === 1 ? "supplier" : "suppliers"} · no rule: ${k}`,
    },
    supplierPayments: {
      title: "Supplier payments to confirm",
      hint: "The program found which invoice our payment closes. Confirm or reject.",
      empty: "No supplier payments to confirm",
    },
    questions: {
      title: "Questions for accountant",
      hint: "Open questions and the accountant's answers.",
      empty: "No open questions",
      counts: (o, a) => `Waiting: ${o} · answered: ${a}`,
    },
    seeAll: "All",
  },
  book: {
    clientsTitle: "Client debts",
    suppliersTitle: "Who we owe",
    clientTiles: { oweUs: "Owed to us", overdue: (t) => `Overdue (over ${t} days)`, weOwe: "We owe clients" },
    supplierTiles: { weOwe: "We owe suppliers", overpaid: "Paid ahead", toPayLink: "Old unpaid ones — on «Today»" },
    clientFilters: { owe_us: "Owe us", overdue: "Overdue", remind: "Not reminded", we_owe: "We owe", all: "All" },
    supplierFilters: { we_owe: "We owe", overpaid: "Paid ahead", all: "All" },
    search: "Name or IDNO",
    sortTitle: "Sort",
    sortAmount: "By amount",
    sortAge: "By age",
    colCompany: "Company",
    colBalance: "Balance",
    colOverdue: "Overdue",
    colAge: "Oldest invoice",
    colLastPayment: "Last payment",
    colInvoices: "Invoices",
    empty: "Nobody found.",
    oweUs: (a) => `owe us ${a}`,
    weOweThem: (a) => `we owe ${a}`,
    settled: "settled",
    overdueOf: (a) => `overdue ${a}`,
    ageDays: (n) => `${n} days`,
    lastPayment: (d) => `paid ${d}`,
    noPayments: "no payments",
    showMore: (n) => `Show ${n} more`,
    rowsCount: (n) => `${n} ${n === 1 ? "company" : "companies"}`,
    termNote: (t) => `Overdue = an invoice unpaid for more than ${t} days. Balance = our invoices − their payments (from the start date).`,
    supplierNote: "We owe = their invoices − our payments (bank, card, receipt, cash), from the start date.",
    settlePos: "Paid at the till",
    balancesLink: "All companies with categories — «Documents → All balances»",
  },
  money: {
    title: "Money without an invoice",
    hint: "Payments with no invoice of ours behind them (advance or overpayment).",
    empty: "No money without an invoice.",
    colPayer: "Payer",
    colDate: "Date",
    colAmount: "Amount",
    colPurpose: "Purpose",
    withoutInvoice: (a) => `no invoice ${a}`,
    link: "Link to an invoice",
    linkHint: "Open this client's payments in the queue",
    decisions: { advance: "Advance — invoice to follow", refund: "Refund the money" },
    decisionHints: {
      advance: "We will invoice later — take it off «Today»",
      refund: "The money goes back — take it off «Today» and log it",
    },
    decidedTitle: (n) => `Already decided: ${n}`,
    decidedBy: (who, d) => `${who ?? "—"}, ${d}`,
    undo: "Back on «Today»",
    saved: "Saved",
    error: "Could not save",
    confirmTitle: { advance: "Advance — invoice to follow?", refund: "Refund the money?" },
    confirmText: (p, a) => `${p}: ${a}. The payment leaves «Today» and the action log records it. It can be undone.`,
    cancel: "Cancel",
  },
  card: {
    remind: "Remind",
    backClients: "Clients",
    backSuppliers: "Suppliers",
    actTitle: "Reconciliation act",
  },
  term: {
    label: "Payment term, days",
    hint: "After this term an unpaid invoice is overdue.",
    inline: (n) => `payment term ${n} days`,
  },
  checkTypes: CHECKS_EN,
  debtSplit: {
    since: (d) => `since ${longDay(d, MONTHS_EN)}`,
    prior: (a) => `+ prior years: ${a}`,
    unsigned: (a) => `+ not signed by the client: ${a}`,
    duplicates: (a) => `of which look like duplicates: ${a}`,
    unsignedChip: "not signed by the client",
    duplicateChip: "looks like a duplicate — cancel in e-Factura",
    priorChip: "prior years",
    hint: "The main figure is the debt on invoices from the start date signed by the client. Prior years and unsigned invoices are shown apart and are not counted as overdue.",
    allFirms: (c) => `${c} in all — with prior years and unsigned invoices`,
    ofLead: "of which",
    currentNoStart: "current debt",
    currentPart: (since, a) => `${since}: ${a}`,
    priorPart: (a) => `prior years: ${a}`,
    unsignedPart: (a) => `not signed by the client: ${a}`,
  },
};

export function getBookkeepingLabels(locale: Locale): BookkeepingLabels {
  return locale === "ru" ? RU : locale === "en" ? EN : RO;
}

/**
 * «из них с 1 января 2026: 180 118,20, прошлые годы: 12 085,56, не подписаны клиентом: 14 983,00»
 * under a single «Нам должны» (Итоги, Сальдо), so it reads like the split on «Сегодня» / «Клиенты».
 * Empty when there is nothing apart from the current debt.
 */
export function debtSplitLine(
  D: BookkeepingLabels["debtSplit"],
  money: (n: number) => string,
  split: { current: number; prior: number; unsigned: number; startDay: string | null },
): string {
  if (split.prior < 0.005 && split.unsigned < 0.005) return "";
  const parts = [
    D.currentPart(split.startDay ? D.since(split.startDay) : D.currentNoStart, money(split.current)),
  ];
  if (split.prior >= 0.005) parts.push(D.priorPart(money(split.prior)));
  if (split.unsigned >= 0.005) parts.push(D.unsignedPart(money(split.unsigned)));
  return `${D.ofLead} ${parts.join(", ")}`;
}
