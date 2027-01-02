import type { LineParamKey } from "@/lib/orderEditDiff";

/**
 * Order history drawer («Istoric — #9812»): plain sentences «<Name> (<role>) <verb>…».
 * Every verb phrase below comes WITHOUT the actor; the panel puts the name first.
 */
export interface OrderHistoryDictionary {
  /** The replaced file had another number of pages; null = not counted. */
  pagesChanged: (from: number | null, to: number | null) => string;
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
  workshopSheetChanged: (lineCode: string, sheet: "A4+" | "A3+") => string;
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

  /** «What changed» under an edit (`src/lib/orderHistoryChanges.ts`): blocks of rows, whole words. */
  change: {
    blocks: { added: string; removed: string; changed: string };
    /** A line whose product type the app no longer knows. */
    otherLine: string;
    /** «4 позиции по 4 шт»; `qty` null when the entry does not say it. */
    lineCount: (count: number, qty: string | null) => string;
    /** «позиция 3», «позиции 1–4», «позиции 1, 3». */
    positions: (positions: readonly number[]) => string;
    /** «Позиция 1: front.jpg, back.jpg». */
    positionFiles: (position: number, files: string) => string;
    /** «Файлы: a.jpg, b.jpg». */
    files: (files: string) => string;
    /** Board words inside a stored line name → this language («2 стороны» → «2 fețe»). */
    nameParts: Record<string, string>;
    /** «было A → стало B». */
    was: (from: string, to: string) => string;
    /** The product was swapped, names unknown or not readable in this language. */
    productChanged: string;
    quantity: (from: string, to: string) => string;
    sides: (sides: 1 | 2) => string;
    canvasEdge: (white: boolean) => string;
    /** Files changed, no details (entries saved before 2026-12). */
    filesChanged: string;
    filesAdded: (count: number, names: string) => string;
    filesRemoved: (count: number, names: string) => string;
    /** Same file, new print side; `side` already translated. */
    fileSide: (name: string, side: string) => string;
    /** File moved in from another line (`from` = that line in words, `side` translated or null). */
    fileMoved: (name: string, from: string, side: string | null) => string;
    fileCopies: (name: string, from: string, to: string) => string;
    /** Postcard «Пакет файлов»: designs, backs, copies, sets. `names` null = only counted. */
    pack: {
      became: (designs: number) => string;
      ended: string;
      added: (designs: number, names: string | null) => string;
      removed: (designs: number, names: string | null) => string;
      backs: (designs: number) => string;
      /** Copies of every design of a set; `set` null = of the whole pack. */
      setCopies: (set: string | null, from: string, to: string) => string;
      moreCopies: (designs: number) => string;
      /** null = a set without a name. */
      renamed: (from: string | null, to: string | null) => string;
      renamedMany: (sets: number) => string;
      regrouped: (designs: number) => string;
      /** Sets together on the sheets / each on its own. */
      mixed: (together: boolean) => string;
      reordered: string;
      /** No longer collated into a calendar / block. */
      apart: string;
      /** «Точный размер, не ужимать» on / off. */
      exactSize: (on: boolean) => string;
      /** Backs head up as in a book / turned over the top. */
      headUpBacks: (on: boolean) => string;
    };
    /** Print options changed, which ones is not known. */
    options: string;
    /** After named options: others changed too. */
    optionsMore: string;
    param: Record<LineParamKey, string>;
    paramSet: (to: string) => string;
    paramCleared: (from: string) => string;
    /** The option changed, its value has no text in this language. */
    paramChanged: (label: string) => string;
    colorMode: Record<string, string>;
    cm: (size: string) => string;
    price: { label: string; was: (from: string | null, to: string | null) => string };
    client: { label: string; was: (from: string | null, to: string | null) => string };
    phone: { label: string; was: (from: string | null, to: string | null) => string };
    notes: { label: string; changed: string; added: (text: string) => string; removed: (text: string) => string };
  };
  money: (mdl: number) => string;
  pcs: (n: number) => string;
  /**
   * Line names in an edit are the workshop board's names, often Russian
   * («Классическая белая кружка»). false → parts with Cyrillic letters are left out
   * (the product type is always shown); Latin parts (A4, materials) stay.
   */
  cyrillicLineNames: boolean;
  empty: string;
  /** Instead of a missing client name / phone: «не указан». */
  notSet: string;
}
