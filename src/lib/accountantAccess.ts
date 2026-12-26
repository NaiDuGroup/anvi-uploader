/**
 * Role «accountant» (outsourced accountant): what an accountant session may open.
 *
 * Enforced in three layers:
 * 1. `src/middleware.ts` — accountant sessions carry a token prefixed {@link ACCOUNTANT_SESSION_PREFIX}
 *    (set at login, see `createSession`). For such a cookie the middleware answers 403 to every API call
 *    outside {@link isAccountantApiAllowed} and redirects every /admin page outside
 *    {@link isAccountantPageAllowed} to {@link ACCOUNTANT_HOME}. The prefix cannot be forged: the token
 *    must still match a stored session.
 * 2. `getSessionUser()` never returns an accountant (so every staff route that only checks
 *    «signed in» refuses them); bookkeeping pages + read-only GET routes use
 *    `getBookkeepingSessionUser()` + `canViewBookkeeping()`.
 * 3. «Вопросы бухгалтеру» routes check the PATCH permission matrix (`src/lib/accountantQuestions`).
 *
 * Edge-safe: no Prisma / Node imports (the middleware imports this file).
 */

export const ACCOUNTANT_SESSION_PREFIX = "acct_";

/** Where an accountant lands (login, any page they may not open). */
export const ACCOUNTANT_HOME = "/admin/bookkeeping/questions";

/** 403 text for any write by an accountant session (shown in the toast as is). */
export const ACCOUNTANT_READ_ONLY_ERROR = "Только просмотр: у бухгалтера нет прав на изменение";

export function isAccountantSessionToken(token: string | undefined | null): boolean {
  return typeof token === "string" && token.startsWith(ACCOUNTANT_SESSION_PREFIX);
}

const SEG = "[^/]+";

/** Read-only endpoints the «Бухгалтерия» pages load (GET / HEAD). Exact paths, no prefixes. */
const READ_PATTERNS: readonly RegExp[] = [
  // «Данные обновлены» strip (every tab)
  /^\/api\/admin\/bookkeeping\/data-freshness$/,
  // «Сегодня» + debt book («Клиенты» / «Поставщики»)
  /^\/api\/admin\/bookkeeping\/today$/,
  /^\/api\/admin\/bookkeeping\/debts$/,
  // «Напомнить»: the dialog / contacts (read-only for the accountant; sending is a POST → refused)
  new RegExp(`^/api/admin/bookkeeping/reminders/${SEG}$`),
  /^\/api\/admin\/bookkeeping\/reminder-settings$/,
  // Stage 3: «Разбор по поставщикам» + «К оплате» (read-only; rules, cutoff, confirms, term stay super admin)
  /^\/api\/admin\/bookkeeping\/purchase-review$/,
  /^\/api\/admin\/bookkeeping\/payables$/,
  // Stage 4: «Платёжки» list (creating, review, refresh, cancel, BIC stay super admin: POST / PUT → refused)
  /^\/api\/admin\/bookkeeping\/supplier-payments$/,
  // Stage 5: «Итоги» (profit, money by bank, top clients; read-only by design)
  /^\/api\/admin\/bookkeeping\/results$/,
  // «Из Telegram»: bot entries list (read-only; «Верно» / «Отклонить» / webhook stay super admin)
  /^\/api\/admin\/bookkeeping\/telegram$/,
  // Сверка
  /^\/api\/admin\/bank-statements$/,
  new RegExp(`^/api/admin/bank-statements/${SEG}$`),
  /^\/api\/admin\/bank-transactions$/,
  /^\/api\/admin\/reconciliation$/,
  /^\/api\/admin\/reconciliation\/clients$/,
  /^\/api\/admin\/reconciliation\/queue$/,
  new RegExp(`^/api/admin/reconciliation/act/${SEG}$`),
  new RegExp(`^/api/admin/reconciliation/act/${SEG}/pdf$`),
  new RegExp(`^/api/admin/reconciliation/debtors/${SEG}/open-invoices$`),
  // Продажи (e-Factura)
  /^\/api\/admin\/fiscal-invoices$/,
  /^\/api\/admin\/fiscal-invoices\/enrich-details$/,
  new RegExp(`^/api/admin/fiscal-invoices/${SEG}$`),
  // Взаиморасчёты
  /^\/api\/admin\/settlements$/,
  /^\/api\/admin\/settlements\/journal$/,
  /^\/api\/admin\/settlements\/supplier-match$/,
  /^\/api\/admin\/settlements\/cash-paid$/,
  /^\/api\/admin\/settlements\/cutover$/,
  new RegExp(`^/api/admin/settlements/${SEG}$`),
  new RegExp(`^/api/admin/settlements/${SEG}/act$`),
  // Покупки
  /^\/api\/admin\/suppliers$/,
  /^\/api\/admin\/suppliers\/payments$/,
  /^\/api\/admin\/purchase-invoices$/,
  new RegExp(`^/api/admin/purchase-invoices/${SEG}$`),
  // «Бумажная накладная» (edit / delete / «Верно» are writes → refused)
  /^\/api\/admin\/purchase-invoices\/paper\/(?!suppliers$|photos$)[^/]+$/,
  /^\/api\/admin\/supplier-mappings$/,
  // POS receipt + paper invoice photos (route itself limits the accountant to `receipts/` / `paper-invoices/` keys)
  /^\/api\/admin\/file-by-key$/,
  // Вопросы бухгалтеру
  /^\/api\/admin\/accountant-questions$/,
  new RegExp(`^/api/admin/accountant-questions/${SEG}$`),
  // Session
  /^\/api\/auth\/me$/,
];

/** The only writes an accountant may send. */
const WRITE_PATTERNS: Readonly<Record<string, readonly RegExp[]>> = {
  POST: [
    new RegExp(`^/api/admin/accountant-questions/${SEG}/messages$`),
    /^\/api\/auth\/login$/,
    /^\/api\/auth\/logout$/,
  ],
  PATCH: [new RegExp(`^/api/admin/accountant-questions/${SEG}$`)],
};

function normalizePath(pathname: string): string {
  // Next serves `/x/` as `/x`; never let a trailing slash dodge an exact pattern.
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

/** May an accountant session call `method pathname`? Anything not listed → false (fail closed). */
export function isAccountantApiAllowed(method: string, pathname: string): boolean {
  const path = normalizePath(pathname);
  if (path.includes("..") || path.includes("//")) return false;
  const m = method.toUpperCase();
  if (m === "GET" || m === "HEAD") return READ_PATTERNS.some((re) => re.test(path));
  return (WRITE_PATTERNS[m] ?? []).some((re) => re.test(path));
}

function isUnder(pathname: string, section: string): boolean {
  return pathname === section || pathname.startsWith(`${section}/`);
}

/** /admin pages an accountant may open: «Бухгалтерия» (all tabs) + the login page. */
export function isAccountantPageAllowed(pathname: string): boolean {
  const path = normalizePath(pathname);
  if (path.includes("..")) return false;
  return path === "/admin/login" || isUnder(path, "/admin/bookkeeping");
}
