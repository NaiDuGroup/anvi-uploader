/**
 * «Бумажная накладная» UI words: ru / ro / en. The server answers with an error code and a
 * Russian `message`; the form shows the code in the interface language (`errorText`).
 */
import type { Locale } from "@/lib/i18n/types";
import { PAPER_ERROR_TEXT, type PaperErrorCode, type PaperPaymentMode } from "./paperInvoiceCore";
import type { CashSource } from "@/lib/settlements/cashPaid";

export interface PaperInvoiceLabels {
  chip: string;
  chipTitle: string;
  pending: string;
  pendingTitle: string;
  photo: {
    open: string;
    openAria: string;
    viewerAria: string;
    openSeparately: string;
    close: string;
    pdfTitle: string;
    heicNote: string;
    prev: string;
    next: string;
  };
  vatNone: string;
  vatAmountMode: string;
  payment: Record<PaperPaymentMode, { label: string; hint: string }>;
  cashSource: Record<CashSource, string>;
  picker: {
    other: string;
    idnoPlaceholder: string;
    idnoAria: string;
    idnoHint: string;
    namePlaceholder: string;
    nameAria: string;
    done: string;
    searchKnown: string;
    searchPlaceholder: string;
    searchAria: string;
    notFound: string;
    newSupplier: string;
  };
  form: {
    titleAdd: string;
    titleEdit: (doc: string) => string;
    intro: string;
    supplier: string;
    number: string;
    numberHint: string;
    numberEfactura: string;
    numberCheck: string;
    numberStandard: (seria: string, number: string) => string;
    numberFree: string;
    date: string;
    dateFuture: string;
    total: string;
    vatAmount: string;
    vat: string;
    vatLine: (vat: string, exVat: string) => string;
    vatTooBig: string;
    enterTotal: string;
    photos: (n: number, max: number) => string;
    uploading: string;
    addPhoto: string;
    photosHint: string;
    removePhoto: string;
    paymentLegend: string;
    paidAt: string;
    note: string;
    notePlaceholder: string;
    lock: (parts: string[]) => string;
    lockOrder: (n: string) => string;
    lockPaid: (sum: string) => string;
    dupTitle: string;
    dupSource: { paper: string; efactura: string };
    dupLine: (source: string, doc: string, date: string, total: string) => string;
    dupSameNumber: string;
    dupSameTotal: string;
    dupHint: string;
    cancel: string;
    save: string;
    saveAnyway: string;
    maxPhotos: (n: number) => string;
    badType: (name: string) => string;
    tooBig: (name: string) => string;
    uploadRetry: string;
    uploadFailed: string;
    heicSaved: string;
    savedNew: string;
    savedEdit: string;
    offline: string;
  };
  add: { label: string; title: string };
  actions: {
    entered: (who: string, date: string | null) => string;
    checked: (who: string) => string;
    confirm: string;
    edit: string;
    remove: string;
    removed: string;
    confirmed: string;
    offline: string;
    deleteTitle: string;
    deleteText: (doc: string, date: string, total: string) => string;
    cancel: string;
  };
  /** Supplier card with nothing yet. */
  emptyCard: string;
  /** Purchases list after a save. */
  savedMessage: (doc: string) => string;
  /** Invoice page of a paper row (no lines). */
  detailNote: string;
  forbidden: string;
  failed: string;
  errors: Record<PaperErrorCode, string>;
}

const RU: PaperInvoiceLabels = {
  chip: "Бумажная",
  chipTitle: "Бумажная накладная: введена по фото, не из e-Factura",
  pending: "на проверке",
  pendingTitle: "Введена не в админке (бот / помощник) — проверьте по фото и нажмите «Верно»",
  photo: {
    open: "Открыть",
    openAria: "Открыть фото накладной",
    viewerAria: "Фото накладной",
    openSeparately: "Открыть отдельно",
    close: "Закрыть",
    pdfTitle: "PDF накладной",
    heicNote: "Фото в формате HEIC (iPhone) браузер может не показать — откройте его отдельно или скачайте.",
    prev: "Назад",
    next: "Дальше",
  },
  vatNone: "без НДС",
  vatAmountMode: "сумма",
  payment: {
    unpaid: { label: "Не оплачено", hint: "станет нашим долгом поставщику" },
    cash: { label: "Оплачено наличными", hint: "из кассы или лично" },
    card: { label: "Оплачено картой фирмы", hint: "на месте, по терминалу" },
  },
  cashSource: { till: "Из кассы", owner: "Лично владелец", staff: "Свои деньги сотрудника (фирма должна ему)", unknown: "Не известно (уточнит бухгалтер)" },
  picker: {
    other: "Другой",
    idnoPlaceholder: "IDNO (13 цифр)",
    idnoAria: "IDNO поставщика",
    idnoHint: "IDNO — 13 цифр",
    namePlaceholder: "Название, как на накладной",
    nameAria: "Название поставщика",
    done: "Готово",
    searchKnown: "Искать среди известных",
    searchPlaceholder: "Название или IDNO поставщика",
    searchAria: "Поиск поставщика",
    notFound: "Не нашли среди известных поставщиков.",
    newSupplier: "Новый поставщик — ввести IDNO и название",
  },
  form: {
    titleAdd: "Добавить бумажную накладную",
    titleEdit: (d) => `Бумажная накладная ${d}`,
    intro: "Для товара, полученного с бумажной накладной вместо e-Factura. Она считается в сальдо, «Кому мы должны» и платёжках так же, как e-Factura.",
    supplier: "Поставщик",
    number: "Номер накладной",
    numberHint: "Обычно 3 буквы и 7 цифр, например AAX0546002",
    numberEfactura: "Это номер e-Factura — такая фактура придёт сама, вводить её не нужно",
    numberCheck: "Проверьте номер",
    numberStandard: (s, n) => `Серия ${s}, номер ${n}`,
    numberFree: "Номер не по образцу «3 буквы + 7 цифр» — сохраним как написан",
    date: "Дата накладной",
    dateFuture: "Дата не может быть позже сегодняшнего дня",
    total: "Сумма с НДС, MDL",
    vatAmount: "НДС, MDL",
    vat: "НДС",
    vatLine: (v, x) => `НДС ${v} · без НДС ${x}`,
    vatTooBig: "НДС не может быть больше суммы",
    enterTotal: "Введите сумму накладной",
    photos: (n, max) => `Фото накладной (${n}/${max})`,
    uploading: "Загрузка…",
    addPhoto: "Добавить",
    photosHint: "jpg, png, webp, heic (iPhone) или pdf, до 20 МБ. Хотя бы одно фото.",
    removePhoto: "Убрать фото",
    paymentLegend: "Оплата",
    paidAt: "Дата оплаты (пусто = дата накладной)",
    note: "Комментарий",
    notePlaceholder: "Что купили, кто привёз (необязательно)",
    lock: (parts) => `Накладная уже оплачивается (${parts.join(", ")}): сумму, НДС и «оплачено наличными / картой» не изменить.`,
    lockOrder: (n) => `платёжка maib № ${n}`,
    lockPaid: (s) => `подтверждённый платёж ${s}`,
    dupTitle: "Похоже, такая накладная уже есть",
    dupSource: { paper: "Бумажная", efactura: "e-Factura" },
    dupLine: (src, doc, date, total) => `${src} ${doc} от ${date} на ${total}`,
    dupSameNumber: " — тот же номер",
    dupSameTotal: " — та же сумма, даты рядом",
    dupHint: "Если это другая поставка — сохраните всё равно.",
    cancel: "Отмена",
    save: "Сохранить",
    saveAnyway: "Всё равно сохранить",
    maxPhotos: (n) => `Не больше ${n} фото на накладную`,
    badType: (name) => `${name}: можно jpg, png, webp, heic или pdf`,
    tooBig: (name) => `${name}: файл больше 20 МБ`,
    uploadRetry: "Фото не загрузилось — попробуйте ещё раз",
    uploadFailed: "Фото не загрузилось",
    heicSaved: "Фото HEIC сохранено как есть: в некоторых браузерах его можно только скачать",
    savedNew: "Бумажная накладная сохранена",
    savedEdit: "Накладная изменена",
    offline: "Нет связи с сервером — накладная не сохранена",
  },
  add: { label: "Добавить бумажную накладную", title: "Товар пришёл с бумажной накладной, а не с e-Factura" },
  actions: {
    entered: (who, date) => `Ввёл ${who}${date ? `, ${date}` : ""}`,
    checked: (who) => `проверил ${who}`,
    confirm: "Верно",
    edit: "Изменить",
    remove: "Удалить",
    removed: "Бумажная накладная удалена",
    confirmed: "Отмечено: накладная проверена",
    offline: "Нет связи с сервером",
    deleteTitle: "Удалить бумажную накладную?",
    deleteText: (doc, date, total) =>
      `${doc} от ${date} на ${total}. Она перестанет считаться в сальдо поставщика. Фото останутся в хранилище; запись об удалении будет в «Журнале».`,
    cancel: "Отмена",
  },
  emptyCard: "Нет фактур и платежей. Если товар пришёл с бумажной накладной — добавьте её.",
  savedMessage: (d) => `Бумажная накладная ${d} сохранена`,
  detailNote: "Бумажная накладная вводится только итоговой суммой: строк нет, на склад сама не проводится.",
  forbidden: "Нет прав на это действие",
  failed: "Не удалось сохранить накладную",
  errors: { ...PAPER_ERROR_TEXT },
};

const RO: PaperInvoiceLabels = {
  chip: "Pe hârtie",
  chipTitle: "Factură pe hârtie: introdusă după poză, nu din e-Factura",
  pending: "de verificat",
  pendingTitle: "Introdusă nu din admin (bot / asistent) — verificați după poză și apăsați «Corect»",
  photo: {
    open: "Deschide",
    openAria: "Deschide poza facturii",
    viewerAria: "Poza facturii",
    openSeparately: "Deschide separat",
    close: "Închide",
    pdfTitle: "PDF-ul facturii",
    heicNote: "O poză HEIC (iPhone) poate să nu se vadă în browser — deschideți-o separat sau descărcați-o.",
    prev: "Înapoi",
    next: "Înainte",
  },
  vatNone: "fără TVA",
  vatAmountMode: "sumă",
  payment: {
    unpaid: { label: "Neachitată", hint: "devine datoria noastră față de furnizor" },
    cash: { label: "Achitată în numerar", hint: "din casă sau personal" },
    card: { label: "Achitată cu cardul firmei", hint: "pe loc, la terminal" },
  },
  cashSource: { till: "Din casă", owner: "Personal proprietarul", staff: "Banii angajatului (firma îi datorează)", unknown: "Necunoscut (va preciza contabilul)" },
  picker: {
    other: "Altul",
    idnoPlaceholder: "IDNO (13 cifre)",
    idnoAria: "IDNO furnizorului",
    idnoHint: "IDNO — 13 cifre",
    namePlaceholder: "Denumirea, ca pe factură",
    nameAria: "Denumirea furnizorului",
    done: "Gata",
    searchKnown: "Caută printre cei cunoscuți",
    searchPlaceholder: "Denumirea sau IDNO furnizorului",
    searchAria: "Caută furnizorul",
    notFound: "Nu l-am găsit printre furnizorii cunoscuți.",
    newSupplier: "Furnizor nou — introduceți IDNO și denumirea",
  },
  form: {
    titleAdd: "Adaugă o factură pe hârtie",
    titleEdit: (d) => `Factură pe hârtie ${d}`,
    intro: "Pentru marfa primită cu factură pe hârtie în loc de e-Factura. Se ia în calcul în sold, «Cui datorăm» și în ordinele de plată la fel ca o e-Factura.",
    supplier: "Furnizor",
    number: "Numărul facturii",
    numberHint: "De obicei 3 litere și 7 cifre, de exemplu AAX0546002",
    numberEfactura: "Acesta e un număr e-Factura — factura vine singură, nu trebuie introdusă",
    numberCheck: "Verificați numărul",
    numberStandard: (s, n) => `Seria ${s}, numărul ${n}`,
    numberFree: "Numărul nu e după modelul «3 litere + 7 cifre» — îl salvăm cum e scris",
    date: "Data facturii",
    dateFuture: "Data nu poate fi după ziua de azi",
    total: "Suma cu TVA, MDL",
    vatAmount: "TVA, MDL",
    vat: "TVA",
    vatLine: (v, x) => `TVA ${v} · fără TVA ${x}`,
    vatTooBig: "TVA nu poate fi mai mare decât suma",
    enterTotal: "Introduceți suma facturii",
    photos: (n, max) => `Pozele facturii (${n}/${max})`,
    uploading: "Se încarcă…",
    addPhoto: "Adaugă",
    photosHint: "jpg, png, webp, heic (iPhone) sau pdf, până la 20 MB. Cel puțin o poză.",
    removePhoto: "Scoate poza",
    paymentLegend: "Plata",
    paidAt: "Data plății (gol = data facturii)",
    note: "Comentariu",
    notePlaceholder: "Ce s-a cumpărat, cine a adus (opțional)",
    lock: (parts) => `Factura se achită deja (${parts.join(", ")}): suma, TVA și «achitată în numerar / cu cardul» nu se mai schimbă.`,
    lockOrder: (n) => `ordin de plată maib nr. ${n}`,
    lockPaid: (s) => `plată confirmată ${s}`,
    dupTitle: "Se pare că o astfel de factură există deja",
    dupSource: { paper: "Pe hârtie", efactura: "e-Factura" },
    dupLine: (src, doc, date, total) => `${src} ${doc} din ${date}, ${total}`,
    dupSameNumber: " — același număr",
    dupSameTotal: " — aceeași sumă, date apropiate",
    dupHint: "Dacă e altă livrare — salvați oricum.",
    cancel: "Anulează",
    save: "Salvează",
    saveAnyway: "Salvează oricum",
    maxPhotos: (n) => `Cel mult ${n} poze pe factură`,
    badType: (name) => `${name}: se poate jpg, png, webp, heic sau pdf`,
    tooBig: (name) => `${name}: fișierul e mai mare de 20 MB`,
    uploadRetry: "Poza nu s-a încărcat — încercați din nou",
    uploadFailed: "Poza nu s-a încărcat",
    heicSaved: "Poza HEIC e salvată cum este: în unele browsere poate fi doar descărcată",
    savedNew: "Factura pe hârtie e salvată",
    savedEdit: "Factura e modificată",
    offline: "Nu e legătură cu serverul — factura nu e salvată",
  },
  add: { label: "Adaugă o factură pe hârtie", title: "Marfa a venit cu factură pe hârtie, nu cu e-Factura" },
  actions: {
    entered: (who, date) => `A introdus ${who}${date ? `, ${date}` : ""}`,
    checked: (who) => `a verificat ${who}`,
    confirm: "Corect",
    edit: "Modifică",
    remove: "Șterge",
    removed: "Factura pe hârtie e ștearsă",
    confirmed: "Marcat: factura e verificată",
    offline: "Nu e legătură cu serverul",
    deleteTitle: "Ștergeți factura pe hârtie?",
    deleteText: (doc, date, total) =>
      `${doc} din ${date}, ${total}. Nu se va mai lua în calcul în soldul furnizorului. Pozele rămân în stocare; ștergerea se va vedea în «Jurnal».`,
    cancel: "Anulează",
  },
  emptyCard: "Nu sunt facturi și plăți. Dacă marfa a venit cu factură pe hârtie — adăugați-o.",
  savedMessage: (d) => `Factura pe hârtie ${d} e salvată`,
  detailNote: "Factura pe hârtie se introduce doar cu suma totală: fără rânduri, nu se înregistrează singură în stoc.",
  forbidden: "Nu aveți drepturi pentru această acțiune",
  failed: "Factura nu s-a salvat",
  errors: {
    invalid_body: "Verificați câmpurile: numărul, data, suma, TVA și cel puțin o poză",
    future_day: "Data nu poate fi după ziua de azi",
    invalid_idno: "IDNO furnizorului — 13 cifre",
    invalid_photo_key: "Poza nu a fost găsită: încărcați-o din nou din formularul facturii",
    number_empty: "Introduceți numărul facturii",
    efactura_number: "Acesta e un număr e-Factura — factura vine singură din e-Factura, nu trebuie introdusă",
    number_too_long: "Numărul e prea lung (până la 40 de caractere)",
    number_taken: "O factură cu acest număr există deja la alt furnizor",
    vat_invalid: "TVA nu poate fi mai mare decât suma facturii sau mai mic decât zero",
    not_found: "Factura pe hârtie nu a fost găsită",
    not_paper: "Aceasta e o factură din e-Factura — aici nu poate fi modificată sau ștearsă",
    has_payments: "Factura are plăți confirmate legate — mai întâi dezlegați-le în «Potrivirea plăților»",
    in_payment_order: "Factura e deja într-un ordin de plată maib — nu poate fi ștearsă",
    linked_payment_mode: "Factura are plăți legate — nu poate fi marcată achitată în numerar sau cu cardul; mai întâi dezlegați-le",
    in_order_payment_mode: "Factura e deja într-un ordin de plată maib — nu poate fi marcată achitată în numerar sau cu cardul",
    locked_amount: "Factura se achită deja (ordin maib sau plată confirmată) — suma și TVA nu se schimbă. Mai întâi anulați ordinul sau dezlegați plata",
    below_allocated: "Suma e mai mică decât plata deja confirmată — mai întâi dezlegați plata",
    duplicate: "Se pare că o astfel de factură există deja",
    photo_type: "Se poate jpg, png, webp, heic sau pdf",
    photo_size: "Fișierul e mai mare de 20 MB",
    photo_count: "Cel mult 10 poze pe factură",
    forbidden: "Nu aveți drepturi pentru facturile pe hârtie",
    failed: "Factura nu s-a salvat",
  },
};

const EN: PaperInvoiceLabels = {
  chip: "Paper",
  chipTitle: "Paper invoice: entered from photos, not from e-Factura",
  pending: "to check",
  pendingTitle: "Entered outside the admin (bot / assistant) — check it against the photos and press «Correct»",
  photo: {
    open: "Open",
    openAria: "Open the invoice photo",
    viewerAria: "Invoice photo",
    openSeparately: "Open separately",
    close: "Close",
    pdfTitle: "Invoice PDF",
    heicNote: "The browser may not show a HEIC (iPhone) photo — open it separately or download it.",
    prev: "Back",
    next: "Next",
  },
  vatNone: "no VAT",
  vatAmountMode: "amount",
  payment: {
    unpaid: { label: "Not paid", hint: "becomes our debt to the supplier" },
    cash: { label: "Paid in cash", hint: "from the till or personally" },
    card: { label: "Paid by company card", hint: "on the spot, at the terminal" },
  },
  cashSource: { till: "From the till", owner: "The owner personally", staff: "An employee's own money (the company owes them)", unknown: "Not known (the accountant will check)" },
  picker: {
    other: "Change",
    idnoPlaceholder: "IDNO (13 digits)",
    idnoAria: "Supplier IDNO",
    idnoHint: "IDNO — 13 digits",
    namePlaceholder: "Name, as on the invoice",
    nameAria: "Supplier name",
    done: "Done",
    searchKnown: "Search known suppliers",
    searchPlaceholder: "Supplier name or IDNO",
    searchAria: "Find a supplier",
    notFound: "Not found among known suppliers.",
    newSupplier: "New supplier — enter IDNO and name",
  },
  form: {
    titleAdd: "Add a paper invoice",
    titleEdit: (d) => `Paper invoice ${d}`,
    intro: "For goods received with a paper invoice instead of e-Factura. It counts in the balance, «We owe» and payment orders just like an e-Factura.",
    supplier: "Supplier",
    number: "Invoice number",
    numberHint: "Usually 3 letters and 7 digits, e.g. AAX0546002",
    numberEfactura: "This is an e-Factura number — that invoice comes by itself, no need to enter it",
    numberCheck: "Check the number",
    numberStandard: (s, n) => `Series ${s}, number ${n}`,
    numberFree: "Not «3 letters + 7 digits» — saved as typed",
    date: "Invoice date",
    dateFuture: "The date cannot be later than today",
    total: "Total incl. VAT, MDL",
    vatAmount: "VAT, MDL",
    vat: "VAT",
    vatLine: (v, x) => `VAT ${v} · without VAT ${x}`,
    vatTooBig: "VAT cannot be more than the total",
    enterTotal: "Enter the invoice total",
    photos: (n, max) => `Invoice photos (${n}/${max})`,
    uploading: "Uploading…",
    addPhoto: "Add",
    photosHint: "jpg, png, webp, heic (iPhone) or pdf, up to 20 MB. At least one photo.",
    removePhoto: "Remove photo",
    paymentLegend: "Payment",
    paidAt: "Payment date (empty = invoice date)",
    note: "Comment",
    notePlaceholder: "What was bought, who brought it (optional)",
    lock: (parts) => `The invoice is already being paid (${parts.join(", ")}): the amount, VAT and «paid in cash / by card» cannot change.`,
    lockOrder: (n) => `maib payment order no. ${n}`,
    lockPaid: (s) => `confirmed payment ${s}`,
    dupTitle: "Looks like this invoice is already entered",
    dupSource: { paper: "Paper", efactura: "e-Factura" },
    dupLine: (src, doc, date, total) => `${src} ${doc} of ${date}, ${total}`,
    dupSameNumber: " — same number",
    dupSameTotal: " — same amount, close dates",
    dupHint: "If it is another delivery — save anyway.",
    cancel: "Cancel",
    save: "Save",
    saveAnyway: "Save anyway",
    maxPhotos: (n) => `At most ${n} photos per invoice`,
    badType: (name) => `${name}: jpg, png, webp, heic or pdf only`,
    tooBig: (name) => `${name}: file over 20 MB`,
    uploadRetry: "The photo did not upload — try again",
    uploadFailed: "The photo did not upload",
    heicSaved: "The HEIC photo is saved as is: some browsers can only download it",
    savedNew: "Paper invoice saved",
    savedEdit: "Invoice changed",
    offline: "No connection to the server — the invoice is not saved",
  },
  add: { label: "Add a paper invoice", title: "The goods came with a paper invoice, not an e-Factura" },
  actions: {
    entered: (who, date) => `Entered by ${who}${date ? `, ${date}` : ""}`,
    checked: (who) => `checked by ${who}`,
    confirm: "Correct",
    edit: "Edit",
    remove: "Delete",
    removed: "Paper invoice deleted",
    confirmed: "Marked: invoice checked",
    offline: "No connection to the server",
    deleteTitle: "Delete the paper invoice?",
    deleteText: (doc, date, total) =>
      `${doc} of ${date}, ${total}. It will no longer count in the supplier balance. The photos stay in storage; the deletion is recorded in the «Journal».`,
    cancel: "Cancel",
  },
  emptyCard: "No invoices or payments. If the goods came with a paper invoice — add it.",
  savedMessage: (d) => `Paper invoice ${d} saved`,
  detailNote: "A paper invoice is entered as a total only: no lines, it is not posted to stock by itself.",
  forbidden: "No rights for this action",
  failed: "Could not save the invoice",
  errors: {
    invalid_body: "Check the fields: number, date, amount, VAT and at least one photo",
    future_day: "The date cannot be later than today",
    invalid_idno: "Supplier IDNO — 13 digits",
    invalid_photo_key: "Photo not found: upload it again through the invoice form",
    number_empty: "Enter the invoice number",
    efactura_number: "This is an e-Factura number — that invoice comes from e-Factura by itself",
    number_too_long: "The number is too long (up to 40 characters)",
    number_taken: "Another supplier already has an invoice with this number",
    vat_invalid: "VAT cannot be more than the invoice total or below zero",
    not_found: "Paper invoice not found",
    not_paper: "This is an e-Factura invoice — it cannot be changed or deleted here",
    has_payments: "Confirmed payments are linked to the invoice — unlink them first in «Payment matching»",
    in_payment_order: "The invoice is already in a maib payment order — it cannot be deleted",
    linked_payment_mode: "Payments are linked to the invoice — it cannot be marked paid in cash or by card; unlink them first",
    in_order_payment_mode: "The invoice is already in a maib payment order — it cannot be marked paid in cash or by card",
    locked_amount: "The invoice is already being paid (maib order or confirmed payment) — amount and VAT are fixed. Cancel the order or unlink the payment first",
    below_allocated: "The amount is below the payment already confirmed — unlink the payment first",
    duplicate: "Looks like this invoice is already entered",
    photo_type: "jpg, png, webp, heic or pdf only",
    photo_size: "File over 20 MB",
    photo_count: "At most 10 photos per invoice",
    forbidden: "No rights for paper invoices",
    failed: "Could not save the invoice",
  },
};

const BY_LOCALE: Record<Locale, PaperInvoiceLabels> = { ru: RU, ro: RO, en: EN };

export function getPaperInvoiceLabels(locale: Locale): PaperInvoiceLabels {
  return BY_LOCALE[locale] ?? RU;
}

/**
 * Text of a server answer in the interface language: a known paper error code, the
 * accountant's read-only 403 (Russian, as the middleware sends it), else the fallback.
 */
export function paperErrorText(
  L: PaperInvoiceLabels,
  body: { error?: string | null; message?: string | null } | null,
  status: number,
): string {
  const code = body?.error ?? null;
  if (code && code in L.errors) return L.errors[code as PaperErrorCode];
  if (status === 403) return code || body?.message || L.forbidden;
  return body?.message || L.failed;
}
