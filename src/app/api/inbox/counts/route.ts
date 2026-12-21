import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { inboxPulse } from "@/lib/comments/inbox";

/**
 * The admin shell's poll (every 20 s while someone is at the screen): counters
 * of «Входящие» and the newest unread messages FOR the reader (notice in the corner).
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await inboxPulse(user), { headers: { "Cache-Control": "no-store" } });
}
