/**
 * «Повтор без названия»: the same bank operation stored twice, once with the
 * payer's details and once without any.
 *
 * maib card-account CSV exports are not stable: a later «BATCH» file can list
 * operations an earlier file already had, but without payer name, IDNO, IBAN
 * or purpose and with the bank's internal reference instead of the payer's
 * document number. The dedupe key (see `dedupeKey.ts`) then differs and the
 * operation lands twice (prod, 10.11.2026: 408 + 5000 + 2000 lei).
 *
 * Rule: a row with NO payer details (no name, IDNO, IBAN and an empty purpose)
 * is the twin of a row WITH payer details on the same account, booking day,
 * direction and amount. Counting is by multiset: each named row covers at
 * most one nameless row, so two nameless rows next to one named row leave
 * one real nameless operation; two named payments of the same day and amount
 * are never twins of each other (both have details).
 *
 * Pure: no Prisma. Used by the statement import (`saveParsedStatement`) and by
 * «Итоги» (twins never count as money).
 */

/** One stored or incoming bank row, as far as the twin rule needs it. */
export interface TwinRow {
  /** Account the row belongs to: {@link statementAccountScope} of its statement. */
  scope: string;
  bookingDate: Date;
  direction: string;
  amount: string | number | { toString(): string };
  counterpartyName?: string | null;
  counterpartyIdno?: string | null;
  counterpartyIban?: string | null;
  purpose?: string | null;
}

export interface StoredTwinRow extends TwinRow {
  id: string;
  matchStatus: string;
  /** Payment or supplier allocations exist on the row. */
  hasAllocations: boolean;
}

const blank = (s: string | null | undefined): boolean => (s ?? "").trim() === "";

/** False only when name, IDNO, IBAN and purpose are all empty. */
export function hasPayerDetails(r: Pick<TwinRow, "counterpartyName" | "counterpartyIdno" | "counterpartyIban" | "purpose">): boolean {
  return !(blank(r.counterpartyName) && blank(r.counterpartyIdno) && blank(r.counterpartyIban) && blank(r.purpose));
}

/**
 * Which real account a statement's rows belong to. `accountIban` alone cannot
 * tell: the maib CSV and API stamp the company IBAN on card-account rows too
 * (only the EXTRAS TXT carries each account's own IBAN), so card statements
 * are told apart by format — `maib_card_csv`, or a `maib_api` statement whose
 * name `apiStatementFileName` built for a card («maib API · карта …»).
 */
export function statementAccountScope(s: { format: string; fileName: string | null; accountIban: string | null }): string {
  const iban = (s.accountIban ?? "").replace(/\s+/g, "").toUpperCase();
  const card = s.format === "maib_card_csv" || (s.format === "maib_api" && /·\s*карта\s/.test(s.fileName ?? ""));
  return `${iban}|${card ? "card" : "account"}`;
}

function amountKey(a: TwinRow["amount"]): string {
  const n = Number(String(a).replace(",", "."));
  return Number.isFinite(n) ? Math.abs(n).toFixed(2) : String(a);
}

/** «MD82…|card|2026-05-07|CREDIT|408.00». */
export function twinGroupKey(r: Pick<TwinRow, "scope" | "bookingDate" | "direction" | "amount">): string {
  return `${r.scope}|${r.bookingDate.toISOString().slice(0, 10)}|${r.direction.toUpperCase()}|${amountKey(r.amount)}`;
}

/** A stored nameless row the import may fill in with a named row's details. */
export function isEnrichableTwin(r: Pick<StoredTwinRow, "matchStatus" | "hasAllocations">): boolean {
  return !r.hasAllocations && (r.matchStatus === "UNMATCHED" || r.matchStatus === "IGNORED");
}

function groupBy<T extends TwinRow>(rows: readonly T[]): Map<string, { named: T[]; nameless: T[] }> {
  const groups = new Map<string, { named: T[]; nameless: T[] }>();
  for (const r of rows) {
    const k = twinGroupKey(r);
    const g = groups.get(k) ?? { named: [], nameless: [] };
    (hasPayerDetails(r) ? g.named : g.nameless).push(r);
    groups.set(k, g);
  }
  return groups;
}

export interface NamelessTwinPlan {
  /** Incoming nameless rows (by index) that repeat a stored named row: not saved. */
  skip: Set<number>;
  /** Incoming named row index → id of the stored nameless twin to fill in instead of a new row. */
  enrich: Map<number, string>;
}

/**
 * What to do with incoming rows that are NOT already stored under their exact
 * dedupe key (the caller filters those out first).
 *
 *  - nameless incoming row + a stored named row not yet covered by a stored
 *    nameless twin → skip it;
 *  - named incoming row + a stored nameless row not covered by a stored named
 *    row, still UNMATCHED / IGNORED and without allocations → fill that row in.
 *
 * Incoming rows are never paired with each other: one statement listing a
 * named and a nameless operation of the same day and amount means two
 * operations.
 */
export function planNamelessTwins(incoming: readonly TwinRow[], stored: readonly StoredTwinRow[]): NamelessTwinPlan {
  const plan: NamelessTwinPlan = { skip: new Set(), enrich: new Map() };
  const pools = new Map<string, { freeNamed: number; freeNameless: string[] }>();
  for (const [k, g] of groupBy(stored)) {
    // Each stored named row already covers one stored nameless row. Cover the
    // rows the import may not change first, so fillable ones stay free.
    const ordered = [...g.nameless].sort((a, b) => Number(isEnrichableTwin(a)) - Number(isEnrichableTwin(b)));
    const free = ordered.slice(Math.min(g.named.length, ordered.length));
    pools.set(k, {
      freeNamed: Math.max(0, g.named.length - g.nameless.length),
      freeNameless: free.filter(isEnrichableTwin).map((r) => r.id),
    });
  }
  incoming.forEach((r, i) => {
    const pool = pools.get(twinGroupKey(r));
    if (!pool) return;
    if (!hasPayerDetails(r)) {
      if (pool.freeNamed > 0) {
        pool.freeNamed -= 1;
        plan.skip.add(i);
      }
    } else if (pool.freeNameless.length > 0) {
      plan.enrich.set(i, pool.freeNameless.shift()!);
    }
  });
  return plan;
}

/**
 * Ids of stored nameless rows that only repeat a named row of the same set
 * (count-based, as above). Rows without allocations are taken first: those
 * are the ones the import would have skipped. The caller passes every row of
 * the days it looks at (twins share the booking day).
 */
export function findNamelessTwinIds(rows: readonly StoredTwinRow[]): Set<string> {
  const ids = new Set<string>();
  for (const g of groupBy(rows).values()) {
    if (g.named.length === 0 || g.nameless.length === 0) continue;
    const ordered = [...g.nameless].sort((a, b) => Number(a.hasAllocations) - Number(b.hasAllocations));
    for (const r of ordered.slice(0, g.named.length)) ids.add(r.id);
  }
  return ids;
}
