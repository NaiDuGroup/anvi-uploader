import { NextResponse } from "next/server";
import { getCustomerSessionUser } from "@/lib/auth";
import { getUnreadStudioMessagesByOrder } from "@/lib/clientMessagesUnread";
import { cabinetLayoutIssueOrders } from "@/lib/layoutIssueQueries";
import { messageSnippet } from "@/lib/discussions/unreadSnippets";

/** Orders listed in `unreadOrders` (the toast needs the newest; the total covers all). */
const MAX_UNREAD_ORDERS = 20;

/**
 * Lightweight poll of the cabinet shell: unread studio messages (global badge,
 * sound, toast) and the owner's orders waiting for a new layout («Нужен макет»:
 * the red banner and the «Заказы» menu badge).
 *
 * `unreadOrders`: per order the newest unread studio message — number, snippet
 * (≤ 80 chars, "" for a photo-only message: the client shows «Фото»), photo
 * count, time, unread count. Never who wrote it.
 */
export async function GET() {
  const user = await getCustomerSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [unread, layoutIssueOrders] = await Promise.all([
    getUnreadStudioMessagesByOrder(user.studioCustomerId!, user.id),
    cabinetLayoutIssueOrders(user.studioCustomerId!),
  ]);
  const totalUnread = unread.reduce((sum, o) => sum + o.count, 0);
  const unreadOrders = unread.slice(0, MAX_UNREAD_ORDERS).map(({ text, ...o }) => ({ ...o, snippet: messageSnippet(text) }));

  return NextResponse.json({ totalUnread, unreadOrders, layoutIssueOrders });
}
