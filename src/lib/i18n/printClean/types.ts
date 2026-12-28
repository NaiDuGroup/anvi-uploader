import type { PrintCleanStrength } from "@/lib/printClean/cleanAlpha";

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
}
