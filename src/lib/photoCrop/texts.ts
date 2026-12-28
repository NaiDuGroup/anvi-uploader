/** Words of the crop step; each site builds them from its own translations. */
export interface PhotoCropTexts {
  title: string;
  /** Every picture shown fills its sheet / is printed whole / some of each. */
  introFill: string;
  introWhole: string;
  introMixed: string;
  forAll: string;
  fill: string;
  whole: string;
  cut: (pct: number) => string;
  margins: string;
  /** Mark on a picture that loses a lot and was not looked at. */
  look: string;
  lookHint: (n: number) => string;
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
}
