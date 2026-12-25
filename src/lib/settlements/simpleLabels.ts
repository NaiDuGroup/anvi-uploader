/**
 * Plain-language labels for «Кто кому должен», grouped «Проверить» and the
 * card statement (ru / ro / en). Written for an owner, not an accountant.
 */
import type { Locale } from "@/lib/i18n/types";
import { countEn, countRo, countRu } from "./plural";
import type { DebtSort, FirmCheckGroup, WhoBlockKey, WhoPart } from "./simple";
import type { CheckSignal, CheckType, LedgerEntryKind } from "./types";

type Amt = (n: number) => string;

export interface SimpleLabels {
  viewWho: string;
  who: {
    hint: string;
    totalLine: (theyOwe: string, weOwe: string) => string;
    search: string;
    blocks: Record<WhoBlockKey, string>;
    blockHints: Record<WhoBlockKey, string>;
    firms: (n: number) => string;
    sort: Record<DebtSort, string>;
    sortTitle: string;
    /** One piece of the sentence, e.g. «Мы выставили 1 904». */
    part: (p: WhoPart, amt: Amt) => string;
    /** The bold end of the sentence, e.g. «должны нам 1 742». */
    result: Record<WhoBlockKey, (amount: string) => string>;
    since: (date: string, days: number) => string;
    badgeAccountant: string;
    badgeAccountantHint: string;
    empty: string;
    showMore: (n: number) => string;
    openCard: string;
  };
  checks: {
    helpTitle: string;
    help: string;
    firmsAndIssues: (firms: number, issues: number) => string;
    noFirm: string;
    meaningLabel: string;
    todoLabel: string;
    meaning: Record<CheckType, string>;
    todo: Record<CheckType, string>;
    primary: Record<CheckType, string>;
    chips: Record<CheckType, string>;
    ask: string;
    withAccountant: (n: number) => string;
    openQuestion: string;
    atStake: (money: string) => string;
    issues: (n: number) => string;
    draftTitle: (name: string) => string;
    draftIntro: (name: string, idno: string | null) => string;
    draftQuestion: string;
  };
  card: {
    since: (date: string, days: number) => string;
    verdict: (state: WhoBlockKey | "settled", amount: string) => string;
    colInvoice: string;
    colInvoiceHint: string;
    colPayment: string;
    colPaymentHint: string;
    colBalanceHint: string;
    invoiceOurs: string;
    invoiceTheirs: string;
    /** Storno / correction (negative invoice): «наше сторно» / «их сторно». */
    stornoOurs: string;
    stornoTheirs: string;
    paymentTheirs: string;
    paymentOurs: string;
    turnoverInvoices: (ours: string, theirs: string) => string;
    turnoverPayments: (fromThem: string, fromUs: string) => string;
    csv: string;
    csvHeader: [string, string, string, string, string, string, string, string];
    csvOpening: string;
  };
}

// ─── RU ──────────────────────────────────────────────────────────────────────

const RU: SimpleLabels = {
  viewWho: "Кто кому должен",
  who: {
    hint: "Все фирмы, с которыми расчёты не закрыты. Нажмите на строку — откроется карточка фирмы с актом сверки.",
    totalLine: (a, b) => `Итого: нам должны ${a}, мы должны ${b}`,
    search: "Поиск по названию или IDNO",
    blocks: {
      they_owe: "Нам должны",
      we_owe: "Мы должны",
      we_overpaid: "Мы переплатили (аванс у поставщика)",
      they_overpaid: "Нам переплатили (аванс клиента)",
    },
    blockHints: {
      they_owe: "Клиенты, которым мы выставили фактуры, а они заплатили меньше.",
      we_owe: "Поставщики, которые выставили нам фактуры, а мы заплатили меньше.",
      we_overpaid: "Мы заплатили поставщику больше, чем он выставил фактур: аванс или не хватает их фактуры.",
      they_overpaid: "Клиент заплатил больше, чем мы выставили фактур: аванс или мы не выставили фактуру.",
    },
    firms: (n) => countRu(n, "фирма", "фирмы", "фирм"),
    sort: { amount: "По сумме", age: "По сроку" },
    sortTitle: "Порядок",
    part: (p, amt) => {
      switch (p.kind) {
        case "opening":
          return p.amount > 0 ? `Входящее сальдо: долг нам ${amt(p.amount)}` : `Входящее сальдо: наш долг ${amt(-p.amount)}`;
        case "we_invoiced":
          return `Мы выставили ${amt(p.amount)}`;
        case "they_paid":
          return `Они заплатили ${amt(p.amount)}`;
        case "they_invoiced":
          return `Нам выставили ${amt(p.amount)}`;
        case "we_paid":
          return `Мы заплатили ${amt(p.amount)}`;
        case "we_paid_cash":
          return `наличными ${amt(p.amount)}`;
      }
    },
    result: {
      they_owe: (a) => `должны нам ${a}`,
      we_owe: (a) => `мы должны ${a}`,
      we_overpaid: (a) => `наша переплата ${a}`,
      they_overpaid: (a) => `их переплата ${a}`,
    },
    since: (d, days) => `с ${d} (${days} дн.)`,
    badgeAccountant: "у бухгалтера",
    badgeAccountantHint: "По этой фирме уже есть открытый вопрос бухгалтеру",
    empty: "Никого нет.",
    showMore: (n) => `Показать ещё ${n}`,
    openCard: "Открыть карточку",
  },
  checks: {
    helpTitle: "Как работать с этим списком",
    help:
      "Здесь фирмы, где цифры выглядят странно. Начните сверху — там больше всего денег. В каждой карточке написано, что случилось и что сделать; синяя кнопка ведёт туда, где это исправляется. Если всё в порядке — нажмите «Проверено», подсказка спрячется. Если непонятно — «Спросить бухгалтера»: вопрос заполнится сам, фирма уйдёт вниз в «Уже у бухгалтера».",
    firmsAndIssues: (f, i) => `${countRu(f, "фирма", "фирмы", "фирм")} · ${countRu(i, "проблема", "проблемы", "проблем")}`,
    noFirm: "Без фирмы (покупки картой)",
    meaningLabel: "Что это значит",
    todoLabel: "Что сделать",
    meaning: {
      duplicate_sale: "Мы выставили этой фирме две одинаковые фактуры, а денег пришло только за одну.",
      payment_without_invoice: "Клиент заплатил, а нашей фактуры на эти деньги нет.",
      supplier_overpaid: "Мы заплатили поставщику больше, чем он выставил фактур: это аванс или у нас нет их фактуры.",
      duplicate_payment: "Одну и ту же сумму мы, похоже, заплатили два раза.",
      supplier_unpaid: "Фактура поставщика старше срока оплаты поставщикам, а оплаты к ней нет.",
      payment_unmatched: "Мы перевели деньги поставщику, но платёж не привязан ни к одной его фактуре.",
      card_unattributed: "Покупки картой не отнесены ни к поставщику, ни к «не поставщик».",
      low_confidence_sales: "Программа сама связала оплату клиента с нашей фактурой, но не уверена в этом.",
      vat_anomaly: "В фактуре странный НДС — возможно, ошибка в документе.",
      receipt_and_bank: "Фактуру оплатили на месте чеком и ещё переводом — возможно, дважды.",
      over_allocated: "К фактуре привязано больше денег, чем её сумма.",
      stale_link: "Старая привязка платежа больше не действует: платёж или фактура изменились.",
      receipt_early: "В нашей фактуре написано, что её оплатили чеком (B/f), но чек выбит намного раньше фактуры — возможно, вписан чек от другой продажи.",
      receipt_shared: "Один и тот же чек (B/f) вписан в несколько наших фактур — одной оплатой закрыто несколько фактур.",
      paper_like_efactura: "Бумажная накладная и e-Factura того же поставщика на ту же сумму с датами рядом — похоже, одна поставка введена дважды.",
    },
    todo: {
      duplicate_sale: "Откройте обе фактуры. Если это дубль — сторнируйте одну в e-Factura. Если работ было две — «Проверено».",
      payment_without_invoice: "Выставьте фактуру на эти деньги или спросите бухгалтера, к чему относится платёж.",
      supplier_overpaid: "Попросите у поставщика недостающую фактуру или возврат. Если это аванс под заказ — «Проверено».",
      duplicate_payment: "Проверьте оба платежа. Если заплатили дважды — попросите вернуть или зачесть в следующий заказ.",
      supplier_unpaid: "Если не платили — оплатите. Если платили — привяжите платёж к этой фактуре.",
      payment_unmatched: "Привяжите платёж к фактуре. Если фактуры нет — попросите её у поставщика или спросите бухгалтера.",
      card_unattributed: "Разберите покупки: укажите поставщика или «Не поставщик».",
      low_confidence_sales: "Откройте акт сверки клиента и подтвердите или исправьте связь оплаты с фактурой.",
      vat_anomaly: "Покажите фактуру бухгалтеру; если ошибка — исправьте её в e-Factura.",
      receipt_and_bank: "Сверьте чек и перевод. Если заплатили дважды — попросите вернуть.",
      over_allocated: "Отвяжите лишний платёж и привяжите его к другой фактуре.",
      stale_link: "Отвяжите старую связь и, если нужно, привяжите платёж заново.",
      receipt_early: "Сверьте чек с фактурой. Если чек от другой продажи — попросите бухгалтера исправить фактуру в e-Factura, тогда оплату можно будет привязать. Если всё верно — «Проверено».",
      receipt_shared: "Если чек действительно оплатил все эти фактуры (суммы сходятся) — «Проверено». Если нет — попросите бухгалтера исправить фактуру; настоящую оплату ищите в «Деньги без фактуры».",
      paper_like_efactura: "Сравните фото бумажной накладной с e-Factura. Если это одна поставка — удалите бумажную накладную в карточке поставщика; если разные — «Проверено».",
    },
    primary: {
      duplicate_sale: "Открыть обе фактуры",
      payment_without_invoice: "Открыть акт сверки",
      supplier_overpaid: "Открыть акт сверки",
      duplicate_payment: "Открыть платежи",
      supplier_unpaid: "Оплатить или привязать",
      payment_unmatched: "Привязать к фактуре",
      card_unattributed: "Разобрать покупки картой",
      low_confidence_sales: "Подтвердить привязку",
      vat_anomaly: "Открыть фактуру",
      receipt_and_bank: "Открыть платежи",
      over_allocated: "Исправить привязку",
      stale_link: "Исправить привязку",
      receipt_early: "Открыть акт сверки",
      receipt_shared: "Открыть акт сверки",
      paper_like_efactura: "Открыть карточку",
    },
    chips: {
      duplicate_sale: "Возможный дубль фактуры",
      payment_without_invoice: "Деньги клиента без фактуры",
      supplier_overpaid: "Заплатили вперёд поставщику",
      duplicate_payment: "Заплатили дважды",
      supplier_unpaid: "Мы не оплатили поставщику",
      payment_unmatched: "Наш платёж без фактуры",
      card_unattributed: "Карта: не разобрано",
      low_confidence_sales: "Оплата клиента: подтвердить",
      vat_anomaly: "Странный НДС",
      receipt_and_bank: "Чек + перевод",
      over_allocated: "Привязано лишнее",
      stale_link: "Старая привязка",
      receipt_early: "Чек раньше фактуры",
      receipt_shared: "Один чек на две фактуры",
      paper_like_efactura: "Бумажная похожа на e-Factura",
    },
    ask: "Спросить бухгалтера",
    withAccountant: (n) => `Уже у бухгалтера (${n})`,
    openQuestion: "Открыть вопрос",
    atStake: (m) => `всего ${m}`,
    issues: (n) => countRu(n, "проблема", "проблемы", "проблем"),
    draftTitle: (name) => `${name}: расхождения в расчётах`,
    draftIntro: (name, idno) => `Программа нашла по фирме ${name}${idno ? ` (IDNO ${idno})` : ""}:`,
    draftQuestion: "Что здесь не так и что нам сделать: ничего, выставить/сторнировать фактуру, оплатить или попросить возврат?",
  },
  card: {
    since: (d, days) => `с ${d} · ${days} дн.`,
    verdict: (st, a) =>
      ({
        they_owe: `Они должны нам ${a}`,
        we_owe: `Мы должны им ${a}`,
        we_overpaid: `Мы переплатили им ${a} (аванс у поставщика)`,
        they_overpaid: `Они переплатили нам ${a} (аванс клиента)`,
        settled: "Расчёты закрыты — никто никому не должен",
      })[st],
    colInvoice: "Фактура",
    colInvoiceHint: "наша им / их нам",
    colPayment: "Оплата",
    colPaymentHint: "от них / от нас",
    colBalanceHint: "+ нам должны, − мы должны",
    invoiceOurs: "мы выставили",
    invoiceTheirs: "нам выставили",
    stornoOurs: "наше сторно",
    stornoTheirs: "их сторно",
    paymentTheirs: "от них",
    paymentOurs: "от нас",
    turnoverInvoices: (o, t) => `мы выставили ${o} · нам выставили ${t}`,
    turnoverPayments: (f, u) => `от них ${f} · от нас ${u}`,
    csv: "Скачать акт сверки (CSV)",
    csvHeader: ["Дата", "Документ", "Вид", "Мы выставили", "Нам выставили", "Оплата от них", "Оплата от нас", "Остаток (+ нам должны)"],
    csvOpening: "Начальное сальдо",
  },
};

// ─── RO ──────────────────────────────────────────────────────────────────────

const RO: SimpleLabels = {
  viewWho: "Cine cui datorează",
  who: {
    hint: "Toate firmele cu care decontările nu sunt închise. Apăsați pe rând — se deschide fișa firmei cu actul de verificare.",
    totalLine: (a, b) => `Total: ni se datorează ${a}, datorăm ${b}`,
    search: "Căutare după nume sau IDNO",
    blocks: {
      they_owe: "Ni se datorează",
      we_owe: "Datorăm noi",
      we_overpaid: "Am plătit în plus (avans la furnizor)",
      they_overpaid: "Ne-au plătit în plus (avans de la client)",
    },
    blockHints: {
      they_owe: "Clienți cărora le-am emis facturi, iar ei au plătit mai puțin.",
      we_owe: "Furnizori care ne-au emis facturi, iar noi am plătit mai puțin.",
      we_overpaid: "Am plătit furnizorului mai mult decât a facturat: avans sau lipsește factura lor.",
      they_overpaid: "Clientul a plătit mai mult decât am facturat: avans sau nu am emis factura.",
    },
    firms: (n) => countRo(n, "firmă", "firme"),
    sort: { amount: "După sumă", age: "După vechime" },
    sortTitle: "Ordine",
    part: (p, amt) => {
      switch (p.kind) {
        case "opening":
          return p.amount > 0 ? `Sold de intrare: ni se datorează ${amt(p.amount)}` : `Sold de intrare: datorăm ${amt(-p.amount)}`;
        case "we_invoiced":
          return `Am facturat ${amt(p.amount)}`;
        case "they_paid":
          return `Au plătit ${amt(p.amount)}`;
        case "they_invoiced":
          return `Ne-au facturat ${amt(p.amount)}`;
        case "we_paid":
          return `Am plătit ${amt(p.amount)}`;
        case "we_paid_cash":
          return `în numerar ${amt(p.amount)}`;
      }
    },
    result: {
      they_owe: (a) => `ne datorează ${a}`,
      we_owe: (a) => `datorăm ${a}`,
      we_overpaid: (a) => `plată în plus de la noi ${a}`,
      they_overpaid: (a) => `plată în plus de la ei ${a}`,
    },
    since: (d, days) => `din ${d} (${days} zile)`,
    badgeAccountant: "la contabil",
    badgeAccountantHint: "Pentru această firmă există deja o întrebare deschisă către contabil",
    empty: "Nimeni.",
    showMore: (n) => `Arată încă ${n}`,
    openCard: "Deschide fișa",
  },
  checks: {
    helpTitle: "Cum se lucrează cu această listă",
    help:
      "Aici sunt firmele la care cifrele arată ciudat. Începeți de sus — acolo sunt cei mai mulți bani. Fiecare fișă spune ce s-a întâmplat și ce trebuie făcut; butonul albastru duce acolo unde se corectează. Dacă totul e în regulă — apăsați «Verificat», indiciul se ascunde. Dacă nu e clar — «Întreabă contabilul»: întrebarea se completează singură, iar firma coboară în «Deja la contabil».",
    firmsAndIssues: (f, i) => `${countRo(f, "firmă", "firme")} · ${countRo(i, "problemă", "probleme")}`,
    noFirm: "Fără firmă (cumpărături cu cardul)",
    meaningLabel: "Ce înseamnă",
    todoLabel: "Ce de făcut",
    meaning: {
      duplicate_sale: "Am emis acestei firme două facturi identice, dar banii au venit doar pentru una.",
      payment_without_invoice: "Clientul a plătit, dar nu avem factură pentru acești bani.",
      supplier_overpaid: "Am plătit furnizorului mai mult decât a facturat: e avans sau ne lipsește factura lor.",
      duplicate_payment: "Se pare că am plătit aceeași sumă de două ori.",
      supplier_unpaid: "Factura furnizorului e mai veche decât termenul de plată, iar plata lipsește.",
      payment_unmatched: "Am transferat bani furnizorului, dar plata nu e legată de nicio factură a lui.",
      card_unattributed: "Cumpărăturile cu cardul nu sunt atribuite nici unui furnizor, nici la «nu e furnizor».",
      low_confidence_sales: "Programul a legat singur plata clientului de factura noastră, dar nu e sigur.",
      vat_anomaly: "Factura are un TVA ciudat — posibil o greșeală în document.",
      receipt_and_bank: "Factura a fost achitată pe loc cu bon și încă prin transfer — posibil de două ori.",
      over_allocated: "De factură sunt legați mai mulți bani decât suma ei.",
      stale_link: "O legătură veche a plății nu mai e valabilă: plata sau factura s-au schimbat.",
      receipt_early: "Factura noastră spune că a fost achitată cu bon fiscal (B/f), dar bonul e cu mult înaintea facturii — poate e bonul altei vânzări.",
      receipt_shared: "Același bon fiscal (B/f) e scris în mai multe facturi ale noastre — o plată închide mai multe facturi.",
      paper_like_efactura: "O factură pe hârtie și o e-Factura ale aceluiași furnizor, aceeași sumă, date apropiate — pare aceeași livrare introdusă de două ori.",
    },
    todo: {
      duplicate_sale: "Deschideți ambele facturi. Dacă e dublură — stornați una în e-Factura. Dacă au fost două lucrări — «Verificat».",
      payment_without_invoice: "Emiteți factura pentru acești bani sau întrebați contabilul de ce e plata.",
      supplier_overpaid: "Cereți furnizorului factura lipsă sau returnarea banilor. Dacă e avans pentru o comandă — «Verificat».",
      duplicate_payment: "Verificați ambele plăți. Dacă am plătit de două ori — cereți returnarea sau compensarea în comanda următoare.",
      supplier_unpaid: "Dacă nu am plătit — plătiți. Dacă am plătit — legați plata de această factură.",
      payment_unmatched: "Legați plata de factură. Dacă factura lipsește — cereți-o furnizorului sau întrebați contabilul.",
      card_unattributed: "Repartizați cumpărăturile: alegeți furnizorul sau «Nu e furnizor».",
      low_confidence_sales: "Deschideți actul de verificare al clientului și confirmați sau corectați legătura plății cu factura.",
      vat_anomaly: "Arătați factura contabilului; dacă e greșeală — corectați-o în e-Factura.",
      receipt_and_bank: "Comparați bonul și transferul. Dacă am plătit de două ori — cereți returnarea.",
      over_allocated: "Dezlegați plata în plus și legați-o de altă factură.",
      stale_link: "Dezlegați legătura veche și, dacă e nevoie, legați plata din nou.",
      receipt_early: "Comparați bonul cu factura. Dacă bonul e de la altă vânzare — rugați contabilul să corecteze factura în e-Factura. Dacă totul e corect — «Verificat».",
      receipt_shared: "Dacă bonul a achitat într-adevăr toate facturile (sumele se potrivesc) — «Verificat». Dacă nu — rugați contabilul să corecteze factura; plata reală căutați-o în «Bani fără factură».",
      paper_like_efactura: "Comparați poza facturii pe hârtie cu e-Factura. Dacă e aceeași livrare — ștergeți factura pe hârtie din fișa furnizorului; dacă nu — «Verificat».",
    },
    primary: {
      duplicate_sale: "Deschide ambele facturi",
      payment_without_invoice: "Deschide actul de verificare",
      supplier_overpaid: "Deschide actul de verificare",
      duplicate_payment: "Deschide plățile",
      supplier_unpaid: "Plătește sau leagă",
      payment_unmatched: "Leagă de factură",
      card_unattributed: "Repartizează cumpărăturile cu cardul",
      low_confidence_sales: "Confirmă legătura",
      vat_anomaly: "Deschide factura",
      receipt_and_bank: "Deschide plățile",
      over_allocated: "Corectează legătura",
      stale_link: "Corectează legătura",
      receipt_early: "Deschide actul de verificare",
      receipt_shared: "Deschide actul de verificare",
      paper_like_efactura: "Deschide fișa",
    },
    chips: {
      duplicate_sale: "Posibilă factură dublă",
      payment_without_invoice: "Bani de la client fără factură",
      supplier_overpaid: "Plătit în avans furnizorului",
      duplicate_payment: "Plătit de două ori",
      supplier_unpaid: "Nu am plătit furnizorului",
      payment_unmatched: "Plata noastră fără factură",
      card_unattributed: "Card: nerepartizat",
      low_confidence_sales: "Plată client: de confirmat",
      vat_anomaly: "TVA ciudat",
      receipt_and_bank: "Bon + transfer",
      over_allocated: "Legat în plus",
      stale_link: "Legătură veche",
      receipt_early: "Bon fiscal înaintea facturii",
      receipt_shared: "Un bon pe două facturi",
      paper_like_efactura: "Hârtie ca e-Factura",
    },
    ask: "Întreabă contabilul",
    withAccountant: (n) => `Deja la contabil (${n})`,
    openQuestion: "Deschide întrebarea",
    atStake: (m) => `total ${m}`,
    issues: (n) => countRo(n, "problemă", "probleme"),
    draftTitle: (name) => `${name}: neconcordanțe în decontări`,
    draftIntro: (name, idno) => `Programul a găsit la firma ${name}${idno ? ` (IDNO ${idno})` : ""}:`,
    draftQuestion: "Ce nu e în regulă aici și ce trebuie să facem: nimic, să emitem/stornăm o factură, să plătim sau să cerem returnarea?",
  },
  card: {
    since: (d, days) => `din ${d} · ${days} zile`,
    verdict: (st, a) =>
      ({
        they_owe: `Ne datorează ${a}`,
        we_owe: `Le datorăm ${a}`,
        we_overpaid: `Le-am plătit în plus ${a} (avans la furnizor)`,
        they_overpaid: `Ne-au plătit în plus ${a} (avans de la client)`,
        settled: "Decontările sunt închise — nimeni nu datorează nimic",
      })[st],
    colInvoice: "Factură",
    colInvoiceHint: "a noastră / a lor",
    colPayment: "Plată",
    colPaymentHint: "de la ei / de la noi",
    colBalanceHint: "+ ni se datorează, − datorăm",
    invoiceOurs: "am facturat",
    invoiceTheirs: "ne-au facturat",
    stornoOurs: "stornarea noastră",
    stornoTheirs: "stornarea lor",
    paymentTheirs: "de la ei",
    paymentOurs: "de la noi",
    turnoverInvoices: (o, t) => `am facturat ${o} · ne-au facturat ${t}`,
    turnoverPayments: (f, u) => `de la ei ${f} · de la noi ${u}`,
    csv: "Descarcă actul de verificare (CSV)",
    csvHeader: ["Data", "Document", "Tip", "Am facturat", "Ne-au facturat", "Plată de la ei", "Plată de la noi", "Sold (+ ni se datorează)"],
    csvOpening: "Sold inițial",
  },
};

// ─── EN ──────────────────────────────────────────────────────────────────────

const EN: SimpleLabels = {
  viewWho: "Who owes whom",
  who: {
    hint: "Every company we are not settled with. Tap a row to open its card with the reconciliation statement.",
    totalLine: (a, b) => `Total: owed to us ${a}, we owe ${b}`,
    search: "Search by name or IDNO",
    blocks: {
      they_owe: "Owed to us",
      we_owe: "We owe",
      we_overpaid: "We overpaid (advance with a supplier)",
      they_overpaid: "Overpaid to us (client advance)",
    },
    blockHints: {
      they_owe: "Clients we invoiced who paid less.",
      we_owe: "Suppliers who invoiced us and we paid less.",
      we_overpaid: "We paid a supplier more than they invoiced: an advance or their invoice is missing.",
      they_overpaid: "A client paid more than we invoiced: an advance or we have not invoiced yet.",
    },
    firms: (n) => countEn(n, "company", "companies"),
    sort: { amount: "By amount", age: "By age" },
    sortTitle: "Order",
    part: (p, amt) => {
      switch (p.kind) {
        case "opening":
          return p.amount > 0 ? `Opening balance: owed to us ${amt(p.amount)}` : `Opening balance: we owe ${amt(-p.amount)}`;
        case "we_invoiced":
          return `We invoiced ${amt(p.amount)}`;
        case "they_paid":
          return `They paid ${amt(p.amount)}`;
        case "they_invoiced":
          return `They invoiced us ${amt(p.amount)}`;
        case "we_paid":
          return `We paid ${amt(p.amount)}`;
        case "we_paid_cash":
          return `in cash ${amt(p.amount)}`;
      }
    },
    result: {
      they_owe: (a) => `they owe ${a}`,
      we_owe: (a) => `we owe ${a}`,
      we_overpaid: (a) => `our overpayment ${a}`,
      they_overpaid: (a) => `their overpayment ${a}`,
    },
    since: (d, days) => `since ${d} (${days} d)`,
    badgeAccountant: "with accountant",
    badgeAccountantHint: "There is already an open question to the accountant about this company",
    empty: "Nobody.",
    showMore: (n) => `Show ${n} more`,
    openCard: "Open card",
  },
  checks: {
    helpTitle: "How to work with this list",
    help:
      "These are companies whose numbers look odd. Start at the top — that is where the most money is. Each card says what happened and what to do; the blue button takes you to where it is fixed. If all is fine — press «Checked» and the hint hides. If unclear — «Ask the accountant»: the question fills itself in and the company moves down to «Already with the accountant».",
    firmsAndIssues: (f, i) => `${countEn(f, "company", "companies")} · ${countEn(i, "issue", "issues")}`,
    noFirm: "No company (card purchases)",
    meaningLabel: "What it means",
    todoLabel: "What to do",
    meaning: {
      duplicate_sale: "We sent this company two identical invoices, but money came for only one.",
      payment_without_invoice: "The client paid, but we have no invoice for that money.",
      supplier_overpaid: "We paid the supplier more than they invoiced: an advance or their invoice is missing.",
      duplicate_payment: "We seem to have paid the same amount twice.",
      supplier_unpaid: "The supplier invoice is older than the supplier payment term and there is no payment for it.",
      payment_unmatched: "We sent money to the supplier, but the payment is not linked to any of their invoices.",
      card_unattributed: "Card purchases are assigned neither to a supplier nor to «not a supplier».",
      low_confidence_sales: "The program linked a client payment to our invoice by itself but is not sure.",
      vat_anomaly: "The invoice has odd VAT — possibly a mistake in the document.",
      receipt_and_bank: "The invoice was paid on the spot by receipt and also by transfer — possibly twice.",
      over_allocated: "More money is linked to the invoice than its total.",
      stale_link: "An old payment link no longer applies: the payment or the invoice changed.",
      receipt_early: "Our invoice says it was paid by a fiscal receipt (B/f), but the receipt is much older than the invoice — maybe it belongs to another sale.",
      receipt_shared: "The same fiscal receipt (B/f) is written on several of our invoices — one payment closes several invoices.",
      paper_like_efactura: "A paper invoice and an e-Factura of the same supplier, same total, close dates — looks like one delivery entered twice.",
    },
    todo: {
      duplicate_sale: "Open both invoices. If it is a duplicate — cancel one in e-Factura. If there were two jobs — «Checked».",
      payment_without_invoice: "Issue an invoice for that money or ask the accountant what the payment is for.",
      supplier_overpaid: "Ask the supplier for the missing invoice or a refund. If it is an advance for an order — «Checked».",
      duplicate_payment: "Check both payments. If we paid twice — ask for a refund or an offset on the next order.",
      supplier_unpaid: "If we did not pay — pay. If we did — link the payment to this invoice.",
      payment_unmatched: "Link the payment to an invoice. If there is none — ask the supplier for it or ask the accountant.",
      card_unattributed: "Sort the purchases: pick the supplier or «Not a supplier».",
      low_confidence_sales: "Open the client's statement and confirm or fix the payment-to-invoice link.",
      vat_anomaly: "Show the invoice to the accountant; if it is wrong — correct it in e-Factura.",
      receipt_and_bank: "Compare the receipt and the transfer. If we paid twice — ask for a refund.",
      over_allocated: "Unlink the extra payment and link it to another invoice.",
      stale_link: "Remove the old link and relink the payment if needed.",
      receipt_early: "Compare the receipt with the invoice. If it belongs to another sale, ask the accountant to fix the invoice in e-Factura. If all is right — «Checked».",
      receipt_shared: "If the receipt really paid all these invoices (the amounts add up) — «Checked». If not, ask the accountant to fix the invoice; look for the real payment in «Money without an invoice».",
      paper_like_efactura: "Compare the paper invoice photo with the e-Factura. If it is one delivery, delete the paper invoice on the supplier card; if not — «Checked».",
    },
    primary: {
      duplicate_sale: "Open both invoices",
      payment_without_invoice: "Open the statement",
      supplier_overpaid: "Open the statement",
      duplicate_payment: "Open payments",
      supplier_unpaid: "Pay or link",
      payment_unmatched: "Link to an invoice",
      card_unattributed: "Sort card purchases",
      low_confidence_sales: "Confirm the link",
      vat_anomaly: "Open the invoice",
      receipt_and_bank: "Open payments",
      over_allocated: "Fix the link",
      stale_link: "Fix the link",
      receipt_early: "Open the statement",
      receipt_shared: "Open the statement",
      paper_like_efactura: "Open card",
    },
    chips: {
      duplicate_sale: "Possible duplicate invoice",
      payment_without_invoice: "Client money without invoice",
      supplier_overpaid: "Paid a supplier ahead",
      duplicate_payment: "Paid twice",
      supplier_unpaid: "We did not pay a supplier",
      payment_unmatched: "Our payment without invoice",
      card_unattributed: "Card: not sorted",
      low_confidence_sales: "Client payment: confirm",
      vat_anomaly: "Odd VAT",
      receipt_and_bank: "Receipt + transfer",
      over_allocated: "Linked too much",
      stale_link: "Old link",
      receipt_early: "Receipt before the invoice",
      receipt_shared: "One receipt on two invoices",
      paper_like_efactura: "Paper like e-Factura",
    },
    ask: "Ask the accountant",
    withAccountant: (n) => `Already with the accountant (${n})`,
    openQuestion: "Open the question",
    atStake: (m) => `total ${m}`,
    issues: (n) => countEn(n, "issue", "issues"),
    draftTitle: (name) => `${name}: settlement mismatches`,
    draftIntro: (name, idno) => `The program found for ${name}${idno ? ` (IDNO ${idno})` : ""}:`,
    draftQuestion: "What is wrong here and what should we do: nothing, issue/cancel an invoice, pay, or ask for a refund?",
  },
  card: {
    since: (d, days) => `since ${d} · ${days} d`,
    verdict: (st, a) =>
      ({
        they_owe: `They owe us ${a}`,
        we_owe: `We owe them ${a}`,
        we_overpaid: `We overpaid them ${a} (advance with the supplier)`,
        they_overpaid: `They overpaid us ${a} (client advance)`,
        settled: "Settled — nobody owes anything",
      })[st],
    colInvoice: "Invoice",
    colInvoiceHint: "ours / theirs",
    colPayment: "Payment",
    colPaymentHint: "from them / from us",
    colBalanceHint: "+ owed to us, − we owe",
    invoiceOurs: "we invoiced",
    invoiceTheirs: "they invoiced",
    stornoOurs: "our reversal",
    stornoTheirs: "their reversal",
    paymentTheirs: "from them",
    paymentOurs: "from us",
    turnoverInvoices: (o, t) => `we invoiced ${o} · they invoiced ${t}`,
    turnoverPayments: (f, u) => `from them ${f} · from us ${u}`,
    csv: "Download statement (CSV)",
    csvHeader: ["Date", "Document", "Kind", "We invoiced", "They invoiced", "Paid by them", "Paid by us", "Balance (+ owed to us)"],
    csvOpening: "Opening balance",
  },
};

export const SIMPLE_LABELS: Record<Locale, SimpleLabels> = { ru: RU, ro: RO, en: EN };

export function getSimpleLabels(locale: Locale): SimpleLabels {
  return SIMPLE_LABELS[locale] ?? RO;
}

/** «Мы выставили 1 904 · Они заплатили 162» (the bold result is rendered separately). */
export function whoSentence(parts: readonly WhoPart[], S: SimpleLabels, amt: Amt): string {
  return parts.map((p) => S.who.part(p, amt)).join(" · ");
}

/**
 * Draft of an accountant question for one firm card: title, situation
 * (every signal as a line with its type and text) and a default question.
 */
export function questionDraft(
  group: FirmCheckGroup,
  S: SimpleLabels,
  typeName: (t: CheckType) => string,
  signalText: (s: CheckSignal) => string,
): { title: string; situation: string; question: string } {
  const name = group.name ?? group.idno ?? S.checks.noFirm;
  const lines = group.signals.map((s) => `• ${typeName(s.type)}: ${signalText(s)}`);
  return {
    title: S.checks.draftTitle(name).slice(0, 200),
    situation: [S.checks.draftIntro(name, group.idno), ...lines].join("\n").slice(0, 5000),
    question: S.checks.draftQuestion,
  };
}

/** Kinds shown in CSV: reuse the ledger names. */
export type LedgerKindNames = Record<LedgerEntryKind, string>;
