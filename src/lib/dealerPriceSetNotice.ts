import type { Prisma } from "@prisma/client";
import { formatAmountMdl } from "@/lib/money";

/**
 * «Ждёт цены» → priced: the dealer learns it in the order chat (the cabinet's
 * client-message channel: unread badge on the orders list and the order, the
 * message under «Сообщения»). The app has no e-mail / Telegram channel to
 * dealers, so this is the notification. Written by the staff user who set the
 * price, in the dealer's two cabinet languages.
 */

type PriceValue = number | string | { toString(): string } | null | undefined;

function toNumber(v: PriceValue): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

/** True when this write gives a dealer order its first price (null → a number). */
export function isDealerPriceSet(params: { isDealerClient: boolean; oldPrice: PriceValue; newPrice: PriceValue }): boolean {
  return params.isDealerClient && toNumber(params.oldPrice) == null && toNumber(params.newPrice) != null;
}

export function dealerPriceSetMessage(priceMdl: number): string {
  const ru = formatAmountMdl(priceMdl, "MDL");
  return `Студия назначила цену заказа: ${ru}.\nStudioul a stabilit prețul comenzii: ${ru}.`;
}

/** Writes the chat message inside the caller's transaction when the order just got its price. */
export async function notifyDealerPriceSetInTx(
  tx: Prisma.TransactionClient,
  params: { orderId: string; userId: string; isDealerClient: boolean; oldPrice: PriceValue; newPrice: PriceValue },
): Promise<boolean> {
  if (!isDealerPriceSet(params)) return false;
  const price = toNumber(params.newPrice)!;
  await tx.clientMessage.create({
    data: { orderId: params.orderId, userId: params.userId, text: dealerPriceSetMessage(price) },
  });
  return true;
}
