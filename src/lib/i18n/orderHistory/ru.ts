import { countRu, pluralRu } from "@/lib/settlements/plural";
import type { OrderHistoryDictionary } from "./types";

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** «1–4» for a run, «1, 3» otherwise. */
const range = (p: readonly number[]) =>
  p.length > 2 && p.every((n, i) => i === 0 || n === p[i - 1]! + 1) ? `${p[0]}–${p[p.length - 1]}` : p.join(", ");

const positionsWord = (n: number) => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "позиция";
  return m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "позиции" : "позиций";
};

const designs = (n: number) => countRu(n, "макет", "макета", "макетов");
/** «у 1 макета», «у 16 макетов». */
const ofDesigns = (n: number) => `у ${n} ${pluralRu(n, "макета", "макетов", "макетов")}`;
const setName = (s: string | null) => (s ? `«${s}»` : "без имени");

export const orderHistoryRu: OrderHistoryDictionary = {
  pagesChanged: (from, to) => `страниц было ${from ?? "?"}, стало ${to ?? "?"}`,
  nowStatus: "сейчас:",
  today: "Сегодня",
  yesterday: "Вчера",
  roles: {
    admin: "студия",
    superadmin: "администратор",
    workshop: "цех",
    client: "клиент",
    dealer: "дилер",
    unknown: "система",
  },

  created: "создал(а) заказ",
  statusChanged: "сменил(а) статус",
  statusDerived: "статус сменился сам, по позициям",
  lineStatusChanged: (line) => `сменил(а) статус позиции ${line}`,
  urgentOn: "отметил(а) заказ как срочный",
  urgentOff: "снял(а) срочность",
  paidOn: "отметил(а) заказ как оплаченный",
  paidOnline: (provider) => `оплатил(а) заказ онлайн (${provider})`,
  paidOff: "снял(а) отметку об оплате",
  priceSet: (to) => `указал(а) цену: ${to}`,
  priceChanged: (from, to) => `изменил(а) цену: ${from} → ${to}`,
  priceCleared: "убрал(а) цену",
  notesChanged: "изменил(а) заметки",
  phoneChanged: (from, to) => `изменил(а) телефон: ${from} → ${to}`,
  clientLinked: "привязал(а) заказ к клиенту из базы",
  clientNameChanged: (from, to) => `изменил(а) имя клиента: ${from} → ${to}`,
  clientCleared: "отвязал(а) заказ от клиента",
  issueSet: (reason) => `отметил(а) проблему: ${reason}`,
  issueCleared: "убрал(а) проблему",
  approvalFeedback: "попросил(а) изменить макет",
  trackingSet: (n) => `добавил(а) трек-номер ${n}`,
  trackingCleared: "убрал(а) трек-номер",
  shippedOn: "отметил(а) заказ как отправленный",
  shippedOff: "снял(а) отметку «отправлен»",
  fileAdded: (name) => `добавил(а) файл ${name}`,
  fileRemoved: (name) => `удалил(а) файл ${name}`,
  fileUpdated: (name) => `изменил(а) файл ${name}`,
  fileReplaced: (line, o, n) => `заменил(а) файл в позиции ${line}: ${o} → ${n}`,
  fileReplacedShort: (line) => `заменил(а) файл в позиции ${line}`,
  layoutFlagged: (line, reason) => `отметил(а) проблему с файлом в позиции ${line}: ${reason}`,
  layoutCleared: (line) => `снял(а) отметку «Ждёт файл» с позиции ${line}`,
  canvasEdgeChanged: (line, white) => `сменил(а) край холста в позиции ${line}: ${white ? "белый" : "зеркальный"}`,
  workshopCutChanged: (line, purcell) => `сменил(а) рез в позиции ${line}: ${purcell ? "Purcell" : "гильотина"}`,
  workshopSheetChanged: (line, sheet) => `сменил(а) лист для печати в позиции ${line}: ${sheet}`,
  workshopLayoutChanged: (line, butt) => `сменил(а) раскладку в позиции ${line}: ${butt ? "стык в стык" : "с припусками"}`,
  layoutFixed: (line) => `прислал(а) новый файл для позиции ${line}`,
  deleted: "переместил(а) заказ в корзину",
  restored: "вернул(а) заказ из корзины",
  paymentMismatch: (paid, total) => `оплатил(а) онлайн другую сумму: ${paid} вместо ${total}`,
  paymentBankPending: "оплатил(а) онлайн, банк ещё подтверждает платёж (Paynet, статус 3) — ждём ответа",
  paymentNeedsCheck: "платёж больше суток висит в банке (Paynet, статус 3) — проверить вручную с Paynet",
  paymentToAgree: "повторил(а) заказ после включения «Оплата при получении», оплата картой не завершена — договориться об оплате, перед приёмом денег проверить Paynet",
  paymentToAgreeUnchecked: "повторил(а) заказ после включения «Оплата при получении», оплату картой проверить не удалось — договориться об оплате, перед приёмом денег проверить Paynet",
  paymentAttemptsExhausted: "больше не может запустить онлайн-оплату (все попытки Paynet использованы) — связаться с клиентом",
  dealerEdited: "изменил(а) заказ",
  dealerCancelled: "отменил(а) заказ",
  urgencyDealerOn: (fee) => `попросил(а) сделать заказ срочно (${fee})`,
  urgencyDealerOff: "отказался(-ась) от срочности",
  urgencyStaffOff: (fee) => `снял(а) срочность и доплату ${fee}`,
  urgencyFeeWaived: (fee) => `снял(а) доплату за срочность ${fee}`,
  edited: "изменил(а) заказ",
  nameHintsLeft: ({ quantity, type }) =>
    [
      quantity ? "оставил(а) 1 шт, хотя в имени файла указано больше" : null,
      type ? "оставил(а) «Печать на бумаге», хотя похоже на другой тип" : null,
    ]
      .filter(Boolean)
      .join("; "),
  nameHintQuantity: (named, file) => `В имени файла ${named} шт, в заказе 1: ${file}`,
  nameHintType: (type, files) => `Похоже на «${type}»: ${files}`,
  nameHintMore: (count) => `и ещё ${count}`,

  reason: (text) => `Причина: ${text}`,
  comment: (text) => `«${text}»`,
  previousFiles: (count) => `Старые файлы (${count})`,

  change: {
    blocks: { added: "Добавлено", removed: "Удалено", changed: "Изменено" },
    otherLine: "Позиция",
    lineCount: (count, qty) => `${count} ${positionsWord(count)}${qty ? ` по ${qty}` : ""}`,
    positions: (p) => `${p.length > 1 ? "позиции" : "позиция"}\u00a0${range(p)}`,
    positionFiles: (position, files) => `Позиция ${position}: ${files}`,
    files: (files) => `Файлы: ${files}`,
    nameParts: { color: "цветная", bw: "ч/б" },
    was: (from, to) => `было ${from} → стало ${to}`,
    productChanged: "изделие заменено",
    quantity: (from, to) => `было ${from} → стало ${to}`,
    sides: (sides) => (sides === 2 ? "теперь печать с двух сторон" : "теперь печать с одной стороны"),
    canvasEdge: (white) => `край холста теперь ${white ? "белый" : "зеркальный"}`,
    filesChanged: "изменены файлы",
    filesAdded: (count, names) => `${count > 1 ? "добавлены файлы" : "добавлен файл"} ${names}`,
    filesRemoved: (count, names) => `${count > 1 ? "удалены файлы" : "удалён файл"} ${names}`,
    fileSide: (name, side) => `файл ${name} — теперь «${side}»`,
    fileMoved: (name, from, side) => `файл ${name} перенесён из «${from}»${side ? ` как «${side}»` : ""}`,
    fileCopies: (name, from, to) => `файл ${name}: было ${from} → стало ${to}`,
    pack: {
      became: (n) => `теперь это пакет файлов, ${designs(n)}`,
      ended: "теперь это не пакет файлов",
      added: (n, names) => (names ? `${n > 1 ? "добавлены макеты" : "добавлен макет"} ${names}` : `добавлено ${designs(n)}`),
      removed: (n, names) => (names ? `${n > 1 ? "удалены макеты" : "удалён макет"} ${names}` : `удалено ${designs(n)}`),
      backs: (n) => `изменены обороты ${ofDesigns(n)}`,
      setCopies: (set, from, to) => `${set ? `набор «${set}», ` : ""}каждый макет: было ${from} → стало ${to}`,
      moreCopies: (n) => `изменено количество ${ofDesigns(n)}`,
      renamed: (from, to) => `название набора: было ${setName(from)} → стало ${setName(to)}`,
      renamedMany: (n) => `изменены названия наборов (${n})`,
      regrouped: (n) => (n === 1 ? "1 макет перенесён в другой набор" : `перенесено в другой набор: ${designs(n)}`),
      mixed: (together) => (together ? "наборы теперь вместе на листах" : "каждый набор теперь на своих листах"),
      reordered: "изменён порядок макетов",
      apart: "больше не собирается в календарь / блок",
      exactSize: (on) => (on ? "картинки печатаются точно в размер, без ужатия" : "картинки снова немного ужимаются под рез"),
      headUpBacks: (on) => (on ? "оборот теперь головой вверх, как в книге" : "оборот теперь через верх"),
    },
    options: "изменены параметры печати",
    optionsMore: "изменены и другие параметры печати",
    param: {
      size: "размер",
      printSize: "размер печати",
      garmentSizes: "размеры изделий",
      finishing: "отделка",
      sticker: "наклейка",
      colorMode: "цветность",
      itemColor: "цвет изделия",
      item: "изделие",
      comment: "комментарий",
    },
    paramSet: (to) => `добавлено «${to}»`,
    paramCleared: (from) => `убрано «${from}»`,
    paramChanged: (label) => `${label}: изменено`,
    colorMode: { color: "цветная", bw: "ч/б" },
    cm: (size) => `${size.replace(/\./g, ",")} см`,
    price: {
      label: "Цена",
      was: (from, to) => (to ? `была ${from ?? "не указана"} → ${from ? "стала " : ""}${to}` : `была ${from ?? "не указана"} → убрана`),
    },
    client: {
      label: "Клиент",
      was: (from, to) => (to ? `был ${from ?? "не указан"} → ${from ? "стал " : ""}${to}` : `был ${from ?? "не указан"} → убран`),
    },
    phone: {
      label: "Телефон",
      was: (from, to) => (to ? `был ${from ?? "не указан"} → ${from ? "стал " : ""}${to}` : `был ${from ?? "не указан"} → убран`),
    },
    notes: {
      label: "Заметки",
      changed: "Заметки изменены",
      added: (text) => `добавлено: «${text}»`,
      removed: (text) => `убрано: «${text}»`,
    },
  },
  money: (mdl) => `${num(mdl)} лей`,
  pcs: (n) => `${n} шт`,
  cyrillicLineNames: true,
  empty: "—",
  notSet: "не указан",
};
