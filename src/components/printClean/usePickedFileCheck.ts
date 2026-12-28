"use client";

import { useEffect, useState } from "react";
import { checkedPickedFile, watchPickedFile } from "@/lib/printClean/pickedFileCheck";
import type { PickedFileCheck } from "@/lib/printClean/uploadCheck";

/** Hidden half-transparent places of a picked file; null while it is read, when it is clean, or cannot be read. */
export function usePickedFileCheck(file: File | null): PickedFileCheck | null {
  const [state, setState] = useState<{ file: File; check: PickedFileCheck | null } | null>(null);
  useEffect(() => {
    if (!file) return;
    return watchPickedFile(file, (check) => setState({ file, check }));
  }, [file]);
  if (!file) return null;
  const check = state?.file === file ? state.check : checkedPickedFile(file);
  return check && check.level !== "none" ? check : null;
}
