/**
 * «Закрыть остаток» kinds (no Prisma — safe for client components):
 *  - `cash_pko`: the remainder taken in through the cash desk with a cash
 *    receipt order (ПКО) — cash received on that day;
 *  - `write_off`: written off without money.
 */
export const WRITE_OFF_KINDS = ["cash_pko", "write_off"] as const;
export type WriteOffKind = (typeof WRITE_OFF_KINDS)[number];
/** What the UI offers first (the accountant's way): close through the cash desk. */
export const DEFAULT_WRITE_OFF_KIND: WriteOffKind = "cash_pko";

export function isWriteOffKind(v: unknown): v is WriteOffKind {
  return typeof v === "string" && (WRITE_OFF_KINDS as readonly string[]).includes(v);
}

/** Stored kind → a known one (anything unknown is treated as the default). */
export function writeOffKindOf(v: unknown): WriteOffKind {
  return isWriteOffKind(v) ? v : DEFAULT_WRITE_OFF_KIND;
}
