import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getBookkeepingSessionUser, SESSION_COOKIE } from "@/lib/auth";

export async function GET() {
  // Identity only (incl. the accountant role): must not drop an accountant's cookie.
  const user = await getBookkeepingSessionUser();

  if (!user) {
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE);
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  return NextResponse.json({
    id: user.id,
    name: user.name,
    displayName: user.displayName,
    role: user.role,
  });
}
