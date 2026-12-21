import type { AudienceReason } from "@/lib/comments/audience";

/** Order discussions: «@» mentions + «Ответить» in the comment panel, «Входящие» page, notices. */
export type InboxDictionary = {
  nav: string;
  title: string;
  /** «Для меня»: the first tab. */
  tabMe: string;
  tabMentions: string;
  tabDealers: string;
  tabUnread: string;
  emptyMe: string;
  emptyMentions: string;
  emptyDealers: string;
  emptyUnread: string;
  loadError: string;
  openOrder: string;
  pickRow: string;
  back: string;
  dealerChip: string;
  /** «ждёт 2 ч» */
  waiting: (duration: string) => string;
  durUnits: { d: string; h: string; m: string };
  /** «3 комментария · 1 от клиента» chips in «Все непрочитанные». */
  unreadComments: (n: number) => string;
  unreadClient: (n: number) => string;
  /** «3 отметки» on a grouped «Меня отметили» row. */
  mentionsCount: (n: number) => string;
  /** Tooltip of the nav counter: orders with something unread for me. */
  navTitle: (orders: number) => string;
  markAllRead: string;
  /** Why a message is for the reader (row chips, notice). */
  reasons: Record<AudienceReason, string>;
  /** «Клиент ждёт · 25 мин» */
  clientWaits: (duration: string) => string;
  /** Short role after a name: «Виктор · цех». */
  roleShort: (role: string) => string;
  // ── notice in the corner ──
  noticeReply: string;
  /** «и ещё 2 сообщения» */
  noticeMore: (n: number) => string;
  noticeClose: string;
  noticeLabel: string;
  // ── «Получат» above the composer ──
  recipients: string;
  recipientsNone: string;
  /** Button «+ отметить». */
  recipientsAdd: string;
  recipientsAllAdmins: (n: number) => string;
  recipientsWorkshop: (n: number) => string;
  recipientsMore: (n: number) => string;
  // ── comment panel ──
  reply: string;
  /** «Ответ · Анна: …» strip above the composer. */
  replyingTo: (name: string) => string;
  cancelReply: string;
  replyDeleted: string;
  mentionHint: string;
  mentionWorkshopGroup: string;
  mentionWorkshopGroupHint: string;
  /** Group token typed in the text (without «@»). */
  workshopToken: string;
  mentionNoMatch: string;
  mentionsYou: string;
  /** Red «@» chip on order rows / board cards. */
  mentionChipTitle: string;
  // ── «О заказе» column ──
  orderSummary: string;
  /** «3 позиции» */
  positions: (n: number) => string;
  urgent: string;
  /** «ещё 3» under a long list of lines. */
  moreLines: (n: number) => string;
  /** Phone: «Весь заказ · 3 позиции» opens the whole order above the messages. */
  wholeOrder: (positions: string) => string;
  messagesCount: (n: number) => string;
  factTotal: string;
  factPhone: string;
  factCreated: string;
  factSent: string;
  note: string;
  paidChip: string;
  unpaidChip: string;
  orderLoadError: string;
  /** Divider above the messages the reader has not seen yet. */
  newDivider: string;
  /** «Ветка:» before the thread shown. */
  threadLabel: string;
  // ── line threads (stage 2) ──
  threadAll: string;
  /** «Строка 2» */
  lineWord: (n: number) => string;
  /** «Ветка · 3» chip on a line card. */
  threadCount: (n: number) => string;
  /** «решено» inside a chip. */
  threadResolvedChip: string;
  /** «Решено» chip on a line card. */
  threadResolvedBadge: string;
  /** «В ветку:» before the picker. */
  toThread: string;
  resolveThread: string;
  reopenThread: string;
  resolvedNote: (name: string, time: string) => string;
  reopenedNote: (name: string, time: string) => string;
  autoReopenedNote: (name: string, time: string) => string;
  threadEmpty: string;
  openThread: string;
  threadResolvedHint: string;
  /** Title of the line label above a message (click filters to the thread). */
  showThread: string;
  // ── client chat vs internal comments ──
  /** Next to the client chat title: the client sees it. */
  clientChatStrip: string;
  clientChatComposer: string;
  /** Next to the internal comments title. */
  internalStrip: string;
  /** Tooltip / aria of the internal comments button on order rows. */
  internalCommentsTitle: string;
  /** Guard before sending an internal-looking text to the client. */
  internalGuardText: string;
  internalGuardMove: string;
  internalGuardSend: string;
  internalGuardCancel: string;
  // ── read receipts ──
  /** «Прочитали: Иван, Виктор» (n = how many people; one person gets the singular). */
  receiptReadBy: (names: string, n: number) => string;
  /** «Ещё не видел(а): Андрей». */
  receiptNotSeen: (names: string, n: number) => string;
  /** «и ещё 2» after the first names. */
  receiptMore: (n: number) => string;
  /** List headings: «Прочитал(а)» for one person, «Прочитали» for more. */
  receiptReadHeading: (n: number) => string;
  receiptUnreadHeading: (n: number) => string;
  /** Client chat, staff side: «Прочитано клиентом · 14:05». */
  receiptReadByClient: (time: string) => string;
  receiptNotReadByClient: string;
  /** Client chat, client side (no staff names): «Прочитано студией · 14:05». */
  receiptReadByStudio: (time: string) => string;
  receiptNotReadByStudio: string;
  // ── photos in conversations ──
  /** «Фото» / «Фото · 3» for a photo-only message. */
  photo: (n: number) => string;
  attachPhoto: string;
  photoPasteHint: string;
  dropPhotos: string;
  photoTooLarge: (maxMb: number) => string;
  photoBadType: string;
  photoTooMany: (max: number) => string;
  photoUploadFailed: string;
  photoRetry: string;
  photoRemove: string;
  photoUploading: string;
  /** Why Send is disabled: a photo failed to upload. */
  photoFixFailed: string;
  /** Sent twice at the same moment (409). */
  photoAlreadySent: string;
  /** Over the limit of one message: `n` of `max` characters. */
  textTooLong: (n: number, max: number) => string;
  /** The answered comment / the line was deleted while the message was written. */
  sendTargetGone: string;
  /** The comment being changed was deleted: the changed text moved to the composer. */
  editTargetGone: string;
  photoOpen: string;
  viewerClose: string;
  viewerPrev: string;
  viewerNext: string;
  viewerDownload: string;
  viewerOriginal: string;
  viewerCounter: (i: number, n: number) => string;
};
