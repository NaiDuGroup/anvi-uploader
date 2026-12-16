import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { inboxDealersWaiting, inboxMentions, inboxUnread, seesWaitingClients, type InboxTab } from "@/lib/comments/inbox";

/** «Входящие»: one tab's rows for the signed-in staff user (`?tab=mentions|dealers|unread`). */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const tab = (request.nextUrl.searchParams.get("tab") ?? "mentions") as InboxTab;
  const items =
    tab === "dealers"
      ? seesWaitingClients(user.role)
        ? await inboxDealersWaiting(user.id)
        : []
      : tab === "unread"
        ? await inboxUnread(user.id)
        : await inboxMentions(user.id);
  return NextResponse.json({ items });
}
