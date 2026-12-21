/**
 * The two conversations of an order look different everywhere, so staff never
 * write an internal note into the client chat by mistake:
 * - internal comments (staff only): a bubble with a lock, blue / grey;
 * - client chat (the client sees it): two bubbles, always emerald — the colour
 *   of the «клиент» chip in «Входящие».
 */
import { MessageSquareLock, MessagesSquare } from "lucide-react";

export const InternalCommentsIcon = MessageSquareLock;
export const ClientChatIcon = MessagesSquare;

/** Emerald tone of the client chat (texts on emerald-50 ≥ 7:1). */
export const CLIENT_CHAT_TONE = {
  /** Header / strip background + border. */
  strip: "border-emerald-200 bg-emerald-50 text-emerald-900",
  icon: "text-emerald-700",
  /** Composer field. */
  input: "border-emerald-400 focus:border-emerald-600 focus:ring-emerald-600",
  /** Own (studio) bubble in the client chat — not the gold of internal comments. */
  ownBubble: "bg-emerald-50 text-gray-900 ring-1 ring-emerald-200",
} as const;
