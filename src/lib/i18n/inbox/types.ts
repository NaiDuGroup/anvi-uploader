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
};
