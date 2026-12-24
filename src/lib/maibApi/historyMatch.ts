/**
 * «Старый период» (history) mode of the MAIB API import: which bank rows are
 * really missing from the system when older months were loaded from the
 * MAIB «extras» TXT. Those TXT rows carry other document numbers / no IDNO
 * (so their exact dedupe key differs from the API row), and same-day fees
 * that shared one document number were collapsed into one row.
 *
 * Rule (multisets by a LOOSE key = booking day + direction + amount):
 *   for each loose key, missing = bank count − stored count; that many bank
 *   rows of the key are new. A bank row whose exact dedupe key is already
 *   stored is never new; among the others, rows whose document number does
 *   not appear on a stored row of the same key are taken first.
 * Pure: no Prisma.
 */

export interface LooseRow {
  dedupeKey: string;
  bookingDate: Date;
  direction: string;
  amount: string | number | { toString(): string };
  documentNumber?: string | null;
}

/** «2024-11-20|CREDIT|9165.00». */
export function looseKey(r: Pick<LooseRow, "bookingDate" | "direction" | "amount">): string {
  const n = Number(String(r.amount).replace(",", "."));
  const amount = Number.isFinite(n) ? Math.abs(n).toFixed(2) : String(r.amount);
  return `${r.bookingDate.toISOString().slice(0, 10)}|${r.direction.toUpperCase()}|${amount}`;
}

function docOf(r: LooseRow): string {
  return (r.documentNumber ?? "").trim();
}

/**
 * Exact dedupe keys of the bank rows that are missing from `stored`.
 * `bank` may repeat a row (same dedupe key) — it is counted once; `stored`
 * rows are unique by dedupe key (DB constraint).
 */
export function pickHistoryNewKeys(bank: readonly LooseRow[], stored: readonly LooseRow[]): Set<string> {
  const storedKeys = new Set<string>();
  const storedCount = new Map<string, number>();
  const storedDocs = new Map<string, Set<string>>();
  for (const r of stored) {
    if (storedKeys.has(r.dedupeKey)) continue;
    storedKeys.add(r.dedupeKey);
    const k = looseKey(r);
    storedCount.set(k, (storedCount.get(k) ?? 0) + 1);
    const doc = docOf(r);
    if (doc) {
      const set = storedDocs.get(k) ?? new Set<string>();
      set.add(doc);
      storedDocs.set(k, set);
    }
  }

  const groups = new Map<string, LooseRow[]>();
  const seen = new Set<string>();
  for (const r of bank) {
    if (seen.has(r.dedupeKey)) continue;
    seen.add(r.dedupeKey);
    const k = looseKey(r);
    const list = groups.get(k) ?? [];
    list.push(r);
    groups.set(k, list);
  }

  const fresh = new Set<string>();
  for (const [k, rows] of groups) {
    const missing = rows.length - (storedCount.get(k) ?? 0);
    if (missing <= 0) continue;
    const docs = storedDocs.get(k);
    const candidates = rows
      .filter((r) => !storedKeys.has(r.dedupeKey))
      .map((r, i) => ({ r, i, known: docs?.has(docOf(r)) && docOf(r) !== "" ? 1 : 0 }))
      .sort((a, b) => a.known - b.known || a.i - b.i);
    for (const c of candidates.slice(0, missing)) fresh.add(c.r.dedupeKey);
  }
  return fresh;
}
