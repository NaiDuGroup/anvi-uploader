import type { Prisma } from "@prisma/client";
import { lineTypeKey } from "@/lib/productTypeIcons";
import { prisma } from "@/lib/prisma";
import {
  isThreadResolved,
  lineProductName,
  resolvedLineIds,
  type ThreadEvent,
  type ThreadEventKind,
  type ThreadLine,
} from "./threads";

type Db = Prisma.TransactionClient | typeof prisma;

/** Lines of several orders (in each order's line order) for chips, labels and the «В ветку» picker. */
export async function loadThreadLinesForOrders(
  orderIds: readonly string[],
  db: Db = prisma,
): Promise<Map<string, ThreadLine[]>> {
  const out = new Map<string, ThreadLine[]>();
  if (orderIds.length === 0) return out;
  const rows = await db.orderLine.findMany({
    where: { orderId: { in: [...orderIds] } },
    orderBy: [{ orderId: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
    select: {
      id: true,
      orderId: true,
      productType: true,
      uvLineData: true,
      setData: true,
      mugProductSnapshot: true,
      notebookProductSnapshot: true,
      penProductSnapshot: true,
      customItemData: true,
      stockItemData: true,
      stockVariant: { select: { item: { select: { nameRu: true, nameRo: true, nameEn: true } } } },
    },
  });
  const byOrder = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byOrder.get(r.orderId);
    if (list) list.push(r);
    else byOrder.set(r.orderId, [r]);
  }
  for (const [orderId, lines] of byOrder) {
    out.set(
      orderId,
      lines.map((l, i) => ({
        id: l.id,
        position: i + 1,
        total: lines.length,
        typeKey: lineTypeKey(l.productType, l.uvLineData, l.setData) ?? l.productType,
        name: lineProductName({
          stockItem: l.stockVariant?.item ?? null,
          mugProductSnapshot: l.mugProductSnapshot,
          notebookProductSnapshot: l.notebookProductSnapshot,
          penProductSnapshot: l.penProductSnapshot,
          customItemData: l.customItemData,
          stockItemData: l.stockItemData,
        }),
      })),
    );
  }
  return out;
}

/** The order's lines (in the app's order). */
export async function loadThreadLines(orderId: string, db: Db = prisma): Promise<ThreadLine[]> {
  return (await loadThreadLinesForOrders([orderId], db)).get(orderId) ?? [];
}

/** Resolve / reopen log of the order's line threads, oldest first. */
export async function loadThreadEvents(orderId: string, db: Db = prisma): Promise<ThreadEvent[]> {
  const rows = await db.commentThreadEvent.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      orderLineId: true,
      kind: true,
      auto: true,
      createdAt: true,
      byUserId: true,
      byUser: { select: { name: true, displayName: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    orderLineId: r.orderLineId,
    kind: r.kind as ThreadEventKind,
    auto: r.auto,
    byUserId: r.byUserId,
    byName: r.byUser ? (r.byUser.displayName ?? r.byUser.name) : null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/**
 * Serialise resolve / reopen / auto-reopen of one line thread inside the
 * current transaction (released at commit), so two presses at once can never
 * both read «open» and log two events.
 */
export async function lockLineThread(tx: Prisma.TransactionClient, orderLineId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orderLineId}))`;
}

export async function isLineThreadResolved(orderLineId: string, db: Db = prisma): Promise<boolean> {
  const rows = await db.commentThreadEvent.findMany({
    where: { orderLineId },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { kind: true, createdAt: true },
  });
  return isThreadResolved(rows.map((r) => ({ kind: r.kind as ThreadEventKind, createdAt: r.createdAt.toISOString() })));
}

export async function addThreadEvent(
  db: Db,
  input: { orderId: string; orderLineId: string; kind: ThreadEventKind; auto?: boolean; byUserId: string },
): Promise<void> {
  await db.commentThreadEvent.create({
    data: {
      orderId: input.orderId,
      orderLineId: input.orderLineId,
      kind: input.kind,
      auto: input.auto ?? false,
      byUserId: input.byUserId,
    },
  });
}

export type LineThreadInfo = { count: number; resolved: boolean };

/**
 * Per order → per line: messages in the line's thread and whether it is
 * resolved («Ветка · 3» / «Решено» chips on line cards). Two indexed queries
 * for the whole page of orders.
 */
export async function lineThreadInfoForOrders(
  orderIds: readonly string[],
): Promise<Map<string, Record<string, LineThreadInfo>>> {
  const out = new Map<string, Record<string, LineThreadInfo>>();
  if (orderIds.length === 0) return out;
  const [counts, events] = await Promise.all([
    prisma.comment.groupBy({
      by: ["orderId", "orderLineId"],
      where: { orderId: { in: [...orderIds] }, orderLineId: { not: null } },
      _count: { id: true },
    }),
    prisma.commentThreadEvent.findMany({
      where: { orderId: { in: [...orderIds] } },
      select: { orderLineId: true, kind: true, createdAt: true },
    }),
  ]);
  const resolved = resolvedLineIds(
    events.map((e) => ({ orderLineId: e.orderLineId, kind: e.kind as ThreadEventKind, createdAt: e.createdAt.toISOString() })),
  );
  for (const c of counts) {
    if (!c.orderLineId) continue;
    const rec = out.get(c.orderId) ?? {};
    rec[c.orderLineId] = { count: c._count.id, resolved: resolved.has(c.orderLineId) };
    out.set(c.orderId, rec);
  }
  return out;
}
