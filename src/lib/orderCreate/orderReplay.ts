import "server-only";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * One order per `submitId` of `POST /api/orders` (`src/lib/orderSubmit/submitIds.ts`).
 * The order's `publicToken` is derived from it and unique in the database, so a
 * second order with the same id cannot be written, also not by two requests at
 * the same moment: its transaction rolls back with the stock and the history,
 * and the caller gets the order that exists.
 */

/** Token of the order's public links. One-way: the link does not tell the id. Without an id (pages opened before this): random. */
export function orderPublicToken(submitId: string | undefined): string {
  if (!submitId) return nanoid(21);
  return createHash("sha256").update(`anvi:order-public-token:v1:${submitId.toLowerCase()}`).digest("base64url").slice(0, 32);
}

export interface OrderSubmitter {
  /** Cabinet user; null for a guest or staff filling a walk-in page in. */
  customerId: string | null;
  phone: string;
}

const REPLAY_INCLUDE = {
  files: true,
  orderLines: { orderBy: { sortOrder: "asc" as const }, include: { files: true } },
} satisfies Prisma.OrderInclude;

export type ReplayedOrder = Prisma.OrderGetPayload<{ include: typeof REPLAY_INCLUDE }>;

const digits = (phone: string): string => phone.replace(/\D/g, "");

/**
 * The order already made from this `submitId`: null when there is none,
 * "conflict" when it is not this caller's (another cabinet account, or another
 * phone for a guest) — nothing about it may be told. An order in the trash is
 * answered too: it was placed, and staff removed it on purpose.
 */
export async function findSubmittedOrder(submitId: string | undefined, by: OrderSubmitter): Promise<ReplayedOrder | "conflict" | null> {
  if (!submitId) return null;
  const order = await prisma.order.findUnique({ where: { publicToken: orderPublicToken(submitId) }, include: REPLAY_INCLUDE });
  if (!order) return null;
  const same: boolean = order.createdBy === by.customerId && (by.customerId !== null || digits(order.phone) === digits(by.phone));
  return same ? order : "conflict";
}

/** The unique index on `publicToken` refused the order; any other unique error is a real one. */
export function isPublicTokenTaken(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target: unknown = error.meta?.target;
  const fields: string[] = Array.isArray(target) ? target.map(String) : [String(target ?? "")];
  return fields.some((f) => f.includes("public_token") || f.includes("publicToken"));
}
