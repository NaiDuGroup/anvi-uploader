import type { PhotoDraft } from "@/components/discussions/photoDraftActions";

/**
 * Unsent messages of the staff composers (pure helpers; the store is
 * `useDiscussions`). One draft per order and conversation, in memory only: it
 * waits until it is sent or cleared, however its panel was closed.
 */

/** Longest message the server takes. The fields do not cut a longer text: they say so. */
export const MESSAGE_MAX_CHARS = 1000;

export function isTooLong(text: string): boolean {
  return text.trim().length > MESSAGE_MAX_CHARS;
}

export type DraftChannel = "comments" | "client";

/** «Ответить»: the message the draft answers. */
export type DraftReply = {
  id: string;
  userId: string | null;
  userName: string;
  snippet: string;
  orderLineId: string | null;
};

/** A half-written change of an existing comment. */
export type DraftEdit = {
  id: string;
  text: string;
  /** The text before the change. */
  original: string;
  orderLineId: string | null;
};

/** A message on its way to the server: out of the composer until the answer comes. */
export type Outgoing = {
  text: string;
  reply: DraftReply | null;
  photos: PhotoDraft[];
  lineId: string | null;
};

export type ComposerDraft = {
  text: string;
  /** Line thread the message goes to; null = «Весь заказ», undefined = not settled yet (the thread on screen). */
  lineId: string | null | undefined;
  reply: DraftReply | null;
  edit: DraftEdit | null;
  photos: PhotoDraft[];
  photoError: string | null;
  /** The message on its way (also when the panel was closed meanwhile); one at a time. */
  sending: Outgoing | null;
  /** Just moved here from the client chat: the field takes the focus once. */
  moved: boolean;
};

export const EMPTY_DRAFT: ComposerDraft = {
  text: "",
  lineId: undefined,
  reply: null,
  edit: null,
  photos: [],
  photoError: null,
  sending: null,
  moved: false,
};

export function draftKey(orderId: string, channel: DraftChannel): string {
  return `${orderId}|${channel}`;
}

export function isEditChanged(edit: DraftEdit | null): boolean {
  return edit !== null && edit.text !== edit.original;
}

/** Something the user would miss if it vanished. */
export function hasUnsent(d: ComposerDraft | undefined): boolean {
  return d !== undefined && (d.text.trim() !== "" || d.photos.length > 0 || d.reply !== null || isEditChanged(d.edit));
}

/** Nothing left to remember: the entry goes from the store. */
export function isIdleDraft(d: ComposerDraft): boolean {
  return !hasUnsent(d) && d.text === "" && d.edit === null && d.photoError === null && !d.sending && !d.moved;
}

/**
 * Thread to open on when a draft waits. The draft keeps its own line; when
 * another line was asked for (a notice about it), «Весь заказ» shows both: the
 * messages of that line, and in «В ветку» where the draft goes.
 */
export function openingLine(draft: ComposerDraft | undefined, requested: string | null): string | null {
  if (!draft || !hasUnsent(draft) || requested === null) return requested;
  const own = isEditChanged(draft.edit) ? draft.edit!.orderLineId : draft.reply ? draft.reply.orderLineId : (draft.lineId ?? null);
  return own === requested ? requested : null;
}

/** «Отправить»: the composer is empty at once, what is typed from now on is the next message. `lineId`: where this one goes. */
export function startSend(d: ComposerDraft, lineId: string | null): ComposerDraft {
  const sending: Outgoing = { text: d.text, reply: d.reply, photos: d.photos, lineId };
  return { ...d, text: "", reply: null, photos: [], photoError: null, lineId: undefined, sending };
}

/** The server took it. Another message (another user, a draft forgotten meanwhile) is left alone. */
export function afterSend(d: ComposerDraft, sent: Outgoing): ComposerDraft {
  return d.sending === sent ? { ...d, sending: null } : d;
}

/** The server did not take it: back into the composer, before what was typed since. */
export function sendFailed(d: ComposerDraft, sent: Outgoing, { photosGone = false } = {}): ComposerDraft {
  if (d.sending !== sent) return d;
  return {
    ...d,
    sending: null,
    text: d.text.trim() === "" ? sent.text : joinDraftTexts(sent.text, d.text),
    reply: sent.reply ?? d.reply,
    photos: photosGone ? d.photos : [...sent.photos, ...d.photos],
    lineId: sent.lineId,
  };
}

/** After the server took a changed comment (`sent` as typed, `saved` as stored): a text typed meanwhile stays an open edit. */
export function afterEditSaved(d: ComposerDraft, id: string, sent: string, saved: string): ComposerDraft {
  if (d.edit?.id !== id) return d;
  return { ...d, edit: d.edit.text === sent ? null : { ...d.edit, original: saved } };
}

/**
 * After a load: what the draft points at may have been deleted meanwhile. An
 * answer becomes a plain message of the same thread, a deleted line the whole
 * order, and the changed text of a deleted comment goes to the composer.
 */
export function withLiveTargets(d: ComposerDraft, commentIds: ReadonlySet<string>, lineIds: ReadonlySet<string>): ComposerDraft {
  let next = d;
  if (d.edit && !commentIds.has(d.edit.id)) {
    const changed = isEditChanged(d.edit) && d.edit.text.trim() !== "";
    next = { ...next, edit: null };
    if (changed) {
      next = { ...next, text: joinDraftTexts(next.text, d.edit.text), lineId: d.text.trim() ? next.lineId : d.edit.orderLineId };
    }
  }
  if (d.reply && !commentIds.has(d.reply.id)) next = { ...next, reply: null, lineId: d.reply.orderLineId };
  if (next.lineId && !lineIds.has(next.lineId)) next = { ...next, lineId: null };
  return next;
}

/** The later text goes after the earlier one. */
export function joinDraftTexts(first: string, then: string): string {
  return [first.trim(), then.trim()].filter(Boolean).join(" ");
}
