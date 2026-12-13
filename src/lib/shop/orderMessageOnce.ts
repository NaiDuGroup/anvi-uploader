import "server-only";
import { prisma } from "@/lib/prisma";

/** A message still «sending» after this long was cut off with its request and is sent again. */
const SENDING_MS = 2 * 60_000;

/**
 * The right to send one message about an order, once: a row of `email_log`
 * (`sending`, then the caller's `sent` / `logged` / `failed`), taken under the
 * order's row lock, so of two requests at the same moment one gets it. Null:
 * it was sent or is being sent. After `failed` the next caller may try again.
 */
export async function claimOrderMessage(
  orderId: string,
  message: { template: string; to: string; subject: string; provider: string },
): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${orderId} FOR UPDATE`;
    const rows = await tx.emailLog.findMany({
      where: { orderId, template: message.template, status: { in: ["sent", "logged", "sending"] } },
      select: { id: true, status: true, createdAt: true },
    });
    const cut = rows.filter((r) => r.status === "sending" && Date.now() - r.createdAt.getTime() > SENDING_MS);
    if (rows.length > cut.length) return null;
    if (cut.length) await tx.emailLog.updateMany({ where: { id: { in: cut.map((r) => r.id) } }, data: { status: "failed", error: "interrupted" } });
    const row = await tx.emailLog.create({ data: { orderId, ...message, status: "sending" }, select: { id: true } });
    return row.id;
  });
}
