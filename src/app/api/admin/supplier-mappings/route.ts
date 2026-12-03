import { NextResponse } from "next/server";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import { listSupplierMappings } from "@/lib/purchasing/purchaseQueries";

/** Remembered «supplier line name → stock item» rules (+ picker options). */
export async function GET() {
  const user = await getBookkeepingSessionUser();
  if (!user || !canViewBookkeeping(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    return NextResponse.json(await listSupplierMappings());
  } catch (error) {
    console.error("supplier mappings list:", error);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
