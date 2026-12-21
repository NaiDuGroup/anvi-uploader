import type { PostcardPackChange } from "@/lib/postcard/postcardPackHistory";
/**
 * Order history drawer («Istoric — #9812»): plain sentences «<Name> (<role>) <verb>…».
 * Every verb phrase below comes WITHOUT the actor; the panel puts the name first.
 */
export interface OrderHistoryDictionary {
  /** «acum: În lucru» next to the title. */
  nowStatus: string;
  today: string;
  yesterday: string;
  roles: {
    admin: string;
    superadmin: string;
    workshop: string;
    client: string;
    dealer: string;
    unknown: string;
  };

  created: string;
  statusChanged: string;
  /** The order status followed its lines (not set by hand). */
  statusDerived: string;
  lineStatusChanged: (lineCode: string) => string;
  urgentOn: string;
  urgentOff: string;
  paidOn: string;
  paidOnline: (provider: string) => string;
  paidOff: string;
  priceSet: (to: string) => string;
  priceChanged: (from: string, to: string) => string;
  priceCleared: string;
  notesChanged: string;
  phoneChanged: (from: string, to: string) => string;
  clientLinked: string;
  clientNameChanged: (from: string, to: string) => string;
  clientCleared: string;
  issueSet: (reason: string) => string;
  issueCleared: string;
  approvalFeedback: string;
  trackingSet: (num: string) => string;
  trackingCleared: string;
  shippedOn: string;
  shippedOff: string;
  fileAdded: (name: string) => string;
  fileRemoved: (name: string) => string;
  fileUpdated: (name: string) => string;
  fileReplaced: (lineCode: string, oldName: string, newName: string) => string;
  fileReplacedShort: (lineCode: string) => string;
  layoutFlagged: (lineCode: string, reason: string) => string;
  layoutCleared: (lineCode: string) => string;
  layoutFixed: (lineCode: string) => string;
  /** The workshop switched the canvas edge in the layout window. */
  canvasEdgeChanged: (lineCode: string, white: boolean) => string;
  /** Postcards: the workshop's «Рез: Гильотина | Purcell» on the board. */
  workshopCutChanged: (lineCode: string, purcell: boolean) => string;
  workshopLayoutChanged: (lineCode: string, butt: boolean) => string;
  deleted: string;
  restored: string;
  paymentMismatch: (paid: string, total: string) => string;
  paymentBankPending: string;
  paymentNeedsCheck: string;
  paymentToAgree: string;
  paymentToAgreeUnchecked: string;
  paymentAttemptsExhausted: string;
  dealerEdited: string;
  dealerCancelled: string;
  urgencyDealerOn: (fee: string) => string;
  urgencyDealerOff: string;
  urgencyStaffOff: (fee: string) => string;
  urgencyFeeWaived: (fee: string) => string;
  /** Unknown action / field, or an old edit entry without details. */
  edited: string;
  /** The order was saved with 1 piece and / or «Печать на бумаге» although its names say otherwise. */
  nameHintsLeft: (d: { quantity: boolean; type: boolean }) => string;
  /** «В имени файла 48 шт: Vizitka 48 buc.jpg» — one small line per file. */
  nameHintQuantity: (named: number, file: string) => string;
  /** «Похоже на «Визитки»: a.jpg, b.jpg». */
  nameHintType: (type: string, files: string) => string;
  /** «и ещё 3». */
  nameHintMore: (count: number) => string;

  /** Small grey line under a sentence. */
  reason: (text: string) => string;
  comment: (text: string) => string;
  previousFiles: (count: number) => string;

  /** Parts of the «what changed» summary, joined with « · ». */
  change: {
    lineAdded: (name: string, qty: string | null) => string;
    lineRemoved: (name: string, qty: string | null) => string;
    lineQty: (name: string, from: string, to: string) => string;
    lineProduct: (from: string, to: string) => string;
    /** Files changed, no details (entries saved before 2026-12). */
    lineFiles: (name: string) => string;
    /** «Наклейки: + D.png, − B.png, A.png 60 → 70 шт». */
    lineFilesDetail: (
      name: string,
      d: {
        added: string[];
        removed: string[];
        copies: { name: string; from: string; to: string }[];
        /** Same file, new print side («файл X — теперь «Оборот»»); `side` already translated. */
        sides: { name: string; side: string }[];
        /** File moved in from another line (`from` = that line's name, `side` translated or null). */
        moved: { name: string; from: string; side: string | null }[];
      },
    ) => string;
    /** «Подушка: печать с двух сторон». */
    lineSides: (name: string, sides: 1 | 2) => string;
    /** «Pânză: белый край». */
    lineCanvasEdge: (name: string, white: boolean) => string;
    /** Postcard «Пакет файлов»: «Пакет карточек: изменены обороты (16 макетов)». */
    linePack: (d: PostcardPackChange) => string;
    lineOptions: (name: string) => string;
    price: (from: string, to: string) => string;
    client: (from: string, to: string) => string;
    phone: (from: string, to: string) => string;
    notes: string;
  };
  money: (mdl: number) => string;
  pcs: (n: number) => string;
  /**
   * Line names in an edit summary are the workshop board's names, often Russian
   * («Классическая белая кружка»). false → a name with Cyrillic letters is replaced
   * by the product type («Căni»); Latin names (A4, materials) stay.
   */
  cyrillicLineNames: boolean;
  empty: string;
}
