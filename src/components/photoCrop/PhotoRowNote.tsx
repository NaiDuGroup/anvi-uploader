"use client";

import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import type { PhotoRowState } from "./usePhotoRows";

/** Under a picked picture: what becomes of it, and the way to frame one that would go as it is. */
export function PhotoRowNote({ state, onFrame, className }: { state: PhotoRowState | undefined; onFrame: () => void; className?: string }) {
  const { t } = useLanguageStore();
  if (!state) return null;
  const text = t.photoCrop.staff.row;
  return (
    <p className={cn("text-[11px] leading-snug text-gray-600", className)} data-testid="photo-row-note" data-state={state.kind}>
      {state.ownSize ? text.ownSize(state.ownSize) : state.tooLarge ? text.tooLarge : text[state.kind]}
      {state.kind === "asIs" || state.kind === "framed" ? (
        <button type="button" onClick={onFrame} className="ml-1.5 font-semibold text-gray-800 underline underline-offset-2 hover:text-gold">
          {text.frame}
        </button>
      ) : null}
    </p>
  );
}
