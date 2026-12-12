import { NextResponse } from "next/server";

/**
 * Cabinet self-registration is closed. Cabinet accounts (role "customer") are
 * created only by staff via POST /api/admin/clients/[id]/portal-account.
 */
export async function POST() {
  return NextResponse.json({ error: "registration_closed" }, { status: 410 });
}
