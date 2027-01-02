"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { PhotoCropPanel } from "@/components/photoCrop/PhotoCropPanel";
import { WALK_IN_CROP_SKIN } from "@/components/photoCrop/cropSkin";
import { Button } from "@/components/ui/button";
import type { PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";
import { paperNamePart, paperOfType } from "@/lib/photoCrop/paper";
import { useLanguageStore } from "@/stores/useLanguageStore";

interface CropFile {
  id: string;
  file: File;
  px?: PhotoPx | "reading" | null;
  previewUrl?: string;
  paperType: string;
  color: "bw" | "color";
  decision: PhotoDecision;
}

/** The walk-in upload's step between the files and the phone: what gets printed of each photo. */
export function PhotoCropStep({
  files,
  onChange,
  onBack,
  onConfirm,
}: {
  files: readonly CropFile[];
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLanguageStore();
  const photos = files.flatMap((f) => {
    const paper = paperOfType(f.paperType);
    if (!paper || !f.px || f.px === "reading") return [];
    return [
      {
        id: f.id,
        name: f.file.name,
        file: f.file,
        px: f.px,
        preview: f.previewUrl ?? "",
        paper,
        sizeText: paperNamePart(f.paperType).replace("x", "×"),
        gray: f.color === "bw",
        decision: f.decision,
      },
    ];
  });
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-bold text-gray-900">{t.photoCrop.title}</h2>
      <PhotoCropPanel photos={photos} texts={t.photoCrop} skin={WALK_IN_CROP_SKIN} onChange={onChange} />
      <div className="sticky bottom-0 -mx-5 flex gap-3 border-t border-gray-100 bg-white px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:-mx-8 sm:px-8">
        <Button variant="outline" onClick={onBack} size="lg" className="h-auto min-h-10 shrink-0 px-3 sm:px-4">
          <ChevronLeft className="w-4 h-4" /> {t.upload.back}
        </Button>
        <Button
          onClick={() => {
            onChange(new Map(photos.map((p) => [p.id, { ...p.decision, confirmed: true }])));
            onConfirm();
          }}
          className="h-auto min-h-10 min-w-0 flex-1 px-3 py-1.5 leading-tight whitespace-normal"
          size="lg"
          data-testid="upload-crop-confirm"
        >
          {t.photoCrop.confirm} <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}
