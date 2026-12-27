import "server-only";
import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * One order per `submitId` (`src/lib/orderSubmit/submitIds.ts`) of `POST /api/orders`
 * and of the order wizard: `POST /api/cabinet/orders` (dealers), `POST /api/admin/orders` (staff),
 * and of the storefront checkout (`src/lib/shop/checkout.ts`).
 * The order's `publicToken` is derived from it and unique in the database, so a
 * second order with the same id cannot be written, also not by two requests at
 * the same moment: its transaction rolls back with the stock and the history,
 * and the caller gets the order that exists.
 *
 * Only a live order is an answer. One in the trash or cancelled was removed on
 * purpose, and sending the form again asks for a new one: the next attempt of
 * the same submission, with a token of its own.
 */

/** Attempts of one submission: each after the order of the one before was removed. */
const MAX_ATTEMPTS = 50;

/** Token of the order's public links. One-way: the link does not tell the id. */
export function orderPublicToken(submitId: string, attempt = 0): string {
  const again: string = attempt > 0 ? `:${attempt}` : "";
  return createHash("sha256").update(`anvi:order-public-token:v1:${submitId.toLowerCase()}${again}`).digest("base64url").slice(0, 32);
}

export interface OrderSubmitter {
  /** Signed-in user the order is created by (cabinet or staff); null for a guest or staff filling a walk-in page in. */
  accountId: string | null;
  phone: string;
}

/** Buyer of the storefront checkout: the signed-in account, else the phone and the e-mail typed (null = none). */
export interface ShopSubmitter {
  shopCustomerId: string | null;
  phone: string;
  email: string | null;
}

const REPLAY_INCLUDE = {
  files: true,
  orderLines: { orderBy: { sortOrder: "asc" as const }, include: { files: true } },
} satisfies Prisma.OrderInclude;

export type ReplayedOrder = Prisma.OrderGetPayload<{ include: typeof REPLAY_INCLUDE }>;

const digits = (phone: string): string => phone.replace(/\D/g, "");

type OrderOwner = Pick<ReplayedOrder, "source" | "createdBy" | "phone" | "shopCustomerId" | "customerEmail">;

function isOwn(o: OrderOwner, by: OrderSubmitter | ShopSubmitter): boolean {
  const samePhone: boolean = digits(o.phone) === digits(by.phone);
  if ("accountId" in by) return o.source !== "shop" && o.createdBy === by.accountId && (by.accountId !== null || samePhone);
  if (o.source !== "shop") return false;
  if (by.shopCustomerId && o.shopCustomerId) return o.shopCustomerId === by.shopCustomerId;
  // A guest, also one who has signed in since: an order with his e-mail is already his account's, one left without an account is his by phone and e-mail.
  return samePhone && o.customerEmail === by.email && !(by.shopCustomerId && !by.email);
}

/** Every token the orders of one submission can have. */
export function submissionTokens(submitId: string): string[] {
  return Array.from({ length: MAX_ATTEMPTS }, (_, n) => orderPublicToken(submitId, n));
}

/**
 * - `order`: the live order made from this `submitId`;
 * - `token`: none is live; a new order takes this token;
 * - `conflict`: an order of it, removed or not, is not this caller's (another
 *   account, or another phone / e-mail for a guest) — nothing about it may be told.
 */
export type Submitted = { order: ReplayedOrder } | { token: string } | "conflict";

export async function findSubmittedOrder(submitId: string, by: OrderSubmitter | ShopSubmitter): Promise<Submitted> {
  const tokens: string[] = submissionTokens(submitId);
  const rows = await prisma.order.findMany({
    where: { publicToken: { in: tokens } },
    select: {
      id: true,
      publicToken: true,
      source: true,
      createdBy: true,
      phone: true,
      shopCustomerId: true,
      customerEmail: true,
      deletedAt: true,
      cancelledAt: true,
      mergedIntoId: true,
    },
  });
  if (rows.some((o) => !isOwn(o, by))) return "conflict";
  const made = rows.map((o) => ({ ...o, attempt: tokens.indexOf(o.publicToken) })).sort((a, b) => b.attempt - a.attempt);
  // The latest live one: an earlier one may have been taken out of the trash beside it.
  const live = made.find((o) => !o.deletedAt && !o.cancelledAt);
  const order = live && (await prisma.order.findUnique({ where: { id: live.id }, include: REPLAY_INCLUDE }));
  if (order) return { order };
  // Staff merged it into another order: the submission was made, its lines are there.
  const mergedInto = made.find((o) => o.mergedIntoId)?.mergedIntoId;
  const kept = mergedInto && (await prisma.order.findUnique({ where: { id: mergedInto }, include: REPLAY_INCLUDE }));
  if (kept && !kept.deletedAt) return { order: kept };
  // After the last one, not into a gap: a permanently deleted order leaves its attempt empty, a later one may still be live.
  const token: string | undefined = tokens[(made[0]?.attempt ?? -1) + 1];
  if (!token) throw new Error("order submission: too many attempts");
  return { token };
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
 * ordered the first time may be gone by now. Otherwise the order is created
 * with `publicToken`. `afterError` looks again when the save was refused
 * because the same submission was saved meanwhile. Both: null = go on.
 */
export class OrderSubmission {
  /** Random without a `submitId` (pages opened before this). */
  publicToken: string = nanoid(21);
  private again: (() => Promise<NextResponse | null>) | null = null;

  async earlier(submitId: string | undefined, by: OrderSubmitter, answer: OrderAnswer): Promise<NextResponse | null> {
    if (!submitId) return null;
    this.again = async () => {
      const found = await findSubmittedOrder(submitId, by);
      // Nothing is created and nothing is told.
      if (found === "conflict") return NextResponse.json({ error: "Order was not created", code: "submit_conflict" }, { status: 409 });
      if ("order" in found) return NextResponse.json(answer(found.order), { status: 201 });
      this.publicToken = found.token;
      return null;
    };
    return this.again();
  }

  async afterError(error: unknown): Promise<NextResponse | null> {
    return this.again && isPublicTokenTaken(error) ? this.again().catch(() => null) : null;
  }
}
