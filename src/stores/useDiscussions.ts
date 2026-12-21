"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { Conversation } from "@/lib/comments/notices";

/**
 * Discussions of orders, whatever page they are opened from: the wide window
 * over the page (one for the whole admin app, drawn by the shell), the draft
 * moved from the client chat, and which conversations are on screen.
 */

export type DiscussionTarget = {
  orderId: string;
  /** Null when the opener does not know it: the window shows it once the order is loaded. */
  orderNumber: number | null;
  channel: "comments" | "client";
  /** Line thread to open; null = «Весь заказ». */
  lineId: string | null;
};

/** Draft moved from the client chat («Перенести в комментарии»): kept until it is sent or cleared. */
export type MovedDraft = { orderId: string; text: string; files: File[] };

interface DiscussionsState {
  /** The window over the page (null = closed). `n` changes with every opening. */
  target: (DiscussionTarget & { n: number }) | null;
  open: (target: DiscussionTarget) => void;
  close: () => void;
  draft: MovedDraft | null;
  setDraft: (draft: MovedDraft | null) => void;
  /** Conversations on screen now (the window, «Входящие»): no notice about them. */
  openConversations: Conversation[];
}

let openings = 0;

export const useDiscussions = create<DiscussionsState>((set) => ({
  target: null,
  open: (target) => set({ target: { ...target, n: ++openings } }),
  close: () => set({ target: null }),
  draft: null,
  setDraft: (draft) => set({ draft }),
  openConversations: [],
}));

/** The calling panel shows this conversation while it is mounted. */
export function useConversationOnScreen(orderId: string, channel: Conversation["channel"]): void {
  useEffect(() => {
    const mine: Conversation = { orderId, channel };
    useDiscussions.setState((s) => ({ openConversations: [...s.openConversations, mine] }));
    return () => useDiscussions.setState((s) => ({ openConversations: s.openConversations.filter((c) => c !== mine) }));
  }, [orderId, channel]);
}
