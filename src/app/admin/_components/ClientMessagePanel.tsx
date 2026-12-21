"use client";

import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { friendlyErrorText } from "@/lib/http/apiErrorMessage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { X, Send, Eye, MessageSquareLock } from "lucide-react";
import { ClientChatIcon, CLIENT_CHAT_TONE } from "@/components/discussions/channelIcons";
import { loadMentionableStaff } from "@/lib/comments/mentionableStaffClient";
import { looksLikeInternalNote } from "@/lib/comments/mentions";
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
  onMoveToComments,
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
  /**
   * «Перенести в комментарии» of the internal-note guard: the page opens the
   * order's internal comments with this text and these photos in the
   * composer (the photos are uploaded again there: uploads are bound to one
   * conversation; the client-chat uploads are deleted). Without it the guard
   * offers only «send anyway» / cancel.
   */
  onMoveToComments?: (draft: { text: string; files: File[] }) => void;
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
  /** Staff names: «@Имя» in the text means it was probably meant for the internal comments. */
  const [staffNames, setStaffNames] = useState<string[]>([]);
  /** The internal-note guard is asking (the typed text waits). */
  const [guardOpen, setGuardOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let alive = true;
    void loadMentionableStaff().then((d) => {
      if (alive) setStaffNames((d.staff ?? []).map((u) => u.name));
    });
    return () => {
      alive = false;
    };
  }, []);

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

  const handleSend = async (opts: { confirmed?: boolean } = {}) => {
    const trimmed = text.trim();
    if (!canSend) {
      if (photos.uploading) setSendError(t.inbox.photoUploading);
      return;
    }
    // «@Иван проверь файл» is an internal note: ask before the client gets it.
    if (!opts.confirmed && looksLikeInternalNote(trimmed, staffNames)) {
      setGuardOpen(true);
      return;
    }
    setGuardOpen(false);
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
        <div className={cn("flex items-center justify-between gap-2 border-b px-4 py-3", CLIENT_CHAT_TONE.strip)}>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <ClientChatIcon className={cn("h-5 w-5 shrink-0", CLIENT_CHAT_TONE.icon)} aria-hidden />
              <h2 className="truncate font-semibold text-gray-900">
                {t.admin.clientChat} — #{String(orderNumber).padStart(4, "0")}
              </h2>
            </div>
            {/* Everything here goes to the client — unlike the internal comments. */}
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-emerald-800" data-testid="client-chat-strip">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {t.inbox.clientChatStrip}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerExtra}
            {!inline ? (
              <button
                type="button"
                onClick={onClose}
                aria-label={t.inbox.back}
                className="shrink-0 rounded-lg p-1 text-emerald-800 transition-colors hover:bg-emerald-100"
              >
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
                    ? `rounded-br-md ${CLIENT_CHAT_TONE.ownBubble}`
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
        {guardOpen ? (
          <div
            role="alertdialog"
            aria-labelledby={`client-guard-${orderId}`}
            data-testid="client-chat-internal-guard"
            className="border-t border-amber-300 bg-amber-50 px-4 py-3"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setGuardOpen(false);
                inputRef.current?.focus();
              }
            }}
          >
            <p id={`client-guard-${orderId}`} className="text-sm font-medium text-amber-950">
              {t.inbox.internalGuardText}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {onMoveToComments ? (
                <Button
                  size="sm"
                  autoFocus
                  onClick={() => {
                    const draft = text.trim();
                    setGuardOpen(false);
                    setText("");
                    onMoveToComments({ text: draft, files: photos.takeFiles() });
                  }}
                  className="gap-1"
                >
                  <MessageSquareLock className="h-4 w-4" aria-hidden />
                  {t.inbox.internalGuardMove}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="outline"
                autoFocus={!onMoveToComments}
                onClick={() => void handleSend({ confirmed: true })}
                className="border-emerald-400 text-emerald-900 hover:bg-emerald-50"
              >
                {t.inbox.internalGuardSend}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setGuardOpen(false);
                  inputRef.current?.focus();
                }}
              >
                {t.inbox.internalGuardCancel}
              </Button>
            </div>
          </div>
        ) : null}
        <div className="flex gap-2 border-t border-emerald-200 px-4 py-3">
          <AttachPhotoButton t={t.inbox} onFiles={photos.addFiles} />
          <input
            ref={inputRef}
            onPaste={photos.onPaste}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (guardOpen) setGuardOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && guardOpen) {
                e.preventDefault();
                setGuardOpen(false);
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={t.inbox.clientChatComposer}
            aria-label={t.inbox.clientChatComposer}
            maxLength={1000}
            className={cn(
              "flex-1 rounded-lg border-2 bg-white px-3 py-2 text-sm placeholder:text-gray-500 focus:outline-none focus:ring-1",
              CLIENT_CHAT_TONE.input,
            )}
          />
          <Button size="sm" onClick={() => void handleSend()} disabled={!canSend} aria-label={t.cabinet.messageSend}>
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
