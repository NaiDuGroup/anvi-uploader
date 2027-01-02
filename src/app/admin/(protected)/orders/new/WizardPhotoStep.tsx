"use client";

import { useEffect, type ReactNode } from "react";
import { WALK_IN_CROP_SKIN } from "@/components/photoCrop/cropSkin";
import { PhotoCropPanel, type CropPhoto } from "@/components/photoCrop/PhotoCropPanel";
import type { PhotoDecision } from "@/lib/photoCrop/decision";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Order wizard, between the rows and the confirmation: what gets printed of every photo whose proportions differ from its paper. */
export function WizardPhotoStep({
  photos,
  onChange,
  confirm,
}: {
  photos: readonly CropPhoto[];
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  /** Beside the title too: with fifty photos the footer is far below. */
  confirm: ReactNode;
}) {
  const { t } = useLanguageStore();
  // «Next» is under the rows: with many of them the pictures would open at their end.
  // Braces matter: new Chrome returns a Promise here, and React would call it as the effect's cleanup.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  const asked = photos.filter((p) => !p.aside);
  const opened: number = asked.filter((p) => p.preview).length;
  return (
    <div className="flex flex-col gap-3" data-testid="wizard-photo-step">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-semibold text-gray-900">{t.photoCrop.title}</h2>
        {confirm}
      </div>
      {opened < asked.length ? (
        <p role="status" className="text-sm font-medium text-gray-600">
          {t.photoCrop.staff.opening(opened, asked.length)}
        </p>
      ) : null}
      <PhotoCropPanel
        photos={photos}
        texts={{ ...t.photoCrop, asIs: t.photoCrop.staff.asIs }}
        skin={WALK_IN_CROP_SKIN}
        columns="grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8"
        onChange={onChange}
      />
    </div>
  );
}
