"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest("[inert]"),
  );
}

/**
 * Modal focus management: on open, focus moves into the dialog (`initialFocus`
 * selector inside it, else the first focusable); Tab / Shift+Tab stay inside;
 * on close, focus goes back to the element that had it before (the trigger).
 *
 * Focus is moved in a `setTimeout(0)` (after the opener's own click handling). A Radix menu that
 * opens a dialog should `preventDefault()` its `onCloseAutoFocus` and pass its trigger as
 * `returnFocusRef`, or it takes focus back to the trigger after the dialog got it.
 */
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  opts: { open?: boolean; initialFocus?: string } = {},
  /**
   * Where focus goes back on close when the opener is gone by then (e.g. a menu item: pass the
   * menu's trigger). Read when the dialog opens; empty → the element focused before the dialog.
   */
  returnFocusRef?: RefObject<HTMLElement | null>,
): void {
  const open = opts.open ?? true;
  const initialFocus = opts.initialFocus;

  useEffect(() => {
    if (!open) return;
    let returnTo: HTMLElement | null = returnFocusRef?.current ?? null;
    const timer = window.setTimeout(() => {
      const root = ref.current;
      if (!root) return;
      const active = document.activeElement as HTMLElement | null;
      if (!returnTo && active && !root.contains(active) && active !== document.body) returnTo = active;
      if (root.contains(document.activeElement)) return;
      const target =
        (initialFocus ? root.querySelector<HTMLElement>(initialFocus) : null) ?? focusables(root)[0] ?? root;
      target.focus({ preventScroll: true });
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const root = ref.current;
      if (!root) return;
      const els = focusables(root);
      if (els.length === 0) {
        e.preventDefault();
        return;
      }
      const first = els[0]!;
      const last = els[els.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !root.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      if (returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
    };
  }, [open, initialFocus, ref, returnFocusRef]);
}
