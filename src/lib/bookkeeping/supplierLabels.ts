/**
 * Stage 3 UI words: «Разбор закупок по поставщикам» and «Кому мы должны / К оплате».
 * ru / ro / en, plain words for the owner.
 */
import type { Locale } from "@/lib/i18n/types";
import type { SupplierRuleMode } from "@/lib/purchasing/supplierRules";

const ruPlural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
const roPl = (n: number, one: string, many: string) => (n === 1 ? one : many);
const enPl = (n: number, one: string, many: string) => (n === 1 ? one : many);

export interface SupplierReviewLabels {
  title: string;
  intro: string;
  progress: (invoices: number, suppliers: number) => string;
  progressSub: (withoutRule: number, lines: number, sum: string) => string;
  allDone: string;
  allInvoices: string;
  search: string;
  colSupplier: string;
  colInvoices: string;
  colLines: string;
  colSum: string;
  colPeriod: string;
  colRule: string;
  colActions: string;
  sells: string;
  noRule: string;
  modes: Record<SupplierRuleMode, string>;
  expenseMenu: string;
  expensePick: string;
  stock: string;
  stockHint: (confident: number) => string;
  mixed: string;
  mixedHint: string;
  confidentChip: (n: number) => string;
  readOnly: string;
  confirm: {
    expenseTitle: (name: string, category: string) => string;
    expenseText: (invoices: number, lines: number, reopened: number) => string;
    stockTitle: (name: string) => string;
    stockText: (posted: number, open: number, reopened: number) => string;
    mixedTitle: (name: string) => string;
    mixedText: (reopened: number) => string;
    removeTitle: (name: string) => string;
    removeText: (reopened: number) => string;
    undoNote: string;
    apply: string;
    cancel: string;
    loading: string;
  };
  done: {
    expense: (lines: number, invoices: number) => string;
    stock: (posted: number) => string;
    mixed: string;
    removed: (reopened: number) => string;
  };
  error: string;
  cutoff: {
    button: string;
    buttonSet: (day: string) => string;
    state: (day: string, invoices: number) => string;
    title: string;
    text: string;
    dateLabel: string;
    preview: (invoices: number, lines: number, reopened: number) => string;
    previewNone: string;
    apply: string;
    clear: string;
    cancel: string;
    done: (lines: number, reopened: number) => string;
  };
  rules: {
    title: (n: number) => string;
    hint: string;
    colIgnored: string;
    colUpdated: string;
    change: string;
    remove: string;
    ignored: (lines: number, invoices: number) => string;
    empty: string;
  };
  period: (from: string, to: string) => string;
  supplierFilter: (name: string) => string;
  supplierFilterClear: string;
  backToReview: string;
  showMore: (n: number) => string;
}

export interface PayablesLabels {
  title: string;
  intro: string;
  tiles: { owed: string; due: (term: number) => string; overpaid: string; pending: string };
  term: { label: (days: number) => string; edit: string; save: string; cancel: string; hint: string; saved: string; invalid: string };
  chips: { all: string; due: string };
  sortDays: string;
  sortAmount: string;
  search: string;
  empty: string;
  emptyDue: string;
  owed: string;
  oldest: (days: number) => string;
  days: (n: number) => string;
  dueBadge: string;
  /** «Нужно перечисление» from the Telegram bot (after «Верно»): chip, filter, empty list. */
  transfer: { chip: (name: string | null, date: string) => string; hint: string; filter: string; empty: string };
  /** Invoice before «Дата начала учёта» (part of the opening balance). */
  beforeStartChip: string;
  beforeStartHint: string;
  partOf: (part: string, total: string) => string;
  /** Invoice without confirmed payments that the balance closes with our advance (dimmed row). */
  covered: { note: string; hint: string; unpaid: (sum: string) => string };
  /** «Похоже, уже оплачена»: our payment seems to pay this invoice already (suggested link / cited number). */
  seemsPaid: {
    note: (date: string, amount: string, doc: string | null, more: number) => string;
    hint: string;
    chip: string;
    confirm: string;
    reject: string;
    payAgain: string;
    payAgainChosen: string;
    againTitle: (doc: string) => string;
    againText: (date: string, amount: string) => string;
    againConfirm: string;
    confirmed: string;
    rejected: string;
  };
  withoutInvoice: (amount: string) => string;
  /** Folded block: suppliers not in our debt (advance / zero) with invoices unpaid by links. */
  prepaid: { title: (n: number) => string; hint: string; advance: (sum: string) => string; zero: string };
  noIban: string;
  copy: string;
  copied: string;
  copyFailed: string;
  card: string;
  selectAll: string;
  selected: (n: number, total: string) => string;
  clear: string;
  createOrders: string;
  stage4: string;
  details: {
    recipient: string;
    idno: string;
    iban: string;
    bank: string;
    bic: string;
    amount: string;
    purpose: string;
    noIban: string;
    purposeText: (docs: string) => string;
  };
  pending: {
    title: string;
    hint: string;
    empty: string;
    confirm: string;
    reject: string;
    bulk: (min: number, n: number) => string;
    bulkTitle: (n: number, sum: string) => string;
    bulkText: (min: number) => string;
    bulkApply: string;
    threshold: string;
    confidence: (n: number) => string;
    paymentOf: (amount: string) => string;
    card: string;
    done: (done: number, skipped: number) => string;
    rejected: string;
    error: string;
    showAll: (n: number) => string;
    /** Payments before «Дата начала учёта», collapsed. */
    oldTitle: (date: string, n: number) => string;
    oldWarning: (date: string) => string;
    oldConfirmTitle: string;
    oldConfirmText: (date: string) => string;
  };
  showMore: (n: number) => string;
}

const ru: { review: SupplierReviewLabels; pay: PayablesLabels } = {
  review: {
    title: "Разбор закупок по поставщикам",
    intro:
      "Ответьте один раз на поставщика: что он нам продаёт — расход (топливо, связь, услуги…) или товар на склад. Оплачена ли фактура, смотрит банк — здесь это не нужно.",
    progress: (i, s) => `Осталось разобрать: ${i} ${ruPlural(i, "фактура", "фактуры", "фактур")} у ${s} ${ruPlural(s, "поставщика", "поставщиков", "поставщиков")}`,
    progressSub: (k, l, sum) => `без правила: ${k} · ${l} ${ruPlural(l, "строка", "строки", "строк")} · ${sum}`,
    allDone: "Все закупки разобраны. Новые фактуры поставщиков с правилом разберутся сами.",
    allInvoices: "Все фактуры",
    search: "Поставщик или IDNO",
    colSupplier: "Поставщик и что продаёт",
    colInvoices: "Фактур",
    colLines: "Строк",
    colSum: "Сумма",
    colPeriod: "Период",
    colRule: "Правило",
    colActions: "Что это?",
    sells: "Продаёт:",
    noRule: "нет правила",
    modes: { expense: "Расход", stock: "Склад", mixed: "Смешанный" },
    expenseMenu: "Расход: …",
    expensePick: "Расход — выберите категорию",
    stock: "Склад",
    stockHint: (n) => (n > 0 ? `Сразу проведётся строк: ${n}` : "Товар на склад: строки разберёте по одной"),
    mixed: "Смешанный — по строкам",
    mixedHint: "Откроет фактуры этого поставщика",
    confidentChip: (n) => `готово к проводке: ${n}`,
    readOnly: "Только просмотр: правила меняет владелец.",
    confirm: {
      expenseTitle: (name, cat) => `${name}: всё — расход «${cat}»?`,
      expenseText: (i, l, r) =>
        `${i} ${ruPlural(i, "фактура", "фактуры", "фактур")}, ${l} ${ruPlural(l, "строка станет", "строки станут", "строк станут")} «не складская позиция»${r > 0 ? `, ${r} вернутся на разбор` : ""}. Новые фактуры этого поставщика тоже пойдут в расход сами.`,
      stockTitle: (name) => `${name}: товар на склад?`,
      stockText: (p, o, r) =>
        `${p > 0 ? `Строк с проверенным правилом: ${p} — проведутся на склад сразу.` : "Проверенных правил пока нет — ничего не проведётся автоматически."} Остальные строки (${Math.max(o - p, 0)}) останутся на разбор по одной.${r > 0 ? ` ${r} ${ruPlural(r, "строка вернётся", "строки вернутся", "строк вернутся")} из «расхода» на разбор.` : ""}`,
      mixedTitle: (name) => `${name}: смешанный поставщик`,
      mixedText: (r) =>
        `Автоматически ничего не разносится, разберите фактуры по строкам.${r > 0 ? ` ${r} ${ruPlural(r, "строка вернётся", "строки вернутся", "строк вернутся")} из «расхода» на разбор.` : ""}`,
      removeTitle: (name) => `${name}: снять правило?`,
      removeText: (r) =>
        r > 0 ? `${r} ${ruPlural(r, "строка вернётся", "строки вернутся", "строк вернутся")} на разбор. Проведённое на склад не меняется.` : "Строки не меняются. Проведённое на склад не меняется.",
      undoNote: "Правило можно сменить позже: строки, отложенные правилом, вернутся на разбор; проведённое на склад не отменяется.",
      apply: "Применить",
      cancel: "Отмена",
      loading: "Считаю…",
    },
    done: {
      expense: (l, i) => `Готово: ${l} ${ruPlural(l, "строка", "строки", "строк")} в ${i} ${ruPlural(i, "фактуре", "фактурах", "фактурах")} — расход`,
      stock: (p) => (p > 0 ? `Готово: проведено на склад строк: ${p}` : "Правило «Склад» сохранено"),
      mixed: "Правило «Смешанный» сохранено",
      removed: (r) => (r > 0 ? `Правило снято, на разбор вернулось строк: ${r}` : "Правило снято"),
    },
    error: "Не получилось. Попробуйте ещё раз.",
    cutoff: {
      button: "До начала учёта склада…",
      buttonSet: (d) => `Всё до ${d} — до начала учёта`,
      state: (d, i) => `До начала учёта склада: всё до ${d} (${i} ${ruPlural(i, "фактура отложена", "фактуры отложены", "фактур отложено")})`,
      title: "Всё до даты — до начала учёта (не разбирать)",
      text: "Фактуры, выписанные до этой даты, не разбираются по складу: склад тогда ещё не вели. Деньги и долги они не меняют. Дату можно сдвинуть или снять — фактуры вернутся на разбор.",
      dateLabel: "Дата начала учёта склада",
      preview: (i, l, r) =>
        `${i > 0 || l > 0 ? `Отложится: ${l} ${ruPlural(l, "строка", "строки", "строк")}` : "Новых отложенных строк нет"}${r > 0 ? ` · вернётся на разбор: ${r}` : ""}`,
      previewNone: "Ничего не изменится",
      apply: "Сохранить",
      clear: "Снять дату",
      cancel: "Отмена",
      done: (l, r) => `Готово: отложено строк ${l}${r > 0 ? `, вернулось на разбор ${r}` : ""}`,
    },
    rules: {
      title: (n) => `Правила поставщиков (${n})`,
      hint: "Здесь правило можно сменить или снять. Строки, отложенные правилом «Расход», тогда вернутся на разбор.",
      colIgnored: "Отложено правилом",
      colUpdated: "Изменил",
      change: "Сменить",
      remove: "Снять правило",
      ignored: (l, i) => (l > 0 ? `${l} ${ruPlural(l, "строка", "строки", "строк")} · ${i} ${ruPlural(i, "фактура", "фактуры", "фактур")}` : "—"),
      empty: "Правил пока нет.",
    },
    period: (a, b) => (a === b ? a : `${a} – ${b}`),
    supplierFilter: (n) => `Поставщик: ${n}`,
    supplierFilterClear: "Все поставщики",
    backToReview: "← Разбор по поставщикам",
    showMore: (n) => `Показать ещё ${n}`,
  },
  pay: {
    title: "Кому мы должны и что пора платить",
    intro: "Долг — по банку и фактурам. Под каждым поставщиком — неоплаченные фактуры: сколько ждут и сколько платить.",
    tiles: { owed: "Мы должны поставщикам", due: (t) => `Пора платить (дольше ${t} дн.)`, overpaid: "Заплатили вперёд", pending: "Оплаты на подтверждение" },
    term: {
      label: (d) => `Срок оплаты поставщикам: ${d} ${ruPlural(d, "день", "дня", "дней")}`,
      edit: "Изменить",
      save: "Сохранить",
      cancel: "Отмена",
      hint: "Фактура старше срока — «пора платить» здесь и на «Сегодня».",
      saved: "Срок сохранён",
      invalid: "Введите число дней от 1 до 365",
    },
    chips: { all: "Все долги", due: "Пора платить" },
    sortDays: "Дольше ждут",
    sortAmount: "Больше сумма",
    search: "Поставщик или IDNO",
    empty: "Мы никому не должны.",
    emptyDue: "Нет фактур старше срока оплаты.",
    owed: "Должны",
    oldest: (d) => `ждёт ${d} ${ruPlural(d, "день", "дня", "дней")}`,
    days: (n) => `${n} ${ruPlural(n, "день", "дня", "дней")}`,
    dueBadge: "пора платить",
    transfer: {
      chip: (name, date) => `Попросили перечислить${name ? ` · ${name}` : ""} · ${date}`,
      hint: "Сотрудник ответил боту «Нужно перечисление», владелец проверил. Пропадёт, когда фактура будет оплачена.",
      filter: "Попросили перечислить",
      empty: "Нет фактур, которые попросили перечислить.",
    },
    beforeStartChip: "до учёта",
    beforeStartHint: "Фактура до даты начала учёта: её неоплаченная часть вошла во входящее сальдо",
    partOf: (p, t) => `${p} из ${t}`,
    covered: {
      note: "по учёту закрыта авансом — можно оплатить по фактуре",
      hint: "Подтверждённых оплат по фактуре нет, но баланс считает её оплаченной нашей прошлой оплатой без документа. Если та оплата была за другой документ (например, бумажную накладную), выберите фактуру — платёжка будет по фактурам, на полную сумму. В «к оплате» и итоги она не входит.",
      unpaid: (s) => `не оплачено ${s}`,
    },
    seemsPaid: {
      note: (d, a, doc, more) =>
        `Похоже, уже оплачена: платёж ${d} на ${a}${doc ? ` (п/п ${doc})` : ""}${more > 0 ? ` и ещё ${more}` : ""} — подтвердите`,
      hint: "Программа нашла наш платёж за эту фактуру, но его ещё никто не подтвердил. Подтвердите — фактура станет оплаченной. Если платёж был за другое, нажмите «Не эта оплата». Платить фактуру ещё раз — только через «Оплатить ещё раз».",
      chip: "похоже, оплачена",
      confirm: "Подтвердить оплату",
      reject: "Не эта оплата",
      payAgain: "Оплатить ещё раз…",
      payAgainChosen: "выбрано: оплатить ещё раз",
      againTitle: (doc) => `Оплатить ${doc} ещё раз?`,
      againText: (d, a) =>
        `Программа нашла наш платёж ${d} на ${a} за эту фактуру. Если создать платёжку, фактура может быть оплачена дважды. Выбирайте, только если тот платёж был за другое.`,
      againConfirm: "Да, оплатить ещё раз",
      confirmed: "Оплата подтверждена",
      rejected: "Подсказка отклонена",
    },
    withoutInvoice: (a) => `Ещё ${a} — без фактуры в списке (начальное сальдо или фактуры до начала учёта)`,
    prepaid: {
      title: (n) => `Неоплаченные фактуры при авансе у поставщика (${n})`,
      hint: "По учёту этим поставщикам мы не должны (у них наш аванс или ноль), но эти фактуры не закрыты подтверждёнными оплатами. Платите, только если аванс закрыт другим документом — например, бумажной накладной, которой нет в системе. В итоги выше они не входят.",
      advance: (a) => `по учёту у них наш аванс ${a}`,
      zero: "по учёту долга нет",
    },
    noIban: "IBAN не найден в фактурах",
    copy: "Скопировать реквизиты",
    copied: "Реквизиты скопированы",
    copyFailed: "Не удалось скопировать",
    card: "Карточка",
    selectAll: "Выбрать все фактуры поставщика",
    selected: (n, t) => `Выбрано: ${n} ${ruPlural(n, "фактура", "фактуры", "фактур")}, сумма ${t}`,
    clear: "Снять выбор",
    createOrders: "Создать платёжки в maib",
    stage4: "Этап 4",
    details: {
      recipient: "Получатель",
      idno: "IDNO",
      iban: "IBAN",
      bank: "Банк",
      bic: "BIC",
      amount: "Сумма",
      purpose: "Назначение",
      noIban: "не найден в фактурах",
      purposeText: (d) => `Plata conform facturii ${d}`,
    },
    pending: {
      title: "Оплаты на подтверждение",
      hint: "Наш платёж и фактура, которую он, похоже, закрывает. Подтверждённая связь делает фактуру оплаченной.",
      empty: "Нет оплат на подтверждение.",
      confirm: "Подтвердить",
      reject: "Отклонить",
      bulk: (m, n) => `Подтвердить все с уверенностью ≥ ${m}% (${n})`,
      bulkTitle: (n, s) => `Подтвердить ${n} ${ruPlural(n, "оплату", "оплаты", "оплат")} на ${s}?`,
      bulkText: (m) => `Все подсказки с уверенностью ${m}% и выше. Каждая проверяется как при подтверждении по одной (сумма, наличные, устаревшие связи); не прошедшие останутся в списке.`,
      bulkApply: "Подтвердить",
      threshold: "Порог уверенности",
      confidence: (n) => `${n}%`,
      paymentOf: (a) => `платёж ${a}`,
      card: "картой",
      done: (d, s) => `Подтверждено: ${d}${s > 0 ? ` · пропущено: ${s}` : ""}`,
      rejected: "Подсказка отклонена",
      error: "Не получилось. Попробуйте ещё раз.",
      showAll: (n) => `Показать все (${n})`,
      oldTitle: (d, n) => `Старые, до ${d} (${n})`,
      oldWarning: (d) => `Платежи до начала учёта. Подтверждение изменит входящее сальдо на ${d} и текущие долги.`,
      oldConfirmTitle: "Подтвердить старую оплату?",
      oldConfirmText: (d) => `Платёж сделан до начала учёта: подтверждение изменит входящее сальдо на ${d}, и «Мы должны поставщикам» пересчитается.`,
    },
    showMore: (n) => `Показать ещё ${n}`,
  },
};

const ro: typeof ru = {
  review: {
    title: "Analiza achizițiilor pe furnizori",
    intro:
      "Răspundeți o dată pentru fiecare furnizor: ce ne vinde — cheltuială (combustibil, telefonie, servicii…) sau marfă pe stoc. Dacă factura e achitată, arată banca — aici nu trebuie.",
    progress: (i, s) => `De analizat: ${i} ${roPl(i, "factură", "facturi")} de la ${s} ${roPl(s, "furnizor", "furnizori")}`,
    progressSub: (k, l, sum) => `fără regulă: ${k} · ${l} ${roPl(l, "rând", "rânduri")} · ${sum}`,
    allDone: "Toate achizițiile sunt analizate. Facturile noi ale furnizorilor cu regulă se analizează singure.",
    allInvoices: "Toate facturile",
    search: "Furnizor sau IDNO",
    colSupplier: "Furnizor și ce vinde",
    colInvoices: "Facturi",
    colLines: "Rânduri",
    colSum: "Suma",
    colPeriod: "Perioada",
    colRule: "Regula",
    colActions: "Ce este?",
    sells: "Vinde:",
    noRule: "fără regulă",
    modes: { expense: "Cheltuială", stock: "Stoc", mixed: "Mixt" },
    expenseMenu: "Cheltuială: …",
    expensePick: "Cheltuială — alegeți categoria",
    stock: "Stoc",
    stockHint: (n) => (n > 0 ? `Se înregistrează imediat rânduri: ${n}` : "Marfă pe stoc: rândurile le analizați pe rând"),
    mixed: "Mixt — pe rânduri",
    mixedHint: "Deschide facturile acestui furnizor",
    confidentChip: (n) => `gata de înregistrat: ${n}`,
    readOnly: "Doar vizualizare: regulile le schimbă proprietarul.",
    confirm: {
      expenseTitle: (name, cat) => `${name}: totul — cheltuială «${cat}»?`,
      expenseText: (i, l, r) =>
        `${i} ${roPl(i, "factură", "facturi")}, ${l} ${roPl(l, "rând devine", "rânduri devin")} «nu e de stoc»${r > 0 ? `, ${r} revin la analiză` : ""}. Facturile noi ale acestui furnizor merg și ele singure la cheltuieli.`,
      stockTitle: (name) => `${name}: marfă pe stoc?`,
      stockText: (p, o, r) =>
        `${p > 0 ? `Rânduri cu regulă verificată: ${p} — se înregistrează pe stoc imediat.` : "Încă nu sunt reguli verificate — nimic nu se înregistrează automat."} Restul rândurilor (${Math.max(o - p, 0)}) rămân de analizat pe rând.${r > 0 ? ` ${r} ${roPl(r, "rând revine", "rânduri revin")} din «cheltuieli» la analiză.` : ""}`,
      mixedTitle: (name) => `${name}: furnizor mixt`,
      mixedText: (r) => `Nimic nu se repartizează automat, analizați facturile pe rânduri.${r > 0 ? ` ${r} ${roPl(r, "rând revine", "rânduri revin")} la analiză.` : ""}`,
      removeTitle: (name) => `${name}: scoateți regula?`,
      removeText: (r) => (r > 0 ? `${r} ${roPl(r, "rând revine", "rânduri revin")} la analiză. Ce e înregistrat pe stoc nu se schimbă.` : "Rândurile nu se schimbă. Ce e pe stoc nu se schimbă."),
      undoNote: "Regula se poate schimba mai târziu: rândurile amânate de regulă revin la analiză; ce e înregistrat pe stoc nu se anulează.",
      apply: "Aplică",
      cancel: "Anulează",
      loading: "Calculez…",
    },
    done: {
      expense: (l, i) => `Gata: ${l} ${roPl(l, "rând", "rânduri")} în ${i} ${roPl(i, "factură", "facturi")} — cheltuială`,
      stock: (p) => (p > 0 ? `Gata: înregistrate pe stoc rânduri: ${p}` : "Regula «Stoc» salvată"),
      mixed: "Regula «Mixt» salvată",
      removed: (r) => (r > 0 ? `Regula scoasă, au revenit la analiză rânduri: ${r}` : "Regula scoasă"),
    },
    error: "Nu a reușit. Încercați din nou.",
    cutoff: {
      button: "Până la începutul evidenței stocului…",
      buttonSet: (d) => `Tot până la ${d} — înainte de evidență`,
      state: (d, i) => `Înainte de evidența stocului: tot până la ${d} (${i} ${roPl(i, "factură amânată", "facturi amânate")})`,
      title: "Tot până la dată — înainte de evidență (nu se analizează)",
      text: "Facturile emise înainte de această dată nu se repartizează pe stoc: atunci stocul încă nu se ținea. Banii și datoriile nu se schimbă. Data se poate muta sau scoate — facturile revin la analiză.",
      dateLabel: "Data începerii evidenței stocului",
      preview: (i, l, r) => `${i > 0 || l > 0 ? `Se amână: ${l} ${roPl(l, "rând", "rânduri")}` : "Nu sunt rânduri noi de amânat"}${r > 0 ? ` · revin la analiză: ${r}` : ""}`,
      previewNone: "Nu se schimbă nimic",
      apply: "Salvează",
      clear: "Scoate data",
      cancel: "Anulează",
      done: (l, r) => `Gata: rânduri amânate ${l}${r > 0 ? `, revenite la analiză ${r}` : ""}`,
    },
    rules: {
      title: (n) => `Regulile furnizorilor (${n})`,
      hint: "Aici regula se poate schimba sau scoate. Rândurile amânate de regula «Cheltuială» revin atunci la analiză.",
      colIgnored: "Amânate de regulă",
      colUpdated: "A modificat",
      change: "Schimbă",
      remove: "Scoate regula",
      ignored: (l, i) => (l > 0 ? `${l} ${roPl(l, "rând", "rânduri")} · ${i} ${roPl(i, "factură", "facturi")}` : "—"),
      empty: "Încă nu sunt reguli.",
    },
    period: (a, b) => (a === b ? a : `${a} – ${b}`),
    supplierFilter: (n) => `Furnizor: ${n}`,
    supplierFilterClear: "Toți furnizorii",
    backToReview: "← Analiza pe furnizori",
    showMore: (n) => `Arată încă ${n}`,
  },
  pay: {
    title: "Cui datorăm și ce e timpul să plătim",
    intro: "Datoria — după bancă și facturi. Sub fiecare furnizor — facturile neachitate: de cât timp așteaptă și cât de plătit.",
    tiles: { owed: "Datorăm furnizorilor", due: (t) => `De plătit (peste ${t} zile)`, overpaid: "Plătit în avans", pending: "Plăți de confirmat" },
    term: {
      label: (d) => `Termen de plată furnizori: ${d} zile`,
      edit: "Modifică",
      save: "Salvează",
      cancel: "Anulează",
      hint: "Factura mai veche decât termenul — «de plătit» aici și pe «Azi».",
      saved: "Termen salvat",
      invalid: "Introduceți un număr de zile de la 1 la 365",
    },
    chips: { all: "Toate datoriile", due: "De plătit" },
    sortDays: "Așteaptă mai mult",
    sortAmount: "Suma mai mare",
    search: "Furnizor sau IDNO",
    empty: "Nu datorăm nimănui.",
    emptyDue: "Nu sunt facturi mai vechi decât termenul.",
    owed: "Datorăm",
    oldest: (d) => `așteaptă ${d} zile`,
    days: (n) => `${n} zile`,
    dueBadge: "de plătit",
    transfer: {
      chip: (name, date) => `Cerut transfer${name ? ` · ${name}` : ""} · ${date}`,
      hint: "Un angajat a răspuns botului «E nevoie de transfer», proprietarul a verificat. Dispare când factura e achitată.",
      filter: "Cerut transfer",
      empty: "Nu sunt facturi pentru care s-a cerut transfer.",
    },
    beforeStartChip: "înainte de evidență",
    beforeStartHint: "Factură dinaintea începutului evidenței: partea neachitată a intrat în soldul inițial",
    partOf: (p, t) => `${p} din ${t}`,
    covered: {
      note: "după evidență închisă de avans — se poate plăti după factură",
      hint: "Factura nu are plăți confirmate, dar soldul o consideră achitată de o plată anterioară fără document. Dacă acea plată a fost pentru alt document (de exemplu, o factură pe hârtie), alegeți factura — ordinul va fi după facturi, pe suma întreagă. Nu intră în «de plată» și în totaluri.",
      unpaid: (s) => `neachitat ${s}`,
    },
    seemsPaid: {
      note: (d, a, doc, more) =>
        `Pare deja plătită: plata din ${d} de ${a}${doc ? ` (OP ${doc})` : ""}${more > 0 ? ` și încă ${more}` : ""} — confirmați`,
      hint: "Programul a găsit plata noastră pentru această factură, dar nimeni nu a confirmat-o încă. Confirmați — factura devine achitată. Dacă plata a fost pentru altceva, apăsați «Nu e această plată». Plătiți factura din nou doar prin «Plătește din nou».",
      chip: "pare plătită",
      confirm: "Confirmă plata",
      reject: "Nu e această plată",
      payAgain: "Plătește din nou…",
      payAgainChosen: "ales: plătește din nou",
      againTitle: (doc) => `Plătiți ${doc} din nou?`,
      againText: (d, a) =>
        `Programul a găsit plata noastră din ${d} de ${a} pentru această factură. Dacă creați ordinul, factura poate fi plătită de două ori. Alegeți doar dacă acea plată a fost pentru altceva.`,
      againConfirm: "Da, plătește din nou",
      confirmed: "Plata confirmată",
      rejected: "Sugestia respinsă",
    },
    withoutInvoice: (a) => `Încă ${a} — fără factură în listă (sold inițial sau facturi înainte de evidență)`,
    prepaid: {
      title: (n) => `Facturi neachitate cu avans la furnizor (${n})`,
      hint: "După evidență nu le datorăm acestor furnizori (au avansul nostru sau zero), dar facturile nu sunt închise de plăți confirmate. Plătiți doar dacă avansul e închis de alt document — de exemplu, o factură pe hârtie care nu e în sistem. Nu intră în totalurile de mai sus.",
      advance: (a) => `după evidență au avansul nostru ${a}`,
      zero: "după evidență nu există datorie",
    },
    noIban: "IBAN negăsit în facturi",
    copy: "Copiază rechizitele",
    copied: "Rechizitele au fost copiate",
    copyFailed: "Nu s-a putut copia",
    card: "Fișa",
    selectAll: "Alege toate facturile furnizorului",
    selected: (n, t) => `Alese: ${n} ${roPl(n, "factură", "facturi")}, suma ${t}`,
    clear: "Anulează alegerea",
    createOrders: "Creează ordine de plată în maib",
    stage4: "Etapa 4",
    details: {
      recipient: "Beneficiar",
      idno: "IDNO",
      iban: "IBAN",
      bank: "Banca",
      bic: "BIC",
      amount: "Suma",
      purpose: "Destinația",
      noIban: "negăsit în facturi",
      purposeText: (d) => `Plata conform facturii ${d}`,
    },
    pending: {
      title: "Plăți de confirmat",
      hint: "Plata noastră și factura pe care pare să o închidă. Legătura confirmată face factura achitată.",
      empty: "Nu sunt plăți de confirmat.",
      confirm: "Confirmă",
      reject: "Respinge",
      bulk: (m, n) => `Confirmă toate cu încredere ≥ ${m}% (${n})`,
      bulkTitle: (n, s) => `Confirmați ${n} ${roPl(n, "plată", "plăți")} în sumă de ${s}?`,
      bulkText: (m) => `Toate indiciile cu încredere de ${m}% și mai mult. Fiecare se verifică la fel ca la confirmarea pe rând; cele care nu trec rămân în listă.`,
      bulkApply: "Confirmă",
      threshold: "Pragul de încredere",
      confidence: (n) => `${n}%`,
      paymentOf: (a) => `plată ${a}`,
      card: "cu cardul",
      done: (d, s) => `Confirmate: ${d}${s > 0 ? ` · sărite: ${s}` : ""}`,
      rejected: "Indiciul a fost respins",
      error: "Nu a reușit. Încercați din nou.",
      showAll: (n) => `Arată toate (${n})`,
      oldTitle: (d, n) => `Vechi, până la ${d} (${n})`,
      oldWarning: (d) => `Plăți dinaintea începutului evidenței. Confirmarea va schimba soldul inițial la ${d} și datoriile curente.`,
      oldConfirmTitle: "Confirmați plata veche?",
      oldConfirmText: (d) => `Plata e dinaintea începutului evidenței: confirmarea va schimba soldul inițial la ${d}, iar «Datorăm furnizorilor» se va recalcula.`,
    },
    showMore: (n) => `Arată încă ${n}`,
  },
};

const en: typeof ru = {
  review: {
    title: "Purchase review by supplier",
    intro:
      "Answer once per supplier: what they sell us — an expense (fuel, phone, services…) or goods for stock. Whether an invoice is paid comes from the bank — not needed here.",
    progress: (i, s) => `Left to review: ${i} ${enPl(i, "invoice", "invoices")} from ${s} ${enPl(s, "supplier", "suppliers")}`,
    progressSub: (k, l, sum) => `no rule: ${k} · ${l} ${enPl(l, "line", "lines")} · ${sum}`,
    allDone: "All purchases reviewed. New invoices of suppliers with a rule are handled automatically.",
    allInvoices: "All invoices",
    search: "Supplier or IDNO",
    colSupplier: "Supplier and what they sell",
    colInvoices: "Invoices",
    colLines: "Lines",
    colSum: "Sum",
    colPeriod: "Period",
    colRule: "Rule",
    colActions: "What is it?",
    sells: "Sells:",
    noRule: "no rule",
    modes: { expense: "Expense", stock: "Stock", mixed: "Mixed" },
    expenseMenu: "Expense: …",
    expensePick: "Expense — pick a category",
    stock: "Stock",
    stockHint: (n) => (n > 0 ? `Posts right away: ${n} lines` : "Goods for stock: lines reviewed one by one"),
    mixed: "Mixed — line by line",
    mixedHint: "Opens this supplier's invoices",
    confidentChip: (n) => `ready to post: ${n}`,
    readOnly: "Read only: rules are changed by the owner.",
    confirm: {
      expenseTitle: (name, cat) => `${name}: all an expense «${cat}»?`,
      expenseText: (i, l, r) =>
        `${i} ${enPl(i, "invoice", "invoices")}, ${l} ${enPl(l, "line becomes", "lines become")} «not a stock item»${r > 0 ? `, ${r} go back to review` : ""}. New invoices of this supplier go to expenses automatically too.`,
      stockTitle: (name) => `${name}: goods for stock?`,
      stockText: (p, o, r) =>
        `${p > 0 ? `Lines with a confirmed rule: ${p} — posted to stock right away.` : "No confirmed rules yet — nothing is posted automatically."} The other lines (${Math.max(o - p, 0)}) stay for review one by one.${r > 0 ? ` ${r} ${enPl(r, "line goes", "lines go")} back to review from «expense».` : ""}`,
      mixedTitle: (name) => `${name}: mixed supplier`,
      mixedText: (r) => `Nothing is sorted automatically, review the invoices line by line.${r > 0 ? ` ${r} ${enPl(r, "line goes", "lines go")} back to review.` : ""}`,
      removeTitle: (name) => `${name}: remove the rule?`,
      removeText: (r) => (r > 0 ? `${r} ${enPl(r, "line goes", "lines go")} back to review. Stock postings do not change.` : "No lines change. Stock postings do not change."),
      undoNote: "The rule can be changed later: lines it set aside go back to review; stock postings are not undone.",
      apply: "Apply",
      cancel: "Cancel",
      loading: "Counting…",
    },
    done: {
      expense: (l, i) => `Done: ${l} ${enPl(l, "line", "lines")} in ${i} ${enPl(i, "invoice", "invoices")} — expense`,
      stock: (p) => (p > 0 ? `Done: ${p} lines posted to stock` : "Rule «Stock» saved"),
      mixed: "Rule «Mixed» saved",
      removed: (r) => (r > 0 ? `Rule removed, ${r} lines back to review` : "Rule removed"),
    },
    error: "That did not work. Please try again.",
    cutoff: {
      button: "Before stock accounting…",
      buttonSet: (d) => `All before ${d} — before stock accounting`,
      state: (d, i) => `Before stock accounting: all before ${d} (${i} ${enPl(i, "invoice", "invoices")} set aside)`,
      title: "All before a date — before stock accounting (not reviewed)",
      text: "Invoices issued before this date are not sorted into stock: stock was not kept then. Money and debts do not change. The date can be moved or cleared — the invoices come back to review.",
      dateLabel: "Stock accounting start date",
      preview: (i, l, r) => `${i > 0 || l > 0 ? `Set aside: ${l} ${enPl(l, "line", "lines")}` : "No new lines set aside"}${r > 0 ? ` · back to review: ${r}` : ""}`,
      previewNone: "Nothing changes",
      apply: "Save",
      clear: "Clear the date",
      cancel: "Cancel",
      done: (l, r) => `Done: ${l} lines set aside${r > 0 ? `, ${r} back to review` : ""}`,
    },
    rules: {
      title: (n) => `Supplier rules (${n})`,
      hint: "Change or remove a rule here. Lines set aside by an «Expense» rule then go back to review.",
      colIgnored: "Set aside by the rule",
      colUpdated: "Changed by",
      change: "Change",
      remove: "Remove the rule",
      ignored: (l, i) => (l > 0 ? `${l} ${enPl(l, "line", "lines")} · ${i} ${enPl(i, "invoice", "invoices")}` : "—"),
      empty: "No rules yet.",
    },
    period: (a, b) => (a === b ? a : `${a} – ${b}`),
    supplierFilter: (n) => `Supplier: ${n}`,
    supplierFilterClear: "All suppliers",
    backToReview: "← Review by supplier",
    showMore: (n) => `Show ${n} more`,
  },
  pay: {
    title: "Who we owe and what to pay now",
    intro: "The debt comes from the bank and the invoices. Under each supplier — the unpaid invoices: how long they wait and how much to pay.",
    tiles: { owed: "We owe suppliers", due: (t) => `Time to pay (over ${t} days)`, overpaid: "Paid in advance", pending: "Payments to confirm" },
    term: {
      label: (d) => `Supplier payment term: ${d} days`,
      edit: "Change",
      save: "Save",
      cancel: "Cancel",
      hint: "An invoice older than the term is «time to pay» here and on «Today».",
      saved: "Term saved",
      invalid: "Enter a number of days from 1 to 365",
    },
    chips: { all: "All debts", due: "Time to pay" },
    sortDays: "Waiting longest",
    sortAmount: "Largest sum",
    search: "Supplier or IDNO",
    empty: "We owe nobody.",
    emptyDue: "No invoices older than the payment term.",
    owed: "We owe",
    oldest: (d) => `waiting ${d} days`,
    days: (n) => `${n} ${enPl(n, "day", "days")}`,
    dueBadge: "time to pay",
    transfer: {
      chip: (name, date) => `Transfer requested${name ? ` · ${name}` : ""} · ${date}`,
      hint: "A staff member told the bot «Bank transfer needed», the owner checked it. Disappears once the invoice is paid.",
      filter: "Transfer requested",
      empty: "No invoices with a transfer request.",
    },
    beforeStartChip: "before start",
    beforeStartHint: "Invoice before the accounting start: its unpaid part is in the opening balance",
    partOf: (p, t) => `${p} of ${t}`,
    covered: {
      note: "closed by an advance in the books — can be paid by invoice",
      hint: "No confirmed payments on this invoice, but the balance counts it as paid by an earlier payment of ours without a document. If that payment was for another document (e.g. a paper invoice), select the invoice — the order goes by invoices, in full. Not in «to pay» or the totals.",
      unpaid: (s) => `unpaid ${s}`,
    },
    seemsPaid: {
      note: (d, a, doc, more) =>
        `Seems paid already: payment of ${d} for ${a}${doc ? ` (order ${doc})` : ""}${more > 0 ? ` and ${more} more` : ""} — confirm it`,
      hint: "The program found our payment for this invoice, but nobody has confirmed it yet. Confirm it and the invoice becomes paid. If the payment was for something else, press «Not this payment». Pay the invoice again only through «Pay again».",
      chip: "seems paid",
      confirm: "Confirm payment",
      reject: "Not this payment",
      payAgain: "Pay again…",
      payAgainChosen: "chosen: pay again",
      againTitle: (doc) => `Pay ${doc} again?`,
      againText: (d, a) =>
        `The program found our payment of ${d} for ${a} for this invoice. Creating an order may pay the invoice twice. Choose this only if that payment was for something else.`,
      againConfirm: "Yes, pay again",
      confirmed: "Payment confirmed",
      rejected: "Suggestion rejected",
    },
    withoutInvoice: (a) => `Another ${a} — without a listed invoice (opening balance or invoices before the start date)`,
    prepaid: {
      title: (n) => `Unpaid invoices while the supplier holds our advance (${n})`,
      hint: "By the books we owe these suppliers nothing (they hold our advance, or zero), but these invoices are not closed by confirmed payments. Pay only if the advance is closed by another document — e.g. a paper invoice missing from the system. Not in the totals above.",
      advance: (a) => `by the books they hold our advance of ${a}`,
      zero: "by the books no debt",
    },
    noIban: "IBAN not found in the invoices",
    copy: "Copy bank details",
    copied: "Bank details copied",
    copyFailed: "Could not copy",
    card: "Card",
    selectAll: "Select all invoices of the supplier",
    selected: (n, t) => `Selected: ${n} ${enPl(n, "invoice", "invoices")}, total ${t}`,
    clear: "Clear selection",
    createOrders: "Create payment orders in maib",
    stage4: "Stage 4",
    details: {
      recipient: "Recipient",
      idno: "IDNO",
      iban: "IBAN",
      bank: "Bank",
      bic: "BIC",
      amount: "Amount",
      purpose: "Purpose",
      noIban: "not found in the invoices",
      purposeText: (d) => `Plata conform facturii ${d}`,
    },
    pending: {
      title: "Payments to confirm",
      hint: "Our payment and the invoice it seems to close. A confirmed link marks the invoice paid.",
      empty: "No payments to confirm.",
      confirm: "Confirm",
      reject: "Reject",
      bulk: (m, n) => `Confirm all with confidence ≥ ${m}% (${n})`,
      bulkTitle: (n, s) => `Confirm ${n} ${enPl(n, "payment", "payments")} for ${s}?`,
      bulkText: (m) => `Every suggestion with confidence ${m}% or more. Each is checked as when confirmed one by one; those that fail stay in the list.`,
      bulkApply: "Confirm",
      threshold: "Confidence threshold",
      confidence: (n) => `${n}%`,
      paymentOf: (a) => `payment ${a}`,
      card: "by card",
      done: (d, s) => `Confirmed: ${d}${s > 0 ? ` · skipped: ${s}` : ""}`,
      rejected: "Suggestion rejected",
      error: "That did not work. Please try again.",
      showAll: (n) => `Show all (${n})`,
      oldTitle: (d, n) => `Old, before ${d} (${n})`,
      oldWarning: (d) => `Payments before the accounting start. Confirming changes the opening balance on ${d} and the current debts.`,
      oldConfirmTitle: "Confirm an old payment?",
      oldConfirmText: (d) => `The payment is before the accounting start: confirming changes the opening balance on ${d} and «We owe suppliers» is recalculated.`,
    },
    showMore: (n) => `Show ${n} more`,
  },
};

const ALL: Record<Locale, typeof ru> = { ru, ro, en };

export function getSupplierReviewLabels(locale: Locale): SupplierReviewLabels {
  return (ALL[locale] ?? ru).review;
}

export function getPayablesLabels(locale: Locale): PayablesLabels {
  return (ALL[locale] ?? ru).pay;
}
