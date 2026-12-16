import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { listMentionableStaff } from "@/lib/comments/mentionsDb";

/** Staff for the «@» list in the order comment composer (no customers, no accountant). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const staff = await listMentionableStaff();
  return NextResponse.json({ staff, meId: user.id });
}
