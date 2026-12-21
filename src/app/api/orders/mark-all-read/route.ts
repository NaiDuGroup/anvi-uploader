import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { markEverythingRead } from "@/lib/comments/inbox";

const bodySchema = z.object({
  /** Server time (`now`) of the «Входящие» answer on the user's screen. */
  before: z.string().datetime(),
});

/**
 * POST /api/orders/mark-all-read — «Отметить всё прочитанным» in «Входящие»:
 * what the signed-in staff user had on the screen, nothing newer. A time in the
 * future is cut to the server's own.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  await markEverythingRead(user, new Date(body.data.before));
  return NextResponse.json({ ok: true });
}
