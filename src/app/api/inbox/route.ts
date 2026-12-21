import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  inboxDealersWaiting,
  inboxForMe,
  inboxMentions,
  inboxUnread,
  seesWaitingClients,
  type InboxItem,
} from "@/lib/comments/inbox";

/** «Входящие»: one tab's rows for the signed-in staff user (`?tab=me|mentions|dealers|unread`, default `me`). */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let items: InboxItem[];
  switch (request.nextUrl.searchParams.get("tab")) {
    case "mentions":
      items = await inboxMentions(user.id);
      break;
    case "dealers":
      items = seesWaitingClients(user.role) ? await inboxDealersWaiting(user.id) : [];
      break;
    case "unread":
      items = await inboxUnread(user.id);
      break;
    default:
      items = await inboxForMe(user);
  }
  return NextResponse.json({ items });
}
