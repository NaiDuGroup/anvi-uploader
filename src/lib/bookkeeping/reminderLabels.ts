/**
 * «Напоминания о долгах» (stage 2) UI words: ru / ro / en. Plain words, no jargon.
 * The message itself (what the debtor reads) is built in `reminders.ts`.
 */
import type { Locale } from "@/lib/i18n/types";
import type { ReminderChannel } from "./reminders";

export interface ReminderLabels {
  remind: string;
  remindTitle: (name: string) => string;
  channels: Record<ReminderChannel, string>;
  state: {
    never: string;
    today: (channel: string) => string;
    daysAgo: (days: number, channel: string) => string;
    by: (name: string) => string;
  };
  contacts: {
    title: string;
    hint: string;
    emails: string;
    emailsHint: string;
    phone: string;
    phoneHint: string;
    person: string;
    lang: string;
    langDefault: (lang: string) => string;
    paused: string;
    pauseReason: string;
    pausedBadge: string;
    edit: string;
    add: string;
    save: string;
    cancel: string;
    empty: string;
    suggestions: string;
    use: string;
    saved: string;
    invalidEmail: (list: string) => string;
    invalidPhone: string;
    tooMany: string;
    error: string;
    updated: (who: string, when: string) => string;
    readOnly: string;
  };
  dialog: {
    title: string;
    balance: string;
    overdue: string;
    invoices: string;
    colDoc: string;
    colDate: string;
    colLeft: string;
    colLate: string;
    opening: string;
    lateDays: (n: number) => string;
    leftOf: (left: string, whole: string) => string;
    notDue: (count: number, sum: string) => string;
    noOverdue: string;
    nothingOwed: string;
    lang: string;
    text: string;
    textHint: string;
    reset: string;
    sendEmail: string;
    whatsapp: string;
    viber: string;
    copy: string;
    emailOff: string;
    noEmail: string;
    noPhone: string;
    emailTo: (list: string, from: string, to: string) => string;
    paused: (reason: string | null) => string;
    readOnly: string;
    confirmTitle: (channel: string) => string;
    confirmCopyTitle: string;
    confirmHint: (days: number) => string;
    confirmYes: string;
    confirmNo: string;
    copied: string;
    viberCopied: string;
    copyFailed: string;
    sent: string;
    logged: string;
    recorded: string;
    recentTitle: string;
    recentText: (time: string) => string;
    recentYes: string;
    changed: string;
    failed: string;
    error: string;
    history: string;
    close: string;
    loadError: string;
    contactsLink: string;
  };
  today: {
    recentTitle: (n: number) => string;
    paused: (n: number) => string;
    allReminded: string;
  };
  chip: (days: number) => string;
  settings: {
    title: string;
    interval: string;
    intervalHint: string;
    lang: string;
    sender: string;
    senderHint: (company: string) => string;
  };
}

const ru: ReminderLabels = {
  remind: "Напомнить",
  remindTitle: (n) => `Напомнить об оплате: ${n}`,
  channels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "текст" },
  state: {
    never: "не напоминали",
    today: (c) => `напомнили сегодня (${c})`,
    daysAgo: (d, c) => `напомнили ${d} дн. назад (${c})`,
    by: (n) => n,
  },
  contacts: {
    title: "Контакты для напоминаний",
    hint: "Куда писать о долге. Хранятся по IDNO фирмы.",
    emails: "E-mail",
    emailsHint: "Можно несколько, через запятую",
    phone: "Телефон для WhatsApp / Viber",
    phoneHint: "Например 079 123 456 или +373 79 123 456",
    person: "Контактное лицо",
    lang: "Язык сообщений",
    langDefault: (l) => `По умолчанию (${l})`,
    paused: "Не напоминать (пауза)",
    pauseReason: "Причина паузы",
    pausedBadge: "Пауза",
    edit: "Изменить",
    add: "Добавить контакты",
    save: "Сохранить",
    cancel: "Отмена",
    empty: "Контактов нет — добавьте e-mail или телефон.",
    suggestions: "Из карточек клиентов с этим IDNO:",
    use: "Взять",
    saved: "Контакты сохранены",
    invalidEmail: (l) => `Не похоже на e-mail: ${l}`,
    invalidPhone: "Телефон не распознан — пример: 079 123 456 или +373 79 123 456",
    tooMany: "Не больше 5 адресов",
    error: "Не удалось сохранить",
    updated: (w, t) => `изменил ${w}, ${t}`,
    readOnly: "Только просмотр",
  },
  dialog: {
    title: "Напомнить об оплате",
    balance: "Долг",
    overdue: "Просрочено",
    invoices: "Просроченные счета",
    colDoc: "Счёт",
    colDate: "Дата",
    colLeft: "Не оплачено",
    colLate: "Просрочка",
    opening: "Остаток долга на начало",
    lateDays: (n) => `${n} дн.`,
    leftOf: (l, w) => `${l} из ${w}`,
    notDue: (n, s) => `Ещё ${n} на ${s} — срок оплаты не наступил.`,
    noOverdue: "Просроченных счетов нет — срок оплаты ещё не прошёл.",
    nothingOwed: "Эта фирма нам сейчас ничего не должна — напоминать не о чем.",
    lang: "Язык",
    text: "Текст сообщения",
    textHint: "Можно поправить перед отправкой. Суммы сервер пересчитает заново.",
    reset: "Вернуть исходный текст",
    sendEmail: "Отправить письмо",
    whatsapp: "WhatsApp",
    viber: "Viber",
    copy: "Скопировать текст",
    emailOff: "Почта не подключена — нужен ключ Resend",
    noEmail: "Нет e-mail — добавьте в контактах",
    noPhone: "Нет телефона — добавьте в контактах",
    emailTo: (l, f, t) => `Письмо уйдёт на ${l}, во вложении — акт сверки за ${f} – ${t}.`,
    paused: (r) => `Напоминания на паузе${r ? `: ${r}` : ""}. Снимите паузу в контактах, чтобы напомнить.`,
    readOnly: "Отправлять напоминания может только супер-админ.",
    confirmTitle: (c) => `Отправили сообщение в ${c}?`,
    confirmCopyTitle: "Отправили скопированный текст клиенту?",
    confirmHint: (d) => `Отметим в журнале, что напомнили, — тогда фирма уйдёт из списка на ${d} дн. Если не отправили, нажмите «Нет».`,
    confirmYes: "Да, отправили",
    confirmNo: "Нет",
    copied: "Текст скопирован",
    viberCopied: "Текст скопирован — вставьте его в чат Viber",
    copyFailed: "Не удалось скопировать — выделите текст и скопируйте вручную",
    sent: "Письмо отправлено",
    logged: "Письмо записано в журнал (почта не подключена)",
    recorded: "Отметили: напомнили",
    recentTitle: "Письмо уже отправляли",
    recentText: (t) => `Этой фирме уже ушло письмо-напоминание в ${t}. Отправить ещё одно?`,
    recentYes: "Отправить ещё раз",
    changed: "Суммы изменились (пришла оплата?) — текст обновлён, проверьте и отправьте снова.",
    failed: "Письмо не ушло — попробуйте позже",
    error: "Не получилось — попробуйте ещё раз",
    history: "Последние напоминания",
    close: "Закрыть",
    loadError: "Не удалось загрузить данные",
    contactsLink: "Контакты",
  },
  today: {
    recentTitle: (n) => `Уже напомнили: ${n}`,
    paused: (n) => `на паузе: ${n}`,
    allReminded: "Всем просроченным уже напомнили — ждём оплату.",
  },
  chip: (d) => `Не напоминали ${d}+ дн.`,
  settings: {
    title: "Напоминания о долгах",
    interval: "Напоминать не чаще, дней",
    intervalHint: "Фирма, которой напомнили недавно, уходит в «Уже напомнили» на это число дней.",
    lang: "Язык по умолчанию",
    sender: "Имя отправителя",
    senderHint: (c) => `В письме и подписи. Пусто — «${c}».`,
  },
};

const ro: ReminderLabels = {
  remind: "Amintește",
  remindTitle: (n) => `Memento de plată: ${n}`,
  channels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "text" },
  state: {
    never: "fără memento",
    today: (c) => `memento azi (${c})`,
    daysAgo: (d, c) => `memento acum ${d} zile (${c})`,
    by: (n) => n,
  },
  contacts: {
    title: "Contacte pentru mementouri",
    hint: "Unde scriem despre datorie. Păstrate după IDNO-ul firmei.",
    emails: "E-mail",
    emailsHint: "Pot fi mai multe, separate prin virgulă",
    phone: "Telefon pentru WhatsApp / Viber",
    phoneHint: "De exemplu 079 123 456 sau +373 79 123 456",
    person: "Persoana de contact",
    lang: "Limba mesajelor",
    langDefault: (l) => `Implicit (${l})`,
    paused: "Nu trimite mementouri (pauză)",
    pauseReason: "Motivul pauzei",
    pausedBadge: "Pauză",
    edit: "Modifică",
    add: "Adaugă contacte",
    save: "Salvează",
    cancel: "Anulează",
    empty: "Nu sunt contacte — adăugați un e-mail sau un telefon.",
    suggestions: "Din fișele clienților cu acest IDNO:",
    use: "Folosește",
    saved: "Contactele au fost salvate",
    invalidEmail: (l) => `Nu pare a fi e-mail: ${l}`,
    invalidPhone: "Telefon nerecunoscut — exemplu: 079 123 456 sau +373 79 123 456",
    tooMany: "Cel mult 5 adrese",
    error: "Nu s-a putut salva",
    updated: (w, t) => `modificat de ${w}, ${t}`,
    readOnly: "Doar vizualizare",
  },
  dialog: {
    title: "Memento de plată",
    balance: "Datorie",
    overdue: "Restant",
    invoices: "Facturi restante",
    colDoc: "Factura",
    colDate: "Data",
    colLeft: "Neachitat",
    colLate: "Întârziere",
    opening: "Sold datorie la început",
    lateDays: (n) => `${n} zile`,
    leftOf: (l, w) => `${l} din ${w}`,
    notDue: (n, s) => `Încă ${n} în sumă de ${s} — termenul nu a expirat.`,
    noOverdue: "Nu sunt facturi restante — termenul de plată nu a trecut.",
    nothingOwed: "Această firmă nu ne datorează nimic acum — nu e nimic de amintit.",
    lang: "Limba",
    text: "Textul mesajului",
    textHint: "Îl puteți corecta înainte de trimitere. Sumele le recalculează serverul.",
    reset: "Revino la textul inițial",
    sendEmail: "Trimite e-mail",
    whatsapp: "WhatsApp",
    viber: "Viber",
    copy: "Copiază textul",
    emailOff: "Poșta nu este conectată — e nevoie de cheia Resend",
    noEmail: "Nu există e-mail — adăugați-l în contacte",
    noPhone: "Nu există telefon — adăugați-l în contacte",
    emailTo: (l, f, t) => `E-mailul pleacă la ${l}, în anexă — actul de verificare ${f} – ${t}.`,
    paused: (r) => `Mementourile sunt în pauză${r ? `: ${r}` : ""}. Scoateți pauza din contacte ca să trimiteți.`,
    readOnly: "Doar super-adminul poate trimite mementouri.",
    confirmTitle: (c) => `Ați trimis mesajul în ${c}?`,
    confirmCopyTitle: "Ați trimis clientului textul copiat?",
    confirmHint: (d) => `Notăm în jurnal că ați amintit — firma iese din listă pentru ${d} zile. Dacă nu ați trimis, apăsați «Nu».`,
    confirmYes: "Da, am trimis",
    confirmNo: "Nu",
    copied: "Text copiat",
    viberCopied: "Text copiat — lipiți-l în chatul Viber",
    copyFailed: "Nu s-a copiat — selectați textul și copiați-l manual",
    sent: "E-mailul a fost trimis",
    logged: "E-mailul a fost notat în jurnal (poșta nu e conectată)",
    recorded: "Notat: memento trimis",
    recentTitle: "E-mailul a fost deja trimis",
    recentText: (t) => `Acestei firme i s-a trimis deja un memento la ${t}. Trimiteți încă unul?`,
    recentYes: "Trimite din nou",
    changed: "Sumele s-au schimbat (a venit o plată?) — textul e actualizat, verificați și trimiteți din nou.",
    failed: "E-mailul nu a plecat — încercați mai târziu",
    error: "Nu a reușit — încercați din nou",
    history: "Ultimele mementouri",
    close: "Închide",
    loadError: "Datele nu s-au încărcat",
    contactsLink: "Contacte",
  },
  today: {
    recentTitle: (n) => `Amintite deja: ${n}`,
    paused: (n) => `în pauză: ${n}`,
    allReminded: "Tuturor restanțierilor li s-a amintit — așteptăm plata.",
  },
  chip: (d) => `Fără memento ${d}+ zile`,
  settings: {
    title: "Mementouri despre datorii",
    interval: "Cel mult o dată la, zile",
    intervalHint: "Firma amintită recent trece la «Amintite deja» pentru atâtea zile.",
    lang: "Limba implicită",
    sender: "Numele expeditorului",
    senderHint: (c) => `În e-mail și semnătură. Gol — «${c}».`,
  },
};

const en: ReminderLabels = {
  remind: "Remind",
  remindTitle: (n) => `Payment reminder: ${n}`,
  channels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "text" },
  state: {
    never: "never reminded",
    today: (c) => `reminded today (${c})`,
    daysAgo: (d, c) => `reminded ${d} d ago (${c})`,
    by: (n) => n,
  },
  contacts: {
    title: "Reminder contacts",
    hint: "Where to write about the debt. Stored by the company IDNO.",
    emails: "E-mail",
    emailsHint: "Several allowed, comma-separated",
    phone: "Phone for WhatsApp / Viber",
    phoneHint: "E.g. 079 123 456 or +373 79 123 456",
    person: "Contact person",
    lang: "Message language",
    langDefault: (l) => `Default (${l})`,
    paused: "Do not remind (paused)",
    pauseReason: "Pause reason",
    pausedBadge: "Paused",
    edit: "Edit",
    add: "Add contacts",
    save: "Save",
    cancel: "Cancel",
    empty: "No contacts — add an e-mail or a phone.",
    suggestions: "From client cards with this IDNO:",
    use: "Use",
    saved: "Contacts saved",
    invalidEmail: (l) => `Not an e-mail: ${l}`,
    invalidPhone: "Phone not recognised — e.g. 079 123 456 or +373 79 123 456",
    tooMany: "At most 5 addresses",
    error: "Could not save",
    updated: (w, t) => `changed by ${w}, ${t}`,
    readOnly: "Read only",
  },
  dialog: {
    title: "Payment reminder",
    balance: "Debt",
    overdue: "Overdue",
    invoices: "Overdue invoices",
    colDoc: "Invoice",
    colDate: "Date",
    colLeft: "Unpaid",
    colLate: "Late by",
    opening: "Opening debt",
    lateDays: (n) => `${n} d`,
    leftOf: (l, w) => `${l} of ${w}`,
    notDue: (n, s) => `${n} more for ${s} — not yet due.`,
    noOverdue: "No overdue invoices — the payment term has not passed yet.",
    nothingOwed: "This company owes us nothing now — nothing to remind about.",
    lang: "Language",
    text: "Message",
    textHint: "You can edit it before sending. The server recomputes the amounts.",
    reset: "Back to the original text",
    sendEmail: "Send e-mail",
    whatsapp: "WhatsApp",
    viber: "Viber",
    copy: "Copy text",
    emailOff: "Mail is not connected — a Resend key is needed",
    noEmail: "No e-mail — add it in the contacts",
    noPhone: "No phone — add it in the contacts",
    emailTo: (l, f, t) => `The e-mail goes to ${l}, with the reconciliation act ${f} – ${t} attached.`,
    paused: (r) => `Reminders are paused${r ? `: ${r}` : ""}. Unpause in the contacts to remind.`,
    readOnly: "Only the super admin can send reminders.",
    confirmTitle: (c) => `Did you send the message in ${c}?`,
    confirmCopyTitle: "Did you send the copied text to the client?",
    confirmHint: (d) => `We record the reminder in the journal and the company leaves the list for ${d} days. If you did not send it, press «No».`,
    confirmYes: "Yes, sent",
    confirmNo: "No",
    copied: "Text copied",
    viberCopied: "Text copied — paste it into the Viber chat",
    copyFailed: "Could not copy — select the text and copy it by hand",
    sent: "E-mail sent",
    logged: "E-mail written to the log (mail not connected)",
    recorded: "Recorded: reminded",
    recentTitle: "E-mail already sent",
    recentText: (t) => `A reminder e-mail went to this company at ${t}. Send another one?`,
    recentYes: "Send again",
    changed: "The amounts changed (a payment came in?) — the text is updated, check it and send again.",
    failed: "The e-mail was not sent — try later",
    error: "Did not work — try again",
    history: "Recent reminders",
    close: "Close",
    loadError: "Could not load the data",
    contactsLink: "Contacts",
  },
  today: {
    recentTitle: (n) => `Already reminded: ${n}`,
    paused: (n) => `paused: ${n}`,
    allReminded: "Every overdue company has been reminded — waiting for payment.",
  },
  chip: (d) => `Not reminded ${d}+ d`,
  settings: {
    title: "Debt reminders",
    interval: "Remind at most every, days",
    intervalHint: "A company reminded recently moves to «Already reminded» for this many days.",
    lang: "Default language",
    sender: "Sender name",
    senderHint: (c) => `In the e-mail and signature. Empty — «${c}».`,
  },
};

export function getReminderLabels(locale: Locale): ReminderLabels {
  return locale === "ro" ? ro : locale === "en" ? en : ru;
}

/** «напомнили 3 дн. назад (WhatsApp)» from the newest reminder; null when never. */
export function reminderStateText(
  last: { at: string; channel: ReminderChannel } | null | undefined,
  ageDays: number | null,
  L: ReminderLabels,
): string {
  if (!last || ageDays === null) return L.state.never;
  const ch = L.channels[last.channel];
  return ageDays <= 0 ? L.state.today(ch) : L.state.daysAgo(ageDays, ch);
}
