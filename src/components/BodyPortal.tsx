"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

function subscribeNoop(): () => void {
  return () => {};
}

/**
 * Renders a fixed overlay (modal, drawer) into <body>. An ancestor with
 * `backdrop-filter`, `filter`, `transform` or `opacity` (sticky blurred
 * headers, faded rows) becomes the containing block of `position: fixed`, so a
 * modal opened from inside it would be laid out against that ancestor instead
 * of the screen. Nothing on the server and during hydration.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
  const canPortal = useSyncExternalStore(subscribeNoop, () => true, () => false);
  return canPortal ? createPortal(children, document.body) : null;
}
