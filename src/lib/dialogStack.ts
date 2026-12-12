/**
 * Stacked modals (a confirm on top of a form / stock modal): only the top-most one reacts to Esc,
 * and focus that has nowhere to go back to lands in the dialog underneath. Pure DOM helpers,
 * no React, so they are unit-tested without a DOM test setup.
 */

/** The parts of a KeyboardEvent the helpers use (a real KeyboardEvent fits). */
export interface EscapeEventLike {
  key: string;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopImmediatePropagation(): void;
}

/**
 * A bubble-phase (parent) modal handler: Esc that a dialog above already claimed
 * (`defaultPrevented`) is not for it.
 */
export function isUnclaimedEscape(e: Pick<EscapeEventLike, "key" | "defaultPrevented">): boolean {
  return e.key === "Escape" && !e.defaultPrevented;
}

/**
 * Top-most dialog, listening in the capture phase on `document`: takes the Esc for itself so
 * no other listener (the parent modal's, React's) sees it. Returns true when it claimed the key.
 */
export function claimEscape(e: EscapeEventLike): boolean {
  if (!isUnclaimedEscape(e)) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  return true;
}

/** Minimal element surface for {@link parentDialogFocusTarget}. */
export interface DialogElementLike {
  isConnected: boolean;
  contains(other: DialogElementLike | null): boolean;
}

/**
 * Where focus goes when a dialog closes and its opener is gone (row deleted, popover closed):
 * the top-most other open modal dialog (last in document order), or null when there is none.
 */
export function parentDialogFor<E extends DialogElementLike>(dialogs: readonly E[], closing: E | null): E | null {
  for (let i = dialogs.length - 1; i >= 0; i--) {
    const d = dialogs[i]!;
    if (!d.isConnected) continue;
    if (closing && (d === closing || d.contains(closing) || closing.contains(d))) continue;
    return d;
  }
  return null;
}

/** Selector of the open modal dialogs the parent fallback looks at. */
export const MODAL_DIALOG_SELECTOR = '[role="dialog"],[role="alertdialog"]';
