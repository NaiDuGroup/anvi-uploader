import "server-only";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * One order per `submitId` (`src/lib/orderSubmit/submitIds.ts`) of `POST /api/orders`
 * and of the order wizard: `POST /api/cabinet/orders` (dealers), `POST /api/admin/orders` (staff).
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
  /** Signed-in user the order is created by (cabinet or staff); null for a guest or staff filling a walk-in page in. */
  accountId: string | null;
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
 * "conflict" when it is not this caller's (another account, or another phone for a
 * guest) — nothing about it may be told. An order in the trash is
 * answered too: it was placed, and staff removed it on purpose.
 */
export async function findSubmittedOrder(submitId: string | undefined, by: OrderSubmitter): Promise<ReplayedOrder | "conflict" | null> {
  if (!submitId) return null;
  const order = await prisma.order.findUnique({ where: { publicToken: orderPublicToken(submitId) }, include: REPLAY_INCLUDE });
  if (!order) return null;
  const same: boolean = order.createdBy === by.accountId && (by.accountId !== null || digits(order.phone) === digits(by.phone));
  return same ? order : "conflict";
}

/** The unique index on `publicToken` refused the order; any other unique error is a real one. */
export function isPublicTokenTaken(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return false;
  const target: unknown = error.meta?.target;
  const fields: string[] = Array.isArray(target) ? target.map(String) : [String(target ?? "")];
  return fields.some((f) => f.includes("public_token") || f.includes("publicToken"));
}

/** Body of the answer, the same for the first time and a replay. */
export type OrderAnswer = (order: ReplayedOrder) => object;

/**
 * One request of an order route. `earlier` answers for an order this
 * submission already made — ask it before products and prices: what could be
 * ordered the first time may be gone by now. `afterError` looks again when
 * the save was refused because the same submission was saved meanwhile.
 * Both: null = go on.
 */
export class OrderSubmission {
  private again: (() => Promise<NextResponse | null>) | null = null;

  async earlier(submitId: string | undefined, by: OrderSubmitter, answer: OrderAnswer): Promise<NextResponse | null> {
    if (!submitId) return null;
    this.again = async () => {
      const order = await findSubmittedOrder(submitId, by);
      if (!order) return null;
      // Not this caller's: nothing is created and nothing is told.
      if (order === "conflict") return NextResponse.json({ error: "Order was not created", code: "submit_conflict" }, { status: 409 });
      return NextResponse.json(answer(order), { status: 201 });
    };
    return this.again();
  }

  async afterError(error: unknown): Promise<NextResponse | null> {
    return this.again && isPublicTokenTaken(error) ? this.again().catch(() => null) : null;
  }
}
