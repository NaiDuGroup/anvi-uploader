import type { PrintCleanStrength } from "@/lib/printClean/cleanAlpha";
import type { PickedPrintMethod, PrintView } from "@/lib/printClean/uploadCheck";

export interface PrintCleanDictionary {
  /** Dialog of a stored file. */
  title: string;
  hint: string;
  before: string;
  after: string;
  onWhite: string;
  onDark: string;
  strengthLabel: string;
  strengths: Record<PrintCleanStrength, string>;
  loading: string;
  failed: string;
  notTransparent: string;
  /** What was found in the file. */
  resultNothing: string;
  resultHaze: string;
  /** Faint streaks and bits between and around the artwork: removed, or left by «Слабее». */
  resultGhosts: string;
  resultGhostsKept: string;
  resultSoft: string;
  resultFaint: string;
  resultOff: string;
  /** The button of a UV file and of the dialog. */
  downloadClean: string;
  close: string;
  /** Film layout. */
  checkEdges: (files: number) => string;
  checkEdgesHint: string;
  showPictures: string;
  hidePictures: string;
  /** «Очистка файла» tool. */
  toolTab: string;
  toolIntro: string;
  drop: string;
  dropHint: string;
  tooLarge: string;
  anotherFile: string;
  /** Notice under a file picked for UV, UV-DTF or DTF, and its window. */
  upload: PrintUploadCheckDictionary;
}

export interface PrintUploadCheckDictionary {
  fixableTitle: string;
  /** DTF and UV-DTF films are cleaned by themselves; for UV the workshop takes the clean copy. */
  fixable: Record<PickedPrintMethod, string>;
  doubtfulTitle: string;
  doubtful: string;
  /** The file is on the order already. */
  doubtfulSent: string;
  stray: (places: number) => string;
  /** `MAX_PLACES` reached: how many there are is not known. */
  strayMany: string;
  show: string;
  title: string;
  views: Record<PrintView, string>;
  screenHint: string;
  rawHint: string;
  cleanHint: Record<PickedPrintMethod, string>;
  /** Under «after cleanup»: not everything is found. */
  lookYourself: string;
  viewsLabel: string;
  backgroundLabel: string;
  backgrounds: Record<"chess" | "white" | "black" | "item", string>;
  marks: string;
  legendRemoved: string;
  legendDoubtful: string;
  found: (places: number) => string;
  foundMany: (places: number) => string;
  whole: string;
  place: (n: number, total: number) => string;
  previous: string;
  next: string;
  placeRemoved: string;
  placeDoubtful: string;
  placeStray: string;
  failed: string;
}
