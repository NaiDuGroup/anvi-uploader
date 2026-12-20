/** Order discussions: «@» mentions + «Ответить» in the comment panel, «Входящие» page. */
export type InboxDictionary = {
  nav: string;
  title: string;
  intro: string;
  tabMentions: string;
  tabDealers: string;
  tabUnread: string;
  emptyMentions: string;
  emptyDealers: string;
  emptyUnread: string;
  loadError: string;
  openOrder: string;
  pickRow: string;
  back: string;
  newChip: string;
  dealerChip: string;
  internalChip: string;
  clientChip: string;
  /** «ждёт 2 ч» */
  waiting: (duration: string) => string;
  durUnits: { d: string; h: string; m: string };
  /** «3 комментария · 1 от клиента» chips in «Все непрочитанные». */
  unreadComments: (n: number) => string;
  unreadClient: (n: number) => string;
  /** «3 упоминания» on a grouped «Меня упомянули» row. */
  mentionsCount: (n: number) => string;
  navTitle: (mentions: number, dealers: number) => string;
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
  // ── «О заказе» card ──
  orderSummary: string;
  /** «3 позиции» */
  positions: (n: number) => string;
  urgent: string;
  /** «ещё 3» under a long list of lines. */
  moreLines: (n: number) => string;
  showLess: string;
  collapseSummary: string;
  expandSummary: string;
  // ── line threads (stage 2) ──
  threadAll: string;
  /** «Строка 2» */
  lineWord: (n: number) => string;
  /** «Стр. 2» in the chips. */
  lineWordShort: (n: number) => string;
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
  /** Strip on the client chat panel: everything here goes to the client. */
  clientChatStrip: string;
  clientChatComposer: string;
  /** Strip under the internal comments header. */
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
  photoOpen: string;
  viewerClose: string;
  viewerPrev: string;
  viewerNext: string;
  viewerDownload: string;
  viewerOriginal: string;
  viewerCounter: (i: number, n: number) => string;
};
