"use client";

import { AlertTriangle } from "lucide-react";
import { useFileMeta } from "@/lib/files/useFileMeta";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import { puzzleArtworkTexts, puzzleSizesText } from "@/lib/puzzle/puzzleText";
import { exactFlatSheetCategoryCode, takesAnyPicture, type ExactFlatSheetKind, type SizeCm } from "@/lib/sublimation/flatSheet";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Order form: the puzzle and file size, then warnings about the picture (picked file, or one already on the order). */
export function PuzzleArtworkNotes({
  file,
  fileId,
  metaEndpoint,
  printSize,
  blankSize,
  kind = "puzzle",
  shape = null,
}: {
  file: File | null;
  fileId: string | null;
  metaEndpoint?: string;
  printSize: SizeCm;
  blankSize: SizeCm | null;
  /** Puzzles (default), Christmas balls or mouse pads: whose words. */
  kind?: ExactFlatSheetKind;
  /** A shaped puzzle (the heart): its picture is never turned. */
  shape?: PuzzleShape | null;
}) {
  const { locale } = useLanguageStore();
  const p = exactSheetDict(kind, locale);
  const local = useLocalFileMeta(file);
  const stored = useFileMeta(file ? null : fileId, metaEndpoint);
  const meta = file ? local : stored;
  // A mouse pad's file is judged by the exact layout size rule under the file name (size, resolution);
  // here only that it is turned.
  const exactRule: boolean = !takesAnyPicture(exactFlatSheetCategoryCode(kind));
  const texts: string[] = puzzleArtworkTexts(meta, printSize, p, locale, { shape, kind });
  const hasFile: boolean = file != null || fileId != null;
  return (
    <>
      <p className="text-[11px] leading-snug text-gray-500" data-testid="puzzle-artwork-size">
        {puzzleSizesText(blankSize, printSize, locale, kind)}
      </p>
      {hasFile &&
        (exactRule ? texts.filter((x) => x === p.artwork.turned) : texts).map((text) => (
          <p key={text} className="flex items-start gap-1 text-[11px] leading-snug text-amber-700" data-testid="puzzle-artwork-note">
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
            {text}
          </p>
        ))}
    </>
  );
}
