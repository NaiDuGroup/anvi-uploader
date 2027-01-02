import type { AsIsTexts, PhotoCropTexts } from "@/lib/photoCrop/texts";

/** «What gets printed»: the crop step of the walk-in upload. */
export interface PhotoCropDictionary extends PhotoCropTexts {
  /** The step's name in the step indicator. */
  step: string;
  /** Under a file the browser cannot open. */
  notOpened: string;
  /** «Next» pressed while pictures are still being opened. */
  reading: string;
  /** The ready file of this picture could not be made when the order was sent. */
  prepareFailed: (name: string) => string;
  /** The order wizard and «replace file» (studio, dealers). */
  staff: {
    /** A long line of photos is one row of the order wizard. */
    photoPack: {
      note: string;
      /** Opens the list of the single photos. */
      open: string;
      title: string;
      total: (photos: number, pieces: number) => string;
      copiesOf: (fileName: string) => string;
      remove: string;
      restore: string;
      lastOne: string;
      badCopies: string;
      savedWithOrder: string;
      done: string;
      /** A repeated order: photos no longer stored. */
      missing: (n: number) => string;
    };
    asIs: AsIsTexts;
    /** The confirm button: all the pictures at once. */
    confirmAll: string;
    /** The pictures are still being opened. */
    opening: (done: number, total: number) => string;
    /** The ready file could not be made. */
    failed: (name: string) => string;
    sendAsIs: string;
    /** Under the file in the rows. */
    row: {
      next: string;
      framed: string;
      /** As it is, and made for another size: «20×30 см». */
      ownSize: (size: string) => string;
      /** As it is, because a frame would cost resolution. */
      tooLarge: string;
      matches: string;
      asIs: string;
      /** The link that opens the picture large. */
      frame: string;
    };
  };
}
