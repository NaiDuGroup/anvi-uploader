"use client";

import { create } from "zustand";
import type { InboxCounts, InboxPulse } from "@/lib/comments/inbox";
import { EMPTY_NOTICE_STATE, nextNoticeState, type NoticeState } from "@/lib/comments/notices";
import { useDiscussions } from "./useDiscussions";

/**
 * The one poll about discussions in the admin app (`/api/inbox/counts`): the
 * counters of «Входящие» and the notice in the corner. The shell runs it; the
 * «Входящие» page reads the same counters.
 */

/** Shared by the tabs of one browser: each message is announced in one of them. */
const SHOWN_KEY = "anvi:notices-shown";
const SHOWN_MAX = 100;

function readShown(): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(SHOWN_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeShown(ids: readonly string[]): void {
  try {
    window.localStorage.setItem(SHOWN_KEY, JSON.stringify([...ids, ...readShown()].slice(0, SHOWN_MAX)));
  } catch {
    /* private mode: the other tab may ring too */
  }
}

interface InboxPulseState {
  counts: InboxCounts;
  notices: NoticeState;
  /** Server time of the counters on screen («Отметить всё прочитанным» goes no further). */
  countsAt: string | null;
  /** News came that has not rung yet: the sound goes with the notice, never without it. */
  unrung: boolean;
  rung: () => void;
  load: () => Promise<void>;
  /** The notice was closed, opened or timed out. */
  dismiss: () => void;
  /** Another user signed in: start from nothing. */
  reset: () => void;
}

/** A slow answer must not overwrite a newer one. */
let started = 0;
let applied = 0;

export const useInboxPulse = create<InboxPulseState>((set, get) => ({
  counts: { me: 0, mentions: 0, dealers: 0 },
  notices: EMPTY_NOTICE_STATE,
  countsAt: null,
  unrung: false,
  rung: () => set({ unrung: false }),
  reset: () => {
    applied = started + 1; // An answer still on its way belongs to the previous user.
    started = applied;
    set({ counts: { me: 0, mentions: 0, dealers: 0 }, notices: EMPTY_NOTICE_STATE, countsAt: null, unrung: false });
  },

  load: async () => {
    const turn = ++started;
    let pulse: InboxPulse;
    try {
      const res = await fetch("/api/inbox/counts", { cache: "no-store" });
      if (!res.ok) return;
      pulse = (await res.json()) as InboxPulse;
    } catch {
      return; // The counters just stay.
    }
    if (turn < applied) return;
    applied = turn;
    const { state, fresh } = nextNoticeState(get().notices, pulse, {
      shownElsewhere: new Set(readShown()),
      open: useDiscussions.getState().openConversations,
    });
    set((s) => ({
      counts: { me: pulse.me, mentions: pulse.mentions, dealers: pulse.dealers },
      countsAt: pulse.now,
      notices: state,
      unrung: (s.unrung || fresh.length > 0) && state.pending.length > 0,
    }));
    if (fresh.length > 0) writeShown(fresh.map((n) => n.key));
  },

  dismiss: () => set((s) => ({ notices: { ...s.notices, pending: [] }, unrung: false })),
}));
