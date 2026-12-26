/**
 * «Бухгалтерия» structure (stage 1, «Итоги» since stage 5): five top tabs + «Вопросы бухгалтеру», their
 * sub-pages, and where the old URLs now lead. Pure (used by pages, the layout
 * and tests).
 */

export const BK = "/admin/bookkeeping";

export const BOOKKEEPING_ROUTES = {
  today: `${BK}/today`,
  clients: `${BK}/clients`,
  clientsChecks: `${BK}/clients/checks`,
  suppliers: `${BK}/suppliers`,
  /** Stage 4: «Платёжки» (maib payment orders). */
  suppliersOrders: `${BK}/suppliers/payment-orders`,
  /** Stage 3: «Разбор закупок по поставщикам» (default of the purchases area). */
  suppliersReview: `${BK}/purchases`,
  /** Per-invoice list («Фактуры поставщиков»); one invoice stays `${BK}/purchases/[id]`. */
  suppliersInvoices: `${BK}/purchases/invoices`,
  suppliersPayments: `${BK}/purchases/payments`,
  suppliersMappings: `${BK}/purchases/mappings`,
  documents: `${BK}/documents`,
  docsSales: `${BK}/documents/sales`,
  docsBank: `${BK}/documents/bank`,
  docsStatements: `${BK}/documents/statements`,
  docsBalances: `${BK}/documents/balances`,
  docsJournal: `${BK}/documents/journal`,
  /** «Из Telegram»: bookkeeping bot entries waiting for «Верно». */
  docsTelegram: `${BK}/documents/telegram`,
  /** Stage 5: «Итоги» (profit by month, money by bank, top clients). */
  results: `${BK}/results`,
  questions: `${BK}/questions`,
} as const;

export type BookkeepingTab = "today" | "clients" | "suppliers" | "documents" | "results" | "questions";

const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

/** Which top tab a path belongs to (null outside «Бухгалтерия»). */
export function bookkeepingTabOf(pathname: string): BookkeepingTab | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (!under(p, BK)) return null;
  if (under(p, `${BK}/questions`)) return "questions";
  if (under(p, `${BK}/results`)) return "results";
  if (under(p, `${BK}/clients`)) return "clients";
  // Firm card: shown as a client or supplier card; the tab is chosen by the page (?from=).
  if (under(p, `${BK}/settlements`)) return "clients";
  if (under(p, `${BK}/suppliers`) || under(p, `${BK}/purchases`)) return "suppliers";
  if (under(p, `${BK}/documents`) || under(p, `${BK}/sales`) || under(p, `${BK}/fiscal-invoices`)) return "documents";
  return "today";
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "").trim();
const withQuery = (path: string, q: Record<string, string>): string => {
  const s = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "")).toString();
  return s ? `${path}?${s}` : path;
};

/** Old «Сверка» (`/admin/bookkeeping/reconciliation?tab=…`) → its new home. */
export function legacyReconciliationTarget(params: Params): string {
  const tab = one(params.tab);
  const idno = one(params.idno);
  if (tab === "act" || (!tab && idno)) {
    return idno ? `${BK}/settlements/${encodeURIComponent(idno)}` : BOOKKEEPING_ROUTES.clients;
  }
  switch (tab) {
    case "ledger":
      return BOOKKEEPING_ROUTES.docsBank;
    case "statements":
      return BOOKKEEPING_ROUTES.docsStatements;
    case "debtors":
      return BOOKKEEPING_ROUTES.clients;
    default:
      return BOOKKEEPING_ROUTES.today;
  }
}

/** Old «Взаиморасчёты» (`/admin/bookkeeping/settlements?view=…`) → its new home. */
export function legacySettlementsTarget(params: Params): string {
  const view = one(params.view);
  switch (view) {
    case "balances":
      return BOOKKEEPING_ROUTES.docsBalances;
    case "checks":
      return BOOKKEEPING_ROUTES.clientsChecks;
    case "journal":
      return withQuery(BOOKKEEPING_ROUTES.docsJournal, { idno: one(params.idno) });
    default:
      return BOOKKEEPING_ROUTES.clients;
  }
}

/** Firm card link; `from` picks the tab and the «back» link. */
export function firmCardHref(idno: string, from?: "clients" | "suppliers", hash?: string): string {
  const base = `${BK}/settlements/${encodeURIComponent(idno)}`;
  return `${from === "suppliers" ? `${base}?from=suppliers` : base}${hash ? `#${hash}` : ""}`;
}

/** Queue on «Сегодня» filtered to one payer («Привязать к фактуре»). */
export function queueForPayerHref(idno: string): string {
  return `${BOOKKEEPING_ROUTES.today}?payer=${encodeURIComponent(idno)}#queue`;
}

/**
 * Old «Бухгалтерия» URLs → new home, or null. Used by the middleware so the
 * redirect is a real 307 before any page renders (the pages redirect too).
 * Edge-safe.
 */
export function legacyBookkeepingRedirect(pathname: string, search: URLSearchParams): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const params = Object.fromEntries(search.entries());
  switch (p) {
    case BK:
      return BOOKKEEPING_ROUTES.today;
    case `${BK}/reconciliation`:
      return legacyReconciliationTarget(params);
    case `${BK}/settlements`:
      return legacySettlementsTarget(params);
    case `${BK}/sales`:
    case `${BK}/fiscal-invoices`:
      return BOOKKEEPING_ROUTES.docsSales;
    case `${BK}/documents`:
      return BOOKKEEPING_ROUTES.docsSales;
    default:
      return null;
  }
}
