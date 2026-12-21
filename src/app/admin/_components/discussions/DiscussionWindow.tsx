"use client";

import { useEffect, useRef, useState, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { BodyPortal } from "@/components/BodyPortal";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { FULL_SCREEN_WINDOW_QUERY, ORDER_COLUMN_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import { hasUnsent } from "@/lib/comments/composerDrafts";
import { claimEscape, hasDialogAbove } from "@/lib/dialogStack";
import { cn } from "@/lib/utils";
import { readDraft, useDiscussions } from "@/stores/useDiscussions";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { OrderDiscussion } from "./OrderDiscussion";
import { useBackCloses } from "./useBackCloses";

type WindowProps = Omit<ComponentProps<typeof OrderDiscussion>, "columns" | "className" | "onClose"> & {
  onClose: () => void;
};

/**
 * Wide right-hand window over the page: the discussion with its order. Closes
 * by × or Esc (on a phone by «Back» too), never by a click beside it (project
 * rule). Esc does nothing while something is unsent: a text, photos, a changed
 * comment. ×, «Back» and page changes close it; the draft waits in the store.
 */
export default function DiscussionWindow(props: WindowProps) {
  const { t } = useLanguageStore();
  const ref = useRef<HTMLDivElement>(null);
  const columns = useMediaQuery(ORDER_COLUMN_QUERY);
  const { orderId, channel } = props;
  const fullScreen = useMediaQuery(FULL_SCREEN_WINDOW_QUERY);
  const close = useBackCloses(fullScreen, props.onClose);
  useBodyScrollLock();
  useEffect(() => {
    useDiscussions.setState((s) => ({ windows: s.windows + 1 }));
    return () => useDiscussions.setState((s) => ({ windows: s.windows - 1 }));
  }, []);
  // Wide screen: ready to type. Phone: no keyboard over the messages until the field is tapped.
  const [initialFocus] = useState(() =>
    typeof window !== "undefined" && window.matchMedia(ORDER_COLUMN_QUERY).matches
      ? "[data-discussion-composer]"
      : '[data-testid="discussion-close"]',
  );
  useDialogFocus(ref, { initialFocus, companion: '[data-testid="discussion-notice"]' });
  // While the window is open Esc is never for the form under it. Photo and file viewers and open
  // menus take the key before anybody else (`window`, capture phase).
  const layerRef = useRef<HTMLDivElement>(null);
  const onEscape = () => {
    if (!hasUnsent(readDraft(orderId, channel))) close();
  };
  // Pressed inside: first the field (a list of names, an answer, an edit), then the window.
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.nativeEvent.stopPropagation();
    if (!e.defaultPrevented) onEscape();
  };
  // Pressed anywhere else (the focus fell to <body> after «Отправить» or a click beside).
  const onEscapeRef = useRef(onEscape);
  useEffect(() => {
    onEscapeRef.current = onEscape;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const layer = layerRef.current;
      if (!layer || layer.contains(e.target as Node) || hasDialogAbove(layer)) return;
      if (claimEscape(e)) onEscapeRef.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  const number = props.orderNumber ? `#${String(props.orderNumber).padStart(4, "0")}` : "";
  return (
    <BodyPortal>
      {/* Above the page's own dialogs (z-50…60): a notice can open it over a form. */}
      <div
        ref={layerRef}
        className="fixed inset-0 z-[65] flex justify-end"
        data-testid="discussion-window"
        data-unsaved="ignore"
        onKeyDown={onKeyDown}
      >
        <div className="absolute inset-0 touch-none bg-gray-900/45" aria-hidden />
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-label={`${props.channel === "client" ? t.admin.clientChat : t.admin.comments} ${number}`}
          tabIndex={-1}
          className={cn("relative h-full w-full bg-white shadow-2xl outline-none", columns ? "max-w-[1040px]" : "sm:max-w-[640px]")}
        >
          <OrderDiscussion {...props} onClose={close} columns={columns} />
        </div>
      </div>
    </BodyPortal>
  );
}
