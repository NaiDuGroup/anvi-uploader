"use client";

import { useState, useRef, useEffect, useCallback, Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { friendlyErrorText } from "@/lib/http/apiErrorMessage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Send, MessageSquareLock } from "lucide-react";
import { ClientChatIcon, CLIENT_CHAT_TONE } from "@/components/discussions/channelIcons";
import { loadMentionableStaff } from "@/lib/comments/mentionableStaffClient";
import { looksLikeInternalNote } from "@/lib/comments/mentions";
import type { ClientMessageDTO } from "@/lib/clientMessages";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { notifyInboxCountChanged } from "@/lib/comments/inboxEvents";
import type { AttachmentDTO } from "@/lib/discussions/photos";
import { photoPayload } from "@/components/discussions/photoDraftActions";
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
import { isTooLong, MESSAGE_MAX_CHARS } from "@/lib/comments/composerDrafts";
import { refocusIfLost } from "@/lib/dialogStack";
import { beginSend, endSend, useComposerDraft, useConversationOnScreen } from "@/stores/useDiscussions";
import { firstNewId, NewDivider, PanelHeader } from "./discussions/PanelParts";

/** Panel of the client-facing message channel (separate from internal comments). */
type ClientMessage = Omit<ClientMessageDTO, "createdAt" | "editedAt"> & {
  createdAt: string;
  editedAt: string | null;
};

export default function ClientMessagePanel({
  orderId,
  orderNumber,
  clientName = null,
  t,
  stacked,
  onClose,
  onLoaded,
  topSlot,
  onMoveToComments,
}: {
  orderId: string;
  orderNumber: number | null;
  /** Shown in the header of a phone screen. */
  clientName?: string | null;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  /** Narrow layout (phone / narrow window): back arrow, client in the header. */
  stacked: boolean;
  /** Absent = a column of the page («Входящие»), nothing to close. */
  onClose?: () => void;
  /** After each successful load (the chat is read). */
  onLoaded?: (lineId: null) => void;
  /** Shown under the header (narrow layout: the order card). */
  topSlot?: ReactNode;
  /**
   * «Перенести в комментарии» of the internal-note guard: the owner moves the
   * draft (`moveDraftToComments`) and opens the order's internal comments.
   * Without it the guard offers only «send anyway» / cancel.
   */
  onMoveToComments?: () => void;
}) {
  useConversationOnScreen(orderId, "client");
  const [messages, setMessages] = useState<ClientMessage[]>([]);
  /** When the client first saw the last studio message; null = the client has no cabinet (no line at all). */
  const [receipt, setReceipt] = useState<{ messageId: string; seenAt: string | null } | null>(null);
  /** The reader's watermark before this visit (first answer only): «Новое» goes above what came later. */
  const [readBefore, setReadBefore] = useState<{ orderId: string; at: string | null } | null>(null);
  /** The messages on screen, for the next load's `seen` / `through`. */
  const shownRef = useRef<ClientMessage[]>([]);
  useEffect(() => {
    shownRef.current = messages;
  }, [messages]);
  const lastSeenSentRef = useRef(false);
  /** The first answer arrived: only then «no messages yet» may show (not while loading). */
  const [loadedOnce, setLoadedOnce] = useState(false);
  /** The unsent message of this chat: kept in the store until it is sent or cleared. */
  const { draft, update: updateMyDraft, photos, refreshStalePhotos } = useComposerDraft(orderId, "client", t.inbox);
  const { text, sending } = draft;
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
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  }, [onLoaded]);
  /** The first load somebody looked at reads the chat: the «Входящие» counter refreshes once. */
  const notifiedRef = useRef(false);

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
          readBefore?: string | null;
        };
        setMessages(data.messages);
        setReceipt(data.receipt);
        setReadBefore((cur) => (cur?.orderId === orderId ? cur : { orderId, at: data.readBefore ?? null }));
        setLoadedOnce(true);
        if (!attending) return;
        onLoadedRef.current?.(null);
        if (!notifiedRef.current) {
          notifiedRef.current = true;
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

  const [viewer, setViewer] = useState<{ photos: AttachmentDTO[]; index: number } | null>(null);
  const tooLong = isTooLong(text);
  const canSend =
    (text.trim().length > 0 || photos.readyCount > 0) && !tooLong && !photos.uploading && !photos.failed && !sending;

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
    // Kept longer than the server keeps an unsent upload: send the photos up again first.
    if (refreshStalePhotos()) return;
    const sent = beginSend(orderId, "client");
    if (!sent) return;
    setSendError(null);
    // Sent by the button: on to the next message (no keyboard over the messages on a phone).
    if (window.matchMedia("(pointer: fine)").matches) requestAnimationFrame(() => refocusIfLost(inputRef.current));
    try {
      const res = await fetch(`/api/orders/${orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: sent.text.trim(),
          attachments: photoPayload(sent.photos),
          // Writing = having seen the chat up to its newest message on screen.
          seenThrough: messages.length ? messages[messages.length - 1].createdAt : undefined,
        }),
      });
      if (res.ok) {
        endSend(orderId, "client", sent, "sent");
        const msg = (await res.json()) as ClientMessage;
        stick.forceNext();
        // A load may have brought it already.
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        // Answered: «Входящие» (list + counters) and the nav counter refresh now.
        notifyInboxCountChanged();
      } else if (res.status === 409) {
        endSend(orderId, "client", sent, "photosGone");
        setSendError(t.inbox.photoAlreadySent);
      } else {
        endSend(orderId, "client", sent, "failed");
        setSendError(await friendlyErrorText(res, locale));
      }
    } catch {
      endSend(orderId, "client", sent, "failed");
      setSendError(await friendlyErrorText(null, locale));
    }
  };

  // «Прочитано клиентом» under the last studio message.
  const receiptMessageId = lastMessageId(messages, (m) => m.isStaff);

  // New = the client's messages (a colleague's answer is not news here).
  const newId = firstNewId(
    messages.map((m) => ({ id: m.id, createdAt: m.createdAt, isOwn: m.isStaff })),
    readBefore?.orderId === orderId ? { order: readBefore.at } : null,
  );

  return (
      <div
        className="relative flex h-full min-h-0 w-full flex-col bg-white"
        {...photos.dropProps}
        data-testid="client-chat-panel"
      >
        <DropOverlay show={photos.dragging} t={t.inbox} />
        {viewer ? (
          <PhotoViewer photos={viewer.photos} index={viewer.index} t={t.inbox} onClose={() => setViewer(null)} />
        ) : null}
        {/* Everything here goes to the client — unlike the internal comments. */}
        <PanelHeader
          Icon={ClientChatIcon}
          iconClassName={CLIENT_CHAT_TONE.icon}
          className={CLIENT_CHAT_TONE.strip}
          orderNumber={orderNumber}
          name={t.admin.clientChat}
          clientName={clientName}
          strip={t.inbox.clientChatStrip}
          stripTestId="client-chat-strip"
          stripClassName="font-medium text-emerald-800"
          stacked={stacked}
          onClose={onClose}
          t={t}
        />

        {topSlot}
        <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-4">
          {/* A short talk sits at the bottom, next to the field. */}
          <span className="mt-auto" aria-hidden />
          {!loadedOnce ? <ChatLoadingSkeleton /> : null}
          {loadedOnce && messages.length === 0 && (
            <p className="py-8 text-center text-sm text-gray-400">
              {t.admin.clientChatEmpty}
            </p>
          )}
          {messages.map((msg) => (
            <Fragment key={msg.id}>
            {msg.id === newId ? <NewDivider label={t.inbox.newDivider} /> : null}
            <div className={`flex flex-col ${msg.isStaff ? "items-end" : "items-start"}`}>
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
            </Fragment>
          ))}
        </div>

        {sendError ? (
          <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
            {sendError}
          </p>
        ) : null}
        {photos.drafts.length > 0 || photos.error ? (
          <div className="border-t border-gray-200 px-4 pt-2">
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
                    setGuardOpen(false);
                    onMoveToComments();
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
              updateMyDraft({ text: e.target.value });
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
            data-discussion-composer=""
            className={cn(
              "flex-1 rounded-lg border-2 bg-white px-3 py-2 text-sm placeholder:text-gray-500 focus:outline-none focus:ring-1",
              CLIENT_CHAT_TONE.input,
            )}
          />
          <Button size="sm" onClick={() => void handleSend()} disabled={!canSend} aria-label={t.cabinet.messageSend}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <SendBlockedHint reason={tooLong ? t.inbox.textTooLong(text.trim().length, MESSAGE_MAX_CHARS) : photos.blockedReason} className="-mt-2 px-4 pb-2 text-right" />
      </div>
  );
}
