"use client";

import { useState } from "react";
import { pictureChanged } from "@/lib/studio/verifyChecklist";

/**
 * The «Am verificat designul» tick. It stands for the picture on screen:
 * whatever changes that picture (colour, size, paper finish, the design itself,
 * listed in `picture`) takes the tick off, and the customer approves again.
 */
export function useStudioApproval(picture: readonly unknown[]): [boolean, (on: boolean) => void] {
  const [state, setState] = useState<{ on: boolean; picture: readonly unknown[] }>({ on: false, picture });
  // Derived while rendering (React's «adjust state on prop change»): never one frame ticked on the new picture.
  if (pictureChanged(state.picture, picture)) {
    setState({ on: false, picture });
    return [false, (on) => setState({ on, picture })];
  }
  return [state.on, (on) => setState({ on, picture })];
}
