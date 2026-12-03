import type { Locale } from "@/lib/i18n/types";
import type { QuestionStatus } from "./types";

/** Status filter chips on the page (`all` = every status). */
export type QuestionFilter = "open" | "answered" | "done" | "all";
export const QUESTION_FILTERS: QuestionFilter[] = ["open", "answered", "done", "all"];

export interface AccountantQuestionLabels {
  title: string;
  hintOwner: string;
  hintAccountant: string;
  readOnlyBanner: string;
  filters: Record<QuestionFilter, string>;
  status: Record<QuestionStatus, string>;
  empty: string;
  loadError: string;
  newQuestion: string;
  askAccountant: string;
  counterpartyQuestions: string;
  noCounterpartyQuestions: string;
  situation: string;
  question: string;
  options: string;
  optionOther: string;
  otherNeedsComment: string;
  amount: string;
  links: string;
  settlementCard: string;
  bankTx: string;
  bankIn: string;
  bankOut: string;
  salesInvoice: string;
  purchaseInvoice: string;
  askedBy: (name: string, date: string) => string;
  answeredBy: (name: string, date: string) => string;
  resolvedBy: (name: string, date: string) => string;
  answer: string;
  chooseAnswer: string;
  changeAnswer: string;
  answerSaved: string;
  thread: string;
  noMessages: string;
  messagePlaceholder: string;
  send: string;
  done: string;
  doneTitle: string;
  doneHint: string;
  resolutionNote: string;
  cancelQuestion: string;
  cancelTitle: string;
  cancelHint: string;
  reopen: string;
  edit: string;
  save: string;
  close: string;
  back: string;
  form: {
    createTitle: string;
    editTitle: string;
    title: string;
    titlePlaceholder: string;
    situation: string;
    situationPlaceholder: string;
    question: string;
    questionPlaceholder: string;
    options: string;
    optionsHint: string;
    amount: string;
    currency: string;
    idno: string;
    name: string;
    create: string;
    required: string;
  };
  saveError: string;
  created: string;
  saved: string;
  deletedUser: string;
}

const RU: AccountantQuestionLabels = {
  title: "Вопросы бухгалтеру",
  hintOwner: "Спорные случаи для бухгалтера. Бухгалтер выбирает ответ — вы делаете и закрываете вопрос.",
  hintAccountant: "Выберите вариант ответа или напишите комментарий. Остальные разделы «Бухгалтерии» — только просмотр.",
  readOnlyBanner: "Режим бухгалтера: только просмотр. Отвечать можно во вкладке «Вопросы бухгалтеру».",
  filters: { open: "Открытые", answered: "Отвечены", done: "Сделано", all: "Все" },
  status: { open: "Ждёт ответа", answered: "Отвечен", done: "Сделано", cancelled: "Отменён" },
  empty: "Вопросов нет",
  loadError: "Не удалось загрузить вопросы",
  newQuestion: "Новый вопрос",
  askAccountant: "Спросить бухгалтера",
  counterpartyQuestions: "Вопросы бухгалтеру",
  noCounterpartyQuestions: "Открытых вопросов по контрагенту нет",
  situation: "Что видим",
  question: "Вопрос",
  options: "Варианты ответа",
  optionOther: "Другое (напишу комментарий)",
  otherNeedsComment: "Для «Другое» напишите комментарий",
  amount: "Сумма",
  links: "Связано",
  settlementCard: "Карточка взаиморасчётов",
  bankTx: "Платёж",
  bankIn: "входящий",
  bankOut: "исходящий",
  salesInvoice: "Наша e-Factura",
  purchaseInvoice: "Входящая e-Factura",
  askedBy: (n, d) => `Спросил(а) ${n}, ${d}`,
  answeredBy: (n, d) => `Ответ: ${n}, ${d}`,
  resolvedBy: (n, d) => `Закрыл(а) ${n}, ${d}`,
  answer: "Ответ бухгалтера",
  chooseAnswer: "Выберите ответ",
  changeAnswer: "Изменить ответ",
  answerSaved: "Ответ сохранён",
  thread: "Обсуждение",
  noMessages: "Сообщений пока нет",
  messagePlaceholder: "Комментарий…",
  send: "Отправить",
  done: "Сделано",
  doneTitle: "Вопрос решён",
  doneHint: "Что сделали по ответу бухгалтера (видно в карточке вопроса).",
  resolutionNote: "Что сделали",
  cancelQuestion: "Отменить",
  cancelTitle: "Отменить вопрос?",
  cancelHint: "Вопрос уйдёт из открытых. Причину можно написать (необязательно).",
  reopen: "Открыть снова",
  edit: "Изменить",
  save: "Сохранить",
  close: "Закрыть",
  back: "Назад",
  form: {
    createTitle: "Вопрос бухгалтеру",
    editTitle: "Изменить вопрос",
    title: "Коротко",
    titlePlaceholder: "Платёж от другой фирмы",
    situation: "Что видим",
    situationPlaceholder: "Факты: дата, сумма, кто платил, назначение…",
    question: "Вопрос",
    questionPlaceholder: "Как провести этот платёж?",
    options: "Варианты ответа",
    optionsHint: "Каждый вариант с новой строки. Можно оставить пустым.",
    amount: "Сумма",
    currency: "Валюта",
    idno: "IDNO",
    name: "Контрагент",
    create: "Отправить вопрос",
    required: "Заполните «Коротко», «Что видим» и «Вопрос»",
  },
  saveError: "Не удалось сохранить",
  created: "Вопрос отправлен бухгалтеру",
  saved: "Сохранено",
  deletedUser: "удалённый пользователь",
};

const RO: AccountantQuestionLabels = {
  title: "Întrebări contabilului",
  hintOwner: "Cazuri neclare pentru contabil. Contabilul alege răspunsul — voi îl aplicați și închideți întrebarea.",
  hintAccountant: "Alegeți o variantă de răspuns sau scrieți un comentariu. Restul secțiunii «Contabilitate» — doar vizualizare.",
  readOnlyBanner: "Mod contabil: doar vizualizare. Puteți răspunde în fila «Întrebări contabilului».",
  filters: { open: "Deschise", answered: "Cu răspuns", done: "Rezolvate", all: "Toate" },
  status: { open: "Așteaptă răspuns", answered: "Cu răspuns", done: "Rezolvat", cancelled: "Anulat" },
  empty: "Nu sunt întrebări",
  loadError: "Întrebările nu au putut fi încărcate",
  newQuestion: "Întrebare nouă",
  askAccountant: "Întreabă contabilul",
  counterpartyQuestions: "Întrebări contabilului",
  noCounterpartyQuestions: "Nu sunt întrebări deschise pentru acest partener",
  situation: "Ce vedem",
  question: "Întrebarea",
  options: "Variante de răspuns",
  optionOther: "Altceva (scriu un comentariu)",
  otherNeedsComment: "Pentru «Altceva» scrieți un comentariu",
  amount: "Suma",
  links: "Legături",
  settlementCard: "Fișa decontărilor",
  bankTx: "Plată",
  bankIn: "încasare",
  bankOut: "plată efectuată",
  salesInvoice: "e-Factura noastră",
  purchaseInvoice: "e-Factura primită",
  askedBy: (n, d) => `Întrebat de ${n}, ${d}`,
  answeredBy: (n, d) => `Răspuns: ${n}, ${d}`,
  resolvedBy: (n, d) => `Închis de ${n}, ${d}`,
  answer: "Răspunsul contabilului",
  chooseAnswer: "Alegeți răspunsul",
  changeAnswer: "Schimbă răspunsul",
  answerSaved: "Răspunsul a fost salvat",
  thread: "Discuție",
  noMessages: "Încă nu sunt mesaje",
  messagePlaceholder: "Comentariu…",
  send: "Trimite",
  done: "Rezolvat",
  doneTitle: "Întrebare rezolvată",
  doneHint: "Ce s-a făcut după răspunsul contabilului (se vede în fișa întrebării).",
  resolutionNote: "Ce s-a făcut",
  cancelQuestion: "Anulează",
  cancelTitle: "Anulați întrebarea?",
  cancelHint: "Întrebarea iese din cele deschise. Motivul este opțional.",
  reopen: "Redeschide",
  edit: "Modifică",
  save: "Salvează",
  close: "Închide",
  back: "Înapoi",
  form: {
    createTitle: "Întrebare contabilului",
    editTitle: "Modifică întrebarea",
    title: "Pe scurt",
    titlePlaceholder: "Plată de la altă firmă",
    situation: "Ce vedem",
    situationPlaceholder: "Fapte: data, suma, cine a plătit, destinația…",
    question: "Întrebarea",
    questionPlaceholder: "Cum înregistrăm această plată?",
    options: "Variante de răspuns",
    optionsHint: "Fiecare variantă pe un rând nou. Poate rămâne gol.",
    amount: "Suma",
    currency: "Valuta",
    idno: "IDNO",
    name: "Partener",
    create: "Trimite întrebarea",
    required: "Completați «Pe scurt», «Ce vedem» și «Întrebarea»",
  },
  saveError: "Nu s-a putut salva",
  created: "Întrebarea a fost trimisă contabilului",
  saved: "Salvat",
  deletedUser: "utilizator șters",
};

const EN: AccountantQuestionLabels = {
  title: "Questions for accountant",
  hintOwner: "Unclear cases for the accountant. The accountant picks an answer — you apply it and close the question.",
  hintAccountant: "Pick an answer or write a comment. The rest of Bookkeeping is read-only.",
  readOnlyBanner: "Accountant mode: read-only. Answer in the «Questions for accountant» tab.",
  filters: { open: "Open", answered: "Answered", done: "Done", all: "All" },
  status: { open: "Awaiting answer", answered: "Answered", done: "Done", cancelled: "Cancelled" },
  empty: "No questions",
  loadError: "Could not load questions",
  newQuestion: "New question",
  askAccountant: "Ask the accountant",
  counterpartyQuestions: "Questions for accountant",
  noCounterpartyQuestions: "No open questions for this counterparty",
  situation: "What we see",
  question: "Question",
  options: "Answer options",
  optionOther: "Other (I'll comment)",
  otherNeedsComment: "Write a comment for «Other»",
  amount: "Amount",
  links: "Linked",
  settlementCard: "Settlement card",
  bankTx: "Payment",
  bankIn: "incoming",
  bankOut: "outgoing",
  salesInvoice: "Our e-Factura",
  purchaseInvoice: "Incoming e-Factura",
  askedBy: (n, d) => `Asked by ${n}, ${d}`,
  answeredBy: (n, d) => `Answered by ${n}, ${d}`,
  resolvedBy: (n, d) => `Closed by ${n}, ${d}`,
  answer: "Accountant's answer",
  chooseAnswer: "Choose an answer",
  changeAnswer: "Change answer",
  answerSaved: "Answer saved",
  thread: "Discussion",
  noMessages: "No messages yet",
  messagePlaceholder: "Comment…",
  send: "Send",
  done: "Done",
  doneTitle: "Question resolved",
  doneHint: "What was done after the accountant's answer (shown on the question).",
  resolutionNote: "What was done",
  cancelQuestion: "Cancel",
  cancelTitle: "Cancel the question?",
  cancelHint: "It leaves the open list. A reason is optional.",
  reopen: "Reopen",
  edit: "Edit",
  save: "Save",
  close: "Close",
  back: "Back",
  form: {
    createTitle: "Question for accountant",
    editTitle: "Edit question",
    title: "In short",
    titlePlaceholder: "Payment from another company",
    situation: "What we see",
    situationPlaceholder: "Facts: date, amount, payer, purpose…",
    question: "Question",
    questionPlaceholder: "How do we book this payment?",
    options: "Answer options",
    optionsHint: "One option per line. May be left empty.",
    amount: "Amount",
    currency: "Currency",
    idno: "IDNO",
    name: "Counterparty",
    create: "Send question",
    required: "Fill in «In short», «What we see» and «Question»",
  },
  saveError: "Could not save",
  created: "Question sent to the accountant",
  saved: "Saved",
  deletedUser: "deleted user",
};

export const ACCOUNTANT_QUESTION_LABELS: Readonly<Record<Locale, AccountantQuestionLabels>> = { ru: RU, ro: RO, en: EN };

export function getAccountantQuestionLabels(locale: Locale): AccountantQuestionLabels {
  return ACCOUNTANT_QUESTION_LABELS[locale] ?? RU;
}
