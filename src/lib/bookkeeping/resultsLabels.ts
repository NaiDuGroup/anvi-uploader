/**
 * «Итоги» (bookkeeping stage 5) labels, ru / ro / en. Plain words for the owner.
 */
import type { Locale } from "@/lib/i18n/types";
import type { BankKind, CostKind } from "./bankKinds";

const TAG: Record<Locale, string> = { ru: "ru-RU", ro: "ro-RO", en: "en-US" };

/** «Январь 2026» from `YYYY-MM`. */
export function monthTitle(month: string, locale: Locale, short = false): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const name = new Intl.DateTimeFormat(TAG[locale] ?? "ru-RU", { month: short ? "short" : "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 15)),
  );
  const cap = name.charAt(0).toUpperCase() + name.slice(1).replace(/\.$/, "");
  return `${cap} ${y}`;
}

/** `YYYY-MM-DD` → `DD.MM.YYYY`. */
export const dayText = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

export interface ResultsLabels {
  hint: string;
  units: string;
  period: { year: (y: number) => string; custom: string; label: string };
  beforeStart: (start: string) => string;
  foreign: (n: number) => string;
  profit: {
    title: string;
    hint: string;
    groups: { revenue: string; costs: string; profit: string };
    month: string;
    total: string;
    sales: string;
    retailCard: string;
    retailCod: string;
    estimate: string;
    revenueTotal: string;
    purchases: string;
    costsTotal: string;
    profit: string;
    costKinds: Record<CostKind, string>;
    clickHint: string;
    categoriesTitle: string;
    categoriesHint: string;
    noCategory: string;
    uncategorized: (n: number, m: number) => string;
    reviewLink: string;
    show: string;
    invoices: (n: number) => string;
    explainTitle: string;
    explain: string[];
    mobileOpen: string;
  };
  money: {
    title: string;
    hint: string;
    kind: string;
    in: string;
    out: string;
    inTotal: string;
    outTotal: string;
    net: string;
    kinds: Record<BankKind, string>;
    ownNote: string;
    paperVsMoney: string;
    now: (oweUs: string, overdue: string, weOwe: string) => string;
    clientsLink: string;
    suppliersLink: string;
  };
  clients: {
    title: string;
    hint: string;
    search: string;
    name: string;
    invoiced: string;
    paid: string;
    owedNow: string;
    avgDays: string;
    invoices: string;
    share: string;
    slow: (term: number) => string;
    slowChip: string;
    days: (n: number) => string;
    overpaid: (amount: string) => string;
    /** Client advance / overpayment (client side, minus). */
    advance: (amount: string) => string;
    /** Supplier side, minus: OUR debt to the firm. */
    weOweThem: (amount: string) => string;
    /** Supplier side, plus: we paid them ahead. */
    paidAhead: (amount: string) => string;
    /** «Должны сейчас» is the firm's whole balance (both ways + opening balance). */
    owedNowHint: string;
    /** «35,0 %» */
    pct: (n: number) => string;
    empty: string;
    withoutIdno: (n: number, amount: string) => string;
    showMore: (n: number) => string;
    termNote: (term: number) => string;
  };
  detail: {
    close: string;
    loading: string;
    error: string;
    count: (n: number, shown: number) => string;
    date: string;
    who: string;
    purpose: string;
    amount: string;
    document: string;
    supplier: string;
    bySupplier: string;
    invoicesList: string;
    empty: string;
    wholePeriod: string;
    /** Split bank row (retail credit partly linked to a client invoice): «часть платежа 770,00». */
    partOf: (whole: string) => string;
    categoriesOfMonth: string;
  };
}

const ruPlural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

const RU: ResultsLabels = {
  hint: "Прибыль и деньги по e-Factura и банку, не по заказам.",
  units: "Суммы в леях, округлены до лея; точные — при нажатии.",
  period: { year: (y) => `${y} год`, custom: "Свой период", label: "Период" },
  beforeStart: (start) =>
    `Период начинается раньше даты начала учёта (${start}): история банка и закупок до неё может быть неполной.`,
  foreign: (n) => `${n} ${ruPlural(n, "операция", "операции", "операций")} в валюте не учтены (суммы в разных валютах не складываем).`,
  profit: {
    title: "Прибыль по месяцам",
    hint: "Грубая, но честная: продажи по e-Factura и рознице по банку минус закупки и банковские расходы без фактур.",
    groups: { revenue: "Доходы", costs: "Расходы", profit: "Прибыль" },
    month: "Месяц",
    total: "Итого",
    sales: "Продажи по e-Factura без НДС",
    retailCard: "Розница: карта и переводы",
    retailCod: "Наложенный платёж",
    estimate: "оценка, ÷ 1,2",
    revenueTotal: "Всего доходов",
    purchases: "Закупки без НДС",
    costsTotal: "Всего расходов",
    profit: "Прибыль",
    costKinds: {
      out_tax_payroll: "Налоги на зарплату",
      out_tax_other: "Прочие налоги и сборы",
      out_bank_fee: "Комиссии банка",
      out_loan_interest: "Проценты по кредиту",
      out_card: "Покупки картой",
      out_salary: "Зарплата по банку",
      out_people: "Частным лицам",
      out_no_invoice: "Фирмам без e-Factura",
      out_customs: "Таможня / импорт",
    },
    clickHint: "Нажмите на сумму, чтобы увидеть, из чего она сложилась.",
    categoriesTitle: "Закупки по категориям",
    categoriesHint: "Категория ставится в «Поставщики → Разбор закупок»; проведённое на склад считается материалами.",
    noCategory: "Без категории",
    uncategorized: (n, m) => `${n} из ${m} ${ruPlural(m, "закупки", "закупок", "закупок")} без категории`,
    reviewLink: "Разобрать закупки",
    show: "Показать",
    invoices: (n) => `${n} ${ruPlural(n, "фактура", "фактуры", "фактур")}`,
    explainTitle: "Как посчитано",
    explain: [
      "Продажи — наши фактуры в e-Factura (подписанные, отправленные, принятые, архив; отменённые и отклонённые не считаются) по дате выставления: сумма минус НДС.",
      "Розница по банку — оценка: поступления от maib (эквайринг и переводы P2B) и наложенный платёж от EVS EXPRESS, делённые на 1,2 (НДС 20 %). Оплаты, привязанные к фактурам, сюда не входят — они уже в продажах.",
      "Закупки — фактуры поставщиков в e-Factura по дате выставления, без НДС. Категория — из «Разбора закупок»; если строки проведены на склад, это «Материалы».",
      "Банковские расходы без фактур: налоги на зарплату, прочие налоги и сборы (не НДС), комиссии банка, проценты по кредиту, покупки картой (кроме привязанных к поставщику), зарплата и платежи частным лицам, фирмам без e-Factura, таможня.",
      "Не входят в прибыль: оплаты поставщикам (их расход — сама фактура), НДС, получение и погашение кредита, снятие наличных, переводы между своими счетами. Их видно в «Деньги по банку».",
      "Наличные из кассы и зарплата, выданная наличными, в системе не видны — прибыль без них.",
    ],
    mobileOpen: "Подробно",
  },
  money: {
    title: "Деньги по банку",
    hint: "Сколько пришло и ушло по выпискам maib, по видам. Свои счета показаны серым и не входят в итог.",
    kind: "Вид",
    in: "Пришло",
    out: "Ушло",
    inTotal: "Всего пришло",
    outTotal: "Всего ушло",
    net: "Разница",
    kinds: {
      in_client: "Оплаты клиентов по фактурам",
      in_retail_card: "Розница: карта и переводы",
      in_cod: "Наложенный платёж",
      in_loan: "Кредит получен",
      in_own: "Свои счета",
      in_other: "Прочее",
      out_supplier: "Поставщикам",
      out_tax_vat: "Налоги: НДС",
      out_tax_payroll: "Налоги: на зарплату",
      out_tax_other: "Налоги: прочие",
      out_customs: "Таможня / импорт",
      out_bank_fee: "Комиссии банка",
      out_loan_interest: "Проценты по кредиту",
      out_loan_repay: "Погашение кредита",
      out_card: "Покупки картой",
      out_salary: "Зарплата по банку",
      out_people: "Частным лицам",
      out_no_invoice: "Фирмам без e-Factura",
      out_cash: "Снято наличными",
      out_own: "Свои счета",
      out_other: "Прочее",
    },
    ownNote: "Свои счета — переводы между нашими счетами, в итог не входят.",
    paperVsMoney:
      "Прибыль на бумаге ≠ деньги на счёте: разницу объясняют долги клиентов и поставщикам, кредит и НДС.",
    now: (oweUs, overdue, weOwe) => `Сейчас: клиенты должны ${oweUs} (просрочено ${overdue}), мы должны поставщикам ${weOwe}.`,
    clientsLink: "Клиенты",
    suppliersLink: "Поставщики",
  },
  clients: {
    title: "Топ клиентов за период",
    hint: "По фактурам e-Factura, выставленным в периоде. «Оплачено» — оплаты, привязанные к этим фактурам (в любой день).",
    search: "Фирма или IDNO",
    name: "Клиент",
    invoiced: "Выставлено",
    paid: "Оплачено",
    owedNow: "Должны сейчас",
    avgDays: "Срок оплаты",
    invoices: "Фактур",
    share: "Доля",
    slow: (term) => `Платит медленнее срока (${term} дн.)`,
    slowChip: "медленно",
    days: (n) => `${n} дн.`,
    overpaid: (amount) => `переплата ${amount}`,
    advance: (amount) => `аванс клиента ${amount}`,
    weOweThem: (amount) => `мы должны им ${amount}`,
    paidAhead: (amount) => `заплатили им вперёд ${amount}`,
    owedNowHint:
      "«Должны сейчас» — общее сальдо фирмы: наши фактуры и оплаты, их фактуры нам и наши оплаты им, плюс входящее сальдо. Поэтому оно может отличаться от «Выставлено − Оплачено» за период.",
    pct: (n) => `${n.toFixed(1).replace(".", ",")}\u00a0%`,
    empty: "Нет фактур за период.",
    withoutIdno: (n, amount) => `Без IDNO покупателя: ${n} ${ruPlural(n, "фактура", "фактуры", "фактур")} на ${amount} — не в списке.`,
    showMore: (n) => `Показать ещё ${n}`,
    termNote: (term) => `Средний срок — от даты фактуры до оплаты, взвешенный по сумме; срок оплаты по договору — ${term} дн.`,
  },
  detail: {
    close: "Закрыть",
    loading: "Загрузка…",
    error: "Не удалось загрузить",
    count: (n, shown) => (shown < n ? `${n} операций, показаны первые ${shown}` : `${n} ${ruPlural(n, "строка", "строки", "строк")}`),
    date: "Дата",
    who: "Кто",
    purpose: "Назначение",
    amount: "Сумма",
    document: "Документ",
    supplier: "Поставщик",
    bySupplier: "По поставщикам",
    invoicesList: "Фактуры",
    empty: "Ничего нет.",
    partOf: (w) => `часть платежа ${w}`,
    wholePeriod: "весь период",
    categoriesOfMonth: "Закупки по категориям",
  },
};

const RO: ResultsLabels = {
  hint: "Profit și bani după e-Factura și bancă, nu după comenzi.",
  units: "Sume în lei, rotunjite; exacte — la apăsare.",
  period: { year: (y) => `Anul ${y}`, custom: "Altă perioadă", label: "Perioada" },
  beforeStart: (start) =>
    `Perioada începe înainte de data începerii evidenței (${start}): istoria băncii și a achizițiilor poate fi incompletă.`,
  foreign: (n) => `${n} operațiuni în valută nu sunt incluse (nu adunăm valute diferite).`,
  profit: {
    title: "Profit pe luni",
    hint: "Aproximativ, dar cinstit: vânzări e-Factura și retail prin bancă minus achiziții și cheltuieli bancare fără facturi.",
    groups: { revenue: "Venituri", costs: "Cheltuieli", profit: "Profit" },
    month: "Luna",
    total: "Total",
    sales: "Vânzări e-Factura fără TVA",
    retailCard: "Retail: card și transferuri",
    retailCod: "Ramburs",
    estimate: "estimare, ÷ 1,2",
    revenueTotal: "Total venituri",
    purchases: "Achiziții fără TVA",
    costsTotal: "Total cheltuieli",
    profit: "Profit",
    costKinds: {
      out_tax_payroll: "Impozite pe salarii",
      out_tax_other: "Alte impozite și taxe",
      out_bank_fee: "Comisioane bancare",
      out_loan_interest: "Dobânzi la credit",
      out_card: "Cumpărături cu cardul",
      out_salary: "Salarii prin bancă",
      out_people: "Persoanelor fizice",
      out_no_invoice: "Firmelor fără e-Factura",
      out_customs: "Vamă / import",
    },
    clickHint: "Apăsați pe sumă pentru detalii.",
    categoriesTitle: "Achiziții pe categorii",
    categoriesHint: "Categoria se pune în «Furnizori → Analiza achizițiilor»; ce e intrat în stoc contează ca materiale.",
    noCategory: "Fără categorie",
    uncategorized: (n, m) => `${n} din ${m} achiziții fără categorie`,
    reviewLink: "Analizați achizițiile",
    show: "Arată",
    invoices: (n) => `${n} facturi`,
    explainTitle: "Cum se calculează",
    explain: [
      "Vânzări — facturile noastre e-Factura (semnate, trimise, acceptate, arhivă; anulate și respinse nu) după data emiterii: suma minus TVA.",
      "Retail prin bancă — estimare: încasări de la maib (achiziție și P2B) și ramburs de la EVS EXPRESS, împărțite la 1,2 (TVA 20 %). Plățile legate de facturi nu intră aici.",
      "Achiziții — facturile furnizorilor e-Factura după data emiterii, fără TVA, pe categorii.",
      "Cheltuieli bancare fără facturi: impozite pe salarii, alte impozite (nu TVA), comisioane, dobânzi, cumpărături cu cardul, salarii și plăți persoanelor fizice, firme fără e-Factura, vamă.",
      "Nu intră în profit: plățile către furnizori, TVA, creditul primit și rambursat, numerar retras, transferuri între conturile proprii.",
      "Numerarul din casă și salariile în numerar nu se văd în sistem.",
    ],
    mobileOpen: "Detalii",
  },
  money: {
    title: "Bani prin bancă",
    hint: "Cât a intrat și a ieșit după extrasele maib, pe tipuri. Conturile proprii sunt gri și nu intră în total.",
    kind: "Tip",
    in: "Intrări",
    out: "Ieșiri",
    inTotal: "Total intrări",
    outTotal: "Total ieșiri",
    net: "Diferența",
    kinds: {
      in_client: "Plăți clienți pe facturi",
      in_retail_card: "Retail: card și transferuri",
      in_cod: "Ramburs",
      in_loan: "Credit primit",
      in_own: "Conturi proprii",
      in_other: "Altele",
      out_supplier: "Furnizorilor",
      out_tax_vat: "Impozite: TVA",
      out_tax_payroll: "Impozite: pe salarii",
      out_tax_other: "Impozite: altele",
      out_customs: "Vamă / import",
      out_bank_fee: "Comisioane bancare",
      out_loan_interest: "Dobânzi la credit",
      out_loan_repay: "Rambursare credit",
      out_card: "Cumpărături cu cardul",
      out_salary: "Salarii prin bancă",
      out_people: "Persoanelor fizice",
      out_no_invoice: "Firmelor fără e-Factura",
      out_cash: "Numerar retras",
      out_own: "Conturi proprii",
      out_other: "Altele",
    },
    ownNote: "Conturi proprii — transferuri între conturile noastre, nu intră în total.",
    paperVsMoney: "Profitul pe hârtie ≠ banii din cont: diferența o explică datoriile clienților și furnizorilor, creditul și TVA.",
    now: (oweUs, overdue, weOwe) => `Acum: clienții datorează ${oweUs} (restanțe ${overdue}), noi datorăm furnizorilor ${weOwe}.`,
    clientsLink: "Clienți",
    suppliersLink: "Furnizori",
  },
  clients: {
    title: "Top clienți pe perioadă",
    hint: "După facturile e-Factura emise în perioadă. «Achitat» — plățile legate de aceste facturi (oricând).",
    search: "Firmă sau IDNO",
    name: "Client",
    invoiced: "Facturat",
    paid: "Achitat",
    owedNow: "Datorează acum",
    avgDays: "Termen de plată",
    invoices: "Facturi",
    share: "Cotă",
    slow: (term) => `Plătește mai lent decât termenul (${term} zile)`,
    slowChip: "lent",
    days: (n) => `${n} zile`,
    overpaid: (amount) => `plătit în plus ${amount}`,
    advance: (amount) => `avans client ${amount}`,
    weOweThem: (amount) => `le datorăm ${amount}`,
    paidAhead: (amount) => `le-am plătit în avans ${amount}`,
    owedNowHint:
      "«Datorează acum» — soldul total al firmei: facturile și plățile noastre, facturile lor către noi și plățile noastre către ei, plus soldul inițial. De aceea poate diferi de «Facturat − Achitat» pe perioadă.",
    pct: (n) => `${n.toFixed(1).replace(".", ",")}\u00a0%`,
    empty: "Nu sunt facturi în perioadă.",
    withoutIdno: (n, amount) => `Fără IDNO cumpărător: ${n} facturi, ${amount} — nu sunt în listă.`,
    showMore: (n) => `Arată încă ${n}`,
    termNote: (term) => `Termenul mediu — de la data facturii la plată, ponderat cu suma; termenul contractual — ${term} zile.`,
  },
  detail: {
    close: "Închide",
    loading: "Se încarcă…",
    error: "Nu s-a putut încărca",
    count: (n, shown) => (shown < n ? `${n} rânduri, primele ${shown}` : `${n} rânduri`),
    date: "Data",
    who: "Cine",
    purpose: "Destinația",
    amount: "Suma",
    document: "Document",
    supplier: "Furnizor",
    bySupplier: "Pe furnizori",
    invoicesList: "Facturi",
    empty: "Nimic.",
    partOf: (w) => `parte din plata de ${w}`,
    wholePeriod: "toată perioada",
    categoriesOfMonth: "Achiziții pe categorii",
  },
};

const EN: ResultsLabels = {
  hint: "Profit and money from e-Factura and the bank, not from orders.",
  units: "Amounts in MDL, rounded to whole lei; exact ones on click.",
  period: { year: (y) => `${y}`, custom: "Custom period", label: "Period" },
  beforeStart: (start) => `The period starts before the accounting start (${start}): bank and purchase history before it may be incomplete.`,
  foreign: (n) => `${n} foreign-currency transactions are left out (currencies are not added up).`,
  profit: {
    title: "Profit by month",
    hint: "Rough but honest: e-Factura sales and bank retail minus purchases and bank costs without invoices.",
    groups: { revenue: "Income", costs: "Costs", profit: "Profit" },
    month: "Month",
    total: "Total",
    sales: "e-Factura sales excl. VAT",
    retailCard: "Retail: card and transfers",
    retailCod: "Cash on delivery",
    estimate: "estimate, ÷ 1.2",
    revenueTotal: "Total income",
    purchases: "Purchases excl. VAT",
    costsTotal: "Total costs",
    profit: "Profit",
    costKinds: {
      out_tax_payroll: "Payroll taxes",
      out_tax_other: "Other taxes and fees",
      out_bank_fee: "Bank fees",
      out_loan_interest: "Loan interest",
      out_card: "Card purchases",
      out_salary: "Salaries by bank",
      out_people: "To private persons",
      out_no_invoice: "Firms without e-Factura",
      out_customs: "Customs / import",
    },
    clickHint: "Click an amount to see what it is made of.",
    categoriesTitle: "Purchases by category",
    categoriesHint: "Categories are set in «Suppliers → Purchase review»; stock postings count as materials.",
    noCategory: "No category",
    uncategorized: (n, m) => `${n} of ${m} purchases without a category`,
    reviewLink: "Review purchases",
    show: "Show",
    invoices: (n) => `${n} invoices`,
    explainTitle: "How it is calculated",
    explain: [
      "Sales — our e-Factura invoices (signed, sent, accepted, archived; cancelled and rejected excluded) by issue date: total minus VAT.",
      "Bank retail — an estimate: maib card acquiring and P2B transfers plus EVS EXPRESS cash on delivery, divided by 1.2 (20 % VAT). Payments linked to invoices are not here.",
      "Purchases — supplier e-Factura invoices by issue date, excl. VAT, by category.",
      "Bank costs without invoices: payroll taxes, other taxes (not VAT), bank fees, interest, card purchases, salaries and payments to private persons, firms without e-Factura, customs.",
      "Not in profit: supplier payments, VAT, loan drawdowns and repayments, cash withdrawals, transfers between own accounts.",
      "Cash from the till and salaries paid in cash are not visible in the system.",
    ],
    mobileOpen: "Details",
  },
  money: {
    title: "Money by bank",
    hint: "What came in and went out on the maib statements, by kind. Own accounts are grey and not in the totals.",
    kind: "Kind",
    in: "In",
    out: "Out",
    inTotal: "Total in",
    outTotal: "Total out",
    net: "Difference",
    kinds: {
      in_client: "Client invoice payments",
      in_retail_card: "Retail: card and transfers",
      in_cod: "Cash on delivery",
      in_loan: "Loan received",
      in_own: "Own accounts",
      in_other: "Other",
      out_supplier: "Suppliers",
      out_tax_vat: "Taxes: VAT",
      out_tax_payroll: "Taxes: payroll",
      out_tax_other: "Taxes: other",
      out_customs: "Customs / import",
      out_bank_fee: "Bank fees",
      out_loan_interest: "Loan interest",
      out_loan_repay: "Loan repayment",
      out_card: "Card purchases",
      out_salary: "Salaries by bank",
      out_people: "To private persons",
      out_no_invoice: "Firms without e-Factura",
      out_cash: "Cash withdrawn",
      out_own: "Own accounts",
      out_other: "Other",
    },
    ownNote: "Own accounts — transfers between our accounts, not in the totals.",
    paperVsMoney: "Profit on paper ≠ money in the account: client and supplier debts, the loan and VAT explain the gap.",
    now: (oweUs, overdue, weOwe) => `Now: clients owe ${oweUs} (overdue ${overdue}), we owe suppliers ${weOwe}.`,
    clientsLink: "Clients",
    suppliersLink: "Suppliers",
  },
  clients: {
    title: "Top clients of the period",
    hint: "By e-Factura invoices issued in the period. «Paid» — payments linked to those invoices (any date).",
    search: "Company or IDNO",
    name: "Client",
    invoiced: "Invoiced",
    paid: "Paid",
    owedNow: "Owes now",
    avgDays: "Payment time",
    invoices: "Invoices",
    share: "Share",
    slow: (term) => `Pays slower than the term (${term} days)`,
    slowChip: "slow",
    days: (n) => `${n} d`,
    overpaid: (amount) => `overpaid ${amount}`,
    advance: (amount) => `client advance ${amount}`,
    weOweThem: (amount) => `we owe them ${amount}`,
    paidAhead: (amount) => `we paid them ahead ${amount}`,
    owedNowHint:
      "«Owes now» is the firm's whole balance: our invoices and payments, their invoices to us and our payments to them, plus the opening balance. So it can differ from «Invoiced − Paid» for the period.",
    pct: (n) => `${n.toFixed(1)}%`,
    empty: "No invoices in the period.",
    withoutIdno: (n, amount) => `Without buyer IDNO: ${n} invoices, ${amount} — not listed.`,
    showMore: (n) => `Show ${n} more`,
    termNote: (term) => `Average time — invoice date to payment, weighted by amount; contract term — ${term} days.`,
  },
  detail: {
    close: "Close",
    loading: "Loading…",
    error: "Could not load",
    count: (n, shown) => (shown < n ? `${n} rows, first ${shown} shown` : `${n} rows`),
    date: "Date",
    who: "Who",
    purpose: "Purpose",
    amount: "Amount",
    document: "Document",
    supplier: "Supplier",
    bySupplier: "By supplier",
    invoicesList: "Invoices",
    empty: "Nothing here.",
    partOf: (w) => `part of a ${w} payment`,
    wholePeriod: "whole period",
    categoriesOfMonth: "Purchases by category",
  },
};

const ALL: Record<Locale, ResultsLabels> = { ru: RU, ro: RO, en: EN };

export function getResultsLabels(locale: Locale): ResultsLabels {
  return ALL[locale] ?? RU;
}
