import type { PhotoCropTexts } from "@/lib/photoCrop/texts";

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
}
