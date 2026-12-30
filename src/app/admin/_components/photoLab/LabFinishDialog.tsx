"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";

type Finish = "glossy" | "matte";

/** «Какая бумага?» for a photo whose order does not say it. */
export function LabFinishDialog({ open, onPick, onClose }: { open: boolean; onPick: (finish: Finish) => void; onClose: () => void }) {
  const { t } = useLanguageStore();
  const l = t.photoLab;
  const [finish, setFinish] = useState<Finish>("glossy");
  return (
    <AdminConfirmDialog
      open={open}
      title={l.finishTitle}
      description={l.finishText}
      confirmLabel={l.save}
      cancelLabel={l.cancel}
      confirmVariant="default"
      tone="neutral"
      icon={<Camera className="h-5 w-5" aria-hidden />}
      role="dialog"
      onConfirm={() => onPick(finish)}
      onClose={onClose}
    >
      <div role="radiogroup" aria-label={l.finishTitle} className="mt-3 grid grid-cols-2 gap-2">
        {(["glossy", "matte"] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={finish === f}
            onClick={() => setFinish(f)}
            className={cn(
              "min-h-11 cursor-pointer rounded-lg border px-3 text-sm font-medium",
              finish === f ? "border-gold bg-amber-50 text-gold-dark" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50",
            )}
          >
            {l[f]}
          </button>
        ))}
      </div>
    </AdminConfirmDialog>
  );
}
