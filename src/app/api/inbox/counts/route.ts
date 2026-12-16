import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { inboxCounts } from "@/lib/comments/inbox";

/** Red counter on «Входящие»: unseen mentions + unread client messages waiting for an answer. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await inboxCounts(user.id, user.role), { headers: { "Cache-Control": "no-store" } });
}
