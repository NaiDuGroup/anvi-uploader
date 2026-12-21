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

/**
 * Busy (request running) → idle bookkeeping of a dialog. Returns the new «was busy» flag and
 * whether focus should go back into the dialog (the request ended with the dialog still open,
 * i.e. it failed). The flag is cleared even when the dialog already closed (a success closes it
 * first and clears busy after): a stale flag would refocus the dialog on its next open before the
 * opener is recorded, and focus would no longer return to the opener.
 */
export function busyTransition(wasBusy: boolean, busy: boolean, open: boolean): { wasBusy: boolean; refocus: boolean } {
  if (busy) return { wasBusy: true, refocus: false };
  if (!wasBusy) return { wasBusy: false, refocus: false };
  return { wasBusy: false, refocus: open };
}

/** A dialog drawn over `root` (opened later, so later in the document) that is on screen: Esc is for it first. */
export function hasDialogAbove(root: HTMLElement): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>(MODAL_DIALOG_SELECTOR)).some(
    (d) =>
      !root.contains(d) &&
      Boolean(root.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      d.getClientRects().length > 0,
  );
}

/** The focus fell to nowhere (a pressed button was disabled): back to `el`. */
export function refocusIfLost(el: HTMLElement | null): void {
  const active = document.activeElement;
  if (!active || active === document.body || (active instanceof HTMLButtonElement && active.disabled)) el?.focus({ preventScroll: true });
}
