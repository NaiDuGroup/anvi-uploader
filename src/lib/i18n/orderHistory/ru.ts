import { countRu } from "@/lib/settlements/plural";
import type { OrderHistoryDictionary } from "./types";

const designs = (n: number): string => countRu(n, "макет", "макета", "макетов");
const named = (d: { count: number; names?: string[] }): string => (d.names ? d.names.join(", ") : designs(d.count));

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export const orderHistoryRu: OrderHistoryDictionary = {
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
    lineAdded: (name, qty) => `+ ${name}${qty ? `, ${qty}` : ""}`,
    lineRemoved: (name, qty) => `− ${name}${qty ? `, ${qty}` : ""}`,
    lineQty: (name, from, to) => `${name}: ${from} → ${to}`,
    lineProduct: (from, to) => `${from} → ${to}`,
    lineFiles: (name) => `${name}: файлы изменены`,
    lineFilesDetail: (name, d) =>
      `${name}: ${[
        d.added.length ? `${d.added.length > 1 ? "добавлены файлы" : "добавлен файл"} ${d.added.join(", ")}` : null,
        d.removed.length ? `${d.removed.length > 1 ? "удалены файлы" : "удалён файл"} ${d.removed.join(", ")}` : null,
        ...d.sides.map((x) => `файл ${x.name} — теперь «${x.side}»`),
        ...d.moved.map((x) => `файл ${x.name} перенесён из «${x.from}»${x.side ? ` как «${x.side}»` : ""}`),
        ...d.copies.map((c) => `${c.name} ${c.from} → ${c.to}`),
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineSides: (name, sides) => `${name}: ${sides === 2 ? "печать с двух сторон" : "печать с одной стороны"}`,
    lineCanvasEdge: (name, white) => `${name}: край холста — ${white ? "белый" : "зеркальный"}`,
    linePack: (d) =>
      `Пакет карточек: ${[
        d.became ? `позиция стала пакетом (${designs(d.became)})` : null,
        d.ended ? "позиция больше не пакет" : null,
        d.added ? `добавлено: ${named(d.added)}` : null,
        d.removed ? `убрано: ${named(d.removed)}` : null,
        d.backs ? `изменены обороты (${designs(d.backs)})` : null,
        ...(d.setCopies ?? []).map((c) => `${c.set == null ? "" : `набор «${c.set}» — `}по ${c.to} шт каждого макета вместо ${c.from}`),
        ...(d.copies ?? []).map((c) => `${c.name} ${c.from} → ${c.to} шт`),
        d.moreCopies ? `изменено количество (${designs(d.moreCopies)})` : null,
        d.renamed && d.renamed.length <= 3 ? d.renamed.map((r) => `набор «${r.from || "без имени"}» теперь «${r.to || "без имени"}»`).join(", ") : null,
        d.renamed && d.renamed.length > 3 ? `переименованы наборы (${d.renamed.length})` : null,
        d.regrouped ? `перенесено в другой набор: ${designs(d.regrouped)}` : null,
        d.mixed === true ? "наборы вместе на листах" : d.mixed === false ? "каждый набор на своих листах" : null,
        d.reordered ? "изменён порядок макетов" : null,
      ]
        .filter(Boolean)
        .join(", ")}`,
    lineOptions: (name) => `${name}: другие параметры`,
    price: (from, to) => `Цена: ${from} → ${to}`,
    client: (from, to) => `Клиент: ${from} → ${to}`,
    phone: (from, to) => `Телефон: ${from} → ${to}`,
    notes: "заметки изменены",
  },
  money: (mdl) => `${num(mdl)} лей`,
  pcs: (n) => `${n} шт`,
  cyrillicLineNames: true,
  empty: "—",
};
