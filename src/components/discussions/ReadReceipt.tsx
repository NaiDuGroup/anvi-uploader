"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CheckCheck, Circle } from "lucide-react";
import { BodyPortal } from "@/components/BodyPortal";
import { formatReadTime, namesSummary, type Receipt } from "@/lib/comments/readReceipts";
import { claimEscape } from "@/lib/dialogStack";
import type { InboxDictionary } from "@/lib/i18n/inbox/types";
import { cn } from "@/lib/utils";

/** Small grey receipt text under a bubble: #6b7280 on white ≈ 4.8:1. */
const LINE_CLASS = "text-[11px] leading-snug text-gray-500";

/**
 * «✓✓ Прочитали: Иван, Виктор · 15:42» + «○ Ещё не видел(а): Андрей» under a
 * message of the staff discussion. Tooltip pattern: hover, keyboard focus or a
 * tap shows the full list with read times (static text, nothing to focus in
 * it); Esc, Tab away, a second tap or a tap elsewhere hides it.
 */
export function ThreadReadReceipt({
  receipt,
  own,
  t,
  messageId,
}: {
  receipt: Receipt;
  /** Own message: right-aligned like the bubble. */
  own: boolean;
  t: InboxDictionary;
  messageId: string;
}) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  /** Keyboard focus (not the focus a tap gives). */
  const [focused, setFocused] = useState(false);
  const open = hover || pinned || focused;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const popId = useId();
  const now = new Date();

  const place = useCallback(() => {
    const btn = buttonRef.current;
    const pop = popRef.current;
    if (!btn || !pop) return;
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Above the line when it fits (the line is usually at the bottom of the chat), else below.
    const top = r.top - h - 4 >= margin ? r.top - h - 4 : Math.min(r.bottom + 4, vh - h - margin);
    const wanted = own ? r.right - w : r.left;
    const left = Math.max(margin, Math.min(wanted, vw - w - margin));
    // Straight on the element: a fixed popover follows the line on scroll without re-rendering.
    pop.style.top = `${Math.max(margin, top)}px`;
    pop.style.left = `${left}px`;
    pop.style.visibility = "visible";
  }, [own]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place, receipt]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // The list goes first, the window under it stays.
      if (claimEscape(e)) {
        setPinned(false);
        setHover(false);
        setFocused(false);
      }
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || popRef.current?.contains(target)) return;
      setPinned(false);
      setHover(false);
    };
    const onMove = () => place();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, place]);

  const readNames = receipt.read.map((p) => p.name);
  const unreadNames = receipt.unread.map((p) => p.name);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (pinned) {
            setPinned(false);
            setHover(false);
          } else setPinned(true);
        }}
        // Mouse only: a tap must not leave a «hover» behind that keeps the list open.
        onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setHover(false)}
        onFocus={(e) => setFocused(e.currentTarget.matches(":focus-visible"))}
        onBlur={() => {
          setFocused(false);
          setPinned(false);
        }}
        aria-describedby={open ? popId : undefined}
        data-testid="read-receipt"
        data-message-id={messageId}
        data-read={receipt.read.map((p) => p.userId).join(",")}
        data-unread={receipt.unread.map((p) => p.userId).join(",")}
        className={cn(
          "mt-0.5 flex max-w-[85%] flex-col gap-0.5 rounded px-1 py-0.5 hover:bg-gray-50 hover:text-gray-700",
          own ? "items-end text-right" : "items-start text-left",
          LINE_CLASS,
        )}
      >
        {readNames.length > 0 ? (
          <span className="inline-flex items-start gap-1" data-testid="read-receipt-read">
            <CheckCheck className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden />
            <span>
              {t.receiptReadBy(namesSummary(readNames, t.receiptMore), readNames.length)}
              {receipt.lastReadAt ? ` · ${formatReadTime(receipt.lastReadAt, now)}` : ""}
            </span>
          </span>
        ) : null}
        {unreadNames.length > 0 ? (
          <span className="inline-flex items-start gap-1" data-testid="read-receipt-unread">
            <Circle className="mt-0.5 h-3 w-3 shrink-0 text-gray-400" aria-hidden />
            <span>{t.receiptNotSeen(namesSummary(unreadNames, t.receiptMore), unreadNames.length)}</span>
          </span>
        ) : null}
      </button>
      {open ? (
        <BodyPortal>
          <div
            ref={popRef}
            id={popId}
            role="tooltip"
            data-testid="read-receipt-popover"
            onPointerEnter={(e) => e.pointerType === "mouse" && setHover(true)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setHover(false)}
            style={{ top: 0, left: 0, visibility: "hidden" }}
            className="fixed z-[80] w-max min-w-[12rem] max-w-[min(18rem,calc(100vw-16px))] rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-800 shadow-lg"
          >
            {receipt.read.length > 0 ? (
              <>
                <p className="mb-1 flex items-center gap-1 font-semibold text-gray-700">
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden />
                  {t.receiptReadHeading(receipt.read.length)}
                </p>
                <ul className="mb-1 space-y-0.5">
                  {receipt.read.map((p) => (
                    <li key={p.userId} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{p.name}</span>
                      <span className="shrink-0 tabular-nums text-gray-600">{formatReadTime(p.readAt!, now)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {receipt.unread.length > 0 ? (
              <>
                <p className="mb-1 mt-1 flex items-center gap-1 font-semibold text-gray-700">
                  <Circle className="h-3 w-3 text-gray-400" aria-hidden />
                  {t.receiptUnreadHeading(receipt.unread.length)}
                </p>
                <ul className="space-y-0.5">
                  {receipt.unread.map((p) => (
                    <li key={p.userId} className="truncate">
                      {p.name}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </BodyPortal>
      ) : null}
    </>
  );
}

/**
 * Client chat (no names): «✓✓ Прочитано клиентом · 14:05» /
 * «○ Клиент ещё не прочитал» under the last message of one side.
 */
export function ChatReadReceipt({
  readAt,
  readText,
  unreadText,
  own = true,
}: {
  /** When the other side read the message (null = not yet). */
  readAt: string | null;
  readText: (time: string) => string;
  unreadText: string;
  own?: boolean;
}) {
  return (
    <p
      className={cn("mt-0.5 inline-flex items-center gap-1 px-1", own ? "justify-end" : "justify-start", LINE_CLASS)}
      data-testid="chat-read-receipt"
      data-read={readAt ? "1" : "0"}
    >
      {readAt ? (
        <>
          <CheckCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden />
          {readText(formatReadTime(readAt))}
        </>
      ) : (
        <>
          <Circle className="h-3 w-3 shrink-0 text-gray-400" aria-hidden />
          {unreadText}
        </>
      )}
    </p>
  );
}
