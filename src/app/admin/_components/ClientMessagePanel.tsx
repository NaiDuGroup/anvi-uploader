"use client";

import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { OWN_BUBBLE_CLASS } from "@/components/discussions/bubbleStyles";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { friendlyErrorText } from "@/lib/http/apiErrorMessage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { MessageCircle, X, Send } from "lucide-react";
import type { ClientMessageDTO } from "@/lib/clientMessages";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { notifyInboxCountChanged } from "@/lib/comments/inboxEvents";
import type { AttachmentDTO } from "@/lib/discussions/photos";
import { usePhotoDrafts } from "@/components/discussions/usePhotoDrafts";
import { useStickToBottom } from "@/components/discussions/useStickToBottom";
import { ChatLoadingSkeleton } from "@/components/discussions/ChatLoading";
import {
  AttachPhotoButton,
  DropOverlay,
  PhotoDraftStrip,
  PhotoGrid,
  PhotoViewer,
  SendBlockedHint,
} from "@/components/discussions/PhotoParts";
import { ChatReadReceipt } from "@/components/discussions/ReadReceipt";
import { formatClockTime, lastMessageId } from "@/lib/comments/readReceipts";
import { chatSeenQuery, onReaderInput, readerIsAttending } from "@/lib/discussions/attention";

/** Slide-over for the client-facing message channel (separate from internal comments). */
type ClientMessage = Omit<ClientMessageDTO, "createdAt" | "editedAt"> & {
  createdAt: string;
  editedAt: string | null;
};

export default function ClientMessagePanel({
  orderId,
  orderNumber,
  t,
  onClose,
  variant = "drawer",
  headerExtra,
  onLoaded,
  topSlot,
}: {
  orderId: string;
  orderNumber: number;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  onClose: () => void;
  /** `inline`: fills its parent (Входящие on desktop) instead of a right-side drawer. */
  variant?: "drawer" | "inline";
  /** Extra header controls (e.g. «Открыть заказ»). */
  headerExtra?: ReactNode;
  /** After each successful load (the chat is read). */
  onLoaded?: () => void;
  /** Shown under the header (Входящие: «О заказе»). */
  topSlot?: ReactNode;
}) {
  const inline = variant === "inline";
  useBodyScrollLock(!inline);
  const [messages, setMessages] = useState<ClientMessage[]>([]);
  /** When the client first saw the last studio message; null = the client has no cabinet (no line at all). */
  const [receipt, setReceipt] = useState<{ messageId: string; seenAt: string | null } | null>(null);
  /** The messages on screen, for the next load's `seen` / `through`. */
  const shownRef = useRef<ClientMessage[]>([]);
  shownRef.current = messages;
  const lastSeenSentRef = useRef(false);
  /** The first answer arrived: only then «no messages yet» may show (not while loading). */
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const locale = useLanguageStore((s) => s.locale);
  /** Why the last send failed; the typed text stays in the input. */
  const [sendError, setSendError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  /** The first load of an order reads it: the «Входящие» counter refreshes once. */
  const notifiedOrderRef = useRef<string | null>(null);

  // Another order opened in the same panel (Входящие): start clean.
  const firstOrderRef = useRef(orderId);
  useEffect(() => {
    if (firstOrderRef.current === orderId) return;
    firstOrderRef.current = orderId;
    setMessages([]);
    setReceipt(null);
    setLoadedOnce(false);
    setSendError(null);
  }, [orderId]);

  const fetchMessages = useCallback(async () => {
    try {
      // Read only while someone is looking at the panel; the watermark = the newest message on screen.
      const attending = readerIsAttending();
      lastSeenSentRef.current = attending;
      const res = await fetch(`/api/orders/${orderId}/messages?receipt=1${chatSeenQuery(attending, shownRef.current)}`);
      if (res.ok) {
        const data = (await res.json()) as {
          messages: ClientMessage[];
          receipt: { messageId: string; seenAt: string | null } | null;
        };
        setMessages(data.messages);
        setReceipt(data.receipt);
        setLoadedOnce(true);
        onLoadedRef.current?.();
        if (notifiedOrderRef.current !== orderId) {
          notifiedOrderRef.current = orderId;
          notifyInboxCountChanged();
        }
      }
    } catch {
      /* ignore polling errors */
    }
  }, [orderId]);

  useEffect(() => {
    fetchMessages();
  }, [fetchMessages]);

  // Pauses in a hidden/idle tab so the database can sleep.
  useIdlePolling(fetchMessages, 5000);

  // Back at the screen after a pause: read it now, not at the next poll.
  useEffect(
    () =>
      onReaderInput(() => {
        if (!lastSeenSentRef.current && readerIsAttending()) void fetchMessages();
      }),
    [fetchMessages],
  );

  // Opens at the newest message and stays there while photos load (unless the reader scrolled up).
  const stick = useStickToBottom(scrollRef, messages.length, orderId);

  const photos = usePhotoDrafts({ orderId, channel: "client", t: t.inbox });
  const [viewer, setViewer] = useState<{ photos: AttachmentDTO[]; index: number } | null>(null);
  const canSend =
    (text.trim().length > 0 || photos.readyCount > 0) && !photos.uploading && !photos.failed && !sending;

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!canSend) {
      if (photos.uploading) setSendError(t.inbox.photoUploading);
      return;
    }
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          attachments: photos.payload(),
          // Writing = having seen the chat up to its newest message on screen.
          seenThrough: messages.length ? messages[messages.length - 1].createdAt : undefined,
        }),
      });
      if (res.ok) {
        const msg = (await res.json()) as ClientMessage;
        stick.forceNext();
        setMessages((prev) => [...prev, msg]);
        // Answered: «Входящие» (list + counters) and the nav counter refresh now.
        notifyInboxCountChanged();
        setText("");
        photos.clear();
      } else if (res.status === 409) {
        setSendError(t.inbox.photoAlreadySent);
        photos.clear();
      } else {
        setSendError(await friendlyErrorText(res, locale));
      }
    } catch {
      setSendError(await friendlyErrorText(null, locale));
    } finally {
      setSending(false);
    }
  };

  // «Прочитано клиентом» under the last studio message.
  const receiptMessageId = lastMessageId(messages, (m) => m.isStaff);

  const body = (
      <div
        className={cn(
          "relative flex h-full flex-col bg-white",
          inline ? "min-h-0 w-full" : "w-full max-w-md shadow-2xl",
        )}
        {...photos.dropProps}
        data-testid="client-chat-panel"
      >
        <DropOverlay show={photos.dragging} t={t.inbox} />
        {viewer ? (
          <PhotoViewer photos={viewer.photos} index={viewer.index} t={t.inbox} onClose={() => setViewer(null)} />
        ) : null}
        <div className="flex items-center justify-between gap-2 border-b bg-gray-50 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <MessageCircle className="h-5 w-5 shrink-0 text-blue-500" />
            <h2 className="truncate font-semibold text-gray-900">
              {t.admin.clientChat} — #{String(orderNumber).padStart(4, "0")}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerExtra}
            {!inline ? (
              <button type="button" onClick={onClose} className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600">
                <X className="h-5 w-5" />
              </button>
            ) : null}
          </div>
        </div>

        {topSlot}
        <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
          {!loadedOnce ? <ChatLoadingSkeleton /> : null}
          {loadedOnce && messages.length === 0 && (
            <p className="py-8 text-center text-sm text-gray-400">
              {t.admin.clientChatEmpty}
            </p>
          )}
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.isStaff ? "items-end" : "items-start"}`}
            >
              <div className="mb-0.5 flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-gray-600">
                  {msg.authorName}
                </span>
                {!msg.isStaff && (
                  <Badge variant="secondary" className="px-1 py-0 text-[9px]">
                    {t.admin.clientChatClientBadge}
                  </Badge>
                )}
              </div>
              <div
                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                  msg.isStaff
                    ? `rounded-br-md ${OWN_BUBBLE_CLASS}`
                    : "rounded-bl-md bg-gray-100 text-gray-900"
                }`}
              >
                {msg.attachments?.length ? (
                  <PhotoGrid
                    photos={msg.attachments}
                    t={t.inbox}
                    onOpen={(index) => setViewer({ photos: msg.attachments, index })}
                    className={msg.text ? "mb-1.5" : ""}
                  />
                ) : null}
                {msg.text}
              </div>
              <span className="mt-0.5 text-[10px] text-gray-400">
                {formatClockTime(msg.createdAt)}
                {msg.editedAt && (
                  <span className="ml-1 italic">({t.admin.commentEdited})</span>
                )}
              </span>
              {msg.id === receiptMessageId && receipt ? (
                <ChatReadReceipt
                  readAt={receipt.messageId === msg.id ? receipt.seenAt : null}
                  readText={t.inbox.receiptReadByClient}
                  unreadText={t.inbox.receiptNotReadByClient}
                />
              ) : null}
            </div>
          ))}
        </div>

        {sendError ? (
          <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
            {sendError}
          </p>
        ) : null}
        {photos.drafts.length > 0 || photos.error ? (
          <div className="border-t px-4 pt-2">
            <PhotoDraftStrip drafts={photos.drafts} t={t.inbox} onRemove={photos.remove} onRetry={photos.retry} />
            {photos.error ? (
              <p role="alert" className="pb-1 text-xs text-red-600" data-testid="photo-error">
                {photos.error}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex gap-2 border-t px-4 py-3">
          <AttachPhotoButton t={t.inbox} onFiles={photos.addFiles} />
          <input
            onPaste={photos.onPaste}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={t.admin.clientChatPlaceholder}
            maxLength={1000}
            className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-gold"
          />
          <Button size="sm" onClick={handleSend} disabled={!canSend}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
        <SendBlockedHint reason={photos.blockedReason} className="-mt-2 px-4 pb-2 text-right" />
      </div>
  );

  if (inline) return body;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 touch-none bg-black/30" />
      {body}
    </div>
  );
}
