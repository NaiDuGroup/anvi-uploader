import "server-only";
import { prisma } from "@/lib/prisma";
import { getCustomerSessionUser, getSessionUser } from "@/lib/auth";
import { CABINET_VISIBLE_ORDER_WHERE } from "@/lib/cabinetOrderScope";
import type { DiscussionChannel } from "./photos";

export type DiscussionActor =
  | { ok: true; kind: "staff" | "customer"; userId: string }
  | { ok: false; status: 401 | 404 };

/**
 * Who may add photos to this order's conversation:
 * - staff (admin / superadmin / workshop): any live order, both channels;
 * - a cabinet client: only the client chat of their own (cabinet-visible) order.
 * A staff-thread request from a client is answered as «not found».
 */
export async function discussionActorFor(orderId: string, channel: DiscussionChannel): Promise<DiscussionActor> {
  const staff = await getSessionUser();
  if (staff) {
    const order = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null }, select: { id: true } });
    return order ? { ok: true, kind: "staff", userId: staff.id } : { ok: false, status: 404 };
  }
  const customer = await getCustomerSessionUser();
  if (!customer) return { ok: false, status: 401 };
  if (channel !== "client") return { ok: false, status: 404 };
  const order = await prisma.order.findFirst({
    where: { id: orderId, clientId: customer.studioCustomerId!, ...CABINET_VISIBLE_ORDER_WHERE },
    select: { id: true },
  });
  return order ? { ok: true, kind: "customer", userId: customer.id } : { ok: false, status: 404 };
}
