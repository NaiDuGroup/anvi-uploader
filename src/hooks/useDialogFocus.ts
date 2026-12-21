"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  busyTransition,
  claimEscape,
  isUnclaimedEscape,
  MODAL_DIALOG_SELECTOR,
  parentDialogFor,
} from "@/lib/dialogStack";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.closest("[inert]"),
  );
}

function initialTarget(root: HTMLElement, initialFocus: string | undefined): HTMLElement {
  return (initialFocus ? root.querySelector<HTMLElement>(initialFocus) : null) ?? focusables(root)[0] ?? root;
}

function findParentDialog(closing: HTMLElement | null): HTMLElement | null {
  return parentDialogFor(Array.from(document.querySelectorAll<HTMLElement>(MODAL_DIALOG_SELECTOR)), closing);
}

/**
 * Focus into a dialog, on the dialog itself: its first control is often ×, and
 * an Enter meant for something else would close a form and lose what is typed.
 */
function focusIntoDialog(parent: HTMLElement): void {
  if (!parent.hasAttribute("tabindex")) parent.setAttribute("tabindex", "-1");
  parent.style.outline = "none";
  parent.focus({ preventScroll: true });
}

/**
 * Focus went back to the opener, but the opener may disappear right after (a confirmed delete
 * removes its row once the request is done). If that happens while nothing else took focus, move
 * focus into the parent dialog instead of leaving it on <body>. Watches for a short while only.
 */
function refocusParentWhenRemoved(el: HTMLElement, parent: HTMLElement): void {
  const obs = new MutationObserver(() => {
    if (el.isConnected) return;
    obs.disconnect();
    window.clearTimeout(stop);
    const active = document.activeElement;
    if ((!active || active === document.body) && parent.isConnected) focusIntoDialog(parent);
  });
  obs.observe(document.body, { childList: true, subtree: true });
  const stop = window.setTimeout(() => obs.disconnect(), 15_000);
}

/** Open dialogs in the order they were opened: only the last one keeps Tab and moves the focus. */
const openDialogs: { ref: RefObject<HTMLElement | null>; returnTo: HTMLElement | null }[] = [];

function isTopDialog(ref: RefObject<HTMLElement | null>): boolean {
  return openDialogs[openDialogs.length - 1]?.ref === ref;
}

/**
 * Modal focus management: on open, focus moves into the dialog (`initialFocus`
 * selector inside it, else the first focusable); Tab / Shift+Tab stay inside
 * the top-most open dialog; on close, focus goes back to the element that had it before (the trigger) —
 * or, when that is gone, into the dialog underneath (if any). A dialog that closes under another
 * one leaves the focus where it is.
 *
 * `companion`: selector of something outside that belongs to the Tab round while
 * it is on screen (a notice in the corner over the dialog).
 *
 * `busy`: while a request runs the buttons are disabled and focus falls to
 * <body>; when `busy` ends with the dialog still open, focus is put back.
 *
 * Focus is moved in a `setTimeout(0)` (after the opener's own click handling). A Radix menu that
 * opens a dialog should `preventDefault()` its `onCloseAutoFocus` and pass its trigger as
 * `returnFocusRef`, or it takes focus back to the trigger after the dialog got it.
 */
export function useDialogFocus(
  ref: RefObject<HTMLElement | null>,
  opts: { open?: boolean; initialFocus?: string; busy?: boolean; companion?: string } = {},
  /**
   * Where focus goes back on close when the opener is gone by then (e.g. a menu item: pass the
   * menu's trigger). Read when the dialog opens; empty → the element focused before the dialog.
   */
  returnFocusRef?: RefObject<HTMLElement | null>,
): void {
  const open = opts.open ?? true;
  const initialFocus = opts.initialFocus;
  const busy = opts.busy ?? false;
  const companion = opts.companion;

  useEffect(() => {
    if (!open) return;
    const me = { ref, returnTo: returnFocusRef?.current ?? null };
    let root: HTMLElement | null = null;
    const timer = window.setTimeout(() => {
      root = ref.current;
      if (!root) return;
      const active = document.activeElement as HTMLElement | null;
      if (!me.returnTo && active && !root.contains(active) && active !== document.body) me.returnTo = active;
      if (root.contains(document.activeElement)) return;
      initialTarget(root, initialFocus).focus({ preventScroll: true });
    }, 0);

    openDialogs.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !isTopDialog(ref)) return;
      const el = ref.current;
      if (!el) return;
      const els = focusables(el);
      const beside = companion ? document.querySelector<HTMLElement>(companion) : null;
      if (beside) {
        // Two places in the document, one round: every step is made here.
        els.push(...focusables(beside));
        const at = els.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        els[(at < 0 ? (e.shiftKey ? els.length - 1 : 0) : at + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus();
        return;
      }
      if (els.length === 0) {
        e.preventDefault();
        return;
      }
      const first = els[0]!;
      const last = els[els.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !el.contains(active)) {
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
      const onTop = isTopDialog(ref);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      // Undone before the focus was moved (React's double mount in dev, a dependency that changed at
      // once): there is nothing to give back. Moving the focus here would put it into this very
      // dialog, and the next run would no longer see the opener.
      if (!root) return;
      const { returnTo } = me;
      if (!onTop) {
        // The one above was opened from here: later it gives the focus back to where this one would.
        for (const d of openDialogs) if (d.returnTo && root.contains(d.returnTo)) d.returnTo = returnTo;
        return;
      }
      const parent = findParentDialog(root);
      if (returnTo && returnTo.isConnected) {
        returnTo.focus({ preventScroll: true });
        if (parent) refocusParentWhenRemoved(returnTo, parent);
      } else if (parent) {
        focusIntoDialog(parent);
      }
    };
  }, [open, initialFocus, companion, ref, returnFocusRef]);

  // Busy → idle with the dialog still open (e.g. the request failed): focus back into the dialog.
  const wasBusy = useRef(false);
  useEffect(() => {
    const next = busyTransition(wasBusy.current, busy, open);
    wasBusy.current = next.wasBusy;
    if (!next.refocus) return;
    const root = ref.current;
    if (root && isTopDialog(ref) && !root.contains(document.activeElement)) initialTarget(root, initialFocus).focus({ preventScroll: true });
  }, [busy, open, initialFocus, ref]);
}

/**
 * Esc closes a modal.
 * - `topMost`: a dialog that opens over other modals (confirms) listens in the capture phase and
 *   claims the key, so the modal underneath (and React handlers) never see it.
 * - Other modals ignore an Esc that was already claimed.
 * - `disabled` (e.g. while saving): Esc does not close — a top-most dialog still claims it.
 * - `active = false`: not listening at all (the dialog is closed).
 */
export function useEscapeToClose(
  onClose: () => void,
  opts: { topMost?: boolean; disabled?: boolean; active?: boolean } = {},
): void {
  const topMost = opts.topMost ?? false;
  const disabled = opts.disabled ?? false;
  const active = opts.active ?? true;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const mine = topMost ? claimEscape(e) : isUnclaimedEscape(e);
      if (mine && !disabled) onClose();
    };
    document.addEventListener("keydown", onKey, topMost);
    return () => document.removeEventListener("keydown", onKey, topMost);
  }, [onClose, topMost, disabled, active]);
}
