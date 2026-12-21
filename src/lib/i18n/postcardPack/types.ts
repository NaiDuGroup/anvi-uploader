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
  multiPagePdf: (n: number) => string;
  multiPagePdfShort: (pages: number) => string;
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
  /** `size` = finished, `bleed` = with its bleed. */
  fileShape: (size: string, bleed: string) => string;
  filePage: (size: string, bleed: string, page: string) => string;
  fileSmall: (size: string, dpi: number) => string;
  checkingFiles: (done: number, total: number) => string;
  blockFiles: (n: number) => string;
  /** Codes the server refuses a pack with. */
  errors: Record<
    | "postcard_pack_quantity"
    | "postcard_pack_sides"
    | "postcard_pack_files"
    | "postcard_pack_copies"
    | "postcard_pack_whole_sheet"
    | "postcard_pack_staff_only"
    | "postcard_pack_cards"
    | "postcard_pack_card_copies",
    string
  >;
}
