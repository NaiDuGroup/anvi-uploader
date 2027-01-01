import { countRu } from "@/lib/settlements/plural";
import type { PhotoLabDictionary } from "./types";

const orders = (n: number) => countRu(n, "заказ", "заказа", "заказов");
const lines = (l: string[]) => l.join(", ");

export const photoLabRu: PhotoLabDictionary = {
  replaceHint: "Фото ещё не в лаборатории. Размер, бумага, количество и цена останутся. Старый файл уйдёт в архив.",
  replaceDone: "Фото заменено. В лабораторию уйдёт новое.",
  replaceSent: "Фото уже отправлено в лабораторию, здесь его не заменить.",
  replacePhotoOnly: "Лаборатории нужно фото: JPG, PNG, HEIC или TIFF в одну страницу.",
  nav: "Лаборатория",
  waiting: "Ждём лабораторию",
  place: { workshop: "Цех", lab: "Лаборатория", studio: "Студия" },
  notHanded: "не передано",
  queued: "ждёт отправки",
  sending: "отправляется",
  problem: "проблема с файлом",
  atLab: "в печати",
  until: (day) => `до ${day}`,
  received: "получено",
  studioOpen: "не готово",
  studioDone: "готово",
  workshopWaiting: "ждёт",
  workshopPrinting: "печатается",
  workshopDone: "готово",
  workshopNotSent: "не передано",
  photos: (n) => `${n} фото`,
  boardNote: (n) => `ещё ${n} фото в лаборатории`,
  boardNoteTitle: "Эти фото печатает лаборатория. Цеху с ними делать ничего не нужно.",

  startWork: "Передать в работу",
  startWorkHint: "Позиции цеха уйдут в цех, фото встанут в очередь лаборатории",
  makeAt: (place) => `Делаем: ${place}`,
  markStudioDone: "Готово, сделали в студии",
  markStudioOpen: "Вернуть: ещё не готово",
  finishTitle: "Какая бумага?",
  finishText: "В заказе не указано, глянцевая бумага или матовая. Лаборатории это нужно знать.",
  glossy: "Глянцевая",
  matte: "Матовая",
  linesAtLab: (l) => `Заказ ещё не готов: фото не вернулись из лаборатории (${lines(l)}). Отметьте их полученными на странице «Лаборатория».`,

  filter: "Лаборатория",
  filterAll: "Лаборатория: все",
  filterNotHanded: "Фото не переданы",
  filterQueued: "В очереди на отправку",
  filterAtLab: "В лаборатории",
  filterWaiting: "Ждём только лабораторию",

  title: "Лаборатория",
  intro: "Фото, которые печатает лаборатория. Письмо уходит, только когда вы нажмёте «Отправить».",
  loadFailed: "Не удалось загрузить страницу",
  retryLoad: "Повторить",
  queueTitle: "К отправке",
  queueEmpty: "Очередь пуста. Фото попадают сюда, когда заказ передан в работу.",
  noEmail: "Не указан адрес лаборатории, отправить нельзя.",
  openSettings: "Открыть настройки",
  cutoffNow: "Лаборатория принимает файлы до 17:10. Отправьте сейчас, чтобы фото были готовы завтра.",
  cutoffPassed: "Приём на сегодня закончен в 17:10. Эти фото пойдут в следующую партию.",
  bannerNow: (o, p) => `Не отправлены в лабораторию: ${p} фото, ${orders(o)}. Приём файлов до 17:10.`,
  open: "Открыть",
  selectOrder: (n) => `Отправить позицию ${n}`,
  selectAll: "Выбрать все",
  byFormat: "По форматам",
  byOrder: "По заказам",
  ordersCount: orders,
  blockedTitle: "Нельзя отправить",
  block: {
    no_files: "Нет файлов",
    unknown_format: "Неизвестный формат",
    unknown_paper: "Не указана бумага: глянцевая или матовая",
    external_link: "Вместо файла ссылка",
    bad_copies: "Неверное количество копий",
    file_missing: "Файл не найден в хранилище",
    not_convertible: "Файл не открывается как фото, в JPG не перевести",
  },
  blockFix: "Замените файл в заказе, и позиция снова встанет в очередь.",
  chooseFinish: "Выбрать бумагу",
  toWorkshop: "Вернуть в цех",
  total: "Всего",
  send: (n) => `Отправить: ${n} фото`,
  confirmSendTitle: "Отправить в лабораторию?",
  confirmSendText: (p) => `${p.photos} фото, ${orders(p.orders)}. Письмо со ссылкой на архив уйдёт на ${p.email}.`,
  confirmSend: "Отправить",
  cancel: "Отмена",
  close: "Закрыть",

  otherTitle: "Не в партиях",
  otherHint: "Фото, которые ещё не передали в работу или отправили в лабораторию вручную.",
  stateByHand: "В лаборатории, отправлено вручную",
  stateNotHanded: "Не передано",
  stateIssue: "В заказе проблема",
  toQueue: "В очередь",
  alreadyThere: "Уже в лаборатории",
  receive: "Получено",

  shipmentsTitle: "Партии",
  shipmentsEmpty: "Партий пока нет",
  building: "Собираем архив",
  buildingHint: "Письмо уйдёт само, когда архив будет готов. Страницу можно закрыть.",
  failed: "Не отправлено",
  sentAt: (when, who) => `Отправлено ${when}, ${who}`,
  expected: "Ожидаем",
  changeDate: "Изменить дату",
  save: "Сохранить",
  emailSent: (to) => `Письмо ушло на ${to}`,
  emailLogged: (to) => `Почта не подключена: письмо на ${to} только записано в журнал`,
  emailCopies: (l) => `Копия: ${l}`,
  emailFailed: "Письмо не ушло",
  linkUntil: (day) => `Ссылка работает до ${day}`,
  linkExpired: "Срок ссылки истёк",
  download: "Скачать архив",
  resendEmail: "Отправить письмо ещё раз",
  retry: "Повторить",
  receiveAll: "Получено всё",
  receiveLine: "Получено",
  requeue: "Отправить заново",
  requeueHint: "Позиция снова встанет в очередь и уйдёт со следующей партией",
  allReceived: "Всё получено",
  filesInArchive: (n, size) => `${countRu(n, "файл", "файла", "файлов")}, ${size}`,
  lineStatus: {
    SENT: "в лаборатории",
    RECEIVED: "получено",
    PENDING: "собираем",
    BLOCKED: "не вошло, проблема с файлом",
    RETURNED: "вернулось в очередь",
    REQUEUED: "отправим заново",
  },
  warning: {
    changed: "Заказ изменили после отправки. У лаборатории старые файлы.",
    deleted: "Позицию удалили из заказа после отправки. Предупредите лабораторию.",
    order_trashed: "Заказ удалён или отменён после отправки. Предупредите лабораторию.",
    issue: "В заказе отмечена проблема.",
    requeued: "Позиция снова в очереди.",
  },
  failReason: (code) => {
    switch (code) {
      case "email_failed":
        return "Письмо не ушло. Фото остались в очереди.";
      case "email_unknown":
        return "Связь прервалась во время отправки письма. Возможно, оно ушло. Проверьте с лабораторией, потом нажмите «Повторить».";
      case "no_email_settings":
        return "Не указан адрес лаборатории. Фото остались в очереди.";
      case "no_lines":
        return "Отправлять нечего: у всех позиций проблема с файлами.";
      case "too_slow":
        return "Архив не успел собраться. Отправьте меньше заказов за раз.";
      case "too_big":
        return "Архив слишком большой. Отправьте меньше заказов за раз.";
      default:
        return "Архив не собрался. Фото остались в очереди.";
    }
  },
  confirmReceiveTitle: "Фото получены?",
  confirmReceiveText: (n) => `Отметим полученными: ${n} фото.`,
  confirmReady: (o) => `Станут «Готово в студии»: ${o}.`,
  confirmNotify: (o) => `Клиенту уйдёт письмо «заказ готов»: ${o}.`,
  confirmStillWait: (o) => `Ещё не готовы, ждут другие позиции: ${o}.`,
  confirmReceive: "Получено",
  error: (code) => {
    switch (code) {
      case "changed":
        return "Очередь изменилась, пока страница была открыта. Проверьте её и нажмите ещё раз.";
      case "no_email_settings":
        return "Не указан адрес лаборатории.";
      case "nothing_to_send":
        return "Отправлять нечего.";
      case "lines_blocked":
        return "Одну из позиций отправить нельзя. Проверьте список.";
      case "archive_gone":
        return "Архив уже удалён из хранилища. Отправьте позиции заново.";
      case "email_failed":
        return "Письмо не ушло. Попробуйте ещё раз.";
      case "price_required":
        return "Сначала назначьте цену заказа.";
      case "line_started":
        return "Поздно менять: позиция уже печатается.";
      case "nothing_to_hand_over":
        return "Всё уже передано.";
      case "order_closed":
        return "Заказ уже готов или выдан.";
      case "wrong_state":
        return "Состояние уже изменилось. Обновите страницу.";
      default:
        return "Не получилось. Попробуйте ещё раз.";
    }
  },

  settingsTitle: "Фотолаборатория",
  settingsHint: "Сюда уходит письмо со ссылкой на архив. Пока адрес пустой, отправить фото нельзя.",
  settingsEmail: "Почта лаборатории",
  settingsCopies: "Копия письма",
  settingsCopiesHint: (n) => `Необязательно. До ${n} адресов через запятую. Лаборатория их не видит.`,
  settingsBadCopy: (v) => `Проверьте адрес для копии: ${v}`,
  settingsTooManyCopies: (n) => `Не больше ${n} адресов для копии.`,
  settingsSubject: "Тема письма",
  settingsSubjectHint: "К теме добавится имя папки, например «Peciati 30.12».",
  settingsMessage: "Текст письма",
  settingsMessageHint: "Список форматов, количество и ссылка добавятся сами.",
  settingsSaved: "Сохранено",
  settingsBadEmail: "Проверьте адрес почты.",

  historyPlace: (line, from, to) => `изменил(а), где делаем позицию ${line}: ${from} → ${to}`,
  historyQueued: (line) => `поставил(а) позицию ${line} в очередь лаборатории ещё раз`,
  historySent: (line) => `отправил(а) позицию ${line} в лабораторию`,
  historySentByHand: (line) => `отметил(а), что позиция ${line} уже в лаборатории`,
  historyReceived: (line) => `получил(а) позицию ${line} из лаборатории`,
  historyStudio: (line, done) => (done ? `отметил(а), что позиция ${line} готова в студии` : `вернул(а) позицию ${line} в работу`),
};
