"use client";

import { useMemo, useState, type ReactNode } from "react";
import { isCroppablePicture } from "@/lib/photoCrop/staffPhotos";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { PhotoRowNote } from "./PhotoRowNote";
import { WALK_IN_CROP_SKIN } from "./cropSkin";
import { PhotoCropPanel } from "./PhotoCropPanel";
import { PhotoPrepareError, usePhotoRows } from "./usePhotoRows";

const ROW = "new";

/**
 * «Replace file» of a print on paper: the new picture is framed for the sheet it is ordered on, in the
 * dialog itself. Saving accepts what is shown. `paperType` null: not such a line, the file goes as picked.
 */
export function useReplacePhoto(file: File | null, paperType: string | null): {
  view: ReactNode;
  /** Its preview is not there yet: nothing to accept. */
  waiting: boolean;
  /** The file to upload. Throws `PhotoPrepareError`. */
  fileToSend: () => Promise<File>;
  sendAsPicked: () => void;
} {
  const { t } = useLanguageStore();
  const rows = useMemo(() => (file && paperType && isCroppablePicture(file) ? [{ id: ROW, file, paperType }] : []), [file, paperType]);
  const photo = usePhotoRows(rows, true);
  const [framed, setFramed] = useState<File | null>(null);
  const aside: boolean = photo.photos.some((p) => p.aside) && framed !== file;
  return {
    view: aside ? (
      <PhotoRowNote state={photo.states.get(ROW)} onFrame={() => setFramed(file)} className="mt-2" />
    ) : photo.photos.length ? (
      <div className="mt-3" data-testid="replace-photo">
        <p className="mb-1 text-sm font-semibold text-gray-900">{t.photoCrop.title}</p>
        <PhotoCropPanel
          photos={photo.photos}
          texts={{ ...t.photoCrop, asIs: t.photoCrop.staff.asIs }}
          skin={WALK_IN_CROP_SKIN}
          columns="grid-cols-1 mx-auto w-full max-w-60"
          onChange={photo.decide}
        />
      </div>
    ) : photo.unopened.size ? (
      <p className="mt-2 text-xs leading-snug text-amber-800">{t.photoCrop.notOpened}</p>
    ) : null,
    waiting: photo.measuring || photo.waiting,
    fileToSend: async () => (await photo.readyFile(ROW)) ?? file!,
    sendAsPicked: () => photo.sendAsPicked(ROW),
  };
}

/** The error of a picture that could not be prepared, with the way out. */
export function UnpreparedPhoto({ error, onSendAsIs }: { error: PhotoPrepareError; onSendAsIs: () => void }) {
  const { t } = useLanguageStore();
  return (
    <div role="alert" className="mt-2 text-sm text-red-700">
      {t.photoCrop.staff.failed(error.fileName)}
      <button type="button" onClick={onSendAsIs} data-testid="photo-send-as-is" className="ml-1 min-h-10 font-semibold underline">
        {t.photoCrop.staff.sendAsIs}
      </button>
    </div>
  );
}
