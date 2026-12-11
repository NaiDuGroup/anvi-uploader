import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getOrderAuthors, type OrderAuthor } from "@/lib/orderAuthorsCache";

export type { OrderAuthor };

/**
 * GET /api/admin/order-authors
 *
 * Staff users who created at least one order: the «Кто создал → Сотрудники»
 * options of the admin orders filter. Same auth as `GET /api/orders` (any
 * staff session). Served from a per-process cache, and the page asks for it
 * only when the dropdown needs it — never on the list polling.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const authors = await getOrderAuthors();
    return NextResponse.json({ authors });
  } catch (error) {
    console.error("GET /api/admin/order-authors:", error);
    return NextResponse.json({ error: "Failed to load authors" }, { status: 500 });
  }
}
