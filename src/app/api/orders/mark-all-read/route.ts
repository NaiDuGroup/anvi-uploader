import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { markEverythingRead } from "@/lib/comments/inbox";

/**
 * POST /api/orders/mark-all-read — «Отметить всё прочитанным» in «Входящие»:
 * all comments, clients' messages and mentions of the signed-in staff user.
 */
export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await markEverythingRead(user.id);
  return NextResponse.json({ ok: true });
}
