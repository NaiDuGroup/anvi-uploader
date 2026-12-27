/**
 * Group buttons carry their owner: «k:paper~200» — someone else's press only gets «Это запись …».
 * Shared by the webhook handler and the bot questions about new invoices (pure).
 */
import type { Button } from "./flow";

const OWNER_SEP = "~";

export function tagButtons(rows: Button[][] | undefined, ownerId: string): Button[][] | undefined {
  return rows?.map((row) => row.map((b) => ({ ...b, data: `${b.data}${OWNER_SEP}${ownerId}` })));
}

export function splitOwner(data: string): { data: string; owner: string | null } {
  const i = data.lastIndexOf(OWNER_SEP);
  if (i < 0 || !/^\d{1,20}$/.test(data.slice(i + 1))) return { data, owner: null };
  return { data: data.slice(0, i), owner: data.slice(i + 1) };
}
