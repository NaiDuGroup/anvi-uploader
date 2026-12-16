import type { InboxDictionary } from "./types";

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

export const inboxRu: InboxDictionary = {
  nav: "Входящие",
  title: "Входящие",
  intro: "Где вас упомянули, кто из клиентов ждёт ответа и всё непрочитанное по заказам.",
  tabMentions: "Меня упомянули",
  tabDealers: "Дилеры ждут ответа",
  tabUnread: "Все непрочитанные",
  emptyMentions: "За последние 30 дней вас никто не упоминал.",
  emptyDealers: "Никто из клиентов не ждёт ответа.",
  emptyUnread: "Всё прочитано.",
  loadError: "Не удалось загрузить. Попробуйте ещё раз.",
  openOrder: "Открыть заказ",
  pickRow: "Выберите строку слева, чтобы открыть обсуждение.",
  back: "Назад",
  newChip: "новое",
  dealerChip: "Дилер",
  internalChip: "внутри",
  clientChip: "клиент",
  waiting: (d) => `ждёт ${d}`,
  durUnits: { d: "д", h: "ч", m: "мин" },
  unreadComments: (n) => `${n} ${plural(n, "комментарий", "комментария", "комментариев")}`,
  unreadClient: (n) => `${n} от клиента`,
  navTitle: (m, d) => `Упоминаний: ${m} · клиенты ждут: ${d}`,
  reply: "Ответить",
  replyingTo: (name) => `Ответ · ${name}`,
  cancelReply: "Отменить ответ",
  replyDeleted: "сообщение удалено",
  mentionHint: "@ — упомянуть коллегу",
  mentionWorkshopGroup: "цех",
  mentionWorkshopGroupHint: "все сотрудники цеха",
  workshopToken: "цех",
  mentionNoMatch: "Никого не найдено",
  mentionsYou: "вас упомянули",
  mentionChipTitle: "Вас упомянули в комментариях",
  photo: (n) => (n > 1 ? `Фото · ${n}` : "Фото"),
  attachPhoto: "Прикрепить фото",
  photoPasteHint: "Ctrl+V — вставить фото из буфера",
  dropPhotos: "Отпустите, чтобы прикрепить фото",
  photoTooLarge: (mb) => `Фото больше ${mb} МБ — выберите поменьше`,
  photoBadType: "Можно прикрепить только фото: JPG, PNG, WebP или GIF",
  photoTooMany: (max) => `Не больше ${max} фото в одном сообщении`,
  photoUploadFailed: "Не загрузилось",
  photoRetry: "Повторить",
  photoRemove: "Убрать фото",
  photoUploading: "Фото ещё загружаются…",
  photoOpen: "Открыть фото",
  viewerClose: "Закрыть",
  viewerPrev: "Предыдущее фото",
  viewerNext: "Следующее фото",
  viewerDownload: "Скачать",
  viewerOriginal: "Открыть оригинал",
  viewerCounter: (i, n) => `${i} из ${n}`,
};
