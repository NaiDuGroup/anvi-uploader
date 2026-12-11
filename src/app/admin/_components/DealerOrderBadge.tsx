"use client";

import { Handshake } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n";

/**
 * «Дилер»: the order's selected client is a dealer (`StudioCustomer.isDealer`,
 * the same flag that picks dealer prices), whoever created the order. A chip,
 * not a row colour: row backgrounds already mean prio / file problem / unread /
 * procurement / delivered. Shown next to the order number on the orders list
 * (table + phone card), the workshop board cards and the «Весь заказ» drawer.
 */
export function DealerOrderBadge({
  name,
  t,
}: {
  /** Dealer (client) name for the tooltip. */
  name?: string | null;
  t: TranslationDictionary;
}) {
  const label = t.dealerOrder.adminDealerOrderChip;
  const title = name?.trim() ? `${label}: ${name.trim()}` : label;
  return (
    <span
      data-testid="dealer-order-badge"
      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-indigo-800 ring-1 ring-inset ring-indigo-200"
      title={title}
    >
      <Handshake className="h-3 w-3 shrink-0" aria-hidden />
      {label}
    </span>
  );
}
