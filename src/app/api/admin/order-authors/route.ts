import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getOrderAuthors, type OrderAuthor } from "@/lib/orderAuthorsCache";
import { isUuid } from "@/lib/orderOwnerFilterParams";

export type { OrderAuthor };

/** One order author looked up by id (`?id=`): staff or a cabinet (portal) user. */
export interface OrderAuthorLookup {
  id: string;
  name: string;
  /** `customer` = cabinet user; then `isDealer` says whether its client is a dealer. */
  kind: "staff" | "customer";
  isDealer: boolean;
}

/**
 * GET /api/admin/order-authors
 *
 * Staff users who created at least one order: the «Кто создал → Сотрудники»
 * options of the admin orders filter. Same auth as `GET /api/orders` (any
 * staff session). Served from a per-process cache, and the page asks for it
 * only when the dropdown needs it — never on the list polling.
 *
 * `?id=<userId>`: instead, name one author who is not in that list (a
 * cabinet / dealer user from a shared link): `{ user: OrderAuthorLookup | null }`.
 *
 * `?kind=senders`: staff who sent at least one order to the workshop
 * («Передал в цех» filter), same shape `{ authors }`.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const searchParams = new URL(request.url).searchParams;
    const id = searchParams.get("id")?.trim() ?? "";
    if (id) {
      if (!isUuid(id)) return NextResponse.json({ user: null });
      const u = await prisma.user.findUnique({
        where: { id: id.toLowerCase() },
        select: {
          id: true,
          name: true,
          displayName: true,
          role: true,
          studioCustomer: { select: { companyName: true, personName: true, isDealer: true } },
        },
      });
      if (!u) return NextResponse.json({ user: null });
      const isCustomer = u.role === "customer";
      const sc = u.studioCustomer;
      const name =
        (isCustomer && (sc?.companyName?.trim() || sc?.personName?.trim())) ||
        u.displayName?.trim() ||
        u.name;
      const found: OrderAuthorLookup = {
        id: u.id,
        name,
        kind: isCustomer ? "customer" : "staff",
        isDealer: isCustomer && sc?.isDealer === true,
      };
      return NextResponse.json({ user: found });
    }
    const authors = await getOrderAuthors(searchParams.get("kind") === "senders" ? "senders" : "creators");
    return NextResponse.json({ authors });
  } catch (error) {
    console.error("GET /api/admin/order-authors:", error);
    return NextResponse.json({ error: "Failed to load authors" }, { status: 500 });
  }
}
