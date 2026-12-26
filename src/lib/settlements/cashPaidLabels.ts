/** «Оплачено наличными» labels (ru / ro / en): supplier card + accountant summary. */
import type { Locale } from "@/lib/i18n/types";
import type { CashCsvLabels, CashMarkBlock, CashSource } from "./cashPaid";
import { countEn, countRo, countRu } from "./plural";

export interface CashPaidLabels {
  /** Card button: «Оплачено наличными…». */
  markButton: string;
  selected: (n: number, sum: string) => string;
  selectAll: string;
  clearSelection: string;
  untilLabel: string;
  untilButton: string;
  untilNone: string;
  /** Short source names for the badge. */
  sourceShort: Record<CashSource, string>;
  /** Radio labels in the dialog. */
  sourceLong: Record<CashSource, string>;
  badge: (source: string) => string;
  badgeTitle: (date: string, note: string | null) => string;
  dialogTitle: string;
  dialogHint: string;
  dialogCount: (n: number, sum: string) => string;
  sourceTitle: string;
  paidAtLabel: string;
  paidAtHint: string;
  noteLabel: string;
  notePlaceholder: string;
  save: string;
  cancel: string;
  undo: string;
  undoTitle: string;
  undoConfirm: string;
  done: (n: number, sum: string) => string;
  skipped: (n: number) => string;
  undone: string;
  error: string;
  blocked: Record<CashMarkBlock, string>;
  /** Summary for the accountant. */
  summaryLine: (count: number, sum: string) => string;
  /** `staff` (employees' own money: the company owes them) is passed only when it is not zero. */
  summaryBySource: (till: string, owner: string, unknown: string, staff?: string | null) => string;
  /** Part of the summary on invoices before «Дата начала учёта» (not in the balances). */
  summaryBeforeStart: (count: number, sum: string) => string;
  beforeStartBadge: string;
  beforeStartHint: string;
  summaryOpen: string;
  summaryClose: string;
  listTitle: string;
  listHint: string;
  listEmpty: string;
  invoices: (n: number) => string;
  csv: string;
  csvLabels: CashCsvLabels;
  colInvoice: string;
  colDate: string;
  colAmount: string;
  colPaid: string;
  colSource: string;
  colNote: string;
  openCard: string;
}

const RU: CashPaidLabels = {
  markButton: "Оплачено наличными…",
  selected: (n, sum) => `Выбрано: ${countRu(n, "фактура", "фактуры", "фактур")} на ${sum}`,
  selectAll: "Выбрать все неоплаченные",
  clearSelection: "Снять выбор",
  untilLabel: "Неоплаченные до даты",
  untilButton: "Отметить",
  untilNone: "До этой даты неоплаченных фактур нет.",
  sourceShort: { till: "касса", owner: "владелец", staff: "сотрудник", unknown: "?" },
  sourceLong: {
    till: "Из кассы",
    owner: "Лично владелец",
    staff: "Свои деньги сотрудника — фирма должна ему",
    unknown: "Не известно — уточнит бухгалтер",
  },
  badge: (s) => `наличными · ${s}`,
  badgeTitle: (date, note) => `Оплачено наличными ${date}${note ? ` · ${note}` : ""}`,
  dialogTitle: "Оплачено наличными",
  dialogHint:
    "Фактуры оплачены наличными у поставщика — из кассы магазина или из кармана владельца. Они перестанут считаться долгом; бухгалтер потом проведёт их как расход кассы или как деньги учредителя.",
  dialogCount: (n, sum) => `${countRu(n, "фактура", "фактуры", "фактур")} на ${sum}`,
  sourceTitle: "Откуда деньги",
  paidAtLabel: "Дата оплаты",
  paidAtHint: "Пусто — дата каждой фактуры.",
  noteLabel: "Комментарий",
  notePlaceholder: "Например: платила Анна в магазине поставщика",
  save: "Отметить",
  cancel: "Отмена",
  undo: "Снять",
  undoTitle: "Снять отметку «наличными»?",
  undoConfirm: "Фактура снова будет считаться неоплаченной.",
  done: (n, sum) => `Отмечено: ${countRu(n, "фактура", "фактуры", "фактур")} на ${sum}`,
  skipped: (n) => `Пропущено: ${countRu(n, "фактура", "фактуры", "фактур")} (уже оплачены или есть связь с платежом)`,
  undone: "Отметка снята",
  error: "Не удалось сохранить",
  blocked: {
    not_found: "фактура не найдена",
    not_live: "фактура не действует",
    not_positive: "сторно или нулевая сумма",
    receipt: "уже оплачена на месте (B/f)",
    already_cash: "уже отмечена наличными",
    has_allocations: "есть связь с платежом — сначала отвяжите",
    in_payment_order: "уже в платёжке maib",
  },
  summaryLine: (count, sum) => `Оплачено наличными: ${countRu(count, "фактура", "фактуры", "фактур")} на ${sum}`,
  summaryBySource: (a, b, c, d) => `касса ${a}, владелец ${b}, неизвестно ${c}${d ? `; фирма должна сотрудникам ${d}` : ""}`,
  summaryBeforeStart: (count, sum) => `из них до начала учёта: ${countRu(count, "фактура", "фактуры", "фактур")} на ${sum} — в сальдо не входят`,
  beforeStartBadge: "до начала учёта",
  beforeStartHint: "Фактура раньше даты начала учёта: в списке видна, в сальдо не входит.",
  summaryOpen: "Показать список",
  summaryClose: "Скрыть список",
  listTitle: "Фактуры, оплаченные наличными",
  listHint: "Для бухгалтера: провести как расход кассы или как деньги учредителя (тогда фирма должна владельцу).",
  listEmpty: "Отметок нет.",
  invoices: (n) => countRu(n, "фактура", "фактуры", "фактур"),
  csv: "Скачать CSV",
  csvLabels: {
    header: ["Поставщик", "IDNO", "Фактура", "Дата фактуры", "Сумма", "Оплачено", "Источник", "Комментарий", "Отметил"],
    sources: { till: "Из кассы", owner: "Лично владелец", staff: "Свои деньги сотрудника", unknown: "Не известно" },
  },
  colInvoice: "Фактура",
  colDate: "Дата",
  colAmount: "Сумма",
  colPaid: "Оплачено",
  colSource: "Источник",
  colNote: "Комментарий",
  openCard: "Открыть карточку",
};

const RO: CashPaidLabels = {
  markButton: "Achitat în numerar…",
  selected: (n, sum) => `Selectate: ${countRo(n, "factură", "facturi")} pe ${sum}`,
  selectAll: "Selectează toate neachitate",
  clearSelection: "Anulează selecția",
  untilLabel: "Neachitate până la data",
  untilButton: "Marchează",
  untilNone: "Nu sunt facturi neachitate până la această dată.",
  sourceShort: { till: "casa", owner: "proprietar", staff: "angajat", unknown: "?" },
  sourceLong: {
    till: "Din casă",
    owner: "Personal proprietarul",
    staff: "Banii proprii ai angajatului — firma îi datorează",
    unknown: "Necunoscut — va preciza contabilul",
  },
  badge: (s) => `numerar · ${s}`,
  badgeTitle: (date, note) => `Achitat în numerar ${date}${note ? ` · ${note}` : ""}`,
  dialogTitle: "Achitat în numerar",
  dialogHint:
    "Facturile au fost achitate în numerar la furnizor — din casa magazinului sau din buzunarul proprietarului. Nu vor mai fi socotite datorie; contabilul le va înregistra ca cheltuială din casă sau ca bani ai fondatorului.",
  dialogCount: (n, sum) => `${countRo(n, "factură", "facturi")} pe ${sum}`,
  sourceTitle: "De unde au fost banii",
  paidAtLabel: "Data plății",
  paidAtHint: "Gol — data fiecărei facturi.",
  noteLabel: "Comentariu",
  notePlaceholder: "De exemplu: a plătit Ana la magazinul furnizorului",
  save: "Marchează",
  cancel: "Anulare",
  undo: "Anulează",
  undoTitle: "Anulați marcajul «în numerar»?",
  undoConfirm: "Factura va fi din nou socotită neachitată.",
  done: (n, sum) => `Marcate: ${countRo(n, "factură", "facturi")} pe ${sum}`,
  skipped: (n) => `Omise: ${countRo(n, "factură", "facturi")} (deja achitate sau legate de o plată)`,
  undone: "Marcaj anulat",
  error: "Nu s-a putut salva",
  blocked: {
    not_found: "factura nu a fost găsită",
    not_live: "factura nu este valabilă",
    not_positive: "stornare sau sumă zero",
    receipt: "deja achitată pe loc (B/f)",
    already_cash: "deja marcată în numerar",
    has_allocations: "legată de o plată — dezlegați mai întâi",
    in_payment_order: "deja într-un ordin de plată maib",
  },
  summaryLine: (count, sum) => `Achitat în numerar: ${countRo(count, "factură", "facturi")} pe ${sum}`,
  summaryBySource: (a, b, c, d) => `casa ${a}, proprietar ${b}, necunoscut ${c}${d ? `; firma datorează angajaților ${d}` : ""}`,
  summaryBeforeStart: (count, sum) =>
    `dintre ele înainte de începutul evidenței: ${countRo(count, "factură", "facturi")} pe ${sum} — nu intră în sold`,
  beforeStartBadge: "înainte de începutul evidenței",
  beforeStartHint: "Factură anterioară datei de început a evidenței: apare în listă, nu intră în sold.",
  summaryOpen: "Arată lista",
  summaryClose: "Ascunde lista",
  listTitle: "Facturi achitate în numerar",
  listHint: "Pentru contabil: de înregistrat ca cheltuială din casă sau ca bani ai fondatorului (atunci firma îi datorează proprietarului).",
  listEmpty: "Nu sunt marcaje.",
  invoices: (n) => countRo(n, "factură", "facturi"),
  csv: "Descarcă CSV",
  csvLabels: {
    header: ["Furnizor", "IDNO", "Factura", "Data facturii", "Suma", "Achitat", "Sursa", "Comentariu", "Marcat de"],
    sources: { till: "Din casă", owner: "Personal proprietarul", staff: "Banii angajatului", unknown: "Necunoscut" },
  },
  colInvoice: "Factura",
  colDate: "Data",
  colAmount: "Suma",
  colPaid: "Achitat",
  colSource: "Sursa",
  colNote: "Comentariu",
  openCard: "Deschide fișa",
};

const EN: CashPaidLabels = {
  markButton: "Paid in cash…",
  selected: (n, sum) => `Selected: ${countEn(n, "invoice", "invoices")} for ${sum}`,
  selectAll: "Select all unpaid",
  clearSelection: "Clear selection",
  untilLabel: "Unpaid up to date",
  untilButton: "Mark",
  untilNone: "No unpaid invoices up to this date.",
  sourceShort: { till: "till", owner: "owner", staff: "employee", unknown: "?" },
  sourceLong: {
    till: "From the till",
    owner: "Owner personally",
    staff: "An employee's own money — the company owes them",
    unknown: "Unknown — the accountant will clarify",
  },
  badge: (s) => `cash · ${s}`,
  badgeTitle: (date, note) => `Paid in cash ${date}${note ? ` · ${note}` : ""}`,
  dialogTitle: "Paid in cash",
  dialogHint:
    "The invoices were paid in cash at the supplier — from the shop's till or the owner's pocket. They stop counting as debt; the accountant later books them as a till expense or as founder's money.",
  dialogCount: (n, sum) => `${countEn(n, "invoice", "invoices")} for ${sum}`,
  sourceTitle: "Where the money came from",
  paidAtLabel: "Payment date",
  paidAtHint: "Empty — each invoice's own date.",
  noteLabel: "Comment",
  notePlaceholder: "E.g. Ana paid at the supplier's shop",
  save: "Mark",
  cancel: "Cancel",
  undo: "Remove",
  undoTitle: "Remove the «in cash» mark?",
  undoConfirm: "The invoice will count as unpaid again.",
  done: (n, sum) => `Marked: ${countEn(n, "invoice", "invoices")} for ${sum}`,
  skipped: (n) => `Skipped: ${countEn(n, "invoice", "invoices")} (already paid or linked to a payment)`,
  undone: "Mark removed",
  error: "Could not save",
  blocked: {
    not_found: "invoice not found",
    not_live: "invoice is not valid",
    not_positive: "credit note or zero total",
    receipt: "already paid on the spot (B/f)",
    already_cash: "already marked as cash",
    has_allocations: "linked to a payment — unlink it first",
    in_payment_order: "already in a maib payment order",
  },
  summaryLine: (count, sum) => `Paid in cash: ${countEn(count, "invoice", "invoices")} for ${sum}`,
  summaryBySource: (a, b, c, d) => `till ${a}, owner ${b}, unknown ${c}${d ? `; the company owes employees ${d}` : ""}`,
  summaryBeforeStart: (count, sum) =>
    `of them before the accounting start: ${countEn(count, "invoice", "invoices")} for ${sum} — not in the balances`,
  beforeStartBadge: "before accounting start",
  beforeStartHint: "Invoice dated before the accounting start: listed, not in the balances.",
  summaryOpen: "Show list",
  summaryClose: "Hide list",
  listTitle: "Invoices paid in cash",
  listHint: "For the accountant: book as a till expense or as founder's money (then the company owes the owner).",
  listEmpty: "No marks.",
  invoices: (n) => countEn(n, "invoice", "invoices"),
  csv: "Download CSV",
  csvLabels: {
    header: ["Supplier", "IDNO", "Invoice", "Invoice date", "Amount", "Paid on", "Source", "Comment", "Marked by"],
    sources: { till: "From the till", owner: "Owner personally", staff: "Employee's own money", unknown: "Unknown" },
  },
  colInvoice: "Invoice",
  colDate: "Date",
  colAmount: "Amount",
  colPaid: "Paid on",
  colSource: "Source",
  colNote: "Comment",
  openCard: "Open card",
};

export const CASH_PAID_LABELS: Record<Locale, CashPaidLabels> = { ru: RU, ro: RO, en: EN };

export function getCashPaidLabels(locale: Locale): CashPaidLabels {
  return CASH_PAID_LABELS[locale] ?? RU;
}
