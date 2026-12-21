"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import { ClientChatIcon } from "@/components/discussions/channelIcons";
import { FULL_SCREEN_WINDOW_QUERY, ORDER_COLUMN_QUERY, useMediaQuery } from "@/hooks/useMediaQuery";
import type { InboxNotice } from "@/lib/comments/inbox";
import { inboxHref, isOnScreen } from "@/lib/comments/notices";
import { getInitials } from "@/lib/initials";
import { playNotificationSound } from "@/lib/notificationSound";
import { isEditorPage, pageHoldsInput } from "@/lib/unsavedInput";
import { cn } from "@/lib/utils";
import { useDiscussions } from "@/stores/useDiscussions";
import { useInboxPulse } from "@/stores/useInboxPulse";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { hasFixedBottomBar } from "../AdminFooter";
import { windowEntryOnTop } from "./useBackCloses";

/** The notice goes away by itself (not while the pointer or the focus is on it). */
const VISIBLE_MS = 12_000;

/**
 * Notice in the corner about a new message FOR the reader, on every admin page.
 * What it shows is decided by `comments/notices.ts`; the poll lives in the shell.
 */
export function DiscussionNotice() {
  const pending = useInboxPulse((s) => s.notices.pending);
  const reading = useDiscussions((s) => s.openConversations);
  const windowOpen = useDiscussions((s) => s.windows > 0);
  const fullScreen = useMediaQuery(FULL_SCREEN_WINDOW_QUERY);
  const wide = useMediaQuery(ORDER_COLUMN_QUERY);
  // Opened meanwhile: nothing to announce about that conversation any more.
  const live = pending.filter((n) => !isOnScreen(n, reading));
  // Only a window that covers the whole screen holds the notice back; it comes when that is closed.
  const newest = fullScreen && windowOpen ? undefined : live[0];
  const { t } = useLanguageStore();
  return (
    <>
      {/* Always in the page: a screen reader announces a text put into it, not a region that appears with its text. */}
      <p role="status" className="sr-only" data-testid="discussion-notice-live">
        {newest
          ? `${t.inbox.noticeLabel}. ${newest.authorName}, #${String(newest.orderNumber).padStart(4, "0")}: ${newest.snippet || t.inbox.photo(newest.photoCount)}`
          : ""}
      </p>
      {/* Below the three-column width a conversation ends in this corner: the notice stands above its composer. */}
      {newest ? <NoticeCard key={newest.key} notice={newest} more={live.length - 1} raised={!wide && reading.length > 0} /> : null}
    </>
  );
}

/** The caret stays in the field somebody types in: the window that opens gives the focus back there. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

function NoticeCard({ notice, more, raised }: { notice: InboxNotice; more: number; raised: boolean }) {
  const { t } = useLanguageStore();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const dismiss = useInboxPulse((s) => s.dismiss);
  const openWindow = useDiscussions((s) => s.open);
  const closeWindow = useDiscussions((s) => s.close);
  const unrung = useInboxPulse((s) => s.unrung);
  const rung = useInboxPulse((s) => s.rung);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(dismiss, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [held, dismiss]);

  // One sound for all that came with this notice.
  useEffect(() => {
    // Asked again on the store: React runs effects twice in dev.
    if (!unrung || !useInboxPulse.getState().unrung) return;
    rung();
    playNotificationSound();
  }, [unrung, rung]);

  const reason = notice.reasons[0];
  const answer = () => {
    dismiss();
    // Something typed would be lost: the discussion opens over the page instead.
    if (isEditorPage(pathname) || pageHoldsInput()) {
      openWindow({ orderId: notice.orderId, orderNumber: notice.orderNumber, channel: notice.channel, lineId: notice.orderLineId });
    } else {
      // A window of another order would hide the conversation that opens (and is read) under it. Its draft waits.
      const replace = windowEntryOnTop();
      closeWindow();
      if (replace) router.replace(inboxHref(notice));
      else router.push(inboxHref(notice));
    }
  };
  return (
    <div
      role="group"
      aria-label={t.inbox.noticeLabel}
      data-testid="discussion-notice"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cn(
        // Phones: above the bottom bar and its raised «+».
        "fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-[66] flex gap-3 rounded-2xl border border-gray-200 bg-white p-3.5 shadow-[0_12px_32px_rgba(17,24,39,0.18)] sm:inset-x-auto sm:right-6 sm:w-[24rem]",
        // Pages with their own save bar at the bottom keep it uncovered.
        raised ? "sm:bottom-44" : hasFixedBottomBar(pathname) ? "sm:bottom-24" : "sm:bottom-6",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold",
          notice.channel === "client" ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800",
        )}
      >
        {notice.channel === "client" ? <ClientChatIcon className="h-4 w-4" /> : getInitials(notice.authorName).slice(0, 1)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="pr-7 text-xs leading-snug text-gray-600">
          <span className="font-bold text-gray-900">{notice.authorName}</span> · {t.inbox.roleShort(notice.authorRole)} · #
          {String(notice.orderNumber).padStart(4, "0")}
          {notice.clientName ? ` ${notice.clientName}` : ""}
        </p>
        <p className="mt-0.5 line-clamp-3 text-sm leading-snug text-gray-900 [overflow-wrap:anywhere]">
          {notice.snippet || t.inbox.photo(notice.photoCount)}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <button
            type="button"
            onMouseDown={keepFocus}
            onClick={answer}
            data-testid="discussion-notice-reply"
            className="inline-flex h-9 items-center rounded-lg bg-gray-900 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-gray-700"
          >
            {t.inbox.noticeReply}
          </button>
          <span className="min-w-0 text-xs text-gray-600">
            {reason ? t.inbox.reasons[reason] : ""}
            {more > 0 ? (
              <span className="block font-medium text-gray-800" data-testid="discussion-notice-more">
                {t.inbox.noticeMore(more)}
              </span>
            ) : null}
          </span>
        </div>
      </div>
      <button
        type="button"
        onMouseDown={keepFocus}
        onClick={dismiss}
        aria-label={t.inbox.noticeClose}
        title={t.inbox.noticeClose}
        className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
