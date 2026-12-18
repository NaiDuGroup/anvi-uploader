"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";

type AnchoredPopoverStyle =
  | { vertical: "below"; left: number; top: number; width: number; maxHeight: number; height?: number }
  | { vertical: "above"; left: number; bottom: number; width: number; maxHeight: number; height?: number };

export interface AnchoredPopoverOptions {
  open: boolean;
  onClose: () => void;
  /** Minimum popover width (px); the popover never gets narrower than the trigger. */
  minWidthPx?: number;
  /** Upper bound for the popover height (px). */
  maxHeightPx?: number;
  /** Changes when the content size changes, so the position is recomputed. */
  contentKey?: string | number;
  /** `end`: the popover's right edge lines up with the trigger's (small icon triggers). Default `start`. */
  align?: "start" | "end";
  /** Space between the trigger and the popover (px). */
  gapPx?: number;
  /**
   * Grow the popover up to this width (px) when a `data-popover-label` inside it
   * does not fit on one line at the trigger's width (a native select does the same).
   */
  growToPx?: number;
  /**
   * A finger tap beside the open popover only closes it: the click that follows must not press what
   * is under the finger (a link there would leave the page). Not for popovers of a text field.
   */
  swallowOutsideTap?: boolean;
  /**
   * For popovers with a search field: the side (above / below) is chosen once per opening and the
   * popover never gets shorter while it is open, so typing a query doesn't make it jump or shrink.
   */
  steady?: boolean;
}

export interface AnchoredPopover {
  /** Outer wrapper of the trigger; clicks inside it don't close the popover. */
  containerRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  popoverRef: RefObject<HTMLDivElement | null>;
  /** Inline geometry for the `fixed` portal; null while closed or not yet measured. */
  popoverStyle: CSSProperties | null;
  /** Which side of the trigger the popover is on (for its opening animation). */
  placement: "below" | "above";
  /** False during SSR and the first client render (portal target not ready). */
  mounted: boolean;
}

const EDGE_PX = 10;
const DEFAULT_GAP_PX = 6;
const MIN_BELOW_PX = 120;
const MIN_ABOVE_PX = 96;

/** Cancels the click of the current tap; a scroll or the next press ends the wait. */
function swallowNextClick(): void {
  const off = (): void => {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointercancel", off, true);
    window.removeEventListener("pointerdown", off, true);
  };
  const onClick = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    off();
  };
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointercancel", off, true);
  window.addEventListener("pointerdown", off, true);
}

/**
 * Full height the popover would take without a max-height: its own height plus
 * whatever is hidden inside the scrollable list (marked `data-popover-scroll`).
 */
function measureNaturalHeight(popover: HTMLElement | null): number | null {
  if (!popover) return null;
  const list = popover.querySelector<HTMLElement>("[data-popover-scroll]");
  if (!list) return popover.scrollHeight;
  return popover.offsetHeight - list.clientHeight + list.scrollHeight;
}

/** Width at which the widest `data-popover-label` fits on one line. */
function measureOneLineWidth(popover: HTMLElement): number {
  const labels = Array.from(popover.querySelectorAll<HTMLElement>("[data-popover-label]"));
  for (const el of labels) el.style.whiteSpace = "nowrap";
  let overflow = 0;
  for (const el of labels) overflow = Math.max(overflow, el.scrollWidth - el.clientWidth);
  for (const el of labels) el.style.whiteSpace = "";
  // +2: both widths above are rounded to whole pixels.
  return overflow > 0 ? popover.offsetWidth + overflow + 2 : popover.offsetWidth;
}

/**
 * Positions a `fixed` popover next to its trigger button (below by default,
 * above when there is no room), keeps it in the viewport on scroll/resize and
 * closes it on outside click or Escape.
 */
export function useAnchoredPopover({
  open,
  onClose,
  minWidthPx = 0,
  maxHeightPx = 352,
  contentKey,
  align = "start",
  gapPx = DEFAULT_GAP_PX,
  growToPx,
  swallowOutsideTap = false,
  steady = false,
}: AnchoredPopoverOptions): AnchoredPopover {
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState<boolean>(false);
  const [style, setStyle] = useState<AnchoredPopoverStyle | null>(null);

  /** One-line width of the content, measured once per opening / content change. */
  const contentWidthRef = useRef<{ key: string | number | undefined; width: number } | null>(null);
  /** `steady`: side and height chosen at this opening (set once the popover is measured). */
  const heldRef = useRef<{ vertical: "below" | "above"; height: number } | null>(null);

  const sync = useCallback((): void => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;

    void el.offsetWidth;

    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const popover = popoverRef.current;
    if (growToPx != null && popover && contentWidthRef.current?.key !== contentKey) {
      contentWidthRef.current = { key: contentKey, width: measureOneLineWidth(popover) };
    }
    const contentWidth = growToPx != null ? Math.min(contentWidthRef.current?.width ?? 0, growToPx) : 0;

    const width = Math.min(Math.max(r.width, minWidthPx, contentWidth), vw - EDGE_PX * 2);
    // `end` falls back to `start` when the right-aligned popover would leave the viewport on the left.
    const preferredLeft = align === "end" && r.right - width >= EDGE_PX ? r.right - width : r.left;
    const left = Math.min(Math.max(preferredLeft, EDGE_PX), vw - EDGE_PX - width);

    const spaceBelow = Math.max(0, vh - EDGE_PX - (r.bottom + gapPx));
    const spaceAbove = Math.max(0, r.top - gapPx - EDGE_PX);

    // Height the popover wants: its full content (measured once rendered), capped by maxHeightPx.
    const naturalHeight = measureNaturalHeight(popover);
    const desiredHeight = Math.min(maxHeightPx, naturalHeight ?? maxHeightPx);

    const held = steady ? heldRef.current : null;
    if (held) {
      // Same side as at opening; grow if the content grew, never shrink while filtering.
      const space = held.vertical === "above" ? spaceAbove : Math.max(0, vh - EDGE_PX - (r.bottom + gapPx));
      const height = Math.min(Math.max(held.height, desiredHeight), maxHeightPx, space);
      heldRef.current = { vertical: held.vertical, height: Math.max(held.height, Math.min(desiredHeight, maxHeightPx)) };
      if (held.vertical === "above") {
        setStyle({ vertical: "above", left, bottom: vh - r.top + gapPx, width, maxHeight: height, height });
      } else {
        setStyle({ vertical: "below", left, top: r.bottom + gapPx, width, maxHeight: height, height });
      }
      return;
    }
    const hold = (vertical: "below" | "above", maxHeight: number): void => {
      // Only once the popover is on screen: before that its real size is unknown.
      if (steady && naturalHeight != null) heldRef.current = { vertical, height: Math.min(desiredHeight, maxHeight) };
    };

    // Flip above when the content doesn't fit below and there is more room above.
    const openAbove =
      (spaceBelow < MIN_BELOW_PX || spaceBelow < desiredHeight) &&
      spaceAbove > spaceBelow &&
      spaceAbove >= MIN_ABOVE_PX;

    if (openAbove) {
      const maxHeight = Math.min(maxHeightPx, spaceAbove);
      if (maxHeight > 0) {
        hold("above", maxHeight);
        setStyle({ vertical: "above", left, bottom: vh - r.top + gapPx, width, maxHeight });
        return;
      }
    }

    const top = r.bottom + gapPx;
    hold("below", Math.min(maxHeightPx, Math.max(0, vh - EDGE_PX - top)));
    setStyle({
      vertical: "below",
      left,
      top,
      width,
      maxHeight: Math.min(maxHeightPx, Math.max(0, vh - EDGE_PX - top)),
    });
  }, [minWidthPx, maxHeightPx, align, gapPx, growToPx, contentKey, steady]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSR: portal attaches after hydrate
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    sync();
    const raf = window.requestAnimationFrame(() => sync());
    return () => window.cancelAnimationFrame(raf);
  }, [open, sync, contentKey]);

  // The popover renders after the first measurement: place it again by its real size before the browser paints.
  const measured: boolean = style !== null;
  useLayoutEffect(() => {
    if (open && measured) sync();
  }, [open, measured, sync]);

  useEffect(() => {
    if (open) return;
    contentWidthRef.current = null;
    heldRef.current = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- discard geometry whenever the popover collapses
    setStyle(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", sync);
    window.addEventListener("scroll", sync, true);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("scroll", sync, true);
    };
  }, [open, sync]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent): void => {
      const node = e.target as Node | null;
      if (!node) return;
      if (
        containerRef.current?.contains(node) ||
        triggerRef.current?.contains(node) ||
        popoverRef.current?.contains(node) ||
        // A press on the trigger's <label> is followed by a click on the trigger, which closes it.
        Array.from(triggerRef.current?.labels ?? []).some((label) => label.contains(node))
      ) {
        return;
      }
      onClose();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Like a native select on phones; another select still opens straight away.
  useEffect(() => {
    if (!open || !swallowOutsideTap) return;
    const onTap = (e: PointerEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.pointerType !== "touch" || !target) return;
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      if (target.closest("[role=combobox]") || Array.from(triggerRef.current?.labels ?? []).some((l) => l.contains(target))) return;
      swallowNextClick();
    };
    // Window + capture: runs before the listener above closes the popover.
    window.addEventListener("pointerdown", onTap, true);
    return () => window.removeEventListener("pointerdown", onTap, true);
  }, [open, swallowOutsideTap]);

  const popoverStyle: CSSProperties | null = style
    ? {
        left: `${style.left}px`,
        width: `${style.width}px`,
        maxHeight: `${style.maxHeight}px`,
        ...(style.height != null ? { height: `${style.height}px` } : {}),
        ...(style.vertical === "above"
          ? { bottom: `${style.bottom}px`, top: "auto" }
          : { top: `${style.top}px`, bottom: "auto" }),
      }
    : null;

  return { containerRef, triggerRef, popoverRef, popoverStyle, placement: style?.vertical ?? "below", mounted };
}
