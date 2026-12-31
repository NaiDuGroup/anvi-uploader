/** «Открытки и карточки» · «Пакет файлов» in the order wizard (staff). */
export interface PostcardPackDictionary {
  pickButton: string;
  pickBusy: string;
  pickTitle: string;
  pickHint: string;
  /** Name of the row when the files came without an archive. */
  rowName: string;
  /** An archive in an ordinary row. */
  archiveNote: string;
  openAsPack: string;
  /** A PDF of several pages in a «Печать на бумаге» row / in a one-design card row. */
  pdfOffer: (pages: number) => string;
  pdfNote: (pages: number) => string;
  openPdf: string;
  /** PDFs that cannot be taken apart (file names). */
  pdfErrors: Record<"pdfLocked" | "pdfUnreadable" | "pdfTooLong", (files: string) => string>;
  downloadFailed: string;
  tooManyDesigns: (max: number) => string;
  skipped: (n: number) => string;
  /** The row was switched to another product: why it blocks, and the way back. */
  wrongType: string;
  backToCards: string;
  /** Dealer edit of an order with a pack made by the studio. */
  dealerLocked: string;
  designs: (n: number) => string;
  sets: (n: number) => string;
  sheets: (n: number, format: string) => string;
  pieces: (n: number) => string;
  /** «Далее» is blocked: no finished size yet. */
  blockSize: string;
  noSize: string;
  noPrice: string;
  namesTitle: string;
  /** Some of it was read from the order comment. */
  namesNotesTitle: string;
  namesSize: (size: string) => string;
  namesGsm: (gsm: number) => string;
  namesTwoSides: string;
  namesNothing: string;
  namesNoSize: string;
  namesSizesDiffer: string;
  namesNoGsm: string;
  namesPaperMissing: (gsm: number) => string;
  checkCopies: string;
  checkBack: string;
  confirmAll: string;
  totalDiffers: (named: number, now: number) => string;
  sheetOfEach: (sheets: number) => string;
  setSheetOfEach: (copies: number) => string;
  twoSidesNoBack: string;
  splitByOrder: string;
  allFronts: string;
  copiesForAll: string;
  copiesForSet: string;
  backForAll: string;
  backForSet: string;
  choose: string;
  noBack: string;
  fileIsBack: string;
  backOf: (name: string) => string;
  copiesOf: (name: string) => string;
  colFront: string;
  colBack: string;
  colCopies: string;
  removeDesign: (name: string) => string;
  setTitle: (name: string) => string;
  noSetTitle: string;
  backsTitle: string;
  backUsed: (n: number) => string;
  backUnused: string;
  fileIsFront: string;
  removeBack: (name: string) => string;
  withoutBack: (n: number) => string;
  missingFiles: (names: string, more: number) => string;
  showAll: (n: number) => string;
  collapse: string;
  mixSets: string;
  mixHint: string;
  separate: string;
  mixed: string;
  previewTitle: string;
  previewFront: string;
  previewBack: string;
  /** Under the back preview: how the backs stand there. */
  previewBackHint: string;
  /** Beside the dashed line of the preview. */
  cutLine: string;
  /** «Точный размер, не ужимать». */
  exactSize: string;
  exactSizeHint: string;
  /** Which way the back turns: «Через верх» / «Головой вверх, как книга». */
  backTurn: string;
  backOverTop: string;
  backOverTopHint: string;
  backHeadUp: string;
  backHeadUpHint: string;
  /** The archive held several sizes: a row for each. */
  splitBySize: (sizes: string) => string;
  /** The rows do not fit the order: nothing was added. */
  splitNoRoom: (sizes: number, free: number) => string;
  /** A CD inlay was found: which options were switched on for it. */
  inlayPreset: (exactSize: boolean, headUp: boolean) => string;
  sheetOf: (n: number, total: number) => string;
  sheetTimes: (count: number) => string;
  prevSheet: string;
  nextSheet: string;
  namesCrease: (lines: number) => string;
  /** Copies not read plainly. */
  copiesToCheck: (designs: number) => string;
  /** Backs proposed from the names / by «разбить по порядку». */
  backsFromNames: (designs: number) => string;
  backsFromOrder: (designs: number) => string;
  /** Step 2: what is still not confirmed. */
  unconfirmed: (copies: number, backs: number) => string;
  restoreBacks: string;
  /** An archive row: where the other packs are opened. */
  archiveOther: string;
  sizeMissing: string;
  /** Dealer edit: the row of the studio's pack. */
  lockedName: (designs: number, pieces: number) => string;
  badFiles: (n: number) => string;
  badFilesSizeHint: string;
  badFilesAll: string;
  removeBad: (n: number) => string;
  fileBroken: string;
  filePages: (pages: number) => string;
  /** `size` = finished, `bleed` = with its bleed. */
  fileShape: (size: string, bleed: string) => string;
  filePage: (size: string, bleed: string, page: string) => string;
  fileSmall: (size: string, dpi: number) => string;
  checkingFiles: (done: number, total: number) => string;
  blockFiles: (n: number) => string;
  /** One front, every back a card of its own. */
  oneFront: (backs: number) => string;
  /** Most files are backs no card uses. */
  unusedMost: (n: number, total: number) => string;
  blockUnused: (n: number, total: number) => string;
  /** Codes the server refuses a pack with. */
  errors: Record<
    | "postcard_pack_quantity"
    | "postcard_pack_sides"
    | "postcard_pack_files"
    | "postcard_pack_copies"
    | "postcard_pack_whole_sheet"
    | "postcard_pack_staff_only"
    | "postcard_pack_cards"
    | "postcard_pack_card_copies"
    | "postcard_pack_assembly_copies"
    | "postcard_pack_spiral_too_thick"
    | "postcard_pack_head_up",
    string
  >;
  /** «Собрать в календарь / блок». */
  assembly: {
    toggle: string;
    hint: string;
    /** One number for the whole line. */
    books: (calendar: boolean) => string;
    binding: string;
    spiralTop: string;
    spiralLeft: string;
    none: string;
    colPage: string;
    booksToCheck: (calendar: boolean) => string;
    /** Two-sided: how the back stands. */
    backTurn: string;
    /** Beside the dashed line of the preview. */
    spiralZone: string;
    perBook: (price: string, calendar: boolean) => string;
  };
}
