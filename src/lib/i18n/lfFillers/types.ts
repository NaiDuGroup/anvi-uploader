import type { LfFillerErrorCode, LfFillerKind } from "@/lib/lfFillers/fillerTypes";

/** «Для остатков»: own artwork in the empty spots of roll layouts (library tab and layout window). */
export interface LfFillersDictionary {
  // ─── Library tab ─────────────────────────────────────────────────────────
  tabLibrary: string;
  tabFillers: string;
  intro: string;
  add: string;
  archiveToggle: string;
  filterAll: string;
  kinds: Record<LfFillerKind, string>;
  empty: string;
  emptyArchive: string;
  /** «30×42 см» */
  size: (width: string, height: string) => string;
  /** «На полке: 3 из 10» */
  shelf: (onShelf: number, limit: number) => string;
  shelfMinus: string;
  shelfPlus: string;
  printedTotal: (n: number) => string;
  limitReached: string;
  edit: string;
  archive: string;
  restore: string;
  openFile: string;
  archiveTitle: string;
  archiveText: (title: string) => string;

  // ─── Form ────────────────────────────────────────────────────────────────
  addTitle: string;
  editTitle: string;
  file: string;
  chooseFile: string;
  changeFile: string;
  fileHint: string;
  title: string;
  material: string;
  materialLocked: string;
  width: string;
  height: string;
  sizeHint: Record<LfFillerKind, string>;
  limit: string;
  limitHint: string;
  onShelf: string;
  onShelfHint: string;
  save: string;
  saving: string;
  cancel: string;
  needFile: string;
  needTitle: string;
  needSize: (min: number, max: number) => string;
  needLimit: (max: number) => string;
  needShelf: string;
  uploadFailed: string;
  /** `fits`: size text that would suit the file, «31,5×42 см». */
  warnAspect: (fits: string) => string;
  warnLowres: (dpi: number) => string;
  warnPages: (pages: number) => string;

  // ─── Layout window ───────────────────────────────────────────────────────
  panelTitle: string;
  fill: string;
  fillMore: string;
  filling: string;
  clearAll: string;
  stock: string;
  free: (m2: string, pct: number) => string;
  filled: (m2: string, pct: number, pieces: number) => string;
  hint: string;
  reasonNoDesigns: (material: string) => string;
  reasonLimits: string;
  reasonNothingFits: string;
  addDesigns: string;
  layoutChanged: string;
  /** Screen-reader name of a filler tile. */
  tileAria: (title: string) => string;
  tileTitle: string;
  remove: string;
  replaceWith: string;
  noReplacement: string;
  leftToPrint: (n: number) => string;
  printed: string;
  printing: string;
  notDownloaded: string;
  partsNotDownloaded: string;
  changedAfterDownload: string;
  confirmAnywayTitle: string;
  confirmAnyway: string;
  repeatTitle: string;
  repeatText: (when: string, who: string | null) => string;
  repeatConfirm: string;
  counted: (pieces: number) => string;
  countedBefore: (pieces: number) => string;
  countedRow: (title: string, pieces: number, onShelf: number, limit: number) => string;
  overLimit: string;
  countedLocked: string;
  noAnswer: string;
  pendingTitle: string;
  pendingText: (when: string, material: string, pieces: number) => string;
  pendingDrop: string;
  fileFailed: (title: string) => string;

  errors: Record<LfFillerErrorCode | "forbidden", string>;
  network: string;
}
