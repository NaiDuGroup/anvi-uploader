"use client";

import { useState, useRef, useEffect, useCallback, Fragment, type ReactNode } from "react";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { friendlyErrorText } from "@/lib/http/apiErrorMessage";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { X, Loader2, Send, Pencil, Trash2, Check, Reply } from "lucide-react";
import { InternalCommentsIcon } from "@/components/discussions/channelIcons";
import { useIdlePolling } from "@/hooks/useIdlePolling";
import { loadMentionableStaff } from "@/lib/comments/mentionableStaffClient";
import { notifyInboxCountChanged } from "@/lib/comments/inboxEvents";
import { messagePreviewText, type AttachmentDTO } from "@/lib/discussions/photos";
import { photoPayload } from "@/components/discussions/photoDraftActions";
import { useStickToBottom } from "@/components/discussions/useStickToBottom";
import { ChatLoadingSkeleton } from "@/components/discussions/ChatLoading";
import { OWN_BUBBLE_CLASS } from "@/components/discussions/bubbleStyles";
import { commentAudience, recipientChips, type AudienceOrder } from "@/lib/comments/audience";
import {
  afterEditSaved,
  hasUnsent,
  isEditChanged,
  isTooLong,
  MESSAGE_MAX_CHARS,
  openingLine,
  withLiveTargets,
  type DraftReply,
} from "@/lib/comments/composerDrafts";
import { refocusIfLost } from "@/lib/dialogStack";
import { beginSend, endSend, readDraft, updateDraft, useComposerDraft, useConversationOnScreen } from "@/stores/useDiscussions";
import { resolvedLineIds, threadSummaries, type ThreadEvent, type ThreadLine } from "@/lib/comments/threads";
import { notifyLineThreadsChanged } from "@/lib/comments/openThreadEvent";
import {
  formatClockTime,
  receiptFor,
  receiptTargets,
  relevantPeople,
  viewWatermarkToSend,
  type FirstSeen,
  type ThreadReads,
} from "@/lib/comments/readReceipts";
import { onReaderInput, readerIsAttending } from "@/lib/discussions/attention";
import { ThreadReadReceipt } from "@/components/discussions/ReadReceipt";
import {
  ResolveThreadButton,
  ThreadEventNote,
  ThreadPicker,
  lineLabel,
  type Lang,
} from "./commentThreads/ThreadParts";
import { firstNewId, NewDivider, PanelHeader, RecipientsLine, type ReadBefore } from "./discussions/PanelParts";
import {
  AttachPhotoButton,
  DropOverlay,
  PhotoDraftStrip,
  PhotoGrid,
  PhotoViewer,
  SendBlockedHint,
} from "@/components/discussions/PhotoParts";
import { roleLabel as roleLabelFor } from "@/lib/roleLabel";
import { cn } from "@/lib/utils";
import {
  activeMentionQuery,
  filterMentionCandidates,
  insertMention,
  replySnippet,
  mentionedIdsIn,
  openMentionAt,
  resolveMentionUserIds,
  splitMentionSegments,
  type MentionCandidate,
} from "@/lib/comments/mentions";

interface CommentMessage {
  id: string;
  text: string;
  createdAt: string;
  /** ISO string set by PATCH; `null` for never-edited messages. */
  editedAt: string | null;
  userId?: string;
  userName: string;
  userRole: string;
  isOwn: boolean;
  /** Quote of the answered message (null = not a reply). */
  replyTo?: {
    id: string | null;
    userName: string | null;
    snippet: string | null;
    deleted: boolean;
    photoCount?: number;
  } | null;
  /** Photos of the message (`text` may be "" then). */
  attachments?: AttachmentDTO[];
  mentions?: { userId: string; name: string }[];
  /** This message mentions the reader. */
  mentionsMe?: boolean;
  /** Thread: the order line (null = «Весь заказ»). */
  orderLineId?: string | null;
}

/** The server refused a message because what it answers, or its line, is deleted. */
async function isTargetGone(res: Response): Promise<boolean> {
  const body = (await res.clone().json().catch(() => null)) as { error?: unknown } | null;
  return body?.error === "Reply target not found" || body?.error === "Line not found";
}

/** Message text with «@Имя» as gold chips. Plain React text nodes only — never HTML. */
export function MentionText({
  text,
  names,
  onOwn = false,
}: {
  text: string;
  names: readonly string[];
  /** Inside an own (light gold) bubble: white chip so it stands out (#5c4a05 on white ≈ 9:1). */
  onOwn?: boolean;
}) {
  const segments = splitMentionSegments(text, names);
  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === "mention" ? (
          <span
            key={i}
            className={cn(
              "rounded px-1 font-medium text-[#5c4a05]",
              onOwn ? "bg-white ring-1 ring-[#e3cf7c]" : "bg-[#fbf3cf]",
            )}
            data-mention=""
          >
            {seg.value}
          </span>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </>
  );
}

/**
 * Tiny inline edit/delete action stack shown next to every comment bubble.
 * Always visible (no hover-only state) so it works on touch devices like
 * the workshop tablet, where `:hover` never fires.
 */
function CommentActions({
  replyLabel,
  editLabel,
  deleteLabel,
  onReply,
  onEdit,
  onDelete,
}: {
  replyLabel: string;
  editLabel: string;
  deleteLabel: string;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex flex-col gap-0.5 opacity-60 hover:opacity-100 transition-opacity">
      <button
        type="button"
        onClick={onReply}
        title={replyLabel}
        aria-label={replyLabel}
        className="p-1 rounded hover:bg-amber-50 text-gray-500 hover:text-amber-800"
      >
        <Reply className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onEdit}
        title={editLabel}
        aria-label={editLabel}
        className="p-1 rounded hover:bg-gray-100 text-gray-500 hover:text-gray-800"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        title={deleteLabel}
        aria-label={deleteLabel}
        className="p-1 rounded hover:bg-red-50 text-gray-500 hover:text-red-600"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default function CommentPanel({
  orderId,
  orderNumber,
  clientName = null,
  t,
  stacked,
  onClose,
  onLoaded,
  initialLineId = null,
  topSlot,
  onActiveLineChange,
  lineRequest,
}: {
  orderId: string;
  orderNumber: number | null;
  /** Shown in the header of a phone screen. */
  clientName?: string | null;
  /** Narrow layout (phone / narrow window): back arrow, client in the header. */
  stacked: boolean;
  /** Open on this order line's thread (line cards, board, inbox). */
  initialLineId?: string | null;
  /** Shown under the header (narrow layout: the order card). */
  topSlot?: ReactNode;
  /** The thread shown changed (chip / picker / deleted line → «Весь заказ»). */
  onActiveLineChange?: (lineId: string | null) => void;
  /** Switch to a thread from outside (a line of «О заказе»); `n` changes per request. */
  lineRequest?: { lineId: string | null; n: number } | null;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  /** Absent = a column of the page («Входящие»), nothing to close. */
  onClose?: () => void;
  /** After each successful load: this line thread is read, its mentions are seen (null = the whole order). */
  onLoaded?: (lineId: string | null) => void;
}) {
  const [messages, setMessages] = useState<CommentMessage[]>([]);
  /** The first answer arrived: only then «no messages yet» may show (not while loading). */
  const [loadedOnce, setLoadedOnce] = useState(false);
  /** «Получат»: the order side of the rule (`comments/audience.ts`). */
  const [audienceOrder, setAudienceOrder] = useState<AudienceOrder | null>(null);
  /** The reader's watermarks before this visit (first answer only): «Новое» goes above what came later. */
  const [readBefore, setReadBefore] = useState<{ orderId: string; at: ReadBefore | null } | null>(null);
  // Threads: one per order line; null = «Весь заказ».
  const [lines, setLines] = useState<ThreadLine[]>([]);
  const [events, setEvents] = useState<ThreadEvent[]>([]);
  /** Read receipts: thread key → user → when they last viewed it. */
  const [reads, setReads] = useState<ThreadReads>({});
  /** When each reader first saw the messages that carry a receipt (stable on later reads). */
  const [firstSeen, setFirstSeen] = useState<FirstSeen>({});
  /** The unsent message of this conversation: kept in the store until it is sent or cleared. */
  const { draft, update: updateMyDraft, photos, refreshStalePhotos } = useComposerDraft(orderId, "comments", t.inbox);
  const { text, reply: replyDraft, edit, sending } = draft;
  const [openedOn] = useState(() => openingLine(readDraft(orderId, "comments"), initialLineId));
  const [activeLine, setActiveLine] = useState<string | null>(openedOn);
  /**
   * What the next load needs: the thread on screen (`view=`, what it reads) and
   * what the panel shows now. Refs, so polling keeps one callback.
   */
  const viewStateRef = useRef<{
    activeLine: string | null;
    lineIds: string[] | null;
    messages: CommentMessage[];
    reads: ThreadReads;
    meId: string | null;
  }>({ activeLine: openedOn, lineIds: null, messages: [], reads: {}, meId: null });
  const [pickedLine, setPickedLine] = useState<string | null>(openedOn);
  // A waiting draft knows its line; an empty composer writes to the thread shown / picked.
  const waiting = hasUnsent(draft);
  const wantedLine = waiting && draft.lineId !== undefined ? draft.lineId : pickedLine;
  // A line that is gone: the message goes to the whole order.
  const targetLine = wantedLine && loadedOnce && !lines.some((l) => l.id === wantedLine) ? null : wantedLine;
  const lineUnsettled = waiting && draft.lineId === undefined;
  useEffect(() => {
    if (lineUnsettled) updateDraft(orderId, "comments", (d) => ({ ...d, lineId: pickedLine }));
  }, [lineUnsettled, pickedLine, orderId]);
  const setTargetLine = (lineId: string | null) => {
    setPickedLine(lineId);
    if (waiting) updateMyDraft({ lineId });
  };
  const setText = (next: string) => updateMyDraft({ text: next });
  const setReplyDraft = (reply: DraftReply | null) => updateMyDraft({ reply });
  // An edit nobody changed is not worth keeping when the panel closes.
  useEffect(
    () => () => updateDraft(orderId, "comments", (d) => (d.edit && !isEditChanged(d.edit) ? { ...d, edit: null } : d)),
    [orderId],
  );
  const [threadBusy, setThreadBusy] = useState(false);
  const locale = useLanguageStore((s) => s.locale);
  /** Why the last send / edit / delete failed (typed text and edit mode are kept). */
  const [actionError, setActionError] = useState<string | null>(null);

  // Inline edit/delete state. Only one message can be in either mode at a
  // time, so a single id pair plus per-action busy flag is enough.
  const editingId = edit?.id ?? null;
  const editText = edit?.text ?? "";
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // A draft moved here from the client chat: ready to send, caret at the end.
  const moved = draft.moved;
  useEffect(() => {
    if (!moved) return;
    const frame = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      updateDraft(orderId, "comments", (d) => ({ ...d, moved: false }));
    });
    return () => cancelAnimationFrame(frame);
  }, [moved, orderId]);

  // «Ответить» + «@» autocomplete.
  const [staff, setStaff] = useState<MentionCandidate[]>([]);
  const [meId, setMeId] = useState<string | null>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadMentionableStaff().then((d) => {
      if (!alive) return;
      setStaff(d.staff ?? []);
      setMeId(d.meId ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);

  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  /** The first load of a thread somebody looked at reads it: the «Входящие» counter refreshes once. */
  const notifiedRef = useRef<string | null>(null);
  const editGoneRef = useRef(t.inbox.editTargetGone);
  editGoneRef.current = t.inbox.editTargetGone;
  /** The last load was made while somebody looked at the panel (only then it reads anything). */
  const lastSeenSentRef = useRef(false);

  /** The thread on screen. A line that is gone shows «Весь заказ» (the server falls back the same way). */
  const viewOnScreen = useCallback((): string | null => {
    const { activeLine: line, lineIds } = viewStateRef.current;
    return line && (!lineIds || lineIds.includes(line)) ? line : null;
  }, []);
  /** Someone looks at a message they have not seen there yet (a load was made while they were away). */
  const unseenOnScreen = useCallback((): boolean => {
    const { reads, meId, messages } = viewStateRef.current;
    if (!meId || !readerIsAttending()) return false;
    return viewWatermarkToSend({ reads, meId, view: viewOnScreen(), messages }) !== null;
  }, [viewOnScreen]);

  /** Loads by the order they were started; one older than what is on screen is not drawn. */
  const loadsRef = useRef({ started: 0, applied: 0 });
  /** A message was sent, changed or deleted here: loads already on their way do not know it. */
  const outdateLoads = () => {
    loadsRef.current.applied = ++loadsRef.current.started;
  };

  const fetchComments = useCallback(async (): Promise<void> => {
    const turn = ++loadsRef.current.started;
    try {
      // Read only while someone is looking at the panel (as in the client chat): the thread shown, no other.
      const attending = readerIsAttending();
      lastSeenSentRef.current = attending;
      const view = viewOnScreen();
      const reading = attending ? `seen=1&view=${encodeURIComponent(view ?? "all")}` : "seen=0";
      const res = await fetch(`/api/orders/${orderId}/comments?threads=1&${reading}`);
      if (res.ok) {
        if (turn < loadsRef.current.applied) return;
        loadsRef.current.applied = turn;
        const data = (await res.json()) as {
          comments: CommentMessage[];
          lines: ThreadLine[];
          events: ThreadEvent[];
          reads?: ThreadReads;
          firstSeen?: FirstSeen;
          audience?: AudienceOrder;
          readBefore?: ReadBefore;
        };
        setMessages(data.comments);
        setLoadedOnce(true);
        setAudienceOrder(data.audience ?? null);
        setReadBefore((cur) => (cur?.orderId === orderId ? cur : { orderId, at: data.readBefore ?? null }));
        setLines(data.lines);
        setEvents(data.events);
        setReads(data.reads ?? {});
        setFirstSeen(data.firstSeen ?? {});
        const lineIds = new Set(data.lines.map((l) => l.id));
        viewStateRef.current.lineIds = [...lineIds];
        // What the unsent message answers or changes may be deleted by now: its text stays.
        const commentIds = new Set(data.comments.map((c) => c.id));
        const { edit: open } = readDraft(orderId, "comments");
        if (isEditChanged(open) && !commentIds.has(open!.id)) setActionError(editGoneRef.current);
        updateDraft(orderId, "comments", (d) => withLiveTargets(d, commentIds, lineIds));
        if (!attending) return;
        const read = view && lineIds.has(view) ? view : null;
        onLoadedRef.current?.(read);
        if (notifiedRef.current !== (read ?? "all")) {
          notifiedRef.current = read ?? "all";
          notifyInboxCountChanged();
        }
      }
    } catch {
      /* ignore polling errors */
    }
  }, [orderId, viewOnScreen]);

  const workshopToken = t.inbox.workshopToken;
  type MentionOption = { kind: "group"; name: string } | { kind: "user"; user: MentionCandidate };
  const mentionOptions: MentionOption[] = mention
    ? [
        ...(workshopToken.startsWith(mention.query.toLocaleLowerCase())
          ? [{ kind: "group" as const, name: workshopToken }]
          : []),
        ...filterMentionCandidates(
          staff.filter((s) => s.id !== meId),
          mention.query,
        ).map((user) => ({ kind: "user" as const, user })),
      ]
    : [];
  const mentionOpen = mention !== null;

  const updateMentionFromCaret = (value: string, caret: number | null) => {
    const q = caret == null ? null : activeMentionQuery(value, caret);
    // React fires onSelect on key-up too (↑/↓ in the list): same query keeps the highlighted row.
    if (q && mention && q.start === mention.start && q.query === mention.query) return;
    setMention(q);
    setMentionIndex(0);
  };

  const pickMention = (opt: MentionOption) => {
    const el = inputRef.current;
    if (!mention || !el) return;
    const caret = el.selectionStart ?? text.length;
    const name = opt.kind === "group" ? opt.name : opt.user.name;
    const next = insertMention(text, mention.start, caret, name);
    setText(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  /** «+ отметить»: an «@» at the caret and the list of people. */
  const startMention = () => {
    const el = inputRef.current;
    const next = openMentionAt(text, el?.selectionStart ?? text.length);
    setText(next.text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
      setMention({ start: next.caret - 1, query: "" });
      setMentionIndex(0);
    });
  };

  const beginReply = (msg: CommentMessage) => {
    setConfirmDeleteId(null);
    setActionError(null);
    setReplyDraft({
      id: msg.id,
      userId: msg.userId ?? null,
      orderLineId: msg.orderLineId ?? null,
      userName: msg.userName,
      snippet: replySnippet(messagePreviewText(msg.text, msg.attachments?.length ?? 0, t.inbox.photo)),
    });
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  // Also during an edit (its text is in the draft, a load does not touch it): no notice tells about
  // a message of the open thread, so it must appear here. Paused in a hidden / idle tab so the
  // database can sleep.
  useIdlePolling(fetchComments, 5000);

  // Opens at the newest message and stays there while photos load (unless the reader scrolled up).
  const lang = (["ru", "ro", "en"].includes(locale) ? locale : "ru") as Lang;
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const resolvedLines = resolvedLineIds(events);
  const summaries = threadSummaries(lines, messages.map((m) => m.orderLineId ?? null), resolvedLines);
  const activeLineObj = activeLine ? lineById.get(activeLine) ?? null : null;
  // A line that no longer exists (deleted) falls back to «Весь заказ».
  const effectiveActive = activeLineObj ? activeLine : null;
  const visibleMessages = effectiveActive ? messages.filter((m) => m.orderLineId === effectiveActive) : messages;
  const visibleEvents = effectiveActive ? events.filter((e) => e.orderLineId === effectiveActive) : events;
  type TimelineItem = { kind: "msg"; at: string; msg: CommentMessage } | { kind: "event"; at: string; event: ThreadEvent };
  const timeline: TimelineItem[] = [
    ...visibleMessages.map((msg) => ({ kind: "msg" as const, at: msg.createdAt, msg })),
    ...visibleEvents.map((event) => ({ kind: "event" as const, at: event.createdAt, event })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const activeResolved = effectiveActive ? resolvedLines.has(effectiveActive) : false;

  // Line cards (orders list, ЦЕХ column, board, «Весь заказ» drawer) follow the panel at once.
  const threadsLoadedRef = useRef(false);
  if (lines.length > 0 || messages.length > 0) threadsLoadedRef.current = true;
  const summaryKey = summaries.map((x) => `${x.orderLineId}:${x.count}:${x.resolved ? 1 : 0}`).join("|");
  useEffect(() => {
    if (!threadsLoadedRef.current) return;
    const map: Record<string, { count: number; resolved: boolean }> = {};
    for (const x of summaries) map[x.orderLineId] = { count: x.count, resolved: x.resolved };
    notifyLineThreadsChanged({ orderId, lineThreads: map, total: messages.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- summaryKey stands for summaries
  }, [orderId, summaryKey, messages.length]);

  const onActiveLineChangeRef = useRef(onActiveLineChange);
  onActiveLineChangeRef.current = onActiveLineChange;
  // Before the first answer the lines are not known: the thread asked for is not «gone» yet.
  const shownLine = loadedOnce ? effectiveActive : activeLine;
  useConversationOnScreen(orderId, "comments", shownLine);
  useEffect(() => {
    onActiveLineChangeRef.current?.(shownLine);
  }, [shownLine]);

  Object.assign(viewStateRef.current, { activeLine, messages, reads, meId });

  // Another thread opened: it is read now, and its receipts are fresh (no wait for the next poll).
  const viewedThreadRef = useRef(activeLine);
  useEffect(() => {
    if (viewedThreadRef.current === activeLine) return;
    viewedThreadRef.current = activeLine;
    void fetchComments();
  }, [activeLine, fetchComments]);

  // Back at the screen after a pause: mark what is shown now, not at the next poll.
  useEffect(
    () =>
      onReaderInput(() => {
        if (unseenOnScreen() || (!lastSeenSentRef.current && readerIsAttending())) void fetchComments();
      }),
    [unseenOnScreen, fetchComments],
  );

  // Receipts: under the last message shown and under every message with @mentions.
  // Only once we know who reads (else the reader would flash in their own list).
  const viewerId = meId;
  const liveLineIds = new Set(lines.map((l) => l.id));
  const receiptModes = receiptTargets(visibleMessages);
  const receiptOf = (msg: CommentMessage) => {
    const mode = receiptModes.get(msg.id);
    if (!mode || !viewerId) return null;
    const people = relevantPeople({
      msg,
      messages,
      events,
      mode,
      excludeUserIds: [viewerId],
    });
    return receiptFor(msg, people, reads, liveLineIds, firstSeen);
  };

  const chooseThread = (lineId: string | null) => {
    setActiveLine(lineId);
    setTargetLine(lineId);
  };
  const chooseThreadRef = useRef(chooseThread);
  useEffect(() => {
    chooseThreadRef.current = chooseThread;
  });
  const lastRequestRef = useRef(lineRequest?.n ?? 0);
  useEffect(() => {
    if (!lineRequest || lineRequest.n === lastRequestRef.current) return;
    lastRequestRef.current = lineRequest.n;
    chooseThreadRef.current(lineRequest.lineId);
  }, [lineRequest]);

  const toggleResolved = async () => {
    if (!effectiveActive || threadBusy) return;
    setThreadBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/comment-threads/${effectiveActive}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: activeResolved ? "reopen" : "resolve" }),
      });
      if (res.ok) setEvents(((await res.json()) as { events: ThreadEvent[] }).events);
      else setActionError(await friendlyErrorText(res, locale));
    } catch {
      setActionError(await friendlyErrorText(null, locale));
    } finally {
      setThreadBusy(false);
    }
  };

  const stick = useStickToBottom(scrollRef, timeline.length, `${orderId}:${effectiveActive ?? ""}`);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      const el = editInputRef.current;
      el.focus();
      // Caret to end so editing feels like continuing the original message.
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editingId]);

  const [viewer, setViewer] = useState<{ photos: AttachmentDTO[]; index: number } | null>(null);
  const tooLong = isTooLong(text);
  const canSend =
    (text.trim().length > 0 || photos.readyCount > 0) && !tooLong && !photos.uploading && !photos.failed && !sending;

  const handleSend = async () => {
    if (!canSend) {
      if (photos.uploading) setActionError(t.inbox.photoUploading);
      return;
    }
    // Kept longer than the server keeps an unsent upload: send the photos up again first.
    if (refreshStalePhotos()) return;
    const sent = beginSend(orderId, "comments", replyDraft ? replyDraft.orderLineId : targetLine);
    if (!sent) return;
    const trimmed = sent.text.trim();
    setActionError(null);
    setMention(null);
    // Sent by the button: on to the next message (no keyboard over the messages on a phone).
    if (window.matchMedia("(pointer: fine)").matches) requestAnimationFrame(() => refocusIfLost(inputRef.current));
    try {
      const res = await fetch(`/api/orders/${orderId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          mentionedUserIds: mentionedIdsIn(trimmed, staff),
          replyToId: sent.reply?.id ?? null,
          attachments: photoPayload(sent.photos),
          // A reply stays in the original's thread (the server enforces it too).
          orderLineId: sent.lineId,
        }),
      });
      if (res.ok) {
        endSend(orderId, "comments", sent, "sent");
        const msg: CommentMessage = await res.json();
        stick.forceNext();
        outdateLoads();
        // A load may have brought it already.
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        // Answered: «Входящие» (list + counters) and the nav counter refresh now.
        notifyInboxCountChanged();
        // The new state: a resolved line thread is open again, the writer takes part in the order.
        void fetchComments();
      } else if (res.status === 409) {
        endSend(orderId, "comments", sent, "photosGone");
        setActionError(t.inbox.photoAlreadySent);
      } else {
        endSend(orderId, "comments", sent, "failed");
        if (res.status === 400 && (await isTargetGone(res))) {
          // Deleted since the last load: a new one takes it out of the draft.
          await fetchComments();
          setActionError(t.inbox.sendTargetGone);
        } else {
          setActionError(await friendlyErrorText(res, locale));
        }
      }
    } catch {
      endSend(orderId, "comments", sent, "failed");
      setActionError(await friendlyErrorText(null, locale));
    }
  };

  const beginEdit = (msg: CommentMessage) => {
    setConfirmDeleteId(null);
    setActionError(null);
    // One half-written change at a time: back to it, nothing is thrown away.
    if (isEditChanged(edit) && edit?.id !== msg.id) {
      if (effectiveActive && effectiveActive !== edit?.orderLineId) setActiveLine(null);
      requestAnimationFrame(() => {
        editInputRef.current?.scrollIntoView({ block: "nearest" });
        editInputRef.current?.focus();
      });
      return;
    }
    updateMyDraft({ edit: { id: msg.id, text: msg.text, original: msg.text, orderLineId: msg.orderLineId ?? null } });
  };

  const cancelEdit = () => {
    updateMyDraft({ edit: null });
    setActionError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    const trimmed = editText.trim();
    const original = messages.find((m) => m.id === editingId);
    if ((!trimmed && !original?.attachments?.length) || savingEdit || isTooLong(editText)) return;
    if (original && original.text === trimmed) {
      cancelEdit();
      return;
    }
    setSavingEdit(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/comments/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, mentionedUserIds: mentionedIdsIn(trimmed, staff) }),
      });
      if (res.ok) {
        const updated: CommentMessage = await res.json();
        outdateLoads();
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        // `editText`: what was sent. What was typed since stays in the open edit.
        updateMyDraft((d) => afterEditSaved(d, updated.id, editText, updated.text));
      } else if (res.status === 404) {
        // Deleted since the last load: a new one moves the text to the composer and says so.
        await fetchComments();
      } else {
        setActionError(await friendlyErrorText(res, locale));
      }
    } catch {
      setActionError(await friendlyErrorText(null, locale));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteId || deleting) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/orders/${orderId}/comments/${confirmDeleteId}`,
        { method: "DELETE" },
      );
      if (res.ok) {
        outdateLoads();
        setMessages((prev) => prev.filter((m) => m.id !== confirmDeleteId));
        setConfirmDeleteId(null);
      } else {
        setActionError(await friendlyErrorText(res, locale));
      }
    } catch {
      setActionError(await friendlyErrorText(null, locale));
    } finally {
      setDeleting(false);
    }
  };

  // «Получат»: who is notified if the message goes now — the same rule as every badge.
  const me = meId ? staff.find((u) => u.id === meId) ?? null : null;
  const recipients =
    me && audienceOrder
      ? recipientChips(
          commentAudience(
            {
              authorId: me.id,
              authorRole: me.role,
              mentionedIds: resolveMentionUserIds({
                text,
                requestedIds: mentionedIdsIn(text, staff),
                staff,
                authorId: me.id,
                replyToUserId: replyDraft?.userId ?? null,
              }),
              replyToUserId: replyDraft?.userId ?? null,
            },
            audienceOrder,
            staff,
          ).map((r) => r.user),
          staff,
          me.id,
        )
      : null;
  const newId = firstNewId(visibleMessages, readBefore?.orderId === orderId ? readBefore.at : null);

  const roleLabel = (role: string) => roleLabelFor(role, t);
  const staffNames = staff.map((s) => s.name);
  const tooLongText = (s: string) => t.inbox.textTooLong(s.trim().length, MESSAGE_MAX_CHARS);

  return (
      <div
        className="relative flex h-full min-h-0 w-full flex-col bg-white"
        {...photos.dropProps}
        data-testid="comment-panel"
      >
        <DropOverlay show={photos.dragging} t={t.inbox} />
        {viewer ? (
          <PhotoViewer photos={viewer.photos} index={viewer.index} t={t.inbox} onClose={() => setViewer(null)} />
        ) : null}
        {/* The other conversation (client chat) is emerald and says «это видит клиент». */}
        <PanelHeader
          Icon={InternalCommentsIcon}
          iconClassName="text-gray-600"
          orderNumber={orderNumber}
          name={t.admin.comments}
          clientName={clientName}
          strip={t.inbox.internalStrip}
          stripTestId="internal-comments-strip"
          stacked={stacked}
          onClose={onClose}
          t={t}
        />

        {topSlot}
        {lines.length > 0 ? (
          <div className="border-b border-gray-200 px-4 py-2" data-testid="thread-row">
            <div className="flex min-h-8 items-center justify-between gap-3">
            <ThreadPicker
              t={t}
              lang={lang}
              label={t.inbox.threadLabel}
              lines={lines}
              value={effectiveActive}
              onChange={chooseThread}
              resolved={resolvedLines}
              highlight
            />
            {effectiveActive ? (
              <ResolveThreadButton t={t} resolved={activeResolved} busy={threadBusy} onClick={toggleResolved} />
            ) : null}
            </div>
            {activeResolved ? <p className="mt-1 text-[11px] text-emerald-800">{t.inbox.threadResolvedHint}</p> : null}
          </div>
        ) : null}

        <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 py-4">
          {/* A short talk sits at the bottom, next to the field. */}
          <span className="mt-auto" aria-hidden />
          {!loadedOnce ? <ChatLoadingSkeleton /> : null}
          {loadedOnce && timeline.length === 0 && (
            <p className="text-center text-sm text-gray-400 py-8">
              {effectiveActive ? t.inbox.threadEmpty : t.admin.noComments}
            </p>
          )}
          {timeline.map((item) => {
            if (item.kind === "event") {
              const evLine = lineById.get(item.event.orderLineId);
              return (
                <ThreadEventNote
                  key={item.event.id ?? `ev-${item.event.orderLineId}-${item.event.createdAt}-${item.event.kind}`}
                  t={t}
                  lang={lang}
                  event={item.event}
                  label={!effectiveActive && evLine ? lineLabel(evLine, t, lang) : null}
                />
              );
            }
            const msg = item.msg;
            const msgLine = msg.orderLineId ? lineById.get(msg.orderLineId) : undefined;
            const isEditing = editingId === msg.id;
            const isConfirmingDelete = confirmDeleteId === msg.id;
            return (
              <Fragment key={msg.id}>
              {msg.id === newId ? <NewDivider label={t.inbox.newDivider} /> : null}
              <div className={`flex flex-col ${msg.isOwn ? "items-end" : "items-start"}`}>
                <div className="flex max-w-full items-center gap-1.5 mb-0.5">
                  {!effectiveActive && msgLine ? (
                    <button
                      type="button"
                      onClick={() => chooseThread(msgLine.id)}
                      title={t.inbox.showThread}
                      data-testid="message-line-label"
                      className="min-w-0 max-w-[9rem] truncate rounded bg-blue-50 px-1.5 text-[10px] font-medium text-blue-800 hover:bg-blue-100 sm:max-w-[12rem]"
                    >
                      {lineLabel(msgLine, t, lang)}
                    </button>
                  ) : null}
                  <span className="whitespace-nowrap text-[11px] font-medium text-gray-600">{msg.userName}</span>
                  <Badge
                    variant={msg.userRole === "workshop" ? "warning" : "secondary"}
                    className="text-[9px] px-1 py-0"
                  >
                    {roleLabel(msg.userRole)}
                  </Badge>
                </div>

                {isEditing ? (
                  <div className="w-[85%] flex flex-col gap-1.5">
                    <textarea
                      ref={editInputRef}
                      value={editText}
                      onChange={(e) => {
                        const next = e.target.value;
                        updateMyDraft((d) => (d.edit ? { ...d, edit: { ...d.edit, text: next } } : d));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSaveEdit();
                        } else if (e.key === "Escape") {
                          // Esc drops only an untouched edit: a changed text goes by «Отмена», never by a slip.
                          e.preventDefault();
                          if (!isEditChanged(edit)) cancelEdit();
                        }
                      }}
                      rows={2}
                      className="rounded-2xl border border-gold/40 bg-white px-3.5 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-gold resize-y min-h-[44px]"
                    />
                    <SendBlockedHint reason={isTooLong(editText) ? tooLongText(editText) : null} />
                    <div className={`flex gap-2 ${msg.isOwn ? "justify-end" : "justify-start"}`}>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={cancelEdit}
                        disabled={savingEdit}
                        className="h-7 text-xs px-2"
                      >
                        {t.admin.commentCancel}
                      </Button>
                      <Button
                        size="sm"
                        onClick={handleSaveEdit}
                        disabled={(!editText.trim() && !msg.attachments?.length) || savingEdit || isTooLong(editText)}
                        className="h-7 text-xs px-2 gap-1"
                      >
                        <Check className="w-3 h-3" />
                        {t.admin.commentSave}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end gap-1">
                    {msg.isOwn && !isConfirmingDelete && (
                      <CommentActions
                        replyLabel={t.inbox.reply}
                        editLabel={t.admin.commentEdit}
                        deleteLabel={t.admin.commentDelete}
                        onReply={() => beginReply(msg)}
                        onEdit={() => beginEdit(msg)}
                        onDelete={() => {
                          setActionError(null);
                          setConfirmDeleteId(msg.id);
                        }}
                      />
                    )}
                    <div
                      data-comment-id={msg.id}
                      className={cn(
                        "rounded-2xl px-3.5 py-2 max-w-[85%] text-sm leading-relaxed whitespace-pre-wrap break-words",
                        msg.isOwn
                          ? `${OWN_BUBBLE_CLASS} rounded-br-md`
                          : "bg-gray-100 text-gray-900 rounded-bl-md",
                        msg.mentionsMe && !msg.isOwn && "ring-2 ring-[#fbf3cf]",
                      )}
                    >
                      {msg.replyTo ? (
                        <div
                          className={cn(
                            "mb-1 border-l-2 pl-2 text-xs leading-snug",
                            msg.isOwn ? "border-[#cdac21] text-gray-600" : "border-gray-300 text-gray-500",
                          )}
                        >
                          {msg.replyTo.userName ? (
                            <span className="font-medium">{msg.replyTo.userName}: </span>
                          ) : null}
                          {msg.replyTo.deleted ? (
                            <span className="italic">{t.inbox.replyDeleted}</span>
                          ) : (
                            msg.replyTo.snippet || (msg.replyTo.photoCount ? t.inbox.photo(msg.replyTo.photoCount) : "")
                          )}
                        </div>
                      ) : null}
                      {msg.attachments?.length ? (
                        <PhotoGrid
                          photos={msg.attachments}
                          t={t.inbox}
                          onOpen={(index) => setViewer({ photos: msg.attachments!, index })}
                          className={msg.text ? "mb-1.5" : ""}
                        />
                      ) : null}
                      {msg.text ? (
                        <MentionText
                          text={msg.text}
                          names={[...staffNames, ...(msg.mentions ?? []).map((m) => m.name)]}
                          onOwn={msg.isOwn}
                        />
                      ) : null}
                    </div>
                    {!msg.isOwn && !isConfirmingDelete && (
                      <CommentActions
                        replyLabel={t.inbox.reply}
                        editLabel={t.admin.commentEdit}
                        deleteLabel={t.admin.commentDelete}
                        onReply={() => beginReply(msg)}
                        onEdit={() => beginEdit(msg)}
                        onDelete={() => {
                          setActionError(null);
                          setConfirmDeleteId(msg.id);
                        }}
                      />
                    )}
                  </div>
                )}

                {isConfirmingDelete && (
                  <div className="mt-1 flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-1.5">
                    <span className="text-xs text-red-700">
                      {t.admin.commentDeleteConfirm}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setActionError(null);
                      }}
                      disabled={deleting}
                      className="h-6 text-[11px] px-2"
                    >
                      {t.admin.commentCancel}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={handleDelete}
                      disabled={deleting}
                      className="h-6 text-[11px] px-2"
                    >
                      {t.admin.commentDelete}
                    </Button>
                  </div>
                )}

                {!isEditing && (
                  <span className="text-[10px] text-gray-400 mt-0.5">
                    {formatClockTime(msg.createdAt)}
                    {msg.editedAt && (
                      <span className="ml-1 italic" title={new Date(msg.editedAt).toLocaleString()}>
                        ({t.admin.commentEdited})
                      </span>
                    )}
                  </span>
                )}
                {!isEditing && (() => {
                  const receipt = receiptOf(msg);
                  return receipt ? (
                    <ThreadReadReceipt receipt={receipt} own={msg.isOwn} t={t.inbox} messageId={msg.id} />
                  ) : null;
                })()}
              </div>
              </Fragment>
            );
          })}
        </div>

        {actionError ? (
          <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
            {actionError}
          </p>
        ) : null}
        {replyDraft ? (
          <div className="flex items-center gap-2 border-t border-amber-100 bg-[#fdf9e8] px-4 py-2">
            <Reply className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden />
            <p className="min-w-0 flex-1 truncate text-xs text-gray-700">
              <span className="font-semibold text-amber-900">{t.inbox.replyingTo(replyDraft.userName)}:</span>{" "}
              {replyDraft.snippet}
            </p>
            <button
              type="button"
              onClick={() => setReplyDraft(null)}
              aria-label={t.inbox.cancelReply}
              title={t.inbox.cancelReply}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 hover:bg-amber-100 hover:text-gray-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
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
        {recipients || (lines.length > 0 && !effectiveActive) ? (
          <div className="space-y-1.5 border-t border-gray-200 px-4 pt-2.5">
            {recipients ? <RecipientsLine chips={recipients} onAdd={startMention} t={t} /> : null}
            {lines.length > 0 && !effectiveActive ? (
              // «Весь заказ» shows every message: here the line the new one belongs to is picked.
              <div data-testid="thread-composer-row">
                <ThreadPicker
                  t={t}
                  lang={lang}
                  label={t.inbox.toThread}
                  lines={lines}
                  value={replyDraft ? replyDraft.orderLineId : targetLine}
                  onChange={setTargetLine}
                  disabled={replyDraft !== null}
                  resolved={resolvedLines}
                />
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="relative flex gap-2 px-4 pb-3 pt-2.5">
          <AttachPhotoButton t={t.inbox} onFiles={photos.addFiles} />
          {mentionOpen ? (
            <div
              id={`mention-list-${orderId}`}
              role="listbox"
              aria-label={t.inbox.mentionHint}
              className="absolute bottom-full left-4 right-4 z-10 mb-1 max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
            >
              {mentionOptions.length === 0 ? (
                <p className="px-3 py-2 text-xs text-gray-400">{t.inbox.mentionNoMatch}</p>
              ) : (
                mentionOptions.map((opt, i) => (
                  <button
                    key={opt.kind === "group" ? "group" : opt.user.id}
                    type="button"
                    role="option"
                    aria-selected={i === mentionIndex}
                    onMouseDown={(e) => {
                      // Keep the caret in the input.
                      e.preventDefault();
                      pickMention(opt);
                    }}
                    onMouseEnter={() => setMentionIndex(i)}
                    className={cn(
                      "flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left text-sm",
                      i === mentionIndex ? "bg-amber-50" : "hover:bg-gray-50",
                    )}
                  >
                    <span className="font-medium text-gray-900">@{opt.kind === "group" ? opt.name : opt.user.name}</span>
                    {opt.kind === "group" ? (
                      <span className="text-xs text-gray-500">{t.inbox.mentionWorkshopGroupHint}</span>
                    ) : (
                      <Badge
                        variant={opt.user.role === "workshop" ? "warning" : "secondary"}
                        className="px-1 py-0 text-[9px]"
                      >
                        {roleLabel(opt.user.role)}
                      </Badge>
                    )}
                  </button>
                ))
              )}
            </div>
          ) : null}
          <input
            ref={inputRef}
            onPaste={photos.onPaste}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              updateMentionFromCaret(e.target.value, e.target.selectionStart);
            }}
            onSelect={(e) => {
              const el = e.currentTarget;
              if (mentionOpen) updateMentionFromCaret(el.value, el.selectionStart);
            }}
            onBlur={() => setMention(null)}
            onKeyDown={(e) => {
              if (mentionOpen) {
                if (e.key === "ArrowDown" && mentionOptions.length > 0) {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionOptions.length);
                  return;
                }
                if (e.key === "ArrowUp" && mentionOptions.length > 0) {
                  e.preventDefault();
                  setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length);
                  return;
                }
                if ((e.key === "Enter" || e.key === "Tab") && mentionOptions.length > 0) {
                  e.preventDefault();
                  pickMention(mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)]);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setMention(null);
                  return;
                }
              }
              if (e.key === "Escape" && replyDraft) {
                e.preventDefault();
                setReplyDraft(null);
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={t.admin.commentPlaceholder}
            title={`${t.inbox.mentionHint} · ${t.inbox.photoPasteHint}`}
            data-discussion-composer=""
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={mentionOpen}
            aria-controls={mentionOpen ? `mention-list-${orderId}` : undefined}
            className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-gold"
          />
          <Button size="sm" onClick={handleSend} disabled={!canSend} aria-label={t.cabinet.messageSend}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
        <SendBlockedHint reason={tooLong ? tooLongText(text) : photos.blockedReason} className="-mt-2 px-4 pb-1 text-right" />
      </div>
  );
}
