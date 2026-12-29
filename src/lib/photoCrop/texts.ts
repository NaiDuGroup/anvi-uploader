/** Words of the crop step; each site builds them from its own translations. */
export interface PhotoCropTexts {
  title: string;
  /** Every picture shown fills its sheet / is printed whole / some of each. */
  introFill: string;
  introWhole: string;
  introMixed: string;
  forAll: string;
  /** The same switch while only the pictures to check are shown. */
  forShown: string;
  /** Some fill the sheet, some are printed whole: how many of each. */
  mixedNow: (fill: number, whole: number) => string;
  fill: string;
  whole: string;
  cut: (pct: number) => string;
  margins: string;
  /** Mark on a picture that loses a lot (or gets wide margins by itself) and was not looked at. */
  look: string;
  lookHint: (n: number) => string;
  /** The switch between the marked pictures and all of them. */
  showLabel: string;
  showToCheck: (n: number) => string;
  showAll: (n: number) => string;
  nothingToCheck: string;
  open: (name: string) => string;
  showChosen: (n: number) => string;
  confirm: string;
  preparing: (done: number, total: number) => string;
  failed: (n: number) => string;
  close: string;
  // The large editor
  editorTitle: string;
  dragHint: string;
  wholeHint: string;
  zoom: string;
  zoomIn: string;
  zoomOut: string;
  reset: string;
  prev: string;
  next: string;
  position: (i: number, n: number) => string;
  done: string;
  lowDpi: (dpi: number) => string;
  /** Given: every picture can also be left as it is (studio and dealers). */
  asIs?: AsIsTexts;
}

export interface AsIsTexts {
  /** The third button of the switch. */
  label: string;
  /** Under a picture. */
  note: string;
  /** In the large editor. */
  hint: string;
  /** Every picture shown is left as it is. */
  intro: string;
  mixedNow: (fill: number, whole: number, asIs: number) => string;
  /** The pictures nothing is asked about. */
  showRest: (n: number) => string;
  /** Added to the outcome of a CMYK picture that is drawn anew. */
  cmykLost: string;
  /** Added where the picture has to be made smaller. */
  lowerDpi: (dpi: number) => string;
  /** Added to a file made for another size («22×30 см»). */
  ownSize: (size: string) => string;
}
