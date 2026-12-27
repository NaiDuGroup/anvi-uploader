/**
 * Stage 4 UI words: «Создать платёжки в maib», «Платёжки». ru / ro / en.
 * Client-safe (no Prisma).
 */
import type { Locale } from "@/lib/i18n/types";
import type { OrderStatus, PaymentWarningCode } from "./supplierPayments";

const ruPlural = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

export const PAYMENT_STATUS_RU: Record<OrderStatus, string> = {
  draft: "Не отправлена",
  sending: "Отправляется",
  sent: "Создана, ждёт подписи",
  send_unknown: "Неизвестно — проверьте в maib",
  failed_validation: "Не создана (ошибка)",
  waiting_signature: "Ждёт подписи",
  processing: "Подписана, в обработке",
  succeeded: "Оплачена",
  rejected: "Отклонена банком",
  failed: "Не прошла",
  canceled: "Отменена",
  expired: "Просрочена (не подписана 30 дней)",
};
export const PAYMENT_STATUS_RO: Record<OrderStatus, string> = {
  draft: "Netrimis",
  sending: "Se trimite",
  sent: "Creat, așteaptă semnătura",
  send_unknown: "Necunoscut — verificați în maib",
  failed_validation: "Necreat (eroare)",
  waiting_signature: "Așteaptă semnătura",
  processing: "Semnat, în procesare",
  succeeded: "Plătit",
  rejected: "Respins de bancă",
  failed: "Eșuat",
  canceled: "Anulat",
  expired: "Expirat (nesemnat 30 de zile)",
};
export const PAYMENT_STATUS_EN: Record<OrderStatus, string> = {
  draft: "Not sent",
  sending: "Sending",
  sent: "Created, awaiting signature",
  send_unknown: "Unknown — check in maib",
  failed_validation: "Not created (error)",
  waiting_signature: "Awaiting signature",
  processing: "Signed, processing",
  succeeded: "Paid",
  rejected: "Rejected by the bank",
  failed: "Failed",
  canceled: "Canceled",
  expired: "Expired (not signed in 30 days)",
};

/** Chip tone per status. */
export function paymentStatusTone(s: string): string {
  switch (s) {
    case "succeeded":
      return "bg-emerald-50 text-emerald-800 ring-emerald-200";
    case "sent":
    case "waiting_signature":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "processing":
    case "sending":
    case "draft":
      return "bg-sky-50 text-sky-800 ring-sky-200";
    case "send_unknown":
      return "bg-orange-100 text-orange-900 ring-orange-300";
    case "canceled":
    case "expired":
      return "bg-gray-100 text-gray-600 ring-gray-200";
    default:
      return "bg-rose-50 text-rose-800 ring-rose-200";
  }
}

export interface SupplierPaymentLabels {
  status: Record<OrderStatus, string>;
  create: string;
  notConfigured: string;
  inOrderChip: (status: string) => string;
  waitingLine: (n: number, sum: string) => string;
  review: {
    title: string;
    intro: string;
    loading: string;
    colSupplier: string;
    idno: string;
    iban: string;
    bank: string;
    bic: string;
    bicFrom: Record<"manual" | "xml" | "table", string>;
    amount: string;
    invoices: (n: number) => string;
    purpose: string;
    purposeReset: string;
    chars: (n: number, max: number) => string;
    badChars: (list: string) => string;
    tooLong: string;
    empty: string;
    type: string;
    normal: string;
    urgent: string;
    date: string;
    byInvoices: (sum: string) => string;
    byBalance: (sum: string) => string;
    warnings: Record<PaymentWarningCode, string>;
    owedLess: (owed: string, selected: string) => string;
    /** «prepaid» warning: our advance with the supplier (> 0) / the balance at zero. */
    prepaidAdvance: (advance: string) => string;
    prepaidZero: string;
    /** «covered» warning: the part the balance closes with our advance / unknown part. */
    coveredAdvance: (advance: string, docs: string) => string;
    /** «seems_paid» / «seems_paid_again» with the invoice numbers. */
    seemsPaidDocs: (docs: string) => string;
    seemsPaidAgainDocs: (docs: string) => string;
    inOrderDocs: (docs: string) => string;
    bicEdit: string;
    bicSave: string;
    bicInvalid: string;
    bicSaved: string;
    unknownInvoices: (n: number) => string;
    total: (n: number, sum: string) => string;
    blockedNote: string;
    next: string;
    cancel: string;
    remove: string;
  };
  confirm: {
    title: string;
    text: (n: number, sum: string) => string;
    noMoney: string;
    from: (iban: string) => string;
    back: string;
    create: string;
    creating: string;
    serverError: string;
  };
  result: {
    title: string;
    ok: string;
    failed: string;
    unknown: string;
    unknownHint: string;
    openMaib: string;
    close: string;
    goList: string;
    summary: (ok: number, bad: number) => string;
  };
  list: {
    title: string;
    intro: string;
    empty: string;
    colDate: string;
    colSupplier: string;
    colAmount: string;
    colStatus: string;
    colInvoices: string;
    colMaib: string;
    colActions: string;
    refresh: string;
    refreshAll: string;
    refreshed: (checked: number, changed: number) => string;
    cancelLocal: string;
    cancelTitle: string;
    cancelText: string;
    cancelConfirm: string;
    canceled: string;
    by: (name: string) => string;
    doc: (n: string) => string;
    lastCheck: (at: string) => string;
    linked: string;
    unknownHint: string;
    error: string;
    filterActive: string;
    filterAll: string;
    readOnly: string;
  };
  error: string;
}

const RU: SupplierPaymentLabels = {
  status: PAYMENT_STATUS_RU,
  create: "Создать платёжки в maib",
  notConfigured: "API maib не подключено на сервере",
  inOrderChip: (s) =>
    s === "succeeded"
      ? "в платёжке (оплачена, ждём выписку)"
      : s === "processing"
        ? "в платёжке (подписана)"
        : s === "send_unknown"
          ? "в платёжке (проверьте в maib)"
          : "в платёжке (ждёт подписи)",
  waitingLine: (n, sum) => `Платёжки ждут подписи в maib: ${n} на ${sum}`,
  review: {
    title: "Платёжки в maib — проверьте",
    intro: "По одной платёжке на поставщика. Суммы, IBAN и BIC считает сервер; назначение и дату можно поправить.",
    loading: "Считаю суммы…",
    colSupplier: "Поставщик",
    idno: "IDNO",
    iban: "IBAN",
    bank: "Банк",
    bic: "BIC",
    bicFrom: { manual: "введён вручную", xml: "из фактуры", table: "по коду банка в IBAN" },
    amount: "Сумма",
    invoices: (n) => `${n} ${ruPlural(n, "фактура", "фактуры", "фактур")}`,
    purpose: "Назначение платежа",
    purposeReset: "Вернуть текст по фактурам",
    chars: (n, max) => `${n} / ${max}`,
    badChars: (l) => `Банк не примет символы: ${l}`,
    tooLong: "Слишком длинно для банка",
    empty: "Назначение пустое",
    type: "Тип",
    normal: "Обычный",
    urgent: "Срочный",
    date: "Дата платежа",
    byInvoices: (s) => `по фактурам ${s}`,
    byBalance: (s) => `по балансу ${s}`,
    warnings: {
      no_iban: "Нет IBAN — его нет ни в одной фактуре поставщика",
      iban_invalid: "IBAN с ошибкой (контрольные цифры не сходятся)",
      bic_unknown: "BIC банка неизвестен — введите его",
      bic_mismatch: "В фактуре указан другой банк, чем в IBAN — взят BIC по IBAN",
      amount_zero: "Сумма 0 — платить нечего",
      in_order: "Фактура уже в другой платёжке",
      owed_less: "По балансу мы должны меньше, чем выбрано",
      prepaid: "По учёту у поставщика наш аванс — платите, только если он закрыт другим документом",
      covered: "По учёту часть выбранных фактур закрыта нашими прошлыми оплатами без документа — платите по фактурам, только если те оплаты закрывают другой документ",
      not_payable: "Фактура уже не к оплате",
      bad_idno: "Необычный IDNO поставщика",
      name_changed: "Имя переписано латиницей для банка",
      past_date: "Дата платежа в прошлом",
      seems_paid: "Похоже, фактура уже оплачена нашим платежом — сначала подтвердите или отклоните его",
      seems_paid_again: "Фактура, похоже, уже оплачена — вы выбрали оплатить её ещё раз",
    },
    owedLess: (o, s) => `По балансу мы должны ${o}, а по выбранным фактурам — ${s}. Сумма платёжки: по балансу; можно выбрать «по фактурам».`,
    prepaidAdvance: (a) => `По учёту у поставщика наш аванс ${a}. Платите по фактуре, только если аванс закрыт другим документом (например, бумажной накладной).`,
    prepaidZero: "По учёту мы поставщику ничего не должны. Платите по фактуре, только если оплаты в учёте закрывают другой документ (например, бумажную накладную).",
    coveredAdvance: (a, d) =>
      `По учёту часть выбранных фактур (${d}) закрыта нашим авансом ${a}. Платите по фактурам, только если аванс закрыт другим документом (например, бумажной накладной).`,
    seemsPaidDocs: (d) => `Похоже, уже оплачены нашим платежом: ${d}. Подтвердите платёж на странице «Кому мы должны» или выберите «Оплатить ещё раз» у фактуры.`,
    seemsPaidAgainDocs: (d) => `Вы выбрали оплатить ещё раз: ${d} — программа нашла наш платёж за эти фактуры. Проверьте, что это не двойная оплата.`,
    inOrderDocs: (d) => `Уже в платёжке: ${d}`,
    bicEdit: "Ввести BIC",
    bicSave: "Сохранить",
    bicInvalid: "BIC: 8 или 11 латинских букв/цифр, 5–6-я буквы MD",
    bicSaved: "BIC сохранён",
    unknownInvoices: (n) => `${n} ${ruPlural(n, "фактура уже не", "фактуры уже не", "фактур уже не")} к оплате — обновите страницу`,
    total: (n, s) => `${n} ${ruPlural(n, "платёжка", "платёжки", "платёжек")} на ${s}`,
    blockedNote: "Исправьте строки с красными замечаниями или уберите их из выбора.",
    next: "Дальше",
    cancel: "Отмена",
    remove: "Убрать",
  },
  confirm: {
    title: "Создать платёжки в maib?",
    text: (n, s) =>
      `${n} ${ruPlural(n, "платёжка", "платёжки", "платёжек")} на сумму ${s} ${ruPlural(n, "будет создана", "будут созданы", "будут созданы")} в maib business и ${ruPlural(n, "будет ждать", "будут ждать", "будут ждать")} вашей подписи.`,
    noMoney: "Деньги не уйдут, пока вы их не подпишете.",
    from: (iban) => `Со счёта ${iban}`,
    back: "Назад",
    create: "Создать",
    creating: "Создаю — не закрывайте окно…",
    serverError: "Сервер не ответил до конца. Нажмите «Создать» ещё раз — повторно платёжки не создадутся — или откройте «Платёжки».",
  },
  result: {
    title: "Платёжки в maib",
    ok: "Создана, ждёт подписи",
    failed: "Ошибка",
    unknown: "Неизвестно",
    unknownHint: "Проверьте в maib business, создалась ли платёжка. Повторно мы её не отправляем.",
    openMaib: "Открыть maib business",
    close: "Готово",
    goList: "Все платёжки",
    summary: (ok, bad) => `Создано: ${ok}${bad > 0 ? ` · с ошибкой: ${bad}` : ""}`,
  },
  list: {
    title: "Платёжки в maib",
    intro: "Платёжки, созданные отсюда. Подписываете вы в maib business; статус обновляется после каждой загрузки выписки (07:00, по будням ещё 13:00 и 18:00) или по кнопке.",
    empty: "Платёжек ещё нет.",
    colDate: "Создана",
    colSupplier: "Поставщик",
    colAmount: "Сумма",
    colStatus: "Статус",
    colInvoices: "Фактуры",
    colMaib: "maib",
    colActions: "",
    refresh: "Проверить статус",
    refreshAll: "Проверить все",
    refreshed: (c, ch) => `Проверено: ${c}, изменилось: ${ch}`,
    cancelLocal: "Отметить отменённой",
    cancelTitle: "Отметить платёжку отменённой?",
    cancelText: "Только у нас, банк не вызывается. Сделайте это, если в maib business такой платёжки нет. Фактуры снова можно будет выбрать.",
    cancelConfirm: "Отметить",
    canceled: "Отмечена отменённой",
    by: (n) => `создал ${n}`,
    doc: (n) => `№ ${n}`,
    lastCheck: (at) => `проверено ${at}`,
    linked: "найдена в выписке",
    unknownHint: "Проверьте в maib business, создалась ли платёжка",
    error: "Не удалось — попробуйте ещё раз",
    filterActive: "Активные",
    filterAll: "Все",
    readOnly: "Только просмотр",
  },
  error: "Не удалось — попробуйте ещё раз",
};

const RO: SupplierPaymentLabels = {
  ...RU,
  status: PAYMENT_STATUS_RO,
  create: "Creează ordine de plată în maib",
  notConfigured: "API maib nu este conectat pe server",
  inOrderChip: (s) =>
    s === "succeeded" ? "în ordin (plătit, așteptăm extrasul)" : s === "processing" ? "în ordin (semnat)" : s === "send_unknown" ? "în ordin (verificați în maib)" : "în ordin (așteaptă semnătura)",
  waitingLine: (n, sum) => `Ordine care așteaptă semnătura în maib: ${n}, ${sum}`,
  review: {
    ...RU.review,
    title: "Ordine de plată în maib — verificați",
    intro: "Câte un ordin pe furnizor. Sumele, IBAN și BIC le calculează serverul; destinația și data pot fi modificate.",
    loading: "Calculez sumele…",
    colSupplier: "Furnizor",
    bank: "Banca",
    bicFrom: { manual: "introdus manual", xml: "din factură", table: "după codul băncii din IBAN" },
    amount: "Suma",
    invoices: (n) => `${n} ${n === 1 ? "factură" : "facturi"}`,
    purpose: "Destinația plății",
    purposeReset: "Textul după facturi",
    badChars: (l) => `Banca nu acceptă caracterele: ${l}`,
    tooLong: "Prea lung pentru bancă",
    empty: "Destinația este goală",
    type: "Tip",
    normal: "Normal",
    urgent: "Urgent",
    date: "Data plății",
    byInvoices: (s) => `după facturi ${s}`,
    byBalance: (s) => `după sold ${s}`,
    warnings: {
      no_iban: "Lipsește IBAN — nu apare în facturile furnizorului",
      iban_invalid: "IBAN greșit (cifrele de control nu se potrivesc)",
      bic_unknown: "BIC necunoscut — introduceți-l",
      bic_mismatch: "Factura indică altă bancă decât IBAN — s-a luat BIC după IBAN",
      amount_zero: "Suma 0 — nimic de plătit",
      in_order: "Factura este deja în alt ordin",
      owed_less: "După sold datorăm mai puțin decât s-a ales",
      prepaid: "După evidență furnizorul are avansul nostru — plătiți doar dacă e închis de alt document",
      covered: "După evidență o parte din facturile alese e închisă de plățile noastre anterioare fără document — plătiți după facturi doar dacă acele plăți închid alt document",
      not_payable: "Factura nu mai este de plată",
      bad_idno: "IDNO neobișnuit",
      name_changed: "Numele a fost transcris cu litere latine",
      past_date: "Data plății este în trecut",
      seems_paid: "Factura pare deja plătită de plata noastră — confirmați sau respingeți întâi plata",
      seems_paid_again: "Factura pare deja plătită — ați ales să o plătiți din nou",
    },
    owedLess: (o, s) => `După sold datorăm ${o}, după facturile alese — ${s}. Suma: după sold; se poate alege «după facturi».`,
    prepaidAdvance: (a) => `După evidență furnizorul are avansul nostru de ${a}. Plătiți factura doar dacă avansul e închis de alt document (de exemplu, o factură pe hârtie).`,
    prepaidZero: "După evidență nu datorăm nimic furnizorului. Plătiți factura doar dacă plățile din evidență închid alt document (de exemplu, o factură pe hârtie).",
    coveredAdvance: (a, d) =>
      `După evidență o parte din facturile alese (${d}) e închisă de avansul nostru de ${a}. Plătiți după facturi doar dacă avansul e închis de alt document (de exemplu, o factură pe hârtie).`,
    seemsPaidDocs: (d) => `Par deja plătite de plata noastră: ${d}. Confirmați plata pe pagina «Cui datorăm» sau alegeți «Plătește din nou» la factură.`,
    seemsPaidAgainDocs: (d) => `Ați ales să plătiți din nou: ${d} — programul a găsit plata noastră pentru aceste facturi. Verificați că nu e o plată dublă.`,
    inOrderDocs: (d) => `Deja în ordin: ${d}`,
    bicEdit: "Introduceți BIC",
    bicSave: "Salvează",
    bicInvalid: "BIC: 8 sau 11 litere/cifre latine, pozițiile 5–6 MD",
    bicSaved: "BIC salvat",
    unknownInvoices: (n) => `${n} ${n === 1 ? "factură nu mai este" : "facturi nu mai sunt"} de plată — reîncărcați pagina`,
    total: (n, s) => `${n} ${n === 1 ? "ordin" : "ordine"}, ${s}`,
    blockedNote: "Corectați rândurile cu observații roșii sau scoateți-le din selecție.",
    next: "Mai departe",
    cancel: "Anulare",
    remove: "Scoate",
  },
  confirm: {
    title: "Creați ordinele de plată în maib?",
    text: (n, s) => `${n} ${n === 1 ? "ordin" : "ordine"} pe suma de ${s} vor fi create în maib business și vor aștepta semnătura dvs.`,
    noMoney: "Banii nu pleacă până nu semnați.",
    from: (iban) => `Din contul ${iban}`,
    back: "Înapoi",
    create: "Creează",
    creating: "Se creează — nu închideți fereastra…",
    serverError: "Serverul nu a răspuns complet. Apăsați «Creează» din nou — ordinele nu se dublează — sau deschideți «Ordine de plată».",
  },
  result: {
    title: "Ordine de plată în maib",
    ok: "Creat, așteaptă semnătura",
    failed: "Eroare",
    unknown: "Necunoscut",
    unknownHint: "Verificați în maib business dacă ordinul a fost creat. Nu îl retrimitem.",
    openMaib: "Deschide maib business",
    close: "Gata",
    goList: "Toate ordinele",
    summary: (ok, bad) => `Create: ${ok}${bad > 0 ? ` · cu eroare: ${bad}` : ""}`,
  },
  list: {
    ...RU.list,
    title: "Ordine de plată în maib",
    intro: "Ordinele create de aici. Semnați în maib business; starea se actualizează după fiecare încărcare a extrasului (07:00, în zilele lucrătoare și 13:00, 18:00) sau la buton.",
    empty: "Încă nu sunt ordine.",
    colDate: "Creat",
    colSupplier: "Furnizor",
    colAmount: "Suma",
    colStatus: "Stare",
    colInvoices: "Facturi",
    refresh: "Verifică starea",
    refreshAll: "Verifică toate",
    refreshed: (c, ch) => `Verificate: ${c}, schimbate: ${ch}`,
    cancelLocal: "Marchează anulat",
    cancelTitle: "Marcați ordinul ca anulat?",
    cancelText: "Doar la noi, fără apel la bancă. Faceți asta dacă în maib business nu există acest ordin. Facturile vor putea fi alese din nou.",
    cancelConfirm: "Marchează",
    canceled: "Marcat anulat",
    by: (n) => `creat de ${n}`,
    doc: (n) => `nr. ${n}`,
    lastCheck: (at) => `verificat ${at}`,
    linked: "găsit în extras",
    unknownHint: "Verificați în maib business dacă ordinul a fost creat",
    error: "Nu a reușit — încercați din nou",
    filterActive: "Active",
    filterAll: "Toate",
    readOnly: "Doar vizualizare",
  },
  error: "Nu a reușit — încercați din nou",
};

const EN: SupplierPaymentLabels = {
  ...RU,
  status: PAYMENT_STATUS_EN,
  create: "Create payment orders in maib",
  notConfigured: "maib API is not connected on the server",
  inOrderChip: (s) =>
    s === "succeeded" ? "in a payment order (paid, awaiting statement)" : s === "processing" ? "in a payment order (signed)" : s === "send_unknown" ? "in a payment order (check in maib)" : "in a payment order (awaiting signature)",
  waitingLine: (n, sum) => `Payment orders awaiting signature in maib: ${n}, ${sum}`,
  review: {
    ...RU.review,
    title: "Payment orders in maib — review",
    intro: "One order per supplier. Amounts, IBAN and BIC are computed by the server; purpose and date can be edited.",
    loading: "Computing amounts…",
    colSupplier: "Supplier",
    bank: "Bank",
    bicFrom: { manual: "entered by hand", xml: "from the invoice", table: "by the bank code in the IBAN" },
    amount: "Amount",
    invoices: (n) => `${n} ${n === 1 ? "invoice" : "invoices"}`,
    purpose: "Payment purpose",
    purposeReset: "Text from invoices",
    badChars: (l) => `The bank refuses characters: ${l}`,
    tooLong: "Too long for the bank",
    empty: "Purpose is empty",
    type: "Type",
    normal: "Normal",
    urgent: "Urgent",
    date: "Payment date",
    byInvoices: (s) => `by invoices ${s}`,
    byBalance: (s) => `by balance ${s}`,
    warnings: {
      no_iban: "No IBAN — none of the supplier's invoices has one",
      iban_invalid: "IBAN check digits are wrong",
      bic_unknown: "Bank BIC unknown — enter it",
      bic_mismatch: "The invoice names another bank than the IBAN — BIC taken from the IBAN",
      amount_zero: "Amount 0 — nothing to pay",
      in_order: "Invoice already in another payment order",
      owed_less: "The balance says we owe less than selected",
      prepaid: "By the books the supplier holds our advance — pay only if another document closes it",
      covered: "By the books some selected invoices are closed by our earlier payments without a document — pay by invoices only if those payments close another document",
      not_payable: "Invoice no longer payable",
      bad_idno: "Unusual supplier IDNO",
      name_changed: "Name transliterated to Latin for the bank",
      past_date: "Payment date is in the past",
      seems_paid: "The invoice seems paid by our payment already — confirm or reject that payment first",
      seems_paid_again: "The invoice seems paid already — you chose to pay it again",
    },
    owedLess: (o, s) => `The balance says we owe ${o}, the selected invoices ${s}. Amount: by balance; «by invoices» can be chosen.`,
    prepaidAdvance: (a) => `By the books the supplier holds our advance of ${a}. Pay the invoice only if another document closes the advance (e.g. a paper invoice).`,
    prepaidZero: "By the books we owe the supplier nothing. Pay the invoice only if the recorded payments close another document (e.g. a paper invoice).",
    coveredAdvance: (a, d) =>
      `By the books some selected invoices (${d}) are closed by our advance of ${a}. Pay by invoices only if another document closes the advance (e.g. a paper invoice).`,
    seemsPaidDocs: (d) => `Seem paid by our payment already: ${d}. Confirm the payment on «Who we owe» or choose «Pay again» on the invoice.`,
    seemsPaidAgainDocs: (d) => `You chose to pay again: ${d} — the program found our payment for these invoices. Make sure it is not a double payment.`,
    inOrderDocs: (d) => `Already in an order: ${d}`,
    bicEdit: "Enter BIC",
    bicSave: "Save",
    bicInvalid: "BIC: 8 or 11 Latin letters/digits, positions 5–6 MD",
    bicSaved: "BIC saved",
    unknownInvoices: (n) => `${n} ${n === 1 ? "invoice is" : "invoices are"} no longer payable — reload the page`,
    total: (n, s) => `${n} ${n === 1 ? "order" : "orders"}, ${s}`,
    blockedNote: "Fix the rows with red notes or remove them from the selection.",
    next: "Next",
    cancel: "Cancel",
    remove: "Remove",
  },
  confirm: {
    title: "Create payment orders in maib?",
    text: (n, s) => `${n} ${n === 1 ? "order" : "orders"} totalling ${s} will be created in maib business and will wait for your signature.`,
    noMoney: "No money leaves until you sign them.",
    from: (iban) => `From account ${iban}`,
    back: "Back",
    create: "Create",
    creating: "Creating — do not close the window…",
    serverError: "The server did not answer fully. Press «Create» again — orders are not duplicated — or open «Payment orders».",
  },
  result: {
    title: "Payment orders in maib",
    ok: "Created, awaiting signature",
    failed: "Error",
    unknown: "Unknown",
    unknownHint: "Check in maib business whether the order was created. We do not resend it.",
    openMaib: "Open maib business",
    close: "Done",
    goList: "All payment orders",
    summary: (ok, bad) => `Created: ${ok}${bad > 0 ? ` · with errors: ${bad}` : ""}`,
  },
  list: {
    ...RU.list,
    title: "Payment orders in maib",
    intro: "Orders created from here. You sign them in maib business; the status refreshes after each statement load (07:00, on weekdays also 13:00 and 18:00) or on the button.",
    empty: "No payment orders yet.",
    colDate: "Created",
    colSupplier: "Supplier",
    colAmount: "Amount",
    colStatus: "Status",
    colInvoices: "Invoices",
    refresh: "Check status",
    refreshAll: "Check all",
    refreshed: (c, ch) => `Checked: ${c}, changed: ${ch}`,
    cancelLocal: "Mark canceled",
    cancelTitle: "Mark the payment order canceled?",
    cancelText: "Only here, no bank call. Do it when maib business has no such order. The invoices can be selected again.",
    cancelConfirm: "Mark",
    canceled: "Marked canceled",
    by: (n) => `by ${n}`,
    doc: (n) => `no. ${n}`,
    lastCheck: (at) => `checked ${at}`,
    linked: "found in the statement",
    unknownHint: "Check in maib business whether the order was created",
    error: "Failed — try again",
    filterActive: "Active",
    filterAll: "All",
    readOnly: "Read only",
  },
  error: "Failed — try again",
};

export function getSupplierPaymentLabels(locale: Locale): SupplierPaymentLabels {
  return locale === "ro" ? RO : locale === "en" ? EN : RU;
}
